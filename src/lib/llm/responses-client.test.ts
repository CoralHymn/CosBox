import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LlmError } from '../core/errors';
import { platformFetch } from '../platform/http';
import { DEFAULT_WEB_SEARCH_CONFIG } from '../search/types';
import { buildResponsesRequestBody, OpenAiResponsesClient } from './responses-client';
import { DEFAULT_MODEL_MAX_TOKENS, type LlmConfig, type StateToolSchema } from './types';

vi.mock('../platform/http', () => ({ platformFetch: vi.fn() }));

const fetchMock = vi.mocked(platformFetch);
const config: LlmConfig & { instructions: string } = {
	provider: 'openai-compatible',
	providerId: 'custom',
	baseUrl: 'http://localhost:4000/v1/',
	apiKey: 'secret',
	model: 'test-model',
	temperature: 0.7,
	maxTokens: 512,
	instructions: '你是角色扮演助手',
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
	}
];

function jsonResponse(body: unknown, status = 200): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => body,
		text: async () => JSON.stringify(body)
	} as unknown as Response;
}

function completedResponse(output: unknown[] = [], extra: Record<string, unknown> = {}): Response {
	return jsonResponse({
		id: 'resp_1',
		object: 'response',
		status: 'completed',
		output,
		...extra
	});
}

function sseResponse(chunks: string[]): Response {
	const encoder = new TextEncoder();
	let index = 0;
	const body = {
		getReader: () => ({
			releaseLock: () => {},
			cancel: async () => {},
			read: async () => {
				if (index >= chunks.length) {
					return { done: true, value: undefined };
				}
				return { done: false, value: encoder.encode(chunks[index++]!) };
			}
		})
	};
	return {
		ok: true,
		status: 200,
		body: body as unknown as ReadableStream<Uint8Array>
	} as unknown as Response;
}

function event(type: string, extra: Record<string, unknown> = {}): string {
	return `data: ${JSON.stringify({ type, ...extra })}\n\n`;
}

function requestBody(index = 0): Record<string, unknown> {
	return JSON.parse(fetchMock.mock.calls[index]![1]!.body as string) as Record<string, unknown>;
}

beforeEach(() => {
	fetchMock.mockReset();
});

describe('OpenAiResponsesClient 请求', () => {
	it('使用 /responses、Bearer、顶层 instructions 与原生推理参数', async () => {
		fetchMock.mockResolvedValue(
			completedResponse([{ type: 'message', content: [{ type: 'output_text', text: '你好' }] }])
		);
		const result = await new OpenAiResponsesClient().chat(
			[{ role: 'user', content: 'hi' }],
			config
		);
		expect(result.content).toBe('你好');
		const [url, init] = fetchMock.mock.calls[0]!;
		expect(url).toBe('http://localhost:4000/v1/responses');
		expect(init?.method).toBe('POST');
		expect(init?.headers).toMatchObject({
			Authorization: 'Bearer secret',
			'Content-Type': 'application/json'
		});
		expect(init?.body).toBeTypeOf('string');
		expect(requestBody()).toEqual({
			model: 'test-model',
			input: [{ role: 'user', content: 'hi' }],
			instructions: '你是角色扮演助手',
			reasoning: { summary: 'auto' },
			include: ['reasoning.encrypted_content'],
			store: false,
			max_output_tokens: 512,
			temperature: 0.7
		});
	});

	it('省略空 instructions 与空 API key，保留自定义请求头', async () => {
		fetchMock.mockResolvedValue(completedResponse([]));
		const withoutInstructions: LlmConfig & { instructions?: string } = {
			...config,
			instructions: '  ',
			apiKey: '',
			headers: { 'X-Tenant': 'one' }
		};
		await new OpenAiResponsesClient().chat([], withoutInstructions);
		expect(fetchMock.mock.calls[0]![1]?.headers).toEqual({
			'X-Tenant': 'one',
			'Content-Type': 'application/json'
		});
		expect(requestBody()).not.toHaveProperty('instructions');
	});

	it('流式请求设置 stream，工具使用扁平 schema 与 required', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([event('response.completed', { response: { status: 'completed', output: [] } })])
		);
		await new OpenAiResponsesClient().chatWithTools(
			[],
			TOOL_SCHEMAS,
			{ ...config, stream: true },
			undefined,
			undefined,
			{
				forceToolCall: true,
				jsonMode: true
			}
		);
		const body = requestBody();
		expect(body.stream).toBe(true);
		expect(body.tool_choice).toBe('required');
		expect(body.text).toEqual({ format: { type: 'json_object' } });
		expect(body.tools).toEqual([
			{
				type: 'function',
				name: 'goto_location',
				description: '切换地点',
				parameters: TOOL_SCHEMAS[0]!.parameters,
				strict: false
			}
		]);
	});

	it('未强制工具时不发送 tool_choice', async () => {
		fetchMock.mockResolvedValue(completedResponse([]));
		await new OpenAiResponsesClient().chatWithTools([], TOOL_SCHEMAS, config);
		expect(requestBody()).not.toHaveProperty('tool_choice');
	});

	it.each([undefined, 0, -1, Number.NaN])('输出预算 %s 回退 32k', (maxTokens) => {
		const body = buildResponsesRequestBody([], [], { ...config, maxTokens: maxTokens as number });
		expect(body.max_output_tokens).toBe(DEFAULT_MODEL_MAX_TOKENS);
	});

	it('把 system 消息并入顶层 instructions，并从 input 排除', async () => {
		fetchMock.mockResolvedValue(completedResponse([]));
		await new OpenAiResponsesClient().chat(
			[
				{ role: 'system', content: '规则一' },
				{ role: 'user', content: '出发', worldTime: { day: 0, hour: 9, minute: 0 } },
				{ role: 'system', content: '规则二', worldTime: { day: 1, hour: 10, minute: 30 } }
			],
			config
		);
		expect(requestBody().instructions).toBe(
			'你是角色扮演助手\n\n规则一\n\n【世界时间：周二 10:30】\n规则二'
		);
		expect(requestBody().input).toEqual([
			{ role: 'user', content: '【世界时间：周一 09:00】\n出发' }
		]);
	});

	it('没有 config.instructions 时仅使用 system 消息，空 system 不占位', () => {
		const withoutConfiguredInstructions: LlmConfig & { instructions?: string } = {
			...config,
			instructions: undefined
		};
		const body = buildResponsesRequestBody(
			[
				{ role: 'system', content: '  ' },
				{ role: 'system', content: '第一段' },
				{ role: 'assistant', content: '历史回复' },
				{ role: 'system', content: '第二段' }
			],
			[],
			withoutConfiguredInstructions
		);
		expect(body.instructions).toBe('第一段\n\n第二段');
		expect(body.input).toEqual([{ role: 'assistant', content: '历史回复' }]);
	});
});

describe('OpenAiResponsesClient 历史回放', () => {
	it('assistant 按 reasoning、文本、function_call 顺序回放', async () => {
		fetchMock.mockResolvedValue(completedResponse([]));
		await new OpenAiResponsesClient().chat(
			[
				{
					role: 'assistant',
					content: '我去图书馆',
					reasoning: '普通思考文本不应注入',
					reasoningDetails: [
						{
							type: 'reasoning',
							id: 'rs_1',
							encrypted_content: 'cipher',
							summary: [{ text: '摘要' }]
						}
					],
					toolCalls: [{ id: 'call_1', name: 'goto_location', arguments: { name: '图书馆' } }]
				},
				{ role: 'tool', toolCallId: 'call_1', name: 'goto_location', content: '{"ok":true}' }
			],
			config
		);
		expect(requestBody().input).toEqual([
			{ type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'cipher' },
			{ role: 'assistant', content: '我去图书馆' },
			{
				type: 'function_call',
				call_id: 'call_1',
				name: 'goto_location',
				arguments: '{"name":"图书馆"}'
			},
			{ type: 'function_call_output', call_id: 'call_1', output: '{"ok":true}' }
		]);
	});

	it('仅工具调用的 assistant 不注入空消息', async () => {
		fetchMock.mockResolvedValue(completedResponse([]));
		await new OpenAiResponsesClient().chat(
			[{ role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'look', arguments: {} }] }],
			config
		);
		expect(requestBody().input).toEqual([
			{ type: 'function_call', call_id: 'c1', name: 'look', arguments: '{}' }
		]);
	});

	it('无 id 的加密 reasoning 仍可回放', async () => {
		fetchMock.mockResolvedValue(completedResponse([]));
		await new OpenAiResponsesClient().chat(
			[
				{
					role: 'assistant',
					content: '',
					reasoningDetails: [{ type: 'reasoning', encrypted_content: 'opaque' }]
				}
			],
			config
		);
		expect(requestBody().input).toEqual([
			{ type: 'reasoning', summary: [], encrypted_content: 'opaque' }
		]);
	});

	it('未加密、空加密、非 reasoning 与普通 reasoning 文本均不注入', async () => {
		fetchMock.mockResolvedValue(completedResponse([]));
		await new OpenAiResponsesClient().chat(
			[
				{
					role: 'assistant',
					content: '回答',
					reasoning: '内心想法',
					reasoningDetails: [
						{ type: 'reasoning', id: 'rs_plain', summary: [{ text: '只有摘要' }] },
						{ type: 'reasoning', id: 'rs_empty', encrypted_content: '' },
						{ type: 'text', encrypted_content: 'wrong-type' },
						null,
						{ type: 'reasoning', encrypted_content: 42 }
					]
				}
			],
			config
		);
		expect(requestBody().input).toEqual([{ role: 'assistant', content: '回答' }]);
	});

	it('非 assistant 消息的 reasoningDetails 不注入', async () => {
		fetchMock.mockResolvedValue(completedResponse([]));
		await new OpenAiResponsesClient().chat(
			[
				{
					role: 'user',
					content: 'hi',
					reasoningDetails: [{ type: 'reasoning', encrypted_content: 'x' }]
				}
			],
			config
		);
		expect(requestBody().input).toEqual([{ role: 'user', content: 'hi' }]);
	});
});

describe('OpenAiResponsesClient 非流式', () => {
	it('提取 output_text、reasoning、加密元数据、工具、usage 与 finishReason', async () => {
		const reasoning = {
			type: 'reasoning',
			id: 'rs_1',
			summary: [{ type: 'summary_text', text: '先判断地点' }],
			encrypted_content: 'encrypted'
		};
		fetchMock.mockResolvedValue(
			completedResponse(
				[
					reasoning,
					{
						type: 'function_call',
						call_id: 'call_1',
						id: 'fc_1',
						status: 'completed',
						name: 'goto_location',
						arguments: '{"name":"学校"}'
					}
				],
				{
					output_text: '',
					usage: {
						input_tokens: 100,
						output_tokens: 20,
						input_tokens_details: { cached_tokens: 30 }
					}
				}
			)
		);
		const result = await new OpenAiResponsesClient().chatWithTools([], TOOL_SCHEMAS, config);
		expect(result).toMatchObject({
			content: null,
			thinking: '先判断地点',
			reasoningDetails: [reasoning],
			finishReason: 'completed',
			usage: { promptTokens: 100, completionTokens: 20, cachedTokens: 30 },
			toolCalls: [
				{
					id: 'call_1',
					name: 'goto_location',
					arguments: { name: '学校' },
					providerMetadata: { id: 'fc_1', status: 'completed' }
				}
			]
		});
		expect(result.segments).toEqual([{ kind: 'thinking', content: '先判断地点' }]);
	});

	it('优先使用顶层 output_text，并支持字符串消息内容', async () => {
		fetchMock.mockResolvedValue(
			completedResponse([{ type: 'message', content: [{ type: 'output_text', text: '重复' }] }], {
				output_text: '最终文本'
			})
		);
		const result = await new OpenAiResponsesClient().chat([], config);
		expect(result.content).toBe('最终文本');
		expect(result.segments).toEqual([{ kind: 'text', content: '最终文本' }]);
	});

	it('兼容 output_text 字符串直接作为消息内容', async () => {
		fetchMock.mockResolvedValue(completedResponse([{ type: 'message', content: '文本' }]));
		expect((await new OpenAiResponsesClient().chat([], config)).content).toBe('文本');
	});

	it('仅含未加密 reasoning 时展示摘要但不保存回放元数据', async () => {
		fetchMock.mockResolvedValue(
			completedResponse([{ type: 'reasoning', summary: [{ type: 'summary_text', text: '思考' }] }])
		);
		const result = await new OpenAiResponsesClient().chat([], config);
		expect(result.content).toBe('');
		expect(result.thinking).toBe('思考');
		expect(result.reasoningDetails).toBeUndefined();
	});

	it('工具参数支持对象与非法 JSON，非法函数名被忽略', async () => {
		fetchMock.mockResolvedValue(
			completedResponse([
				{ type: 'function_call', call_id: 'a', name: 'one', arguments: { x: 1 } },
				{ type: 'function_call', call_id: 'b', name: 'two', arguments: '{bad' },
				{ type: 'function_call', call_id: 'c', name: '', arguments: '{}' }
			])
		);
		const result = await new OpenAiResponsesClient().chat([], config);
		expect(result.toolCalls).toEqual([
			{ id: 'a', name: 'one', arguments: { x: 1 } },
			{ id: 'b', name: 'two', arguments: {} }
		]);
	});

	it('incomplete/max_output_tokens 映射为 length，usage 缺失字段补零', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				status: 'incomplete',
				incomplete_details: { reason: 'max_output_tokens' },
				output: [],
				usage: { output_tokens: 8 }
			})
		);
		const result = await new OpenAiResponsesClient().chat([], config);
		expect(result.finishReason).toBe('length');
		expect(result.usage).toEqual({ promptTokens: 0, completionTokens: 8, cachedTokens: 0 });
	});

	it('空 usage 或非法 token 不返回 usage', async () => {
		fetchMock.mockResolvedValueOnce(completedResponse([], { usage: {} }));
		expect((await new OpenAiResponsesClient().chat([], config)).usage).toBeUndefined();
		fetchMock.mockResolvedValueOnce(
			completedResponse([], { usage: { input_tokens: -1, output_tokens: 'many' } })
		);
		expect((await new OpenAiResponsesClient().chat([], config)).usage).toBeUndefined();
	});

	it('缺少 output 的响应抛 LlmError', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ status: 'completed', output_text: '孤立文本' }));
		await expect(new OpenAiResponsesClient().chat([], config)).rejects.toThrow(
			'模型响应缺少 output'
		);
	});

	it('HTTP 错误保留状态码与响应摘要', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ error: { message: 'bad key' } }, 401));
		const promise = new OpenAiResponsesClient().chat([], config);
		await expect(promise).rejects.toMatchObject({ name: 'LlmError', status: 401 });
		await expect(promise).rejects.toThrow('bad key');
	});

	it('网络错误与空地址提供可读错误', async () => {
		fetchMock.mockRejectedValue(new Error('offline'));
		await expect(new OpenAiResponsesClient().chat([], config)).rejects.toThrow(
			'无法连接模型服务：offline'
		);
		await expect(
			new OpenAiResponsesClient().chat([], { ...config, baseUrl: '  ' })
		).rejects.toThrow('未配置模型服务地址');
	});

	it('取消请求转换为友好错误', async () => {
		fetchMock.mockRejectedValue(new DOMException('Aborted', 'AbortError'));
		await expect(new OpenAiResponsesClient().chat([], config)).rejects.toThrow('请求已取消');
	});

	it('JSON 解析失败与读取时取消提供可读错误', async () => {
		fetchMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			json: async () => {
				throw new SyntaxError('bad json');
			}
		} as unknown as Response);
		await expect(new OpenAiResponsesClient().chat([], config)).rejects.toThrow('无法解析的响应');
		fetchMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			json: async () => {
				throw new DOMException('Aborted', 'AbortError');
			}
		} as unknown as Response);
		await expect(new OpenAiResponsesClient().chat([], config)).rejects.toThrow('请求已取消');
	});
});

describe('OpenAiResponsesClient SSE', () => {
	it('累积正文、两类 reasoning delta、usage 并按顺序生成 segments', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				event('response.reasoning_summary_text.delta', { item_id: 'rs_1', delta: '先想' }),
				event('response.reasoning_text.delta', { item_id: 'rs_1', delta: '一下' }),
				event('response.output_text.delta', { delta: '你好' }),
				event('response.reasoning_summary_text.delta', { item_id: 'rs_1', delta: '再想' }),
				event('response.output_text.delta', { delta: '呀' }),
				event('response.completed', {
					response: {
						status: 'completed',
						output: [],
						usage: { input_tokens: 12, output_tokens: 4 }
					}
				})
			])
		);
		const onDelta = vi.fn();
		const onThinkingDelta = vi.fn();
		const result = await new OpenAiResponsesClient().chat(
			[],
			{ ...config, stream: true },
			undefined,
			onDelta,
			{
				onThinkingDelta
			}
		);
		expect(result.content).toBe('你好呀');
		expect(result.thinking).toBe('先想一下再想');
		expect(onDelta.mock.calls).toEqual([['你好'], ['呀']]);
		expect(onThinkingDelta.mock.calls).toEqual([['先想'], ['一下'], ['再想']]);
		expect(result.segments).toEqual([
			{ kind: 'thinking', content: '先想一下' },
			{ kind: 'text', content: '你好' },
			{ kind: 'thinking', content: '再想' },
			{ kind: 'text', content: '呀' }
		]);
		expect(result.usage).toEqual({ promptTokens: 12, completionTokens: 4, cachedTokens: 0 });
		expect(result.finishReason).toBe('completed');
	});

	it('output_item.done 保存加密 reasoning 与 function_call，且完成事件不重复', async () => {
		const reasoning = {
			type: 'reasoning',
			id: 'rs_1',
			summary: [{ type: 'summary_text', text: '摘要' }],
			encrypted_content: 'cipher'
		};
		const call = {
			type: 'function_call',
			call_id: 'call_1',
			name: 'goto_location',
			arguments: '{"name":"公园"}'
		};
		fetchMock.mockResolvedValue(
			sseResponse([
				event('response.reasoning_summary_text.delta', { item_id: 'rs_1', delta: '摘要' }),
				event('response.output_item.done', { item: reasoning }),
				event('response.output_item.done', { item: call }),
				event('response.completed', {
					response: { status: 'completed', output: [reasoning, call] }
				})
			])
		);
		const onThinkingDelta = vi.fn();
		const result = await new OpenAiResponsesClient().chatWithTools(
			[],
			TOOL_SCHEMAS,
			{ ...config, stream: true },
			undefined,
			undefined,
			{ onThinkingDelta }
		);
		expect(result.reasoningDetails).toEqual([reasoning]);
		expect(result.thinking).toBe('摘要');
		expect(result.segments).toEqual([{ kind: 'thinking', content: '摘要' }]);
		expect(onThinkingDelta.mock.calls).toEqual([['摘要']]);
		expect(result.toolCalls).toEqual([
			{ id: 'call_1', name: 'goto_location', arguments: { name: '公园' } }
		]);
		expect(result.content).toBeNull();
	});

	it('完成事件补充 reasoning id 时按加密内容去重', async () => {
		const doneItem = {
			type: 'reasoning',
			summary: [{ type: 'summary_text', text: '同一段思考' }],
			encrypted_content: 'same-cipher'
		};
		const completedItem = { ...doneItem, id: 'rs_final' };
		fetchMock.mockResolvedValue(
			sseResponse([
				event('response.output_item.done', { item: doneItem }),
				event('response.completed', {
					response: { status: 'completed', output: [completedItem] }
				})
			])
		);
		const result = await new OpenAiResponsesClient().chat([], { ...config, stream: true });
		expect(result.thinking).toBe('同一段思考');
		expect(result.reasoningDetails).toEqual([completedItem]);
	});

	it('output_item.done 的消息在无 delta 时兜底提取文本', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				event('response.output_item.done', {
					item: { type: 'message', content: [{ type: 'output_text', text: '完成项文本' }] }
				})
			])
		);
		const result = await new OpenAiResponsesClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('完成项文本');
	});

	it('完成事件兜底提取未通过 delta 输出的文本、reasoning 与 usage', async () => {
		const reasoning = { type: 'reasoning', id: 'rs_2', encrypted_content: 'opaque' };
		fetchMock.mockResolvedValue(
			sseResponse([
				event('response.completed', {
					response: {
						status: 'completed',
						output_text: '最终回答',
						output: [
							reasoning,
							{ type: 'message', content: [{ type: 'output_text', text: '最终回答' }] }
						],
						usage: { input_tokens: 5, output_tokens: 2, input_tokens_details: { cached_tokens: 1 } }
					}
				})
			])
		);
		const result = await new OpenAiResponsesClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('最终回答');
		expect(result.reasoningDetails).toEqual([reasoning]);
		expect(result.usage).toEqual({ promptTokens: 5, completionTokens: 2, cachedTokens: 1 });
	});

	it('incomplete 事件保留 length 与已输出内容', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				event('response.output_text.delta', { delta: '截断' }),
				event('response.incomplete', {
					response: {
						status: 'incomplete',
						incomplete_details: { reason: 'max_output_tokens' },
						output: []
					}
				})
			])
		);
		const result = await new OpenAiResponsesClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('截断');
		expect(result.finishReason).toBe('length');
	});

	it('忽略注释、空事件、未知事件和非法 JSON', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				': keepalive\r\n\r\n',
				'event: response.output_text.delta\r\n',
				'data: {"type":"response.output_text.delta",\r\n',
				'data: "delta":"分片"}\r\n\r\n',
				'data: not-json\n\n',
				event('response.unknown', { usage: { input_tokens: 1, output_tokens: 0 } }),
				'data: [DONE]\n\n'
			])
		);
		const result = await new OpenAiResponsesClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('分片');
		expect(result.usage).toEqual({ promptTokens: 1, completionTokens: 0, cachedTokens: 0 });
	});

	it('跨 UTF-8 字节分片仍正确解码', async () => {
		const encoded = new TextEncoder().encode(
			event('response.output_text.delta', { delta: '你好🌙' })
		);
		const split = encoded.indexOf(0xf0) + 2;
		const bytes = [encoded.slice(0, split), encoded.slice(split)];
		let index = 0;
		fetchMock.mockResolvedValue({
			ok: true,
			status: 200,
			body: {
				getReader: () => ({
					releaseLock: () => {},
					read: async () =>
						index < bytes.length ? { done: false, value: bytes[index++] } : { done: true }
				})
			}
		} as unknown as Response);
		const result = await new OpenAiResponsesClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('你好🌙');
	});

	it('端点忽略 stream 返回 JSON 时按非流式解析', async () => {
		fetchMock.mockResolvedValue(
			completedResponse([{ type: 'message', content: [{ type: 'output_text', text: '降级' }] }])
		);
		const result = await new OpenAiResponsesClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('降级');
	});

	it.each([
		[
			'response.failed',
			{ response: { error: { code: 'server_error', message: '推理失败' } } },
			'推理失败'
		],
		['error', { error: { code: 'rate_limit', message: '请求过多' } }, '请求过多']
	])('%s 事件抛出服务端错误', async (type, extra, message) => {
		fetchMock.mockResolvedValue(sseResponse([event(type, extra)]));
		await expect(new OpenAiResponsesClient().chat([], { ...config, stream: true })).rejects.toThrow(
			message
		);
	});

	it('error 事件支持顶层 message/code', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([event('error', { code: 'invalid_request', message: '参数无效' })])
		);
		await expect(new OpenAiResponsesClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'参数无效'
		);
	});

	it('无错误详情的 failed 事件仍有可读错误', async () => {
		fetchMock.mockResolvedValue(sseResponse([event('response.failed')]));
		await expect(new OpenAiResponsesClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'流式错误'
		);
	});

	it('空的 SSE 与缺少完成事件详情的响应抛错', async () => {
		fetchMock.mockResolvedValueOnce(sseResponse([': ping\n\n']));
		await expect(new OpenAiResponsesClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'空的流式响应'
		);
		fetchMock.mockResolvedValueOnce(sseResponse([event('response.completed')]));
		await expect(new OpenAiResponsesClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'无效的完成事件'
		);
	});

	it('缺少 body 与无法解析的 JSON 流抛错', async () => {
		fetchMock.mockResolvedValueOnce({ ok: true, status: 200, body: null } as unknown as Response);
		await expect(new OpenAiResponsesClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'空的流式响应'
		);
		fetchMock.mockResolvedValueOnce(sseResponse(['not json']));
		await expect(new OpenAiResponsesClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'无法解析的响应'
		);
	});

	it('流读取失败与读取中取消提供可读错误', async () => {
		const brokenBody = {
			getReader: () => ({
				releaseLock: () => {},
				read: async () => {
					throw new Error('socket closed');
				}
			})
		};
		fetchMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			body: brokenBody
		} as unknown as Response);
		await expect(new OpenAiResponsesClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'socket closed'
		);

		const controller = new AbortController();
		fetchMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			body: {
				getReader: () => ({
					releaseLock: () => {},
					cancel: async () => {},
					read: async () => {
						controller.abort();
						throw new DOMException('Aborted', 'AbortError');
					}
				})
			}
		} as unknown as Response);
		await expect(
			new OpenAiResponsesClient().chat([], { ...config, stream: true }, controller.signal)
		).rejects.toBeInstanceOf(LlmError);
	});

	it('预先取消时不发起请求', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(new OpenAiResponsesClient().chat([], config, controller.signal)).rejects.toThrow(
			'请求已取消'
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

describe('OpenAiResponsesClient summarize', () => {
	it('复用 chat 并返回摘要与 usage', async () => {
		fetchMock.mockResolvedValue(
			completedResponse([{ type: 'message', content: [{ type: 'output_text', text: '摘要' }] }], {
				usage: { input_tokens: 20, output_tokens: 3 }
			})
		);
		const result = await new OpenAiResponsesClient().summarize!(
			[{ role: 'user', content: '总结' }],
			config
		);
		expect(result).toEqual({
			summary: '摘要',
			usage: { promptTokens: 20, completionTokens: 3, cachedTokens: 0 }
		});
	});
});
