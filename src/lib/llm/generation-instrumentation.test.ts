import { beforeEach, describe, expect, it, vi } from 'vitest';
import { platformFetch } from '../platform/http';
import { DEFAULT_WEB_SEARCH_CONFIG } from '../search/types';
import { AnthropicMessagesClient } from './anthropic-client';
import { GeminiNativeClient } from './gemini-client';
import type { LlmGenerationEvent, LlmGenerationEventSink } from './generation-metrics';
import { OpenAiCompatibleClient } from './openai-client';
import { OpenAiResponsesClient } from './responses-client';
import type { LlmClient, LlmConfig } from './types';

vi.mock('../platform/http', () => ({ platformFetch: vi.fn() }));

const fetchMock = vi.mocked(platformFetch);

function baseConfig(overrides: Partial<LlmConfig> = {}): LlmConfig {
	return {
		provider: 'openai-compatible',
		providerId: 'custom',
		baseUrl: 'http://localhost:4000/v1',
		apiKey: 'secret',
		model: 'test-model',
		temperature: 0.7,
		maxTokens: 512,
		stream: false,
		webSearch: { ...DEFAULT_WEB_SEARCH_CONFIG },
		...overrides
	};
}

function jsonResponse(body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' }
	});
}

function sseResponse(chunks: string[]): Response {
	const encoder = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) {
				controller.enqueue(encoder.encode(chunk));
			}
			controller.close();
		}
	});
	return new Response(body, {
		status: 200,
		headers: { 'Content-Type': 'text/event-stream' }
	});
}

function collect() {
	const events: LlmGenerationEvent[] = [];
	const sink: LlmGenerationEventSink = (event) => events.push(event);
	return { events, sink };
}

function chunksOf(events: LlmGenerationEvent[]): string[] {
	return events.flatMap((event) => (event.type === 'chunk' ? [event.text] : []));
}

describe('四协议生成指标事件一致', () => {
	beforeEach(() => {
		fetchMock.mockReset();
	});

	it('openai-chat 流式逐块发出首 token / 文本 / 用量 / 结束', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
				'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\n',
				'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":2,"prompt_tokens_details":{"cached_tokens":1}}}\n\n',
				'data: [DONE]\n\n'
			])
		);
		const { events, sink } = collect();
		const result = await new OpenAiCompatibleClient().chat(
			[{ role: 'user', content: 'hi' }],
			baseConfig({ stream: true }),
			undefined,
			undefined,
			{ onGenerationEvent: sink }
		);
		expect(result.content).toBe('你好');
		expect(events[0]).toEqual({ type: 'first-token' });
		expect(chunksOf(events)).toEqual(['你', '好']);
		expect(events).toContainEqual({
			type: 'usage',
			usage: { promptTokens: 12, completionTokens: 2, cachedTokens: 1 }
		});
		expect(events).toContainEqual({ type: 'finish', finishReason: 'stop' });
	});

	it('openai-chat 非流式也发出首 token / 全文 / 用量 / 结束', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				choices: [{ message: { content: '你好' }, finish_reason: 'stop' }],
				usage: {
					prompt_tokens: 12,
					completion_tokens: 2,
					prompt_tokens_details: { cached_tokens: 1 }
				}
			})
		);
		const { events, sink } = collect();
		await new OpenAiCompatibleClient().chat(
			[{ role: 'user', content: 'hi' }],
			baseConfig({ stream: false }),
			undefined,
			undefined,
			{ onGenerationEvent: sink }
		);
		expect(events).toEqual([
			{ type: 'first-token' },
			{ type: 'chunk', text: '你好' },
			{ type: 'usage', usage: { promptTokens: 12, completionTokens: 2, cachedTokens: 1 } },
			{ type: 'finish', finishReason: 'stop' }
		]);
	});

	it('anthropic-messages 流式逐块发出首 token / 文本 / 用量 / 结束', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				'data: {"type":"message_start","message":{"usage":{"input_tokens":10,"cache_read_input_tokens":2,"output_tokens":0}}}\n\n',
				'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
				'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"你"}}\n\n',
				'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"好"}}\n\n',
				'data: {"type":"content_block_stop","index":0}\n\n',
				'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}\n\n',
				'data: {"type":"message_stop"}\n\n'
			])
		);
		const { events, sink } = collect();
		const result = await new AnthropicMessagesClient().chat(
			[{ role: 'user', content: 'hi' }],
			baseConfig({ protocol: 'anthropic-messages', stream: true }),
			undefined,
			undefined,
			{ onGenerationEvent: sink }
		);
		expect(result.content).toBe('你好');
		expect(events[0]).toEqual({ type: 'first-token' });
		expect(chunksOf(events)).toEqual(['你', '好']);
		expect(events).toContainEqual({
			type: 'usage',
			usage: { promptTokens: 12, completionTokens: 2, cachedTokens: 2 }
		});
		expect(events).toContainEqual({ type: 'finish', finishReason: 'stop' });
	});

	it('anthropic-messages 非流式也发出首 token / 全文 / 用量 / 结束', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				content: [{ type: 'text', text: '你好' }],
				stop_reason: 'end_turn',
				usage: { input_tokens: 10, cache_read_input_tokens: 2, output_tokens: 2 }
			})
		);
		const { events, sink } = collect();
		await new AnthropicMessagesClient().chat(
			[{ role: 'user', content: 'hi' }],
			baseConfig({ protocol: 'anthropic-messages', stream: false }),
			undefined,
			undefined,
			{ onGenerationEvent: sink }
		);
		expect(events).toEqual([
			{ type: 'first-token' },
			{ type: 'chunk', text: '你好' },
			{ type: 'usage', usage: { promptTokens: 12, completionTokens: 2, cachedTokens: 2 } },
			{ type: 'finish', finishReason: 'stop' }
		]);
	});

	it('openai-responses 流式逐块发出首 token / 文本 / 用量 / 结束', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				'data: {"type":"response.output_text.delta","delta":"你"}\n\n',
				'data: {"type":"response.output_text.delta","delta":"好"}\n\n',
				'data: {"type":"response.completed","response":{"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"你好"}]}],"usage":{"input_tokens":12,"output_tokens":2,"input_tokens_details":{"cached_tokens":1}}}}\n\n'
			])
		);
		const { events, sink } = collect();
		const result = await new OpenAiResponsesClient().chat(
			[{ role: 'user', content: 'hi' }],
			baseConfig({ protocol: 'openai-responses', stream: true }),
			undefined,
			undefined,
			{ onGenerationEvent: sink }
		);
		expect(result.content).toBe('你好');
		expect(events[0]).toEqual({ type: 'first-token' });
		expect(chunksOf(events)).toEqual(['你', '好']);
		expect(events).toContainEqual({
			type: 'usage',
			usage: { promptTokens: 12, completionTokens: 2, cachedTokens: 1 }
		});
		expect(events).toContainEqual({ type: 'finish', finishReason: 'completed' });
	});

	it('openai-responses 非流式也发出首 token / 全文 / 用量 / 结束', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				status: 'completed',
				output: [{ type: 'message', content: [{ type: 'output_text', text: '你好' }] }],
				usage: {
					input_tokens: 12,
					output_tokens: 2,
					input_tokens_details: { cached_tokens: 1 }
				}
			})
		);
		const { events, sink } = collect();
		await new OpenAiResponsesClient().chat(
			[{ role: 'user', content: 'hi' }],
			baseConfig({ protocol: 'openai-responses', stream: false }),
			undefined,
			undefined,
			{ onGenerationEvent: sink }
		);
		expect(events).toEqual([
			{ type: 'first-token' },
			{ type: 'chunk', text: '你好' },
			{ type: 'usage', usage: { promptTokens: 12, completionTokens: 2, cachedTokens: 1 } },
			{ type: 'finish', finishReason: 'completed' }
		]);
	});

	it('gemini-native 流式逐块发出首 token / 文本 / 用量 / 结束', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				'data: {"candidates":[{"content":{"parts":[{"text":"你"}]}}]}\n\n',
				'data: {"candidates":[{"content":{"parts":[{"text":"好"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":2,"cachedContentTokenCount":1}}\n\n'
			])
		);
		const { events, sink } = collect();
		const result = await new GeminiNativeClient().chat(
			[{ role: 'user', content: 'hi' }],
			baseConfig({
				protocol: 'gemini-native',
				baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
				stream: true
			}),
			undefined,
			undefined,
			{ onGenerationEvent: sink }
		);
		expect(result.content).toBe('你好');
		expect(events[0]).toEqual({ type: 'first-token' });
		expect(chunksOf(events)).toEqual(['你', '好']);
		expect(events).toContainEqual({
			type: 'usage',
			usage: { promptTokens: 12, completionTokens: 2, cachedTokens: 1 }
		});
		expect(events).toContainEqual({ type: 'finish', finishReason: 'STOP' });
	});

	it('gemini-native 非流式也发出首 token / 全文 / 用量 / 结束', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				candidates: [
					{ content: { parts: [{ text: '你好' }] }, finishReason: 'STOP' }
				],
				usageMetadata: {
					promptTokenCount: 12,
					candidatesTokenCount: 2,
					cachedContentTokenCount: 1
				}
			})
		);
		const { events, sink } = collect();
		const client: LlmClient = new GeminiNativeClient();
		await client.chat(
			[{ role: 'user', content: 'hi' }],
			baseConfig({
				protocol: 'gemini-native',
				baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
				stream: false
			}),
			undefined,
			undefined,
			{ onGenerationEvent: sink }
		);
		expect(events).toEqual([
			{ type: 'first-token' },
			{ type: 'chunk', text: '你好' },
			{ type: 'usage', usage: { promptTokens: 12, completionTokens: 2, cachedTokens: 1 } },
			{ type: 'finish', finishReason: 'STOP' }
		]);
	});
});
