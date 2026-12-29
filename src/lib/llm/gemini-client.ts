import { LlmError } from '../core/errors';
import type { MessageSegment } from '../core/types';
import { platformFetch } from '../platform/http';
import {
	emitGenerationChunk,
	emitGenerationFinish,
	emitGenerationResult,
	emitGenerationUsage,
	type LlmGenerationEventSink
} from './generation-metrics';
import { annotateWorldTime } from './message-time';
import { effectiveModelMaxTokens } from './types';
import type {
	ChatMessage,
	LlmChatResult,
	LlmClient,
	LlmConfig,
	LlmSummaryResult,
	LlmToolRequestOptions,
	StateToolSchema,
	ToolCall,
	TokenUsage
} from './types';

const STREAM_IDLE_TIMEOUT_MS = 120_000;
const STREAM_IDLE_TIMEOUT_MESSAGE = '模型服务 120 秒未返回数据，连接可能挂起';

export interface GeminiClientOptions {
	/** 浏览器无法使用自定义请求头时，把 API Key 放进查询参数。 */
	apiKeyInQuery?: boolean;
}

export interface GeminiChatOptions extends LlmToolRequestOptions {
	/** 生成指标事件回调（与其余协议一致）。 */
	onGenerationEvent?: LlmGenerationEventSink;
}

interface GeminiSignatureDetail {
	text: string;
	thought: boolean;
	thoughtSignature: string;
}

interface ToolCallAccumulator {
	id: string;
	name: string;
	args: Record<string, unknown>;
	argsRaw: string;
	thoughtSignature?: string;
}

/** Gemini GenerateContent 原生协议客户端。 */
export class GeminiNativeClient implements LlmClient {
	readonly protocol = 'gemini-native' as const;

	constructor(private readonly options: GeminiClientOptions = {}) {}

	async chat(
		messages: ChatMessage[],
		config: LlmConfig,
		signal?: AbortSignal,
		onDelta?: (delta: string) => void,
		options?: GeminiChatOptions
	): Promise<LlmChatResult> {
		return this.chatWithTools(messages, [], config, signal, onDelta, options);
	}

	async summarize(
		request: ChatMessage[],
		config: LlmConfig,
		signal?: AbortSignal
	): Promise<LlmSummaryResult> {
		const result = await this.chat(request, config, signal);
		return { summary: result.content ?? '', usage: result.usage };
	}

	async chatWithTools(
		messages: ChatMessage[],
		tools: readonly StateToolSchema[],
		config: LlmConfig,
		signal?: AbortSignal,
		onDelta?: (delta: string) => void,
		options?: GeminiChatOptions
	): Promise<LlmChatResult> {
		const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
		if (baseUrl === '') {
			throw new LlmError('未配置模型服务地址');
		}
		throwIfChatAborted(signal);

		const headers: Record<string, string> = {
			...(config.headers ?? {}),
			'Content-Type': 'application/json'
		};
		const hasApiKeyHeader = Object.keys(headers).some(
			(name) => name.toLowerCase() === 'x-goog-api-key'
		);
		const useQueryKey =
			config.apiKey !== '' && !hasApiKeyHeader && this.options.apiKeyInQuery === true;
		if (config.apiKey !== '' && !hasApiKeyHeader && !useQueryKey) {
			headers['x-goog-api-key'] = config.apiKey;
		}
		const stream = config.stream === true;
		const url = buildRequestUrl(
			baseUrl,
			config.model,
			stream,
			useQueryKey ? config.apiKey : undefined
		);

		let response: Response;
		try {
			response = await platformFetch(url, {
				method: 'POST',
				headers,
				body: JSON.stringify(
					buildRequestBody(
						messages,
						tools,
						config,
						options?.forceToolCall === true,
						options?.jsonMode === true
					)
				),
				signal
			});
		} catch (err) {
			if (isAbortError(err) || signal?.aborted === true) {
				throw new LlmError('请求已取消');
			}
			throw new LlmError(`无法连接模型服务：${errorMessage(err)}`);
		}

		throwIfChatAborted(signal);
		if (!response.ok) {
			const detail = await response.text().catch(() => '');
			throw new LlmError(
				`模型服务返回 ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
				response.status
			);
		}

		if (stream) {
			return parseStreamedResult(
				response,
				signal,
				onDelta,
				options?.onThinkingDelta,
				options?.onGenerationEvent
			);
		}

		let data: unknown;
		try {
			data = await response.json();
		} catch (err) {
			if (isAbortError(err) || signal?.aborted === true) {
				throw new LlmError('请求已取消');
			}
			throw new LlmError(`模型服务返回了无法解析的响应：${errorMessage(err)}`);
		}
		const result = buildChatResult(data);
		emitGenerationResult(options?.onGenerationEvent, result);
		return result;
	}
}

/** 兼容较短的类名导出。 */
export { GeminiNativeClient as GeminiClient };

/** 构造原生 GenerateContent 请求地址；有 Key 时默认只放请求头。 */
export function buildRequestUrl(
	baseUrl: string,
	model: string,
	stream: boolean,
	queryKey?: string
): string {
	const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
	const normalizedModel = model
		.trim()
		.replace(/^models\//, '')
		.replace(/^\/+|\/+$/g, '');
	const encodedModel = normalizedModel
		.split('/')
		.map((part) => encodeURIComponent(part))
		.join('/');
	const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
	const separator = stream ? '&' : '?';
	return `${normalizedBaseUrl}/models/${encodedModel}:${method}${
		queryKey !== undefined && queryKey !== ''
			? `${separator}key=${encodeURIComponent(queryKey)}`
			: ''
	}`;
}

/** 组装请求体；导出供调试视图展示实际发送内容。 */
export function buildRequestBody(
	messages: ChatMessage[],
	tools: readonly StateToolSchema[],
	config: LlmConfig,
	forceToolCall = false,
	jsonMode = false
): Record<string, unknown> {
	const systemTexts: string[] = [];
	const contents: Record<string, unknown>[] = [];
	for (const message of messages) {
		if (message.role === 'system') {
			systemTexts.push(messageText(message));
			continue;
		}
		const content = serializeContent(message);
		if (content !== null) {
			contents.push(content);
		}
	}

	const generationConfig: Record<string, unknown> = {
		temperature: config.temperature,
		maxOutputTokens: effectiveModelMaxTokens(config.maxTokens)
	};
	if (jsonMode) {
		generationConfig.responseMimeType = 'application/json';
	}

	const body: Record<string, unknown> = {
		contents,
		generationConfig
	};
	if (systemTexts.length > 0) {
		body.systemInstruction = { parts: [{ text: systemTexts.join('\n\n') }] };
	}
	if (tools.length > 0) {
		body.tools = [
			{
				functionDeclarations: tools.map((tool) => ({
					name: tool.name,
					description: tool.description,
					parameters: tool.parameters
				}))
			}
		];
		if (forceToolCall) {
			body.toolConfig = { functionCallingConfig: { mode: 'ANY' } };
		}
	}
	return body;
}

function messageText(message: ChatMessage): string {
	return message.worldTime === undefined
		? message.content
		: annotateWorldTime(message.content, message.worldTime);
}

function serializeContent(message: ChatMessage): Record<string, unknown> | null {
	if (message.role === 'tool') {
		return {
			role: 'user',
			parts: [
				{
					functionResponse: {
						id: message.toolCallId ?? '',
						name: message.name ?? '',
						response: { result: message.content }
					}
				}
			]
		};
	}

	const parts: Record<string, unknown>[] = [];
	if (message.role === 'assistant') {
		parts.push(...serializeAssistantParts(message));
	} else if (message.content !== '') {
		parts.push({ text: messageText(message) });
	}
	for (const call of message.toolCalls ?? []) {
		const signature = call.providerMetadata?.thoughtSignature;
		parts.push({
			functionCall: {
				id: call.id,
				name: call.name,
				args: call.arguments
			},
			...(typeof signature === 'string' && signature !== '' ? { thoughtSignature: signature } : {})
		});
	}
	if (parts.length === 0) {
		return null;
	}
	return { role: message.role === 'assistant' ? 'model' : 'user', parts };
}

/** 回放所有带签名的文本 part，并把签名正文从拼接后的 content 中剔除以避免重复。 */
function serializeAssistantParts(message: ChatMessage): Record<string, unknown>[] {
	const details = (message.reasoningDetails ?? []).filter(
		(detail): detail is Record<string, unknown> & { thoughtSignature: string } =>
			isRecord(detail) && isNonEmptyString(detail.thoughtSignature)
	);
	const parts: Record<string, unknown>[] = details
		.filter((detail) => detail.thought === true)
		.map((detail) => ({
			text: typeof detail.text === 'string' ? detail.text : '',
			thought: true,
			thoughtSignature: detail.thoughtSignature
		}));

	// assistant 必须原样回放签名对应的正文；worldTime 只用于 user 消息注解。
	const content = message.content;
	const textDetails = details.filter((detail) => detail.thought !== true);
	let cursor = 0;
	const unmatched: Array<Record<string, unknown> & { thoughtSignature: string }> = [];
	for (const detail of textDetails) {
		const text = typeof detail.text === 'string' ? detail.text : '';
		const index = text === '' ? -1 : content.indexOf(text, cursor);
		if (index === -1) {
			unmatched.push(detail);
			continue;
		}
		if (index > cursor) {
			parts.push({ text: content.slice(cursor, index) });
		}
		parts.push({ text, thoughtSignature: detail.thoughtSignature });
		cursor = index + text.length;
	}
	if (cursor < content.length) {
		parts.push({ text: content.slice(cursor) });
	}
	for (const detail of unmatched) {
		parts.push({
			text: typeof detail.text === 'string' ? detail.text : '',
			thoughtSignature: detail.thoughtSignature
		});
	}
	return parts;
}

function buildChatResult(data: unknown): LlmChatResult {
	throwIfErrorPayload(data);
	throwIfBlocked(data);
	const candidate = firstCandidate(data);
	if (candidate === undefined) {
		throw new LlmError(`模型响应缺少 candidates：${summarizeResponse(data)}`);
	}

	const content = isRecord(candidate.content) ? candidate.content : undefined;
	const parts = Array.isArray(content?.parts) ? content.parts : [];
	const textParts: string[] = [];
	const thinkingParts: string[] = [];
	const reasoningDetails: GeminiSignatureDetail[] = [];
	const toolCalls: ToolCall[] = [];
	let sawFunctionCall = false;

	parts.forEach((part, index) => {
		if (!isRecord(part)) {
			return;
		}
		if (part.thought === true) {
			if (typeof part.text === 'string') {
				thinkingParts.push(part.text);
			}
		} else if (typeof part.text === 'string') {
			textParts.push(part.text);
		}
		if (
			!isRecord(part.functionCall) &&
			(part.thought === true || typeof part.text === 'string') &&
			isNonEmptyString(part.thoughtSignature)
		) {
			reasoningDetails.push({
				text: typeof part.text === 'string' ? part.text : '',
				thought: part.thought === true,
				thoughtSignature: part.thoughtSignature
			});
		}
		if (isRecord(part.functionCall)) {
			sawFunctionCall = true;
			const call = toolCallFromFunctionCall(part.functionCall, index, part.thoughtSignature);
			if (call !== null) {
				toolCalls.push(call);
			}
		}
	});

	const contentText = textParts.join('');
	const thinking = thinkingParts.join('').trim() || undefined;
	return {
		content: toolCalls.length > 0 && contentText === '' ? null : contentText,
		toolCalls,
		thinking,
		reasoningDetails: reasoningDetails.length > 0 ? reasoningDetails : undefined,
		finishReason: typeof candidate.finishReason === 'string' ? candidate.finishReason : undefined,
		usage: extractUsage(data),
		segments: buildSimpleSegments(thinking, contentText),
		malformedToolCall: sawFunctionCall && toolCalls.length === 0
	};
}

function toolCallFromFunctionCall(
	functionCall: Record<string, unknown>,
	index: number,
	thoughtSignature: unknown
): ToolCall | null {
	if (!isNonEmptyString(functionCall.name)) {
		return null;
	}
	return {
		id: isNonEmptyString(functionCall.id) ? functionCall.id : `call_${index}`,
		name: functionCall.name,
		arguments: isRecord(functionCall.args) ? functionCall.args : {},
		...(isNonEmptyString(thoughtSignature) ? { providerMetadata: { thoughtSignature } } : {})
	};
}

async function parseStreamedResult(
	response: Response,
	signal: AbortSignal | undefined,
	onDelta: ((delta: string) => void) | undefined,
	onThinkingDelta: ((delta: string) => void) | undefined,
	onGenerationEvent: LlmGenerationEventSink | undefined
): Promise<LlmChatResult> {
	// 部分兼容端点忽略 stream 参数，直接返回完整 JSON。
	if (response.headers?.get('content-type')?.toLowerCase().includes('application/json') === true) {
		let data: unknown;
		try {
			data = await response.json();
		} catch (err) {
			if (isAbortError(err) || signal?.aborted === true) {
				throw new LlmError('请求已取消');
			}
			throw new LlmError(`模型服务返回了无法解析的响应：${errorMessage(err)}`);
		}
		const result = buildChatResult(data);
		emitGenerationResult(onGenerationEvent, result);
		return result;
	}

	let content = '';
	const thinkingParts: string[] = [];
	const segments: MessageSegment[] = [];
	let usage: TokenUsage | undefined;
	let finishReason: string | undefined;
	let sawMeaningfulEvent = false;
	let sawFunctionCall = false;
	const signedParts = new Map<
		string,
		{ index: number; text: string; thought: boolean; thoughtSignature?: string }
	>();
	const lastPartKinds = new Map<number, 'thought' | 'text' | 'tool'>();
	const toolMap = new Map<number, ToolCallAccumulator>();

	try {
		const sse = await readSse(response.body, signal, (payload) => {
			let data: unknown;
			try {
				data = JSON.parse(payload);
			} catch {
				throw new LlmError('模型服务返回了无法解析的流式响应');
			}
			throwIfErrorPayload(data);
			throwIfBlocked(data);
			if (!isRecord(data)) {
				return;
			}

			const nextUsage = extractUsage(data);
			if (nextUsage !== undefined) {
				usage = nextUsage;
				emitGenerationUsage(onGenerationEvent, nextUsage);
				sawMeaningfulEvent = true;
			}
			const candidate = firstCandidate(data);
			if (candidate === undefined) {
				return;
			}
			sawMeaningfulEvent = true;
			if (typeof candidate.finishReason === 'string') {
				finishReason = candidate.finishReason;
			}
			const candidateContent = isRecord(candidate.content) ? candidate.content : undefined;
			const parts = Array.isArray(candidateContent?.parts) ? candidateContent.parts : [];
			parts.forEach((part, index) => {
				if (!isRecord(part)) {
					return;
				}
				if (typeof part.text === 'string' && part.text !== '') {
					emitGenerationChunk(onGenerationEvent, part.text);
					if (part.thought === true) {
						thinkingParts.push(part.text);
						onThinkingDelta?.(part.text);
						appendSegment(segments, 'thinking', part.text);
					} else {
						content += part.text;
						onDelta?.(part.text);
						appendSegment(segments, 'text', part.text);
					}
				}
				const hasText = typeof part.text === 'string';
				const hasSignature = isNonEmptyString(part.thoughtSignature);
				const isFunctionCall = isRecord(part.functionCall);
				if (isFunctionCall) {
					lastPartKinds.set(index, 'tool');
				} else if (part.thought === true) {
					lastPartKinds.set(index, 'thought');
				} else if (hasText) {
					lastPartKinds.set(index, 'text');
				}
				const lastPartKind = lastPartKinds.get(index);
				const isToolSignature =
					lastPartKind === 'tool' && !hasText && part.thought !== true && hasSignature;
				if (
					!isFunctionCall &&
					!isToolSignature &&
					(part.thought === true || hasText || hasSignature)
				) {
					const thought = part.thought === true;
					let key = `${index}:${thought ? 'thought' : 'text'}`;
					if (!hasText && !thought && hasSignature) {
						if (lastPartKind === 'thought') {
							key = `${index}:thought`;
						} else if (lastPartKind === 'text') {
							key = `${index}:text`;
						} else if (signedParts.has(`${index}:thought`)) {
							key = `${index}:thought`;
						} else if (signedParts.has(`${index}:text`)) {
							key = `${index}:text`;
						}
					}
					const signedPart = signedParts.get(key) ?? { index, text: '', thought };
					if (hasText) {
						signedPart.text += part.text;
					}
					if (isNonEmptyString(part.thoughtSignature)) {
						signedPart.thoughtSignature = part.thoughtSignature;
					}
					signedParts.set(key, signedPart);
				}
				if (isRecord(part.functionCall)) {
					sawFunctionCall = true;
					accumulateFunctionCall(toolMap, index, part.functionCall, part.thoughtSignature);
					emitGenerationChunk(onGenerationEvent, JSON.stringify(part.functionCall));
				} else if (isToolSignature && isNonEmptyString(part.thoughtSignature)) {
					toolMap.get(index)!.thoughtSignature = part.thoughtSignature;
				}
			});
		});

		// 没有 SSE data 时，兼容把完整 JSON 当作流式响应返回的端点。
		if (!sse.sawEvent) {
			let data: unknown;
			try {
				data = JSON.parse(sse.rawText);
			} catch {
				throw new LlmError('模型服务返回了无法解析的响应');
			}
			const result = buildChatResult(data);
			emitGenerationResult(onGenerationEvent, result);
			return result;
		}
	} catch (err) {
		if (isAbortError(err) || signal?.aborted === true) {
			throw new LlmError('请求已取消');
		}
		if (err instanceof LlmError) {
			throw err;
		}
		throw new LlmError(`无法读取流式响应：${errorMessage(err)}`);
	}

	const toolCalls = [...toolMap.entries()]
		.sort(([left], [right]) => left - right)
		.map(([index, entry]) => finalizeToolCall(entry, index))
		.filter((call): call is ToolCall => call !== null);
	const reasoningDetails: GeminiSignatureDetail[] = [...signedParts.values()]
		.filter((part): part is typeof part & { thoughtSignature: string } =>
			isNonEmptyString(part.thoughtSignature)
		)
		.sort((left, right) => left.index - right.index || Number(right.thought) - Number(left.thought))
		.map((part) => ({
			text: part.text,
			thought: part.thought,
			thoughtSignature: part.thoughtSignature
		}));
	const thinking = thinkingParts.join('').trim() || undefined;

	if (!sawMeaningfulEvent) {
		throw new LlmError('模型响应缺少 candidates（无有效内容块）');
	}
	emitGenerationUsage(onGenerationEvent, usage);
	emitGenerationFinish(onGenerationEvent, finishReason);
	return {
		content: toolCalls.length > 0 && content === '' ? null : content,
		toolCalls,
		thinking,
		reasoningDetails: reasoningDetails.length > 0 ? reasoningDetails : undefined,
		finishReason,
		usage,
		segments: segments.length > 0 ? segments : undefined,
		malformedToolCall:
			sawFunctionCall &&
			(toolCalls.length === 0 || [...toolMap.values()].some((entry) => entry.name === ''))
	};
}

function accumulateFunctionCall(
	map: Map<number, ToolCallAccumulator>,
	index: number,
	functionCall: Record<string, unknown>,
	thoughtSignature: unknown
): void {
	const current = map.get(index) ?? { id: '', name: '', args: {}, argsRaw: '' };
	if (isNonEmptyString(functionCall.id)) {
		current.id = functionCall.id;
	}
	if (isNonEmptyString(functionCall.name)) {
		current.name = functionCall.name;
	}
	if (isRecord(functionCall.args)) {
		Object.assign(current.args, functionCall.args);
	} else if (typeof functionCall.args === 'string') {
		current.argsRaw += functionCall.args;
	}
	if (isNonEmptyString(thoughtSignature)) {
		current.thoughtSignature = thoughtSignature;
	}
	map.set(index, current);
}

function finalizeToolCall(entry: ToolCallAccumulator, index: number): ToolCall | null {
	if (entry.name === '') {
		return null;
	}
	if (entry.argsRaw !== '') {
		Object.assign(entry.args, parseJsonObject(entry.argsRaw));
	}
	return {
		id: entry.id === '' ? `call_${index}` : entry.id,
		name: entry.name,
		arguments: entry.args,
		...(entry.thoughtSignature !== undefined
			? { providerMetadata: { thoughtSignature: entry.thoughtSignature } }
			: {})
	};
}

function appendSegment(segments: MessageSegment[], kind: 'thinking' | 'text', delta: string): void {
	const previous = segments[segments.length - 1];
	if (previous?.kind === kind) {
		previous.content += delta;
	} else {
		segments.push({ kind, content: delta });
	}
}

function buildSimpleSegments(
	thinking: string | undefined,
	content: string
): MessageSegment[] | undefined {
	const segments: MessageSegment[] = [];
	if (thinking !== undefined) {
		segments.push({ kind: 'thinking', content: thinking });
	}
	if (content !== '') {
		segments.push({ kind: 'text', content });
	}
	return segments.length > 0 ? segments : undefined;
}

function firstCandidate(data: unknown): Record<string, unknown> | undefined {
	if (!isRecord(data) || !Array.isArray(data.candidates)) {
		return undefined;
	}
	const candidate = data.candidates[0];
	return isRecord(candidate) ? candidate : undefined;
}

function throwIfBlocked(data: unknown): void {
	if (!isRecord(data) || !isRecord(data.promptFeedback)) {
		return;
	}
	const reason = data.promptFeedback.blockReason;
	if (isNonEmptyString(reason)) {
		throw new LlmError(`模型请求被拦截：${reason}`);
	}
}

function throwIfErrorPayload(data: unknown): void {
	if (!isRecord(data) || !isRecord(data.error)) {
		return;
	}
	const error = data.error;
	const message = typeof error.message === 'string' ? error.message : summarizeResponse(error);
	const code = typeof error.code === 'number' ? error.code : undefined;
	const status = typeof error.status === 'string' && error.status !== '' ? ` ${error.status}` : '';
	throw new LlmError(`模型服务返回错误${status}：${message}`, code);
}

function extractUsage(data: unknown): TokenUsage | undefined {
	if (!isRecord(data) || !isRecord(data.usageMetadata)) {
		return undefined;
	}
	const usage = data.usageMetadata;
	const promptTokens = toNonNegativeInt(usage.promptTokenCount);
	const completionTokens = toNonNegativeInt(usage.candidatesTokenCount);
	const cachedTokens = toNonNegativeInt(usage.cachedContentTokenCount);
	if (promptTokens === null && completionTokens === null && cachedTokens === null) {
		return undefined;
	}
	return {
		promptTokens: promptTokens ?? 0,
		completionTokens: completionTokens ?? 0,
		cachedTokens: cachedTokens ?? 0
	};
}

function toNonNegativeInt(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? Math.floor(value)
		: null;
}

async function readSse(
	body: ReadableStream<Uint8Array> | null,
	signal: AbortSignal | undefined,
	onPayload: (payload: string) => void
): Promise<{ sawEvent: boolean; rawText: string }> {
	if (body === null) {
		throw new LlmError('模型服务返回了空的流式响应');
	}
	throwIfAborted(signal);
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	let rawText = '';
	let dataLines: string[] = [];
	let sawEvent = false;
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	let aborted = false;
	let rejectAbort: ((reason: Error) => void) | undefined;
	const abortPromise = new Promise<never>((_, reject) => {
		rejectAbort = reject;
	});
	const onAbort = (): void => {
		if (aborted) {
			return;
		}
		aborted = true;
		void reader.cancel().catch(() => undefined);
		rejectAbort?.(createAbortError());
	};
	signal?.addEventListener('abort', onAbort, { once: true });

	const clearIdleTimer = (): void => {
		if (idleTimer !== undefined) {
			clearTimeout(idleTimer);
			idleTimer = undefined;
		}
	};
	const dispatch = (): void => {
		if (dataLines.length === 0) {
			return;
		}
		const payload = dataLines.join('\n').trim();
		dataLines = [];
		if (payload !== '' && payload !== '[DONE]') {
			sawEvent = true;
			onPayload(payload);
		}
	};

	try {
		while (true) {
			throwIfAborted(signal);
			const idleGuard = new Promise<never>((_, reject) => {
				clearIdleTimer();
				idleTimer = setTimeout(() => {
					void reader.cancel().catch(() => undefined);
					reject(new Error(STREAM_IDLE_TIMEOUT_MESSAGE));
				}, STREAM_IDLE_TIMEOUT_MS);
			});
			const { done, value } = await Promise.race([reader.read(), abortPromise, idleGuard]);
			clearIdleTimer();
			if (done) {
				break;
			}
			if (value !== undefined) {
				const text = decoder.decode(value, { stream: true });
				rawText += text;
				buffer += text;
			}
			let newlineIndex: number;
			while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
				const line = buffer.slice(0, newlineIndex).replace(/\r$/, '');
				buffer = buffer.slice(newlineIndex + 1);
				if (line === '') {
					dispatch();
				} else if (line.startsWith('data:')) {
					dataLines.push(line.slice(5).replace(/^ /, ''));
				}
			}
		}
		rawText += decoder.decode();
		if (buffer !== '') {
			const line = buffer.replace(/\r$/, '');
			if (line.startsWith('data:')) {
				dataLines.push(line.slice(5).replace(/^ /, ''));
			}
		}
		dispatch();
	} finally {
		clearIdleTimer();
		signal?.removeEventListener('abort', onAbort);
		try {
			reader.releaseLock();
		} catch {
			// 取消时仍有未决读取时，保留原始取消错误。
		}
	}
	return { sawEvent, rawText };
}

function createAbortError(): Error {
	const error = new Error('Aborted');
	error.name = 'AbortError';
	return error;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted === true) {
		throw createAbortError();
	}
}

function throwIfChatAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted === true) {
		throw new LlmError('请求已取消');
	}
}

function isAbortError(err: unknown): boolean {
	return err instanceof Error && err.name === 'AbortError';
}

function parseJsonObject(raw: string): Record<string, unknown> {
	try {
		const parsed: unknown = JSON.parse(raw);
		return isRecord(parsed) ? parsed : {};
	} catch {
		return {};
	}
}

function isNonEmptyString(value: unknown): value is string {
	return typeof value === 'string' && value !== '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : '网络错误';
}

function summarizeResponse(data: unknown): string {
	try {
		return (typeof data === 'string' ? data : JSON.stringify(data)).slice(0, 200);
	} catch {
		return String(data);
	}
}
