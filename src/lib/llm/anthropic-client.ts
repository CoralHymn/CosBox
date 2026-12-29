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
	LlmRequestOptions,
	LlmSummaryResult,
	LlmToolRequestOptions,
	StateToolSchema,
	ToolCall,
	TokenUsage
} from './types';

/** Anthropic Messages API 的协议标识。 */
export const ANTHROPIC_MESSAGES_PROTOCOL = 'anthropic-messages' as const;

const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_THINKING_BUDGET_TOKENS = 1024;
const STREAM_IDLE_TIMEOUT_MS = 120_000;
const STREAM_IDLE_TIMEOUT_MESSAGE = '模型服务 120 秒未返回数据，连接可能挂起';

type JsonObject = Record<string, unknown>;

type AnthropicThinkingOptions = {
	thinking?: boolean | { budgetTokens?: number; budget_tokens?: number };
	thinkingBudgetTokens?: number;
	thinkingBudget?: number;
};

type StreamBlock = {
	index: number;
	type: string;
	text: string;
	thinking: string;
	signature: string;
	data: string;
	id: string;
	name: string;
	input: unknown;
	inputJson: string;
	providerMetadata?: JsonObject;
};

/** Anthropic Messages 原生客户端。 */
export class AnthropicMessagesClient implements LlmClient {
	readonly protocol = ANTHROPIC_MESSAGES_PROTOCOL;

	async chat(
		messages: ChatMessage[],
		config: LlmConfig,
		signal?: AbortSignal,
		onDelta?: (delta: string) => void,
		options?: LlmRequestOptions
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
		options?: LlmToolRequestOptions
	): Promise<LlmChatResult> {
		const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
		if (baseUrl === '') {
			throw new LlmError('未配置模型服务地址');
		}
		throwIfAborted(signal);

		const body = buildRequestBody(messages, tools, config, options?.forceToolCall === true);
		let response: Response;
		try {
			response = await platformFetch(`${baseUrl}/messages`, {
				method: 'POST',
				headers: {
					...(config.headers ?? {}),
					'content-type': 'application/json',
					'anthropic-version': ANTHROPIC_VERSION,
					...(config.apiKey ? { 'x-api-key': config.apiKey } : {})
				},
				body: JSON.stringify(body),
				signal
			});
		} catch (err) {
			if (isAbortError(err) || signal?.aborted === true) {
				throw new LlmError('请求已取消');
			}
			throw new LlmError(`无法连接模型服务：${errorMessage(err, '网络错误')}`);
		}

		throwIfAborted(signal);
		if (!response.ok) {
			const detail = await response.text().catch(() => '');
			throw new LlmError(
				`模型服务返回 ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
				response.status
			);
		}

		if (config.stream === true) {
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
			throw new LlmError(`模型服务返回了无法解析的响应：${errorMessage(err, 'JSON 错误')}`);
		}
		throwIfAborted(signal);
		const result = buildChatResult(data);
		emitGenerationResult(options?.onGenerationEvent, result);
		return result;
	}
}

/** 组装 Anthropic Messages 请求体。 */
export function buildRequestBody(
	messages: ChatMessage[],
	tools: readonly StateToolSchema[],
	config: LlmConfig,
	forceToolCall = false
): JsonObject {
	const thinkingBudget = resolveThinkingBudget(config);
	const outputTokens = Math.max(1, effectiveModelMaxTokens(config.maxTokens));
	const body: JsonObject = {
		model: config.model,
		messages: serializeMessages(messages),
		max_tokens: thinkingBudget === undefined ? outputTokens : outputTokens + thinkingBudget
	};

	const system = messages
		.filter((message) => message.role === 'system')
		.map((message) =>
			message.worldTime === undefined
				? message.content
				: annotateWorldTime(message.content, message.worldTime)
		)
		.filter((content) => content.trim() !== '')
		.join('\n\n');
	if (system !== '') {
		body.system = system;
	}

	if (thinkingBudget !== undefined) {
		body.thinking = { type: 'enabled', budget_tokens: thinkingBudget };
	} else {
		body.temperature = config.temperature;
	}

	if (tools.length > 0) {
		body.tools = tools.map((tool) => ({
			name: tool.name,
			description: tool.description,
			input_schema: tool.parameters
		}));
		if (forceToolCall) {
			body.tool_choice = { type: 'any' };
		}
	}
	if (config.stream === true) {
		body.stream = true;
	}
	return body;
}

function resolveThinkingBudget(config: LlmConfig): number | undefined {
	const options = config as unknown as AnthropicThinkingOptions;
	const thinking = options.thinking;
	if (thinking === false) {
		return undefined;
	}
	const configuredBudget =
		thinking === true
			? (options.thinkingBudgetTokens ?? options.thinkingBudget)
			: isRecord(thinking)
				? (thinking.budgetTokens ?? thinking.budget_tokens)
				: undefined;
	return toPositiveInt(configuredBudget) ?? DEFAULT_THINKING_BUDGET_TOKENS;
}

function serializeMessages(messages: ChatMessage[]): JsonObject[] {
	const serialized: JsonObject[] = [];
	let pendingToolResults: JsonObject[] = [];

	const flushToolResults = () => {
		if (pendingToolResults.length > 0) {
			serialized.push({ role: 'user', content: pendingToolResults });
			pendingToolResults = [];
		}
	};

	for (const message of messages) {
		if (message.role === 'system') {
			flushToolResults();
			continue;
		}
		if (message.role === 'tool') {
			pendingToolResults.push({
				type: 'tool_result',
				tool_use_id: message.toolCallId ?? '',
				content: message.content
			});
			continue;
		}

		flushToolResults();
		const content: JsonObject[] = [];
		if (message.role === 'assistant') {
			content.push(...serializeThinkingDetails(message.reasoningDetails));
		}
		const text =
			message.worldTime === undefined
				? message.content
				: annotateWorldTime(message.content, message.worldTime);
		const hasToolCalls = message.role === 'assistant' && (message.toolCalls?.length ?? 0) > 0;
		if (text !== '' || (content.length === 0 && !hasToolCalls)) {
			content.push({ type: 'text', text });
		}
		if (message.role === 'assistant' && message.toolCalls !== undefined) {
			for (const call of message.toolCalls) {
				content.push({
					...(call.providerMetadata ?? {}),
					type: 'tool_use',
					id: call.id,
					name: call.name,
					input: call.arguments
				});
			}
		}
		serialized.push({ role: message.role, content });
	}
	flushToolResults();
	return serialized;
}

/** 只回放可被 Anthropic 验证的思考块，普通 reasoning 文本不会注入。 */
function serializeThinkingDetails(details: unknown[] | undefined): JsonObject[] {
	if (!Array.isArray(details)) {
		return [];
	}
	const blocks: JsonObject[] = [];
	for (const detail of details) {
		if (!isRecord(detail)) {
			continue;
		}
		if (
			detail.type === 'thinking' &&
			typeof detail.thinking === 'string' &&
			typeof detail.signature === 'string' &&
			detail.signature.trim() !== ''
		) {
			blocks.push({
				type: 'thinking',
				thinking: detail.thinking,
				signature: detail.signature
			});
		} else if (
			detail.type === 'redacted_thinking' &&
			typeof detail.data === 'string' &&
			detail.data.trim() !== ''
		) {
			blocks.push({ type: 'redacted_thinking', data: detail.data });
		}
	}
	return blocks;
}

function buildChatResult(data: unknown): LlmChatResult {
	if (!isRecord(data) || !Array.isArray(data.content)) {
		throw new LlmError('模型响应缺少 content 内容块');
	}
	const textParts: string[] = [];
	const thinkingParts: string[] = [];
	const reasoningDetails: JsonObject[] = [];
	const toolCalls: ToolCall[] = [];
	let malformedToolCall = false;

	data.content.forEach((value, index) => {
		if (!isRecord(value) || typeof value.type !== 'string') {
			return;
		}
		if (value.type === 'text' && typeof value.text === 'string') {
			textParts.push(value.text);
		} else if (value.type === 'thinking') {
			reasoningDetails.push(value);
			if (typeof value.thinking === 'string') {
				thinkingParts.push(value.thinking);
			}
		} else if (value.type === 'redacted_thinking') {
			reasoningDetails.push(value);
		} else if (value.type === 'tool_use') {
			const name = typeof value.name === 'string' ? value.name : '';
			if (name === '') {
				malformedToolCall = true;
				return;
			}
			const providerMetadata = extractProviderMetadata(value);
			toolCalls.push({
				id: typeof value.id === 'string' && value.id !== '' ? value.id : `call_${index}`,
				name,
				arguments: isRecord(value.input) ? value.input : {},
				...(providerMetadata ? { providerMetadata } : {})
			});
		}
	});

	const content = textParts.join('');
	const thinking = thinkingParts.join('').trim() || undefined;
	const usage = extractUsage(data.usage);
	return {
		content: content === '' && toolCalls.length > 0 ? null : content,
		toolCalls,
		thinking,
		reasoningDetails: reasoningDetails.length > 0 ? reasoningDetails : undefined,
		finishReason: normalizeFinishReason(data.stop_reason),
		usage,
		segments: buildSimpleSegments(thinking, content),
		malformedToolCall
	};
}

function extractProviderMetadata(block: JsonObject): JsonObject | undefined {
	const metadata: JsonObject = {};
	for (const [key, value] of Object.entries(block)) {
		if (!['type', 'id', 'name', 'input'].includes(key)) {
			metadata[key] = value;
		}
	}
	return Object.keys(metadata).length > 0 ? metadata : undefined;
}

function buildSimpleSegments(
	thinking: string | undefined,
	content: string
): MessageSegment[] | undefined {
	const segments: MessageSegment[] = [];
	if (thinking !== undefined && thinking !== '') {
		segments.push({ kind: 'thinking', content: thinking });
	}
	if (content !== '') {
		segments.push({ kind: 'text', content });
	}
	return segments.length > 0 ? segments : undefined;
}

function normalizeFinishReason(value: unknown): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	if (value === 'max_tokens') {
		return 'length';
	}
	if (value === 'end_turn' || value === 'stop_sequence') {
		return 'stop';
	}
	if (value === 'tool_use') {
		return 'tool_calls';
	}
	return value;
}

function extractUsage(value: unknown): TokenUsage | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const inputTokens = toNonNegativeInt(value.input_tokens);
	const outputTokens = toNonNegativeInt(value.output_tokens);
	const cacheReadTokens = toNonNegativeInt(value.cache_read_input_tokens) ?? 0;
	const cacheCreationTokens = toNonNegativeInt(value.cache_creation_input_tokens) ?? 0;
	if (inputTokens === null && outputTokens === null) {
		return undefined;
	}
	return {
		promptTokens: (inputTokens ?? 0) + cacheReadTokens + cacheCreationTokens,
		completionTokens: outputTokens ?? 0,
		cachedTokens: cacheReadTokens + cacheCreationTokens
	};
}

async function parseStreamedResult(
	response: Response,
	signal: AbortSignal | undefined,
	onDelta: ((delta: string) => void) | undefined,
	onThinkingDelta: ((delta: string) => void) | undefined,
	onGenerationEvent: LlmGenerationEventSink | undefined
): Promise<LlmChatResult> {
	const blocks = new Map<number, StreamBlock>();
	const finalizedReasoningBlocks = new Set<number>();
	const reasoningDetails: JsonObject[] = [];
	const segments: MessageSegment[] = [];
	let lastSegmentKind: 'thinking' | 'text' | null = null;
	let inputUsage: TokenUsage | undefined;
	let outputUsage: TokenUsage | undefined;
	let stopReason: unknown;
	let sawMeaningfulEvent = false;
	let rawText = '';

	const appendSegment = (kind: 'thinking' | 'text', delta: string) => {
		if (delta === '') {
			return;
		}
		if (lastSegmentKind === kind && segments.length > 0) {
			segments[segments.length - 1]!.content += delta;
		} else {
			segments.push({ kind, content: delta });
			lastSegmentKind = kind;
		}
	};

	try {
		const sse = await readSse(response.body, signal, (payload) => {
			let event: unknown;
			try {
				event = JSON.parse(payload);
			} catch {
				return;
			}
			if (!isRecord(event) || typeof event.type !== 'string') {
				return;
			}
			if (event.type === 'error') {
				const error = isRecord(event.error) ? event.error : undefined;
				throw new LlmError(
					`模型服务返回错误：${typeof error?.message === 'string' ? error.message : '未知流式错误'}`
				);
			}
			if (event.type === 'ping') {
				return;
			}

			if (event.type === 'message_start') {
				sawMeaningfulEvent = true;
				const message = isRecord(event.message) ? event.message : undefined;
				inputUsage = extractUsage(message?.usage);
				outputUsage = undefined;
				return;
			}
			if (event.type === 'content_block_start') {
				sawMeaningfulEvent = true;
				const index = toNonNegativeInt(event.index) ?? 0;
				const start = isRecord(event.content_block) ? event.content_block : {};
				const block: StreamBlock = {
					index,
					type: typeof start.type === 'string' ? start.type : '',
					text: typeof start.text === 'string' ? start.text : '',
					thinking: typeof start.thinking === 'string' ? start.thinking : '',
					signature: typeof start.signature === 'string' ? start.signature : '',
					data: typeof start.data === 'string' ? start.data : '',
					id: typeof start.id === 'string' ? start.id : '',
					name: typeof start.name === 'string' ? start.name : '',
					input: start.input,
					inputJson: '',
					providerMetadata: extractProviderMetadata(start)
				};
				blocks.set(index, block);
				if (block.type === 'text' && block.text !== '') {
					emitGenerationChunk(onGenerationEvent, block.text);
					onDelta?.(block.text);
					appendSegment('text', block.text);
				}
				if (block.type === 'thinking' && block.thinking !== '') {
					emitGenerationChunk(onGenerationEvent, block.thinking);
					onThinkingDelta?.(block.thinking);
					appendSegment('thinking', block.thinking);
				}
				return;
			}
			if (event.type === 'content_block_delta') {
				sawMeaningfulEvent = true;
				const index = toNonNegativeInt(event.index) ?? 0;
				const block = blocks.get(index);
				const delta = isRecord(event.delta) ? event.delta : undefined;
				if (block === undefined || delta === undefined) {
					return;
				}
				if (delta.type === 'text_delta' && typeof delta.text === 'string') {
					block.text += delta.text;
					emitGenerationChunk(onGenerationEvent, delta.text);
					onDelta?.(delta.text);
					appendSegment('text', delta.text);
				} else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
					block.thinking += delta.thinking;
					emitGenerationChunk(onGenerationEvent, delta.thinking);
					onThinkingDelta?.(delta.thinking);
					appendSegment('thinking', delta.thinking);
				} else if (delta.type === 'signature_delta' && typeof delta.signature === 'string') {
					block.signature += delta.signature;
				} else if (
					(delta.type === 'redacted_thinking_delta' || delta.type === 'redacted_thinking') &&
					typeof delta.data === 'string'
				) {
					block.type = 'redacted_thinking';
					block.data += delta.data;
				} else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
					block.inputJson += delta.partial_json;
					emitGenerationChunk(onGenerationEvent, delta.partial_json);
				}
				return;
			}
			if (event.type === 'content_block_stop') {
				sawMeaningfulEvent = true;
				const index = toNonNegativeInt(event.index) ?? 0;
				const block = blocks.get(index);
				if (block?.type === 'thinking') {
					finalizedReasoningBlocks.add(index);
					reasoningDetails.push({
						type: 'thinking',
						thinking: block.thinking,
						signature: block.signature
					});
				} else if (block?.type === 'redacted_thinking' && block.data !== '') {
					finalizedReasoningBlocks.add(index);
					reasoningDetails.push({ type: 'redacted_thinking', data: block.data });
				}
				return;
			}
			if (event.type === 'message_delta') {
				sawMeaningfulEvent = true;
				const delta = isRecord(event.delta) ? event.delta : undefined;
				if (typeof delta?.stop_reason === 'string') {
					stopReason = delta.stop_reason;
				}
				outputUsage = extractUsage(event.usage);
				return;
			}
			if (event.type === 'message_stop') {
				sawMeaningfulEvent = true;
			}
		});
		rawText = sse.rawText;
	} catch (err) {
		if (err instanceof LlmError) {
			throw err;
		}
		if (isAbortError(err) || signal?.aborted === true) {
			throw new LlmError('请求已取消');
		}
		throw new LlmError(`无法读取流式响应：${errorMessage(err, '网络错误')}`);
	}

	throwIfAborted(signal);
	if (!sawMeaningfulEvent) {
		let data: unknown;
		try {
			data = JSON.parse(rawText);
		} catch {
			throw new LlmError('模型服务返回了无法解析的响应');
		}
		const result = buildChatResult(data);
		emitGenerationResult(onGenerationEvent, result);
		return result;
	}

	const textParts: string[] = [];
	const thinkingParts: string[] = [];
	const toolCalls: ToolCall[] = [];
	let malformedToolCall = false;
	const orderedBlocks = [...blocks.values()].sort((a, b) => a.index - b.index);
	for (const block of orderedBlocks) {
		if (block.type === 'text') {
			textParts.push(block.text);
		} else if (block.type === 'thinking') {
			thinkingParts.push(block.thinking);
			if (!finalizedReasoningBlocks.has(block.index)) {
				reasoningDetails.push({
					type: 'thinking',
					thinking: block.thinking,
					signature: block.signature
				});
			}
		} else if (block.type === 'redacted_thinking' && block.data !== '') {
			if (!finalizedReasoningBlocks.has(block.index)) {
				reasoningDetails.push({ type: 'redacted_thinking', data: block.data });
			}
		} else if (block.type === 'tool_use') {
			if (block.name === '') {
				malformedToolCall = true;
				continue;
			}
			const input =
				block.inputJson !== ''
					? parseJsonObject(block.inputJson)
					: isRecord(block.input)
						? block.input
						: {};
			toolCalls.push({
				id: block.id === '' ? `call_${block.index}` : block.id,
				name: block.name,
				arguments: input,
				...(block.providerMetadata ? { providerMetadata: block.providerMetadata } : {})
			});
		}
	}

	const content = textParts.join('');
	const thinking = thinkingParts.join('').trim() || undefined;
	const usage = mergeUsage(inputUsage, outputUsage);
	emitGenerationUsage(onGenerationEvent, usage);
	emitGenerationFinish(onGenerationEvent, normalizeFinishReason(stopReason));
	return {
		content: content === '' && toolCalls.length > 0 ? null : content,
		toolCalls,
		thinking,
		reasoningDetails: reasoningDetails.length > 0 ? reasoningDetails : undefined,
		finishReason: normalizeFinishReason(stopReason),
		usage,
		segments: segments.length > 0 ? segments : undefined,
		malformedToolCall
	};
}

function mergeUsage(
	input: TokenUsage | undefined,
	output: TokenUsage | undefined
): TokenUsage | undefined {
	if (input === undefined && output === undefined) {
		return undefined;
	}
	return {
		promptTokens: input?.promptTokens ?? output?.promptTokens ?? 0,
		completionTokens: output?.completionTokens ?? input?.completionTokens ?? 0,
		cachedTokens: input?.cachedTokens ?? output?.cachedTokens ?? 0
	};
}

/** 逐行读取 SSE，兼容跨网络块的事件、CRLF、注释与末尾无换行事件。 */
async function readSse(
	body: ReadableStream<Uint8Array> | null,
	signal: AbortSignal | undefined,
	onPayload: (payload: string) => void
): Promise<{ sawEvent: boolean; rawText: string }> {
	if (body === null) {
		throw new LlmError('模型服务返回了无法解析的响应');
	}
	throwIfAborted(signal);
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	let rawText = '';
	let sawEvent = false;
	let eventData: string[] = [];
	let idleTimer: ReturnType<typeof setTimeout> | undefined;

	const clearIdleTimer = () => {
		if (idleTimer !== undefined) {
			clearTimeout(idleTimer);
			idleTimer = undefined;
		}
	};
	const dispatchEvent = () => {
		if (eventData.length === 0) {
			return;
		}
		const payload = eventData.join('\n').trim();
		eventData = [];
		if (payload !== '' && payload !== '[DONE]') {
			sawEvent = true;
			onPayload(payload);
		}
	};
	const processLine = (line: string) => {
		if (line === '') {
			dispatchEvent();
			return;
		}
		if (!line.startsWith('data:')) {
			return;
		}
		let value = line.slice(5);
		if (value.startsWith(' ')) {
			value = value.slice(1);
		}
		eventData.push(value);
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
			let onAbort: (() => void) | undefined;
			const abortGuard = new Promise<never>((_, reject) => {
				onAbort = () => {
					clearIdleTimer();
					void reader.cancel().catch(() => undefined);
					const err = new Error('Aborted');
					err.name = 'AbortError';
					reject(err);
				};
				signal?.addEventListener('abort', onAbort, { once: true });
			});
			let result: ReadableStreamReadResult<Uint8Array>;
			try {
				result = await Promise.race([reader.read(), idleGuard, abortGuard]);
			} finally {
				clearIdleTimer();
				if (onAbort !== undefined) {
					signal?.removeEventListener('abort', onAbort);
				}
			}
			throwIfAborted(signal);
			if (result.done) {
				break;
			}
			if (result.value !== undefined) {
				const text = decoder.decode(result.value, { stream: true });
				rawText += text;
				buffer += text;
			}
			let newlineIndex: number;
			while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
				const line = buffer.slice(0, newlineIndex).replace(/\r$/, '');
				buffer = buffer.slice(newlineIndex + 1);
				processLine(line);
			}
		}
		const tail = decoder.decode();
		rawText += tail;
		buffer += tail;
		if (buffer !== '') {
			processLine(buffer.replace(/\r$/, ''));
		}
		dispatchEvent();
	} finally {
		clearIdleTimer();
		try {
			reader.releaseLock();
		} catch {
			// abort 取消读取时，原生流可能仍持有 pending read。
		}
	}
	return { sawEvent, rawText };
}

function throwIfAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted === true) {
		throw new LlmError('请求已取消');
	}
}

function isAbortError(err: unknown): boolean {
	return err instanceof Error && err.name === 'AbortError';
}

function errorMessage(err: unknown, fallback: string): string {
	return err instanceof Error ? err.message : fallback;
}

function parseJsonObject(raw: string): JsonObject {
	if (raw.trim() === '') {
		return {};
	}
	try {
		const parsed: unknown = JSON.parse(raw);
		return isRecord(parsed) ? parsed : {};
	} catch {
		return {};
	}
}

function toPositiveInt(value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		return null;
	}
	const integer = Math.floor(value);
	return integer > 0 ? integer : null;
}

function toNonNegativeInt(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? Math.floor(value)
		: null;
}

function isRecord(value: unknown): value is JsonObject {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}
