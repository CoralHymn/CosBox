import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LlmError } from '../core/errors';
import { platformFetch } from '../platform/http';
import { DEFAULT_WEB_SEARCH_CONFIG } from '../search/types';
import {
	ANTHROPIC_MESSAGES_PROTOCOL,
	AnthropicMessagesClient,
	buildRequestBody
} from './anthropic-client';
import {
	DEFAULT_MODEL_MAX_TOKENS,
	type ChatMessage,
	type LlmConfig,
	type StateToolSchema
} from './types';

vi.mock('../platform/http', () => ({ platformFetch: vi.fn() }));

const fetchMock = vi.mocked(platformFetch);

const config: LlmConfig = {
	provider: 'openai-compatible',
	providerId: 'anthropic',
	protocol: ANTHROPIC_MESSAGES_PROTOCOL,
	baseUrl: 'https://api.anthropic.com/v1/',
	apiKey: 'secret',
	model: 'claude-sonnet-4-6',
	temperature: 0.7,
	maxTokens: 512,
	webSearch: { ...DEFAULT_WEB_SEARCH_CONFIG }
};

const TOOL_SCHEMAS: readonly StateToolSchema[] = [
	{
		name: 'goto_location',
		description: '切换地点',
		parameters: {
			type: 'object',
			properties: { name: { type: 'string', description: '地名' } },
			required: ['name']
		}
	},
	{
		name: 'advance_time',
		description: '推进时间',
		parameters: {
			type: 'object',
			properties: { minutes: { type: 'number', description: '分钟' } },
			required: ['minutes']
		}
	}
];

function jsonResponse(data: unknown, status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => data,
		text: async () => JSON.stringify(data)
	} as unknown as Response;
}

function errorResponse(status: number, detail: string): Response {
	return {
		ok: false,
		status,
		json: async () => ({}),
		text: async () => detail
	} as unknown as Response;
}

function sseEvent(data: unknown): string {
	return `data: ${JSON.stringify(data)}\n\n`;
}

function sseResponse(chunks: readonly string[]): Response {
	const encoder = new TextEncoder();
	let index = 0;
	const body = {
		getReader: () => ({
			read: async () => {
				if (index >= chunks.length) {
					return { done: true, value: undefined };
				}
				return { done: false, value: encoder.encode(chunks[index++]!) };
			},
			cancel: async () => {},
			releaseLock: () => {}
		})
	};
	return {
		ok: true,
		status: 200,
		body: body as unknown as ReadableStream<Uint8Array>,
		json: async () => ({})
	} as unknown as Response;
}

function requestBody(call = 0): Record<string, unknown> {
	return JSON.parse(fetchMock.mock.calls[call]![1]!.body as string) as Record<string, unknown>;
}

function requestHeaders(call = 0): Record<string, string> {
	return fetchMock.mock.calls[call]![1]!.headers as Record<string, string>;
}

describe('AnthropicMessagesClient', () => {
	beforeEach(() => {
		fetchMock.mockReset();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('使用 Messages 端点、原生请求头与顶层 system，消息正文使用 content blocks', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [{ type: 'text', text: '好的' }] }));
		const client = new AnthropicMessagesClient();
		const result = await client.chat(
			[
				{ role: 'system', content: '你是 CosBox' },
				{
					role: 'user',
					content: '去食堂',
					worldTime: { day: 0, hour: 9, minute: 0 }
				},
				{ role: 'assistant', content: '已记住' },
				{ role: 'system', content: '保持简洁' }
			],
			config
		);

		expect(client.protocol).toBe('anthropic-messages');
		expect(result.content).toBe('好的');
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0]![0]).toBe('https://api.anthropic.com/v1/messages');
		expect(fetchMock.mock.calls[0]![1]!.method).toBe('POST');
		expect(requestHeaders()).toMatchObject({
			'content-type': 'application/json',
			'anthropic-version': '2023-06-01',
			'x-api-key': 'secret'
		});
		const body = requestBody();
		expect(body.model).toBe('claude-sonnet-4-6');
		expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 1024 });
		expect(body.max_tokens).toBe(1536);
		expect(body.max_tokens).toBeGreaterThan(1024);
		expect(body).not.toHaveProperty('temperature');
		expect(body.system).toBe('你是 CosBox\n\n保持简洁');
		expect(body.messages).toEqual([
			{
				role: 'user',
				content: [{ type: 'text', text: '【世界时间：周一 09:00】\n去食堂' }]
			},
			{ role: 'assistant', content: [{ type: 'text', text: '已记住' }] }
		]);
	});

	it('合并自定义请求头，但原生协议头与密钥头不被覆盖', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		await new AnthropicMessagesClient().chat([], {
			...config,
			headers: {
				'x-api-key': 'wrong',
				'anthropic-version': 'wrong',
				'content-type': 'text/plain',
				'x-custom': 'keep'
			}
		});
		expect(requestHeaders()).toEqual({
			'x-api-key': 'secret',
			'anthropic-version': '2023-06-01',
			'content-type': 'application/json',
			'x-custom': 'keep'
		});
	});

	it('未配置 apiKey 时不发送 x-api-key', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		await new AnthropicMessagesClient().chat([], { ...config, apiKey: '' });
		expect(requestHeaders()).not.toHaveProperty('x-api-key');
	});

	it('启用 thinking 时发送 budget_tokens，并把输出预算额外加到 max_tokens', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		const thinkingConfig = {
			...config,
			maxTokens: 700,
			thinking: { enabled: true, budgetTokens: 2048 }
		};
		await new AnthropicMessagesClient().chat([], thinkingConfig);
		const body = requestBody();
		expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 2048 });
		expect(body.max_tokens).toBe(2748);
		expect(body).not.toHaveProperty('temperature');
	});

	it('兼容原生 snake_case thinking 配置与布尔开关', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		await new AnthropicMessagesClient().chat([], {
			...config,
			thinking: { type: 'enabled', budget_tokens: 1536 }
		} as LlmConfig);
		expect(requestBody().thinking).toEqual({ type: 'enabled', budget_tokens: 1536 });
		expect(requestBody().max_tokens).toBe(2048);

		await new AnthropicMessagesClient().chat([], {
			...config,
			thinking: true,
			thinkingBudgetTokens: 1024
		} as LlmConfig);
		expect(requestBody(1).thinking).toEqual({ type: 'enabled', budget_tokens: 1024 });
		expect(requestBody(1).max_tokens).toBe(1536);
	});

	it('仅 config.thinking === false 时关闭 thinking，非法输出预算回退后仍大于默认预算', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		const client = new AnthropicMessagesClient();
		await client.chat([], { ...config, thinking: false } as LlmConfig);
		expect(requestBody()).not.toHaveProperty('thinking');
		expect(requestBody().max_tokens).toBe(512);
		expect(requestBody().temperature).toBe(0.7);

		await client.chat([], { ...config, maxTokens: 0 } as LlmConfig);
		expect(requestBody(1).thinking).toEqual({ type: 'enabled', budget_tokens: 1024 });
		expect(requestBody(1).max_tokens).toBe(DEFAULT_MODEL_MAX_TOKENS + 1024);
		expect(requestBody(1).max_tokens).toBeGreaterThan(1024);

		await client.chat([], {
			...config,
			maxTokens: 0.5,
			thinking: { budgetTokens: 0.5 }
		} as LlmConfig);
		expect(requestBody(2).thinking).toEqual({ type: 'enabled', budget_tokens: 1024 });
		expect(requestBody(2).max_tokens).toBe(1025);
	});

	it('历史 assistant 仅回放签名 thinking 与 redacted_thinking，普通 reasoning 不注入', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		const messages: ChatMessage[] = [
			{
				role: 'assistant',
				content: '先调用工具',
				reasoning: '这段普通思考不能发送',
				reasoningDetails: [
					{ type: 'thinking', thinking: '签名思考', signature: 'sig_123' },
					{ type: 'redacted_thinking', data: 'encrypted_123' },
					{ type: 'thinking', thinking: '无签名思考', signature: '' },
					{ type: 'thinking', thinking: '缺少签名字段' },
					{ type: 'redacted_thinking', data: '' },
					{ type: 'reasoning', text: '普通元数据' }
				],
				toolCalls: [{ id: 'tool_1', name: 'goto_location', arguments: { name: '食堂' } }]
			}
		];
		await new AnthropicMessagesClient().chatWithTools(messages, TOOL_SCHEMAS, config);
		const body = requestBody();
		expect(body.messages).toEqual([
			{
				role: 'assistant',
				content: [
					{ type: 'thinking', thinking: '签名思考', signature: 'sig_123' },
					{ type: 'redacted_thinking', data: 'encrypted_123' },
					{ type: 'text', text: '先调用工具' },
					{ type: 'tool_use', id: 'tool_1', name: 'goto_location', input: { name: '食堂' } }
				]
			}
		]);
		expect(JSON.stringify(body)).not.toContain('这段普通思考不能发送');
		expect(JSON.stringify(body)).not.toContain('无签名思考');
	});

	it('assistant 没有签名思考时只发送正文与 tool_use', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		await new AnthropicMessagesClient().chatWithTools(
			[
				{
					role: 'assistant',
					content: '',
					reasoning: '仅展示',
					reasoningDetails: [{ type: 'thinking', thinking: '仅展示', signature: '' }],
					toolCalls: [{ id: 'tool_1', name: 'advance_time', arguments: { minutes: 30 } }]
				}
			],
			TOOL_SCHEMAS,
			config
		);
		expect(requestBody().messages).toEqual([
			{
				role: 'assistant',
				content: [{ type: 'tool_use', id: 'tool_1', name: 'advance_time', input: { minutes: 30 } }]
			}
		]);
	});

	it('工具循环按顺序把连续 tool_result 合并到紧随其后的 user 消息', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		await new AnthropicMessagesClient().chatWithTools(
			[
				{ role: 'user', content: '去食堂然后推进时间' },
				{
					role: 'assistant',
					content: '',
					toolCalls: [
						{ id: 'tool_a', name: 'goto_location', arguments: { name: '食堂' } },
						{ id: 'tool_b', name: 'advance_time', arguments: { minutes: 30 } }
					]
				},
				{ role: 'tool', toolCallId: 'tool_a', name: 'goto_location', content: '已到食堂' },
				{ role: 'tool', toolCallId: 'tool_b', name: 'advance_time', content: '已推进 30 分钟' },
				{ role: 'assistant', content: '完成了' }
			],
			TOOL_SCHEMAS,
			config
		);
		const body = requestBody();
		expect(body.messages).toEqual([
			{ role: 'user', content: [{ type: 'text', text: '去食堂然后推进时间' }] },
			{
				role: 'assistant',
				content: [
					{ type: 'tool_use', id: 'tool_a', name: 'goto_location', input: { name: '食堂' } },
					{ type: 'tool_use', id: 'tool_b', name: 'advance_time', input: { minutes: 30 } }
				]
			},
			{
				role: 'user',
				content: [
					{ type: 'tool_result', tool_use_id: 'tool_a', content: '已到食堂' },
					{ type: 'tool_result', tool_use_id: 'tool_b', content: '已推进 30 分钟' }
				]
			},
			{ role: 'assistant', content: [{ type: 'text', text: '完成了' }] }
		]);
		expect(body.tools).toEqual([
			{ name: 'goto_location', description: '切换地点', input_schema: TOOL_SCHEMAS[0]!.parameters },
			{ name: 'advance_time', description: '推进时间', input_schema: TOOL_SCHEMAS[1]!.parameters }
		]);
	});

	it('forceToolCall 使用 Anthropic tool_choice=any', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		await new AnthropicMessagesClient().chatWithTools(
			[],
			TOOL_SCHEMAS,
			config,
			undefined,
			undefined,
			{ forceToolCall: true }
		);
		expect(requestBody().tool_choice).toEqual({ type: 'any' });
	});

	it('工具调用 providerMetadata 回放时保留附加字段但不覆盖原生字段', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ content: [] }));
		const body = buildRequestBody(
			[
				{
					role: 'assistant',
					content: '',
					toolCalls: [
						{
							id: 'tool_1',
							name: 'goto_location',
							arguments: { name: '食堂' },
							providerMetadata: {
								id: 'wrong',
								input: { name: '错误' },
								cache_control: { type: 'ephemeral' }
							}
						}
					]
				}
			],
			TOOL_SCHEMAS,
			config
		);
		expect(body.messages).toEqual([
			{
				role: 'assistant',
				content: [
					{
						type: 'tool_use',
						id: 'tool_1',
						name: 'goto_location',
						input: { name: '食堂' },
						cache_control: { type: 'ephemeral' }
					}
				]
			}
		]);
	});

	it('非流式解析 text、thinking、redacted_thinking、tool_use、usage 与 finish reason', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				content: [
					{ type: 'thinking', thinking: '先判断地点', signature: 'sig_1' },
					{ type: 'redacted_thinking', data: 'encrypted_1' },
					{ type: 'text', text: '我去' },
					{ type: 'text', text: '食堂。' },
					{
						type: 'tool_use',
						id: 'tool_1',
						name: 'goto_location',
						input: { name: '食堂' },
						cache_control: { type: 'ephemeral' }
					},
					{ type: 'tool_use', id: 'tool_2', name: 'advance_time', input: { minutes: 30 } }
				],
				stop_reason: 'tool_use',
				usage: {
					input_tokens: 100,
					output_tokens: 20,
					cache_read_input_tokens: 40,
					cache_creation_input_tokens: 10
				}
			})
		);
		const result = await new AnthropicMessagesClient().chatWithTools([], TOOL_SCHEMAS, config);
		expect(result).toMatchObject({
			content: '我去食堂。',
			thinking: '先判断地点',
			reasoningDetails: [
				{ type: 'thinking', thinking: '先判断地点', signature: 'sig_1' },
				{ type: 'redacted_thinking', data: 'encrypted_1' }
			],
			toolCalls: [
				{
					id: 'tool_1',
					name: 'goto_location',
					arguments: { name: '食堂' },
					providerMetadata: { cache_control: { type: 'ephemeral' } }
				},
				{ id: 'tool_2', name: 'advance_time', arguments: { minutes: 30 } }
			],
			finishReason: 'tool_calls',
			usage: { promptTokens: 150, completionTokens: 20, cachedTokens: 50 },
			segments: [
				{ kind: 'thinking', content: '先判断地点' },
				{ kind: 'text', content: '我去食堂。' }
			],
			malformedToolCall: false
		});
	});

	it('非流式只有工具调用时 content 为 null，空响应为 null 正文', async () => {
		fetchMock.mockResolvedValueOnce(
			jsonResponse({
				content: [
					{ type: 'tool_use', id: 'tool_1', name: 'goto_location', input: { name: '食堂' } }
				],
				stop_reason: 'tool_use'
			})
		);
		const client = new AnthropicMessagesClient();
		const toolResult = await client.chatWithTools([], TOOL_SCHEMAS, config);
		expect(toolResult.content).toBeNull();
		expect(toolResult.toolCalls).toHaveLength(1);

		fetchMock.mockResolvedValueOnce(jsonResponse({ content: [], stop_reason: 'end_turn' }));
		const emptyResult = await client.chat([], config);
		expect(emptyResult.content).toBe('');
		expect(emptyResult.toolCalls).toEqual([]);
		expect(emptyResult.finishReason).toBe('stop');
	});

	it('非流式残留非法工具调用会标记 malformedToolCall，并兼容缺失 id', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				content: [
					{ type: 'tool_use', name: 'goto_location', input: { name: '食堂' } },
					{ type: 'tool_use', id: 'bad', name: '', input: {} }
				]
			})
		);
		const result = await new AnthropicMessagesClient().chatWithTools([], TOOL_SCHEMAS, config);
		expect(result.toolCalls).toEqual([
			{ id: 'call_0', name: 'goto_location', arguments: { name: '食堂' } }
		]);
		expect(result.malformedToolCall).toBe(true);
	});

	it('非流式 max_tokens 停止原因映射为 length，usage 缺失时忽略', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				content: [{ type: 'thinking', thinking: '还没想完', signature: '' }],
				stop_reason: 'max_tokens'
			})
		);
		const result = await new AnthropicMessagesClient().chat([], config);
		expect(result.content).toBe('');
		expect(result.thinking).toBe('还没想完');
		expect(result.reasoningDetails).toEqual([
			{ type: 'thinking', thinking: '还没想完', signature: '' }
		]);
		expect(result.finishReason).toBe('length');
		expect(result.usage).toBeUndefined();
	});

	it('流式解析全部事件、跨块 JSON、多行 data、回调、工具参数与 usage', async () => {
		const start = {
			type: 'message_start',
			message: {
				usage: {
					input_tokens: 10,
					output_tokens: 1,
					cache_read_input_tokens: 4,
					cache_creation_input_tokens: 3
				}
			}
		};
		const multilineStart = `${JSON.stringify(start, null, 2)
			.split('\n')
			.map((line) => `data: ${line}`)
			.join('\n')}\n\n`;
		const events = [
			{ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
			{ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '先' } },
			{
				type: 'content_block_delta',
				index: 0,
				delta: { type: 'thinking_delta', thinking: '想想' }
			},
			{
				type: 'content_block_delta',
				index: 0,
				delta: { type: 'signature_delta', signature: 'sig_' }
			},
			{
				type: 'content_block_delta',
				index: 0,
				delta: { type: 'signature_delta', signature: 'stream' }
			},
			{ type: 'content_block_stop', index: 0 },
			{
				type: 'content_block_start',
				index: 1,
				content_block: { type: 'redacted_thinking', data: '' }
			},
			{
				type: 'content_block_delta',
				index: 1,
				delta: { type: 'redacted_thinking_delta', data: 'encrypted_stream' }
			},
			{ type: 'content_block_stop', index: 1 },
			{ type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
			{ type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: '你好' } },
			{ type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: '呀' } },
			{ type: 'content_block_stop', index: 2 },
			{
				type: 'content_block_start',
				index: 3,
				content_block: {
					type: 'tool_use',
					id: 'tool_stream',
					name: 'goto_location',
					input: {},
					cache_control: { type: 'ephemeral' }
				}
			},
			{
				type: 'content_block_delta',
				index: 3,
				delta: { type: 'input_json_delta', partial_json: '{"name":' }
			},
			{
				type: 'content_block_delta',
				index: 3,
				delta: { type: 'input_json_delta', partial_json: '"食堂"}' }
			},
			{ type: 'content_block_stop', index: 3 },
			{ type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 12 } },
			{ type: 'message_stop' }
		];
		const wire = events.map(sseEvent).join('');
		const splitAt = wire.indexOf('"thinking_delta"') + 5;
		fetchMock.mockResolvedValue(
			sseResponse([
				multilineStart.replace(/\n/g, '\r\n'),
				wire.slice(0, splitAt),
				wire.slice(splitAt)
			])
		);
		const textDeltas: string[] = [];
		const thinkingDeltas: string[] = [];
		const result = await new AnthropicMessagesClient().chatWithTools(
			[],
			TOOL_SCHEMAS,
			{ ...config, stream: true },
			undefined,
			(delta) => textDeltas.push(delta),
			{ onThinkingDelta: (delta) => thinkingDeltas.push(delta) }
		);

		expect(textDeltas).toEqual(['你好', '呀']);
		expect(thinkingDeltas).toEqual(['先', '想想']);
		expect(result).toMatchObject({
			content: '你好呀',
			thinking: '先想想',
			reasoningDetails: [
				{ type: 'thinking', thinking: '先想想', signature: 'sig_stream' },
				{ type: 'redacted_thinking', data: 'encrypted_stream' }
			],
			toolCalls: [
				{
					id: 'tool_stream',
					name: 'goto_location',
					arguments: { name: '食堂' },
					providerMetadata: { cache_control: { type: 'ephemeral' } }
				}
			],
			finishReason: 'length',
			usage: { promptTokens: 17, completionTokens: 12, cachedTokens: 7 },
			segments: [
				{ kind: 'thinking', content: '先想想' },
				{ kind: 'text', content: '你好呀' }
			],
			malformedToolCall: false
		});
		expect(requestBody().stream).toBe(true);
	});

	it('流式 content_block_start 已携带完整 input 时无需 input_json_delta', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				sseEvent({
					type: 'content_block_start',
					index: 0,
					content_block: {
						type: 'tool_use',
						id: 'tool_1',
						name: 'advance_time',
						input: { minutes: 30 }
					}
				}),
				sseEvent({ type: 'content_block_stop', index: 0 }),
				sseEvent({
					type: 'message_delta',
					delta: { stop_reason: 'tool_use' },
					usage: { output_tokens: 3 }
				}),
				sseEvent({ type: 'message_stop' })
			])
		);
		const result = await new AnthropicMessagesClient().chatWithTools([], TOOL_SCHEMAS, {
			...config,
			stream: true
		});
		expect(result.content).toBeNull();
		expect(result.toolCalls).toEqual([
			{ id: 'tool_1', name: 'advance_time', arguments: { minutes: 30 } }
		]);
		expect(result.finishReason).toBe('tool_calls');
	});

	it('流式保留重复 thinking 块，未收到 stop 时在结束时补全', async () => {
		const thinking = { type: 'thinking', thinking: '同样内容', signature: 'same' };
		fetchMock.mockResolvedValue(
			sseResponse([
				sseEvent({ type: 'content_block_start', index: 0, content_block: thinking }),
				sseEvent({ type: 'content_block_stop', index: 0 }),
				sseEvent({ type: 'content_block_start', index: 1, content_block: thinking }),
				sseEvent({ type: 'message_stop' })
			])
		);
		const result = await new AnthropicMessagesClient().chat([], { ...config, stream: true });
		expect(result.reasoningDetails).toEqual([thinking, thinking]);
	});

	it('流式模式端点返回完整 JSON 时降级解析', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				JSON.stringify({
					content: [
						{ type: 'thinking', thinking: '思考', signature: 'sig' },
						{ type: 'text', text: '完整回复' }
					],
					usage: { input_tokens: 5, output_tokens: 2 }
				})
			])
		);
		const result = await new AnthropicMessagesClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('完整回复');
		expect(result.thinking).toBe('思考');
		expect(result.usage).toEqual({ promptTokens: 5, completionTokens: 2, cachedTokens: 0 });
	});

	it('流式 error 事件与无有效事件分别抛出可读错误', async () => {
		fetchMock.mockResolvedValueOnce(
			sseResponse([
				sseEvent({ type: 'error', error: { type: 'overloaded_error', message: '服务过载' } })
			])
		);
		const client = new AnthropicMessagesClient();
		await expect(client.chat([], { ...config, stream: true })).rejects.toThrow('服务过载');

		fetchMock.mockResolvedValueOnce(sseResponse(['data: not-json\n\n']));
		await expect(client.chat([], { ...config, stream: true })).rejects.toThrow('无法解析的响应');
	});

	it('summarize 复用 Messages 对话并返回摘要与 usage', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				content: [{ type: 'text', text: '生成的摘要' }],
				usage: { input_tokens: 30, output_tokens: 8 }
			})
		);
		const result = await new AnthropicMessagesClient().summarize(
			[{ role: 'user', content: '总结' }],
			config
		);
		expect(result).toEqual({
			summary: '生成的摘要',
			usage: { promptTokens: 30, completionTokens: 8, cachedTokens: 0 }
		});
	});

	it('空 baseUrl 不发起请求，网络错误与 HTTP 错误统一为 LlmError', async () => {
		const client = new AnthropicMessagesClient();
		await expect(client.chat([], { ...config, baseUrl: '   ' })).rejects.toThrow(
			'未配置模型服务地址'
		);
		expect(fetchMock).not.toHaveBeenCalled();

		fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
		await expect(client.chat([], config)).rejects.toThrow('无法连接模型服务：fetch failed');

		fetchMock.mockResolvedValueOnce(errorResponse(429, 'rate limited'));
		const err = await client.chat([], config).catch((error: unknown) => error);
		expect(err).toBeInstanceOf(LlmError);
		expect((err as LlmError).status).toBe(429);
		expect((err as LlmError).message).toContain('rate limited');
	});

	it('非 2xx 响应体读取失败仍保留状态码', async () => {
		fetchMock.mockResolvedValue({
			ok: false,
			status: 500,
			text: async () => Promise.reject(new Error('body lost'))
		} as unknown as Response);
		await expect(new AnthropicMessagesClient().chat([], config)).rejects.toThrow(
			'模型服务返回 500'
		);
	});

	it('非流式 JSON 损坏或缺少 content 时抛出协议错误', async () => {
		fetchMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			json: async () => Promise.reject(new Error('bad json'))
		} as unknown as Response);
		const client = new AnthropicMessagesClient();
		await expect(client.chat([], config)).rejects.toThrow('无法解析的响应');

		fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'wrong shape' }));
		await expect(client.chat([], config)).rejects.toThrow('缺少 content');
	});

	it('请求前已取消时不调用 platformFetch', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(new AnthropicMessagesClient().chat([], config, controller.signal)).rejects.toThrow(
			'请求已取消'
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('platformFetch 的 AbortError 转为友好取消错误', async () => {
		fetchMock.mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));
		await expect(new AnthropicMessagesClient().chat([], config)).rejects.toThrow('请求已取消');
	});

	it('流式读取的 AbortError 转为友好取消错误', async () => {
		fetchMock.mockResolvedValue({
			ok: true,
			status: 200,
			body: {
				getReader: () => ({
					read: async () => Promise.reject(new DOMException('Aborted', 'AbortError')),
					cancel: async () => {},
					releaseLock: () => {}
				})
			} as unknown as ReadableStream<Uint8Array>
		} as unknown as Response);
		await expect(
			new AnthropicMessagesClient().chat([], { ...config, stream: true })
		).rejects.toThrow('请求已取消');
	});

	it('流式等待期间 abort 会主动取消 reader 并立即结束', async () => {
		let cancelled = false;
		let markReadStarted!: () => void;
		const readStarted = new Promise<void>((resolve) => {
			markReadStarted = resolve;
		});
		fetchMock.mockResolvedValue({
			ok: true,
			status: 200,
			body: {
				getReader: () => ({
					read: () => {
						markReadStarted();
						return new Promise(() => {});
					},
					cancel: async () => {
						cancelled = true;
					},
					releaseLock: () => {}
				})
			} as unknown as ReadableStream<Uint8Array>
		} as unknown as Response);
		const controller = new AbortController();
		const pending = new AnthropicMessagesClient().chat(
			[],
			{ ...config, stream: true },
			controller.signal
		);
		await readStarted;
		controller.abort();
		await expect(pending).rejects.toThrow('请求已取消');
		expect(cancelled).toBe(true);
	});

	it('流式读取的非取消错误保留原因，body 为空时抛解析错误', async () => {
		fetchMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			body: {
				getReader: () => ({
					read: async () => Promise.reject(new Error('boom')),
					cancel: async () => {},
					releaseLock: () => {}
				})
			} as unknown as ReadableStream<Uint8Array>
		} as unknown as Response);
		const client = new AnthropicMessagesClient();
		await expect(client.chat([], { ...config, stream: true })).rejects.toThrow(
			'无法读取流式响应：boom'
		);

		fetchMock.mockResolvedValueOnce({ ok: true, status: 200, body: null } as unknown as Response);
		await expect(client.chat([], { ...config, stream: true })).rejects.toThrow('无法解析的响应');
	});
});
