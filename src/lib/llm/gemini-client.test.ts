import { afterEach, describe, expect, it, vi } from 'vitest';
import { LlmError } from '../core/errors';
import { platformFetch } from '../platform/http';
import { DEFAULT_WEB_SEARCH_CONFIG } from '../search/types';
import { buildRequestUrl, GeminiNativeClient } from './gemini-client';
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
	providerId: 'google',
	baseUrl: 'https://generativelanguage.googleapis.com/v1beta/',
	apiKey: 'secret',
	model: 'gemini-3-flash-preview',
	temperature: 0.7,
	maxTokens: 512,
	stream: false,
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
	return new Response(JSON.stringify(body), {
		status,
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
	return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

function requestBody(index = 0): Record<string, unknown> {
	return JSON.parse(fetchMock.mock.calls[index]![1]!.body as string) as Record<string, unknown>;
}

function contents(index = 0): Array<{ role: string; parts: Array<Record<string, unknown>> }> {
	return requestBody(index).contents as Array<{
		role: string;
		parts: Array<Record<string, unknown>>;
	}>;
}

describe('GeminiNativeClient', () => {
	afterEach(() => {
		vi.resetAllMocks();
	});

	it('使用原生 URL、x-goog-api-key 请求头和 generationConfig', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({ candidates: [{ content: { parts: [{ text: '你好' }] } }] })
		);
		const client = new GeminiNativeClient();
		const result = await client.chat([{ role: 'user', content: 'hi' }], config);

		expect(client.protocol).toBe('gemini-native');
		expect(result.content).toBe('你好');
		const [url, init] = fetchMock.mock.calls[0]!;
		expect(url).toBe(
			'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent'
		);
		expect(init?.method).toBe('POST');
		expect(init?.headers).toMatchObject({
			'Content-Type': 'application/json',
			'x-goog-api-key': 'secret'
		});
		expect(requestBody()).toEqual({
			contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
			generationConfig: { temperature: 0.7, maxOutputTokens: 512 }
		});
	});

	it('流式请求使用 streamGenerateContent?alt=sse', async () => {
		fetchMock.mockResolvedValue(
			sseResponse(['data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}\n\n'])
		);
		await new GeminiNativeClient().chat([{ role: 'user', content: 'hi' }], {
			...config,
			stream: true
		});
		expect(fetchMock.mock.calls[0]![0]).toBe(
			'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:streamGenerateContent?alt=sse'
		);
	});

	it('可通过查询参数传 Key，已有请求头中的 Key 优先且不会重复', async () => {
		fetchMock.mockImplementation(async () =>
			jsonResponse({ candidates: [{ content: { parts: [] } }] })
		);
		const client = new GeminiNativeClient({ apiKeyInQuery: true });
		await client.chat([{ role: 'user', content: 'hi' }], config);
		expect(fetchMock.mock.calls[0]![0]).toBe(
			'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=secret'
		);
		expect(fetchMock.mock.calls[0]![1]?.headers).not.toHaveProperty('x-goog-api-key');

		await client.chat([{ role: 'user', content: 'hi' }], {
			...config,
			headers: { 'x-goog-api-key': 'header-secret' }
		});
		expect(fetchMock.mock.calls[1]![0]).not.toContain('key=');
		expect(fetchMock.mock.calls[1]![1]?.headers).toMatchObject({
			'x-goog-api-key': 'header-secret'
		});
	});

	it('无 Key 时不添加鉴权头或查询参数', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient({ apiKeyInQuery: true }).chat([], { ...config, apiKey: '' });
		expect(fetchMock.mock.calls[0]![1]?.headers).not.toHaveProperty('x-goog-api-key');
		expect(fetchMock.mock.calls[0]![0]).not.toContain('?');
	});

	it('提取 systemInstruction，并把 user/assistant 映射为 user/model', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient().chat(
			[
				{ role: 'system', content: '第一条系统指令' },
				{ role: 'system', content: '第二条系统指令' },
				{ role: 'user', content: '问一句' },
				{ role: 'assistant', content: '答一句' },
				{ role: 'user', content: '继续' }
			],
			config
		);
		expect(requestBody().systemInstruction).toEqual({
			parts: [{ text: '第一条系统指令\n\n第二条系统指令' }]
		});
		expect(contents()).toEqual([
			{ role: 'user', parts: [{ text: '问一句' }] },
			{ role: 'model', parts: [{ text: '答一句' }] },
			{ role: 'user', parts: [{ text: '继续' }] }
		]);
	});

	it('消息 worldTime 仅注入正文，不污染协议字段', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient().chat(
			[{ role: 'user', content: '出发', worldTime: { day: 0, hour: 9, minute: 0 } }],
			config
		);
		expect(contents()[0]!.parts).toEqual([{ text: '【世界时间：周一 09:00】\n出发' }]);
	});

	it('工具声明使用 functionDeclarations，强制调用使用 ANY，JSON 模式设置 responseMimeType', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient().chatWithTools(
			[{ role: 'user', content: '去食堂' }],
			TOOL_SCHEMAS,
			config,
			undefined,
			undefined,
			{ forceToolCall: true, jsonMode: true }
		);
		expect(requestBody().tools).toEqual([
			{
				functionDeclarations: [
					{
						name: 'goto_location',
						description: '切换地点',
						parameters: TOOL_SCHEMAS[0]!.parameters
					}
				]
			}
		]);
		expect(requestBody().toolConfig).toEqual({ functionCallingConfig: { mode: 'ANY' } });
		expect(requestBody().generationConfig).toMatchObject({
			responseMimeType: 'application/json'
		});
	});

	it('未声明工具时不发送 tools 或强制调用配置', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient().chatWithTools([], [], config, undefined, undefined, {
			forceToolCall: true
		});
		expect(requestBody()).not.toHaveProperty('tools');
		expect(requestBody()).not.toHaveProperty('toolConfig');
	});

	it.each([undefined, 0, -1, Number.NaN])('输出预算 %s 回退为 32k', async (maxTokens) => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient().chat([], { ...config, maxTokens: maxTokens as number });
		expect(requestBody().generationConfig).toMatchObject({
			maxOutputTokens: DEFAULT_MODEL_MAX_TOKENS
		});
	});

	it('非流式解析正文、带签名与未签名 thought、工具调用、用量和 finishReason', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				candidates: [
					{
						content: {
							role: 'model',
							parts: [
								{ thought: true, text: '带签名思考', thoughtSignature: 'sig-thought' },
								{ thought: true, text: '未签名思考' },
								{ text: '回答' },
								{
									functionCall: {
										id: 'fc-1',
										name: 'goto_location',
										args: { name: '食堂' }
									},
									thoughtSignature: 'sig-call'
								}
							]
						},
						finishReason: 'STOP'
					}
				],
				usageMetadata: {
					promptTokenCount: 12,
					candidatesTokenCount: 7,
					cachedContentTokenCount: 3
				}
			})
		);
		const result = await new GeminiNativeClient().chat([], config);
		expect(result).toMatchObject({
			content: '回答',
			thinking: '带签名思考未签名思考',
			reasoningDetails: [{ text: '带签名思考', thought: true, thoughtSignature: 'sig-thought' }],
			toolCalls: [
				{
					id: 'fc-1',
					name: 'goto_location',
					arguments: { name: '食堂' },
					providerMetadata: { thoughtSignature: 'sig-call' }
				}
			],
			finishReason: 'STOP',
			usage: { promptTokens: 12, completionTokens: 7, cachedTokens: 3 },
			segments: [
				{ kind: 'thinking', content: '带签名思考未签名思考' },
				{ kind: 'text', content: '回答' }
			]
		});
	});

	it('非流式保存普通 text part 的 thoughtSignature，并记录 thought 为 false', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				candidates: [
					{
						content: {
							parts: [{ text: '署名回复', thoughtSignature: 'sig-text' }, { text: '补充' }]
						}
					}
				]
			})
		);
		const result = await new GeminiNativeClient().chat([], config);
		expect(result.content).toBe('署名回复补充');
		expect(result.reasoningDetails).toEqual([
			{ text: '署名回复', thought: false, thoughtSignature: 'sig-text' }
		]);
	});

	it('只有工具调用时 content 为 null，缺少 id 时生成稳定 id', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				candidates: [
					{
						content: {
							parts: [{ functionCall: { name: 'goto_location', args: { name: '食堂' } } }]
						}
					}
				]
			})
		);
		const result = await new GeminiNativeClient().chat([], config);
		expect(result.content).toBeNull();
		expect(result.toolCalls).toEqual([
			{ id: 'call_0', name: 'goto_location', arguments: { name: '食堂' } }
		]);
	});

	it('历史回放带签名的 thought 与普通 text part，并在 functionCall 上回放签名', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		const messages: ChatMessage[] = [
			{
				role: 'assistant',
				content: '我去看看',
				reasoning: '这段普通思考不能发送',
				reasoningDetails: [
					{ text: '签名思考', thought: true, thoughtSignature: 'sig-thought' },
					{ text: '无签名思考', thought: true },
					{ text: '我去看看', thought: false, thoughtSignature: 'sig-text' }
				],
				toolCalls: [
					{
						id: 'fc-1',
						name: 'goto_location',
						arguments: { name: '食堂' },
						providerMetadata: { thoughtSignature: 'sig-call' }
					},
					{ id: 'fc-2', name: 'advance_time', arguments: { minutes: 5 } }
				]
			},
			{
				role: 'tool',
				content: '已到达',
				toolCallId: 'fc-1',
				name: 'goto_location'
			}
		];
		await new GeminiNativeClient().chatWithTools(messages, TOOL_SCHEMAS, config);
		expect(contents()).toEqual([
			{
				role: 'model',
				parts: [
					{ text: '签名思考', thought: true, thoughtSignature: 'sig-thought' },
					{ text: '我去看看', thoughtSignature: 'sig-text' },
					{
						functionCall: { id: 'fc-1', name: 'goto_location', args: { name: '食堂' } },
						thoughtSignature: 'sig-call'
					},
					{ functionCall: { id: 'fc-2', name: 'advance_time', args: { minutes: 5 } } }
				]
			},
			{
				role: 'user',
				parts: [
					{
						functionResponse: {
							id: 'fc-1',
							name: 'goto_location',
							response: { result: '已到达' }
						}
					}
				]
			}
		]);
	});

	it('普通签名正文与未署名正文交错时按原顺序回放且不重复', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient().chat(
			[
				{
					role: 'assistant',
					content: '前缀署名后缀',
					reasoningDetails: [{ text: '署名', thought: false, thoughtSignature: 'sig-text' }]
				}
			],
			config
		);
		expect(contents()).toEqual([
			{
				role: 'model',
				parts: [{ text: '前缀' }, { text: '署名', thoughtSignature: 'sig-text' }, { text: '后缀' }]
			}
		]);
	});

	it('assistant 带 worldTime 时只回放原始签名正文，不重复也不附加时间标记', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient().chat(
			[
				{
					role: 'assistant',
					content: '署名回复',
					worldTime: { day: 0, hour: 9, minute: 0 },
					reasoningDetails: [{ text: '署名回复', thought: false, thoughtSignature: 'sig-text' }]
				}
			],
			config
		);
		expect(contents()).toEqual([
			{
				role: 'model',
				parts: [{ text: '署名回复', thoughtSignature: 'sig-text' }]
			}
		]);
	});

	it('未签名普通 thought 文本不会注入历史', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ candidates: [{ content: { parts: [] } }] }));
		await new GeminiNativeClient().chat(
			[
				{
					role: 'assistant',
					content: '可见回复',
					reasoning: '普通思考',
					reasoningDetails: [{ text: '普通思考', thought: true }]
				}
			],
			config
		);
		expect(contents()).toEqual([{ role: 'model', parts: [{ text: '可见回复' }] }]);
	});

	it('非流式空候选按空回复处理', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'STOP' }]
			})
		);
		const result = await new GeminiNativeClient().chat([], config);
		expect(result.content).toBe('');
		expect(result.finishReason).toBe('STOP');
	});

	it('非流式无效 functionCall 标记 malformedToolCall', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({ candidates: [{ content: { parts: [{ functionCall: { id: 'bad' } }] } }] })
		);
		const result = await new GeminiNativeClient().chat([], config);
		expect(result.toolCalls).toEqual([]);
		expect(result.malformedToolCall).toBe(true);
	});

	it('promptFeedback.blockReason 抛 LlmError', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ promptFeedback: { blockReason: 'SAFETY' } }));
		await expect(new GeminiNativeClient().chat([], config)).rejects.toThrow(
			'模型请求被拦截：SAFETY'
		);
	});

	it('HTTP 错误保留状态码与响应摘要', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ error: { message: 'quota exceeded' } }, 429));
		const err = await new GeminiNativeClient().chat([], config).catch((error: unknown) => error);
		expect(err).toBeInstanceOf(LlmError);
		expect((err as LlmError).status).toBe(429);
		expect((err as LlmError).message).toContain('quota exceeded');
	});

	it('HTTP 错误响应体读取失败仍返回状态码', async () => {
		fetchMock.mockResolvedValue({
			ok: false,
			status: 500,
			text: async () => Promise.reject(new Error('body lost'))
		} as Response);
		await expect(new GeminiNativeClient().chat([], config)).rejects.toThrow('模型服务返回 500');
	});

	it('空 baseUrl 在请求前抛错', async () => {
		await expect(new GeminiNativeClient().chat([], { ...config, baseUrl: '  ' })).rejects.toThrow(
			'未配置模型服务地址'
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('网络错误与请求取消转换为 LlmError', async () => {
		fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
		await expect(new GeminiNativeClient().chat([], config)).rejects.toThrow(
			'无法连接模型服务：fetch failed'
		);
		fetchMock.mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));
		await expect(new GeminiNativeClient().chat([], config)).rejects.toThrow('请求已取消');
	});

	it('请求前已取消时不调用 platformFetch', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(new GeminiNativeClient().chat([], config, controller.signal)).rejects.toThrow(
			'请求已取消'
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('非流式 JSON 无法解析或缺少 candidates 时抛错', async () => {
		fetchMock.mockResolvedValueOnce(new Response('not json', { status: 200 }));
		await expect(new GeminiNativeClient().chat([], config)).rejects.toThrow('无法解析');
		fetchMock.mockResolvedValueOnce(jsonResponse({}));
		await expect(new GeminiNativeClient().chat([], config)).rejects.toThrow('缺少 candidates');
	});

	it('SSE 跨任意块边界解析 thought、正文、functionCall、用量和 finishReason', async () => {
		const events = [
			{
				candidates: [{ content: { parts: [{ thought: true, text: '先想' }] } }]
			},
			{
				candidates: [{ content: { parts: [{ thought: true, thoughtSignature: 'sig-thought' }] } }]
			},
			{ candidates: [{ content: { parts: [{ text: '你' }] } }] },
			{ candidates: [{ content: { parts: [{ text: '好' }] } }] },
			{
				candidates: [
					{
						content: {
							parts: [
								{
									functionCall: {
										id: 'fc-1',
										name: 'goto_location',
										args: { name: '食堂' }
									},
									thoughtSignature: 'sig-call'
								}
							]
						}
					}
				]
			},
			{ candidates: [{ finishReason: 'STOP' }] },
			{
				usageMetadata: {
					promptTokenCount: 20,
					candidatesTokenCount: 8,
					cachedContentTokenCount: 4
				}
			}
		];
		const source = events.map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join('');
		const chunks: string[] = [];
		for (let index = 0; index < source.length; index += 17) {
			chunks.push(source.slice(index, index + 17));
		}
		fetchMock.mockResolvedValue(sseResponse(chunks));
		const onDelta = vi.fn();
		const onThinkingDelta = vi.fn();
		const result = await new GeminiNativeClient().chat(
			[{ role: 'user', content: 'hi' }],
			{ ...config, stream: true },
			undefined,
			onDelta,
			{ onThinkingDelta }
		);

		expect(onDelta.mock.calls).toEqual([['你'], ['好']]);
		expect(onThinkingDelta.mock.calls).toEqual([['先想']]);
		expect(result).toMatchObject({
			content: '你好',
			thinking: '先想',
			reasoningDetails: [{ text: '先想', thought: true, thoughtSignature: 'sig-thought' }],
			toolCalls: [
				{
					id: 'fc-1',
					name: 'goto_location',
					arguments: { name: '食堂' },
					providerMetadata: { thoughtSignature: 'sig-call' }
				}
			],
			finishReason: 'STOP',
			usage: { promptTokens: 20, completionTokens: 8, cachedTokens: 4 },
			segments: [
				{ kind: 'thinking', content: '先想' },
				{ kind: 'text', content: '你好' }
			]
		});
	});

	it('SSE 保存普通 text part 的 thoughtSignature，并记录 thought 为 false', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				'data: {"candidates":[{"content":{"parts":[{"text":"署名","thoughtSignature":"sig-text"},{"text":"回复"}]}}]}\n\n'
			])
		);
		const result = await new GeminiNativeClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('署名回复');
		expect(result.reasoningDetails).toEqual([
			{ text: '署名', thought: false, thoughtSignature: 'sig-text' }
		]);
	});

	it('SSE 普通文本的签名晚于文本到达时仍保存完整签名 part', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"思考"}]}}]}\n\n',
				'data: {"candidates":[{"content":{"parts":[{"text":"署名回复"}]}}]}\n\n',
				'data: {"candidates":[{"content":{"parts":[{"thoughtSignature":"sig-text"}]}}]}\n\n'
			])
		);
		const result = await new GeminiNativeClient().chat([], { ...config, stream: true });
		expect(result.thinking).toBe('思考');
		expect(result.content).toBe('署名回复');
		expect(result.reasoningDetails).toEqual([
			{ text: '署名回复', thought: false, thoughtSignature: 'sig-text' }
		]);
	});

	it('SSE 未签名 thought 只展示，不生成 reasoningDetails', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"普通思考"},{"text":"回答"}]}}]}\n\n'
			])
		);
		const result = await new GeminiNativeClient().chat([], { ...config, stream: true });
		expect(result.thinking).toBe('普通思考');
		expect(result.reasoningDetails).toBeUndefined();
		expect(result.content).toBe('回答');
	});

	it('SSE 仅工具调用时返回 null 正文', async () => {
		fetchMock.mockResolvedValue(
			sseResponse([
				'data: {"candidates":[{"content":{"parts":[{"functionCall":{"name":"goto_location","args":{"name":"食堂"}}}]},"finishReason":"STOP"}]}\n\n'
			])
		);
		const result = await new GeminiNativeClient().chat([], { ...config, stream: true });
		expect(result.content).toBeNull();
		expect(result.toolCalls[0]).toMatchObject({ name: 'goto_location' });
	});

	it('SSE 仅用量事件也构成有效响应', async () => {
		fetchMock.mockResolvedValue(
			sseResponse(['data: {"usageMetadata":{"promptTokenCount":2,"candidatesTokenCount":0}}\n\n'])
		);
		const result = await new GeminiNativeClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('');
		expect(result.usage).toEqual({ promptTokens: 2, completionTokens: 0, cachedTokens: 0 });
	});

	it('SSE 错误载荷、非法 JSON 和空流分别抛错', async () => {
		fetchMock.mockResolvedValueOnce(
			sseResponse(['data: {"error":{"code":403,"message":"denied"}}\n\n'])
		);
		await expect(new GeminiNativeClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'denied'
		);

		fetchMock.mockResolvedValueOnce(sseResponse(['data: {bad json}\n\n']));
		await expect(new GeminiNativeClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'无法解析的流式响应'
		);

		fetchMock.mockResolvedValueOnce(sseResponse([]));
		await expect(new GeminiNativeClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'无法解析的响应'
		);
	});

	it('SSE promptFeedback 拦截与无有效事件时抛错', async () => {
		fetchMock.mockResolvedValueOnce(
			sseResponse(['data: {"promptFeedback":{"blockReason":"BLOCKLIST"}}\n\n'])
		);
		await expect(new GeminiNativeClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'BLOCKLIST'
		);

		fetchMock.mockResolvedValueOnce(sseResponse(['data: {}\n\n']));
		await expect(new GeminiNativeClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'无有效内容块'
		);
	});

	it('流式读取失败转换为 LlmError', async () => {
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.error(new TypeError('stream lost'));
			}
		});
		fetchMock.mockResolvedValue(new Response(body, { status: 200 }));
		await expect(new GeminiNativeClient().chat([], { ...config, stream: true })).rejects.toThrow(
			'无法读取流式响应：stream lost'
		);
	});

	it('流式输出过程中取消会停止读取并返回请求已取消', async () => {
		const controller = new AbortController();
		const body = new ReadableStream<Uint8Array>({
			start(streamController) {
				streamController.enqueue(
					new TextEncoder().encode(
						'data: {"candidates":[{"content":{"parts":[{"text":"first"}]}}]}\n\n'
					)
				);
			}
		});
		fetchMock.mockResolvedValue(new Response(body, { status: 200 }));
		const promise = new GeminiNativeClient().chat(
			[],
			{ ...config, stream: true },
			controller.signal,
			() => controller.abort()
		);
		await expect(promise).rejects.toThrow('请求已取消');
	});

	it('端点忽略 stream 返回 JSON 时按非流式解析', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({ candidates: [{ content: { parts: [{ text: 'fallback' }] } }] })
		);
		const result = await new GeminiNativeClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('fallback');
	});

	it('流式端点未使用 SSE 而返回裸 JSON 时也可解析', async () => {
		fetchMock.mockResolvedValue(
			new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'raw' }] } }] }), {
				status: 200,
				headers: { 'Content-Type': 'text/plain' }
			})
		);
		const result = await new GeminiNativeClient().chat([], { ...config, stream: true });
		expect(result.content).toBe('raw');
	});

	it('summarize 返回摘要与用量', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				candidates: [{ content: { parts: [{ text: '摘要' }] } }],
				usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 }
			})
		);
		await expect(
			new GeminiNativeClient().summarize([{ role: 'user', content: '总结' }], config)
		).resolves.toEqual({
			summary: '摘要',
			usage: { promptTokens: 5, completionTokens: 2, cachedTokens: 0 }
		});
	});
});

describe('buildRequestUrl', () => {
	it('规范化 models/ 前缀并编码模型名与 Key', () => {
		expect(buildRequestUrl('https://example.test/v1/', 'models/gemini test', false, 'a+b')).toBe(
			'https://example.test/v1/models/gemini%20test:generateContent?key=a%2Bb'
		);
	});
});
