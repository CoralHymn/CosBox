import { LlmError } from '../core/errors';
import type { MessageSegment } from '../core/types';
import {
	emitGenerationChunk,
	emitGenerationFinish,
	emitGenerationResult,
	emitGenerationUsage,
	type LlmGenerationEventSink
} from './generation-metrics';
import { annotateWorldTime } from './message-time';
import { platformFetch } from '../platform/http';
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

type ResponsesConfig = LlmConfig & { instructions?: string };
type ResponsesItem = Record<string, unknown>;

/** OpenAI Responses 原生协议客户端。 */
export class OpenAiResponsesClient implements LlmClient {
	readonly protocol = 'openai-responses' as const;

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
		const body = buildResponsesRequestBody(messages, tools, config, options);
		throwIfAborted(signal);
		let response: Response;
		try {
			response = await platformFetch(`${baseUrl}/responses`, {
				method: 'POST',
				headers: {
					...(config.headers ?? {}),
					'Content-Type': 'application/json',
					...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
				},
				body: JSON.stringify(body),
				signal
			});
		} catch (error) {
			throw normalizeRequestError(error);
		}

		if (!response.ok) {
			let detail = '';
			try {
				detail = await response.text();
			} catch (error) {
				if (isAbort(error) || signal?.aborted === true) {
					throw new LlmError('请求已取消');
				}
			}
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
		} catch (error) {
			if (isAbort(error) || signal?.aborted === true) {
				throw new LlmError('请求已取消');
			}
			throw new LlmError(
				`模型服务返回了无法解析的响应：${error instanceof Error ? error.message : 'JSON 错误'}`
			);
		}
		const result = buildChatResult(data);
		emitGenerationResult(options?.onGenerationEvent, result);
		return result;
	}
}

/** 组装 Responses 请求体；导出供协议调试视图使用。 */
export function buildResponsesRequestBody(
	messages: ChatMessage[],
	tools: readonly StateToolSchema[],
	config: LlmConfig,
	options?: {
		forceToolCall?: boolean;
		jsonMode?: boolean;
	}
): Record<string, unknown> {
	const systemInstructions = messages
		.filter((message) => message.role === 'system')
		.map((message) =>
			message.worldTime === undefined
				? message.content
				: annotateWorldTime(message.content, message.worldTime)
		)
		.filter((content) => content.trim() !== '');
	const configuredInstructions = (config as ResponsesConfig).instructions;
	const instructions = [
		...(typeof configuredInstructions === 'string' && configuredInstructions.trim() !== ''
			? [configuredInstructions]
			: []),
		...systemInstructions
	].join('\n\n');
	const body: Record<string, unknown> = {
		model: config.model,
		input: messages.filter((message) => message.role !== 'system').flatMap(serializeMessage),
		reasoning: { summary: 'auto' },
		include: ['reasoning.encrypted_content'],
		store: false,
		max_output_tokens: effectiveModelMaxTokens(config.maxTokens),
		temperature: config.temperature
	};
	if (instructions.trim() !== '') {
		body.instructions = instructions;
	}
	if (config.stream === true) {
		body.stream = true;
	}
	if (options?.jsonMode === true) {
		body.text = { format: { type: 'json_object' } };
	}
	if (tools.length > 0) {
		body.tools = tools.map((tool) => ({
			type: 'function',
			name: tool.name,
			description: tool.description,
			parameters: tool.parameters,
			strict: false
		}));
		if (options?.forceToolCall === true) {
			body.tool_choice = 'required';
		}
	}
	return body;
}

function serializeMessage(message: ChatMessage): ResponsesItem[] {
	if (message.role === 'tool') {
		return [
			{
				type: 'function_call_output',
				call_id: message.toolCallId ?? '',
				output: message.content
			}
		];
	}
	const items: ResponsesItem[] = [];
	if (message.role === 'assistant') {
		for (const detail of message.reasoningDetails ?? []) {
			if (!isRecord(detail) || detail.type !== 'reasoning') {
				continue;
			}
			if (typeof detail.encrypted_content !== 'string' || detail.encrypted_content === '') {
				continue;
			}
			const item: ResponsesItem = {
				type: 'reasoning',
				summary: [],
				encrypted_content: detail.encrypted_content
			};
			if (typeof detail.id === 'string' && detail.id !== '') {
				item.id = detail.id;
			}
			items.push(item);
		}
	}
	const content =
		message.worldTime === undefined
			? message.content
			: annotateWorldTime(message.content, message.worldTime);
	if (content !== '' || (items.length === 0 && (message.toolCalls?.length ?? 0) === 0)) {
		items.push({ role: message.role, content });
	}
	for (const call of message.toolCalls ?? []) {
		items.push({
			type: 'function_call',
			call_id: call.id,
			name: call.name,
			arguments: JSON.stringify(call.arguments)
		});
	}
	return items;
}

function buildChatResult(data: unknown): LlmChatResult {
	if (!isRecord(data) || !Array.isArray(data.output)) {
		throw new LlmError('模型响应缺少 output');
	}
	const parsed = parseOutputItems(data.output);
	const explicitText = typeof data.output_text === 'string' ? data.output_text : undefined;
	const content = explicitText ?? parsed.content;
	const hasOutput = parsed.sawOutputItem || explicitText !== undefined;
	if (!hasOutput && data.status === undefined) {
		throw new LlmError('模型响应缺少 output');
	}
	return {
		content: content === '' && parsed.toolCalls.length > 0 ? null : content,
		toolCalls: parsed.toolCalls,
		thinking: parsed.thinking,
		reasoningDetails: parsed.reasoningDetails,
		finishReason: extractFinishReason(data),
		usage: extractUsage(data.usage),
		segments: buildSegments(parsed.thinking, content)
	};
}

type ParsedOutput = {
	content: string;
	thinking: string | undefined;
	reasoningDetails: unknown[] | undefined;
	toolCalls: ToolCall[];
	sawOutputItem: boolean;
};

function parseOutputItems(output: unknown[]): ParsedOutput {
	let content = '';
	const thinkingParts: string[] = [];
	const reasoningDetails: ResponsesItem[] = [];
	const toolCalls: ToolCall[] = [];
	let sawOutputItem = false;
	for (const item of output) {
		if (!isRecord(item) || typeof item.type !== 'string') {
			continue;
		}
		sawOutputItem = true;
		if (item.type === 'message') {
			content += extractMessageText(item.content);
		} else if (item.type === 'reasoning') {
			thinkingParts.push(extractReasoningText(item));
			if (typeof item.encrypted_content === 'string' && item.encrypted_content !== '') {
				reasoningDetails.push(item);
			}
		} else if (item.type === 'function_call') {
			const call = parseFunctionCall(item, toolCalls.length);
			if (call !== null) {
				toolCalls.push(call);
			}
		}
	}
	return {
		content,
		thinking: thinkingParts.join('').trim() || undefined,
		reasoningDetails: reasoningDetails.length > 0 ? reasoningDetails : undefined,
		toolCalls,
		sawOutputItem
	};
}

function extractMessageText(content: unknown): string {
	if (typeof content === 'string') {
		return content;
	}
	if (!Array.isArray(content)) {
		return '';
	}
	return content
		.filter(
			(part): part is Record<string, unknown> =>
				isRecord(part) && (part.type === 'output_text' || part.type === 'text')
		)
		.map((part) => (typeof part.text === 'string' ? part.text : ''))
		.join('');
}

function extractReasoningText(item: ResponsesItem): string {
	if (!Array.isArray(item.summary)) {
		return '';
	}
	return item.summary
		.filter(
			(part): part is Record<string, unknown> =>
				isRecord(part) && (part.type === 'summary_text' || part.type === 'text')
		)
		.map((part) => (typeof part.text === 'string' ? part.text : ''))
		.join('');
}

function parseFunctionCall(item: ResponsesItem, index: number): ToolCall | null {
	if (typeof item.name !== 'string' || item.name === '') {
		return null;
	}
	const metadata = Object.fromEntries(
		Object.entries(item).filter(([key]) => !['type', 'call_id', 'name', 'arguments'].includes(key))
	);
	return {
		id: typeof item.call_id === 'string' && item.call_id !== '' ? item.call_id : `call_${index}`,
		name: item.name,
		arguments: parseJsonObject(item.arguments),
		...(Object.keys(metadata).length > 0 ? { providerMetadata: metadata } : {})
	};
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
	if (isRecord(raw)) {
		return raw;
	}
	if (typeof raw !== 'string' || raw.trim() === '') {
		return {};
	}
	try {
		const parsed: unknown = JSON.parse(raw);
		return isRecord(parsed) ? parsed : {};
	} catch {
		return {};
	}
}

function extractFinishReason(data: ResponsesItem): string | undefined {
	if (data.status === 'incomplete' && isRecord(data.incomplete_details)) {
		if (data.incomplete_details.reason === 'max_output_tokens') {
			return 'length';
		}
		if (typeof data.incomplete_details.reason === 'string') {
			return data.incomplete_details.reason;
		}
	}
	return typeof data.status === 'string' ? data.status : undefined;
}

function extractUsage(value: unknown): TokenUsage | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const promptTokens = toNonNegativeInt(value.input_tokens);
	const completionTokens = toNonNegativeInt(value.output_tokens);
	if (promptTokens === null && completionTokens === null) {
		return undefined;
	}
	const details = value.input_tokens_details;
	return {
		promptTokens: promptTokens ?? 0,
		completionTokens: completionTokens ?? 0,
		cachedTokens: toNonNegativeInt(isRecord(details) ? details.cached_tokens : undefined) ?? 0
	};
}

function toNonNegativeInt(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? Math.floor(value)
		: null;
}

function buildSegments(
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

async function parseStreamedResult(
	response: Response,
	signal: AbortSignal | undefined,
	onDelta: ((delta: string) => void) | undefined,
	onThinkingDelta: ((delta: string) => void) | undefined,
	onGenerationEvent: LlmGenerationEventSink | undefined
): Promise<LlmChatResult> {
	if (response.body == null && typeof response.json === 'function') {
		let data: unknown;
		try {
			data = await response.json();
		} catch (error) {
			if (isAbort(error) || signal?.aborted === true) {
				throw new LlmError('请求已取消');
			}
			throw new LlmError('模型服务返回了无法解析的响应');
		}
		const result = buildChatResult(data);
		emitGenerationResult(onGenerationEvent, result);
		return result;
	}
	let content = '';
	let thinking = '';
	let sawTextDelta = false;
	const segments: MessageSegment[] = [];
	let lastSegmentKind: 'thinking' | 'text' | undefined;
	let usage: TokenUsage | undefined;
	let finishReason: string | undefined;
	let sawEvent = false;
	let sawMeaningfulEvent = false;
	let completed = false;
	const toolMap = new Map<string, ToolCall>();
	const reasoningMap = new Map<string, ResponsesItem>();
	const reasoningKeysById = new Map<string, string>();
	const reasoningKeysByEncryptedContent = new Map<string, string>();
	const processedReasoningKeys = new Set<string>();
	const thinkingItemIds = new Set<string>();
	const appendDelta = (
		kind: 'thinking' | 'text',
		delta: string,
		callback?: (delta: string) => void
	) => {
		if (delta === '') {
			return;
		}
		if (kind === 'text') {
			sawTextDelta = true;
			content += delta;
		} else {
			thinking += delta;
		}
		emitGenerationChunk(onGenerationEvent, delta);
		callback?.(delta);
		if (lastSegmentKind === kind && segments.length > 0) {
			segments[segments.length - 1]!.content += delta;
		} else {
			segments.push({ kind, content: delta });
			lastSegmentKind = kind;
		}
	};
	const mergeItem = (value: unknown) => {
		if (!isRecord(value) || typeof value.type !== 'string') {
			return;
		}
		sawMeaningfulEvent = true;
		if (value.type === 'message') {
			if (!sawTextDelta && content === '') {
				content = extractMessageText(value.content);
				if (content !== '') {
					emitGenerationChunk(onGenerationEvent, content);
				}
			}
		} else if (value.type === 'reasoning') {
			const encrypted =
				typeof value.encrypted_content === 'string' && value.encrypted_content !== ''
					? value.encrypted_content
					: undefined;
			const id = typeof value.id === 'string' && value.id !== '' ? value.id : undefined;
			const key =
				(id !== undefined ? reasoningKeysById.get(id) : undefined) ??
				(encrypted !== undefined ? reasoningKeysByEncryptedContent.get(encrypted) : undefined) ??
				id ??
				encrypted ??
				JSON.stringify(extractReasoningText(value));
			if (!processedReasoningKeys.has(key)) {
				processedReasoningKeys.add(key);
				if (id === undefined || !thinkingItemIds.has(id)) {
					thinking += extractReasoningText(value);
				}
			}
			if (encrypted !== undefined) {
				reasoningMap.set(key, value);
				reasoningKeysByEncryptedContent.set(encrypted, key);
			}
			if (id !== undefined) {
				reasoningKeysById.set(id, key);
			}
		} else if (value.type === 'function_call') {
			const key =
				typeof value.call_id === 'string' && value.call_id !== ''
					? value.call_id
					: typeof value.id === 'string' && value.id !== ''
						? value.id
						: `index_${toolMap.size}`;
			const call = parseFunctionCall(value, toolMap.size);
			if (call !== null && !toolMap.has(key)) {
				toolMap.set(key, call);
				emitGenerationChunk(onGenerationEvent, JSON.stringify(call.arguments));
			}
		}
	};

	let rawText = '';
	try {
		const sse = await readSse(response.body, signal, (payload) => {
			sawEvent = true;
			let event: unknown;
			try {
				event = JSON.parse(payload);
			} catch {
				return;
			}
			if (!isRecord(event) || typeof event.type !== 'string') {
				return;
			}
			sawMeaningfulEvent = true;
			switch (event.type) {
				case 'response.output_text.delta':
					if (typeof event.delta === 'string') {
						appendDelta('text', event.delta, onDelta);
					}
					break;
				case 'response.reasoning_summary_text.delta':
				case 'response.reasoning_text.delta':
					if (typeof event.delta === 'string') {
						if (typeof event.item_id === 'string') {
							thinkingItemIds.add(event.item_id);
						}
						appendDelta('thinking', event.delta, onThinkingDelta);
					}
					break;
				case 'response.output_item.done':
					mergeItem(event.item);
					break;
				case 'response.completed':
				case 'response.incomplete': {
					completed = true;
					const value = event.response;
					if (!isRecord(value)) {
						throw new LlmError('模型服务返回了无效的完成事件');
					}
					if (Array.isArray(value.output)) {
						for (const item of value.output) {
							mergeItem(item);
						}
					}
					if (content === '' && typeof value.output_text === 'string') {
						content = value.output_text;
					}
					if (thinking === '' && Array.isArray(value.output)) {
						const parsed = parseOutputItems(value.output);
						thinking = parsed.thinking ?? '';
					}
					usage = extractUsage(value.usage) ?? usage;
					finishReason = extractFinishReason(value) ?? finishReason;
					break;
				}
				case 'response.failed':
				case 'error':
					throw extractStreamError(event);
				default:
					if (event.usage !== undefined) {
						usage = extractUsage(event.usage) ?? usage;
					}
					if (isRecord(event.response)) {
						usage = extractUsage(event.response.usage) ?? usage;
					}
					break;
			}
		});
		rawText = sse.rawText;
	} catch (error) {
		if (error instanceof LlmError) {
			throw error;
		}
		if (isAbort(error) || signal?.aborted === true) {
			throw new LlmError('请求已取消');
		}
		throw new LlmError(`无法读取流式响应：${error instanceof Error ? error.message : '网络错误'}`);
	}

	if (!sawEvent) {
		let data: unknown;
		try {
			data = JSON.parse(rawText);
		} catch {
			throw new LlmError(
				/^\s*(?::|event:)/.test(rawText)
					? '模型服务返回了空的流式响应'
					: '模型服务返回了无法解析的响应'
			);
		}
		const result = buildChatResult(data);
		emitGenerationResult(onGenerationEvent, result);
		return result;
	}
	if (!sawMeaningfulEvent && !completed) {
		throw new LlmError('模型服务返回了空的流式响应');
	}
	const toolCalls = [...toolMap.values()];
	emitGenerationUsage(onGenerationEvent, usage);
	emitGenerationFinish(onGenerationEvent, finishReason);
	return {
		content: content === '' && toolCalls.length > 0 ? null : content,
		toolCalls,
		thinking: thinking.trim() || undefined,
		reasoningDetails: reasoningMap.size > 0 ? [...reasoningMap.values()] : undefined,
		finishReason,
		usage,
		segments: segments.length > 0 ? segments : buildSegments(thinking.trim() || undefined, content)
	};
}

function extractStreamError(event: ResponsesItem): LlmError {
	const responseError = isRecord(event.response) ? event.response.error : undefined;
	const error = isRecord(responseError) ? responseError : event.error;
	const message =
		(isRecord(error) && typeof error.message === 'string' ? error.message : undefined) ??
		(typeof event.message === 'string' ? event.message : undefined);
	const code =
		(isRecord(error) && typeof error.code === 'string' ? error.code : undefined) ??
		(typeof event.code === 'string' ? event.code : undefined);
	return new LlmError(
		message ? `模型服务错误${code ? `（${code}）` : ''}：${message}` : '模型服务返回了流式错误'
	);
}

type SseReadResult = { sawEvent: boolean; rawText: string };

/** 逐行读取 SSE，支持跨网络块的 UTF-8 字符、多行 data 与 CRLF。 */
async function readSse(
	body: ReadableStream<Uint8Array> | null,
	signal: AbortSignal | undefined,
	onPayload: (payload: string) => void
): Promise<SseReadResult> {
	if (body === null) {
		throw new LlmError('模型服务返回了空的流式响应');
	}
	throwIfAborted(signal);
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	let rawText = '';
	let sawEvent = false;
	let dataLines: string[] = [];
	const dispatch = () => {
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
	const onAbort = () => {
		void reader.cancel().catch(() => undefined);
	};
	signal?.addEventListener('abort', onAbort, { once: true });
	try {
		while (true) {
			throwIfAborted(signal);
			const { done, value } = await reader.read();
			throwIfAborted(signal);
			if (done) {
				break;
			}
			const text = decoder.decode(value, { stream: true });
			rawText += text;
			buffer += text;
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
		const tail = decoder.decode();
		rawText += tail;
		buffer += tail;
		if (buffer !== '') {
			if (buffer.startsWith('data:')) {
				dataLines.push(buffer.slice(5).replace(/^ /, ''));
			}
		}
		dispatch();
	} finally {
		signal?.removeEventListener('abort', onAbort);
		reader.releaseLock();
	}
	return { sawEvent, rawText };
}

function normalizeRequestError(error: unknown): LlmError {
	if (isAbort(error)) {
		return new LlmError('请求已取消');
	}
	return new LlmError(`无法连接模型服务：${error instanceof Error ? error.message : '网络错误'}`);
}

function throwIfAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted === true) {
		throw new LlmError('请求已取消');
	}
}

function isAbort(error: unknown): boolean {
	return error instanceof Error && error.name === 'AbortError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}
