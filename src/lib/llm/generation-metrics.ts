import type { LlmChatResult, LlmProtocol, TokenUsage } from './types';

/** 生成请求所处阶段（终态为 completed / failed / cancelled）。 */
export type GenerationPhase =
	| 'preparing'
	| 'compacting'
	| 'streaming'
	| 'tools'
	| 'completed'
	| 'failed'
	| 'cancelled';

/** 终态阶段。 */
export type GenerationTerminalPhase = 'completed' | 'failed' | 'cancelled';

/** 可注入时钟；测试用确定性时钟避免依赖真实等待时间。 */
export interface GenerationMetricsClock {
	now(): number;
}

export const systemGenerationClock: GenerationMetricsClock = {
	now: () => Date.now()
};

/** 一次生成的完整指标快照（活跃中与完成后同形，便于直接展示）。 */
export interface GenerationSnapshot {
	id: string;
	model: string;
	protocol: LlmProtocol;
	providerId?: string;
	stream: boolean;
	phase: GenerationPhase;
	startedAt: number;
	updatedAt: number;
	completedAt: number | null;
	/** 从 startedAt 到 completedAt（活跃时到 updatedAt）的总耗时。 */
	durationMs: number;
	/** 首 token 延迟：首个主请求开始到首个输出块（含思考/工具参数）的耗时。 */
	ttftMs: number | null;
	inputTokens: number;
	outputTokens: number;
	totalTokens: number;
	cachedTokens: number;
	/** 输出速率：outputTokens / durationMs（每秒）。 */
	outputTps: number | null;
	finishReason: string | null;
	error: string | null;
	/** 已发起的模型请求次数（含工具轮次、重试、压缩摘要请求）。 */
	requestCount: number;
	/** 本轮已执行的工具调用数。 */
	toolCalls: number;
	/** 所有模型请求耗时之和（不含工具执行）。 */
	llmDurationMs: number;
	/** 工具执行耗时之和。 */
	toolDurationMs: number;
	/** 流式响应中收到的有效输出块数量。 */
	chunks: number;
	/** token 是否包含本地估算（端点未返回 usage 或尚未返回时）。 */
	usageEstimated: boolean;
}

/** 提供给各协议客户端的生成事件。 */
export type LlmGenerationEvent =
	| { type: 'first-token' }
	| { type: 'chunk'; text: string }
	| { type: 'usage'; usage: TokenUsage }
	| { type: 'finish'; finishReason?: string };

export type LlmGenerationEventSink = (event: LlmGenerationEvent) => void;

/** 单次模型请求的跟踪绑定：供 ChatService 包装客户端调用。 */
export interface GenerationRequestBinding {
	/** 传给协议客户端的 onGenerationEvent 回调。 */
	readonly sink: LlmGenerationEventSink;
	/** 客户端未发事件但通过 onDelta 输出时的兜底观察。 */
	observeDelta(delta: string): void;
	/** 请求成功完成：把 usage / finishReason 计入本次生成。 */
	complete(result: LlmChatResult): void;
	/** 请求异常结束（可能被上层重试捕获）：关闭当前请求。 */
	fail(): void;
}

export interface GenerationTrackerOptions {
	model: string;
	protocol: LlmProtocol;
	providerId?: string;
	stream: boolean;
	id?: string;
	clock?: GenerationMetricsClock;
	/** 每次快照变化（阶段、流式块、用量、终态）时回调。 */
	onChange?: (snapshot: GenerationSnapshot) => void;
}

let generationCounter = 0;

function nextGenerationId(now: number): string {
	generationCounter += 1;
	return `gen_${now}_${generationCounter}`;
}

/** 与 model-info 一致的启发式权重：CJK 1 字符≈1 token，其余 4 字符≈1 token。 */
const CJK_RE =
	/[\u2E80-\u2EFF\u3000-\u303F\u3040-\u30FF\u31C0-\u31EF\u3200-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\uAC00-\uD7AF]/;

function textTokenWeight(text: string): number {
	if (text === '') {
		return 0;
	}
	let weight = 0;
	for (const char of text) {
		weight += CJK_RE.test(char) ? 1 : 0.25;
	}
	return weight;
}

function weightToTokens(weight: number): number {
	return weight <= 0 ? 0 : Math.max(1, Math.ceil(weight));
}

function normalizeUsage(usage: TokenUsage): TokenUsage {
	const nonNegative = (value: number): number =>
		Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
	return {
		promptTokens: nonNegative(usage.promptTokens),
		completionTokens: nonNegative(usage.completionTokens),
		cachedTokens: nonNegative(usage.cachedTokens)
	};
}

function resultOutputText(result: LlmChatResult): string {
	const parts: string[] = [];
	if (result.thinking !== undefined && result.thinking !== '') {
		parts.push(result.thinking);
	}
	if (result.content !== null && result.content !== '') {
		parts.push(result.content);
	}
	for (const call of result.toolCalls) {
		parts.push(call.name);
		try {
			parts.push(JSON.stringify(call.arguments));
		} catch {
			// 忽略无法序列化的参数，仅用于估算 token。
		}
	}
	return parts.join('');
}

interface CurrentRequest {
	role: 'main' | 'compaction';
	startedAt: number;
	inputEstimate: number;
	weight: number;
	chunks: number;
	providerChunkSeen: boolean;
	liveUsage: TokenUsage | null;
}

/**
 * 单次生成的确定性指标跟踪器。
 * 时间全部来自注入时钟；流式块逐块更新，非流式在请求完成时补齐统计。
 */
export class GenerationTracker {
	private readonly clock: GenerationMetricsClock;
	private readonly onChange?: (snapshot: GenerationSnapshot) => void;
	private readonly id: string;
	private readonly model: string;
	private readonly protocol: LlmProtocol;
	private readonly providerId?: string;
	private readonly stream: boolean;
	private readonly startedAt: number;

	private phase: GenerationPhase = 'preparing';
	private terminal = false;
	private completedAt: number | null = null;
	private firstMainRequestStartedAt: number | null = null;
	private firstTokenAt: number | null = null;
	private finishReason: string | null = null;
	private error: string | null = null;

	private inputTokens = 0;
	private outputTokens = 0;
	private cachedTokens = 0;
	private usageEstimated = false;

	private requestCount = 0;
	private toolCalls = 0;
	private llmDurationMs = 0;
	private toolDurationMs = 0;
	private chunks = 0;
	private currentRequest: CurrentRequest | null = null;

	constructor(options: GenerationTrackerOptions) {
		this.clock = options.clock ?? systemGenerationClock;
		this.onChange = options.onChange;
		this.model = options.model;
		this.protocol = options.protocol;
		this.providerId = options.providerId;
		this.stream = options.stream;
		this.startedAt = this.clock.now();
		this.id = options.id ?? nextGenerationId(this.startedAt);
		this.emit(this.clock.now());
	}

	/** 当前时钟读数（供 ChatService 测量工具耗时等）。 */
	now(): number {
		return this.clock.now();
	}

	snapshot(): GenerationSnapshot {
		return this.compose(this.clock.now());
	}

	isTerminal(): boolean {
		return this.terminal;
	}

	setPhase(phase: GenerationPhase): void {
		if (this.terminal) {
			return;
		}
		if (this.phase === phase) {
			return;
		}
		this.phase = phase;
		this.emit(this.clock.now());
	}

	/** 发起一次模型请求并返回该请求的跟踪绑定。 */
	beginRequest(options: {
		role?: 'main' | 'compaction';
		inputTokensEstimate?: number;
	} = {}): GenerationRequestBinding {
		const now = this.clock.now();
		const role = options.role ?? 'main';
		const inputEstimate = Math.max(
			0,
			Math.floor(Number.isFinite(options.inputTokensEstimate ?? 0) ? (options.inputTokensEstimate ?? 0) : 0)
		);
		if (role === 'main' && this.firstMainRequestStartedAt === null) {
			this.firstMainRequestStartedAt = now;
		}
		this.requestCount += 1;
		const request: CurrentRequest = {
			role,
			startedAt: now,
			inputEstimate,
			weight: 0,
			chunks: 0,
			providerChunkSeen: false,
			liveUsage: null
		};
		this.currentRequest = request;
		this.emit(now);

		const sink: LlmGenerationEventSink = (event) => {
			if (this.terminal || this.currentRequest !== request) {
				return;
			}
			const at = this.clock.now();
			switch (event.type) {
				case 'first-token':
					this.markFirstToken(request, at);
					this.emit(at);
					break;
				case 'chunk': {
					if (event.text === '') {
						return;
					}
					request.providerChunkSeen = true;
					this.appendChunk(request, event.text, at);
					break;
				}
				case 'usage':
					request.liveUsage = normalizeUsage(event.usage);
					this.emit(at);
					break;
				case 'finish':
					if (event.finishReason !== undefined) {
						this.finishReason = event.finishReason;
					}
					this.emit(at);
					break;
			}
		};

		return {
			sink,
			observeDelta: (delta: string) => {
				if (this.terminal || this.currentRequest !== request) {
					return;
				}
				if (delta === '' || request.providerChunkSeen) {
					return;
				}
				this.appendChunk(request, delta, this.clock.now());
			},
			complete: (result: LlmChatResult) => {
				if (this.terminal || this.currentRequest !== request) {
					return;
				}
				const at = this.clock.now();
				if (request.role === 'main' && this.firstTokenAt === null) {
					this.markFirstToken(request, at);
				}
				if (request.chunks === 0) {
					const text = resultOutputText(result);
					if (text !== '') {
						request.weight += textTokenWeight(text);
					}
				}
				const usage = result.usage !== undefined ? normalizeUsage(result.usage) : request.liveUsage;
				if (usage !== null) {
					this.inputTokens += usage.promptTokens;
					this.outputTokens += usage.completionTokens;
					this.cachedTokens += usage.cachedTokens;
				} else {
					this.usageEstimated = true;
					this.inputTokens += request.inputEstimate;
					this.outputTokens += weightToTokens(request.weight);
				}
				if (result.finishReason !== undefined) {
					this.finishReason = result.finishReason;
				}
				this.llmDurationMs += Math.max(0, at - request.startedAt);
				this.currentRequest = null;
				this.emit(at);
			},
			fail: () => {
				if (this.terminal || this.currentRequest !== request) {
					return;
				}
				const at = this.clock.now();
				this.commitAbortedRequest(request, at);
				this.emit(at);
			}
		};
	}

	/** 记录一次工具执行：累加调用数与耗时。 */
	recordToolExecution(durationMs: number): void {
		if (this.terminal) {
			return;
		}
		this.toolCalls += 1;
		this.toolDurationMs += Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
		this.emit(this.clock.now());
	}

	/** 同步已执行工具总数（补执行路径可能未经过 recordToolExecution）。 */
	syncToolCalls(count: number): void {
		if (this.terminal) {
			return;
		}
		const next = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
		if (next <= this.toolCalls) {
			return;
		}
		this.toolCalls = next;
		this.emit(this.clock.now());
	}

	/** 生成成功完成。 */
	complete(info: { finishReason?: string } = {}): void {
		if (this.terminal) {
			return;
		}
		const now = this.clock.now();
		if (this.currentRequest !== null) {
			this.commitAbortedRequest(this.currentRequest, now);
			this.currentRequest = null;
		}
		if (info.finishReason !== undefined) {
			this.finishReason = info.finishReason;
		}
		this.completedAt = now;
		this.phase = 'completed';
		this.error = null;
		this.terminal = true;
		this.emit(now);
	}

	/** 生成失败或取消；cancelled=true 或取消类错误记为 cancelled。 */
	fail(error: unknown, options: { cancelled?: boolean } = {}): void {
		if (this.terminal) {
			return;
		}
		const now = this.clock.now();
		if (this.currentRequest !== null) {
			this.commitAbortedRequest(this.currentRequest, now);
			this.currentRequest = null;
		}
		const cancelled = options.cancelled === true || isCancellationError(error);
		this.completedAt = now;
		this.phase = cancelled ? 'cancelled' : 'failed';
		this.error = errorMessage(error);
		this.terminal = true;
		this.emit(now);
	}

	private appendChunk(request: CurrentRequest, text: string, at: number): void {
		if (request.role === 'main') {
			this.markFirstToken(request, at);
		}
		request.weight += textTokenWeight(text);
		request.chunks += 1;
		this.chunks += 1;
		this.emit(at);
	}

	private markFirstToken(request: CurrentRequest, at: number): void {
		if (request.role !== 'main' || this.firstTokenAt !== null) {
			return;
		}
		if (this.firstMainRequestStartedAt === null) {
			this.firstMainRequestStartedAt = at;
		}
		this.firstTokenAt = at;
	}

	private commitAbortedRequest(request: CurrentRequest, at: number): void {
		if (request.liveUsage !== null) {
			this.inputTokens += request.liveUsage.promptTokens;
			this.outputTokens += request.liveUsage.completionTokens;
			this.cachedTokens += request.liveUsage.cachedTokens;
		} else {
			this.usageEstimated = true;
			this.inputTokens += request.inputEstimate;
			this.outputTokens += weightToTokens(request.weight);
		}
		this.llmDurationMs += Math.max(0, at - request.startedAt);
	}

	private compose(now: number): GenerationSnapshot {
		const active = this.currentRequest;
		const live = active?.liveUsage ?? null;
		const inputTokens = this.inputTokens + (live !== null ? live.promptTokens : active?.inputEstimate ?? 0);
		const outputTokens =
			this.outputTokens + (live !== null ? live.completionTokens : weightToTokens(active?.weight ?? 0));
		const cachedTokens = this.cachedTokens + (live !== null ? live.cachedTokens : 0);
		const end = this.completedAt ?? now;
		const durationMs = Math.max(0, end - this.startedAt);
		const ttftMs =
			this.firstTokenAt !== null && this.firstMainRequestStartedAt !== null
				? Math.max(0, this.firstTokenAt - this.firstMainRequestStartedAt)
				: null;
		const outputTps = durationMs > 0 ? outputTokens / (durationMs / 1000) : null;
		return {
			id: this.id,
			model: this.model,
			protocol: this.protocol,
			...(this.providerId !== undefined ? { providerId: this.providerId } : {}),
			stream: this.stream,
			phase: this.phase,
			startedAt: this.startedAt,
			updatedAt: now,
			completedAt: this.completedAt,
			durationMs,
			ttftMs,
			inputTokens,
			outputTokens,
			totalTokens: inputTokens + outputTokens,
			cachedTokens,
			outputTps,
			finishReason: this.finishReason,
			error: this.error,
			requestCount: this.requestCount,
			toolCalls: this.toolCalls,
			llmDurationMs: this.llmDurationMs,
			toolDurationMs: this.toolDurationMs,
			chunks: this.chunks,
			usageEstimated: this.usageEstimated || (active !== null && live === null)
		};
	}

	private emit(now: number): void {
		const snapshot = this.compose(now);
		if (this.onChange === undefined) {
			return;
		}
		try {
			this.onChange(snapshot);
		} catch {
			// 指标回调失败不应影响生成流程。
		}
	}
}

/** 判断错误是否属于取消。 */
export function isCancellationError(error: unknown): boolean {
	if (error instanceof Error) {
		if (error.name === 'AbortError') {
			return true;
		}
		if (error.message === '请求已取消' || error.message === 'Aborted') {
			return true;
		}
	}
	return false;
}

function errorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}
	if (typeof error === 'string') {
		return error;
	}
	return '未知错误';
}

/** 安全地发送生成事件（回调异常不影响协议解析）。 */
function safeEmit(sink: LlmGenerationEventSink | undefined, event: LlmGenerationEvent): void {
	if (sink === undefined) {
		return;
	}
	try {
		sink(event);
	} catch {
		// 指标回调失败不应影响协议解析。
	}
}

/** 流式输出一个增量块（同时确保首 token 事件已发出）。 */
export function emitGenerationChunk(
	sink: LlmGenerationEventSink | undefined,
	text: string
): void {
	if (sink === undefined || text === '') {
		return;
	}
	safeEmit(sink, { type: 'first-token' });
	safeEmit(sink, { type: 'chunk', text });
}

/** 流式用量事件。 */
export function emitGenerationUsage(
	sink: LlmGenerationEventSink | undefined,
	usage: TokenUsage | undefined
): void {
	if (sink === undefined || usage === undefined) {
		return;
	}
	safeEmit(sink, { type: 'usage', usage });
}

/** 流式结束事件。 */
export function emitGenerationFinish(
	sink: LlmGenerationEventSink | undefined,
	finishReason: string | undefined
): void {
	if (sink === undefined || finishReason === undefined) {
		return;
	}
	safeEmit(sink, { type: 'finish', finishReason });
}

/** 非流式响应（或流式回退到完整 JSON）统一发出首 token / 输出 / 用量 / 结束事件。 */
export function emitGenerationResult(
	sink: LlmGenerationEventSink | undefined,
	result: LlmChatResult
): void {
	if (sink === undefined) {
		return;
	}
	safeEmit(sink, { type: 'first-token' });
	const text = resultOutputText(result);
	if (text !== '') {
		safeEmit(sink, { type: 'chunk', text });
	}
	emitGenerationUsage(sink, result.usage);
	emitGenerationFinish(sink, result.finishReason);
}
