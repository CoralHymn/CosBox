import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchError } from '../core/errors';
import {
	isWebSearchConfigured,
	WEB_SEARCH_PROVIDER_PRESETS,
	WEB_SEARCH_PROVIDERS
} from './providers';
import { WebSearchClient } from './search-client';
import type { WebSearchConfig, WebSearchProvider } from './types';

// 本文件验证搜索端点与鉴权；转发与直连兜底由 platform/http.test.ts 覆盖。
vi.mock('../platform/http', () => ({
	platformFetch: (url: string, init?: RequestInit) => fetch(url, init)
}));

const config: WebSearchConfig = {
	enabled: true,
	provider: 'tavily',
	apiKey: 'key',
	maxResults: 3
};

function jsonResponse(data: unknown, ok = true, status = 200): Response {
	const body = JSON.stringify(data) ?? '';
	return {
		ok,
		status,
		json: async () => data,
		text: async () => body
	} as unknown as Response;
}

function textResponse(body: string, ok = true, status = 200): Response {
	return {
		ok,
		status,
		json: async () => JSON.parse(body),
		text: async () => body
	} as unknown as Response;
}

function mcpResponse(result: unknown): Response {
	return jsonResponse({ jsonrpc: '2.0', id: 1, result });
}

describe('web search providers', () => {
	it('注册全部服务商及 keyless/transport 元数据', () => {
		expect(WEB_SEARCH_PROVIDER_PRESETS.map((preset) => preset.id)).toEqual([
			'tavily',
			'firecrawl',
			'exa',
			'parallel',
			'tinyfish',
			'serper',
			'brave'
		]);
		expect(WEB_SEARCH_PROVIDERS.serper).toMatchObject({
			requiresApiKey: true,
			keyless: false,
			transport: 'http'
		});
		expect(WEB_SEARCH_PROVIDERS.brave).toMatchObject({
			requiresApiKey: true,
			keyless: false,
			transport: 'http'
		});
		expect(WEB_SEARCH_PROVIDERS.exa).toMatchObject({
			requiresApiKey: false,
			keyless: true,
			transport: 'mcp'
		});
	});

	it('isWebSearchConfigured 只要求必需的服务商提供 Key', () => {
		const keylessProviders: WebSearchProvider[] = [
			'tavily',
			'firecrawl',
			'exa',
			'parallel',
			'tinyfish'
		];
		for (const provider of keylessProviders) {
			expect(isWebSearchConfigured({ ...config, provider, apiKey: ' ' })).toBe(true);
		}
		for (const provider of ['serper', 'brave'] as const) {
			expect(isWebSearchConfigured({ ...config, provider, apiKey: ' ' })).toBe(false);
			expect(isWebSearchConfigured({ ...config, provider, apiKey: 'key' })).toBe(true);
		}
		expect(isWebSearchConfigured({ ...config, enabled: false, apiKey: '' })).toBe(false);
	});
});

describe('WebSearchClient', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('空查询抛 SearchError', async () => {
		const client = new WebSearchClient();
		await expect(client.search('   ', config)).rejects.toThrow(SearchError);
	});

	it.each(['serper', 'brave'] as const)('%s 未配置 API Key 抛 SearchError', async (provider) => {
		const client = new WebSearchClient();
		await expect(client.search('x', { ...config, provider, apiKey: ' ' })).rejects.toThrow(
			SearchError
		);
	});

	it('结果数超出 1-10 抛 SearchError', async () => {
		const client = new WebSearchClient();
		await expect(client.search('x', { ...config, maxResults: 11 })).rejects.toThrow(SearchError);
		await expect(client.search('x', { ...config, maxResults: 0 })).rejects.toThrow(SearchError);
	});

	it('Tavily 使用 Bearer 并正常解析结果', async () => {
		const fetchSpy = vi.fn<typeof fetch>();
		fetchSpy.mockResolvedValue(
			jsonResponse({
				results: [
					{ title: '标题A', url: 'https://a', content: '摘要A' },
					{ title: 42, url: 'https://b', content: '摘要B' }
				]
			})
		);
		vi.stubGlobal('fetch', fetchSpy);
		const client = new WebSearchClient();
		const results = await client.search('查询', config);
		expect(results).toEqual([
			{ title: '标题A', url: 'https://a', snippet: '摘要A' },
			{ title: '', url: 'https://b', snippet: '摘要B' }
		]);
		const [url, init] = fetchSpy.mock.calls[0]!;
		expect(String(url)).toBe('https://api.tavily.com/search');
		expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer key');
		expect((init!.headers as Record<string, string>)['X-Tavily-Access-Mode']).toBeUndefined();
	});

	it('Tavily 无 Key 时发送 keyless access mode', async () => {
		const fetchSpy = vi.fn<typeof fetch>();
		fetchSpy.mockResolvedValue(jsonResponse({ results: [] }));
		vi.stubGlobal('fetch', fetchSpy);
		const client = new WebSearchClient();
		await client.search('查询', { ...config, apiKey: '' });
		const [, init] = fetchSpy.mock.calls[0]!;
		const headers = init!.headers as Record<string, string>;
		expect(headers['X-Tavily-Access-Mode']).toBe('keyless');
		expect(headers.Authorization).toBeUndefined();
	});

	it('Firecrawl 无 Key 调用 v2/search 并解析 data.web', async () => {
		const fetchSpy = vi.fn<typeof fetch>();
		fetchSpy.mockResolvedValue(
			jsonResponse({
				data: {
					web: [{ title: 'F', url: 'https://f', description: 'Firecrawl snippet' }]
				}
			})
		);
		vi.stubGlobal('fetch', fetchSpy);
		const client = new WebSearchClient();
		const results = await client.search('查询', { ...config, provider: 'firecrawl', apiKey: '' });
		expect(results).toEqual([{ title: 'F', url: 'https://f', snippet: 'Firecrawl snippet' }]);
		const [url, init] = fetchSpy.mock.calls[0]!;
		expect(String(url)).toBe('https://api.firecrawl.dev/v2/search');
		expect((init!.headers as Record<string, string>).Authorization).toBeUndefined();
		expect(JSON.parse(String(init!.body))).toMatchObject({
			query: '查询',
			limit: 3,
			sources: ['web']
		});
	});

	it('Exa 无 Key 调用 web_search_exa 并解析 MCP 文本结果', async () => {
		const fetchSpy = vi.fn<typeof fetch>();
		const text = [
			'Title: Exa One',
			'URL: https://e1',
			'Published: 2026-01-01',
			'Author: A',
			'Highlights:',
			'First highlight',
			'',
			'---',
			'',
			'Title: Exa Two',
			'URL: https://e2',
			'Text: Second text'
		].join('\n');
		fetchSpy.mockResolvedValue(
			mcpResponse({ content: [{ type: 'text', text }], structuredContent: undefined })
		);
		vi.stubGlobal('fetch', fetchSpy);
		const client = new WebSearchClient();
		const results = await client.search('查询', { ...config, provider: 'exa', apiKey: '' });
		expect(results).toEqual([
			{ title: 'Exa One', url: 'https://e1', snippet: 'First highlight' },
			{ title: 'Exa Two', url: 'https://e2', snippet: 'Second text' }
		]);
		const [url, init] = fetchSpy.mock.calls[0]!;
		expect(String(url)).toBe('https://mcp.exa.ai/mcp');
		expect((init!.headers as Record<string, string>)['x-api-key']).toBeUndefined();
		expect(JSON.parse(String(init!.body))).toMatchObject({
			method: 'tools/call',
			params: {
				name: 'web_search_exa',
				arguments: { query: '查询', numResults: 3 }
			}
		});
	});

	it('Parallel 无 Key 调用 web_search，并兼容 SSE 与多行 data', async () => {
		const fetchSpy = vi.fn<typeof fetch>();
		const sse = [
			'event: message',
			'data: {"jsonrpc":"2.0","method":"notifications/message","params":{}}',
			'',
			'data: {"jsonrpc":"2.0","id":1,',
			'data: "result":{"structuredContent":{"results":[{"title":"P","url":"https://p","excerpts":["one","two"]}]}}}'
		].join('\n');
		fetchSpy.mockResolvedValue(textResponse(sse));
		vi.stubGlobal('fetch', fetchSpy);
		const client = new WebSearchClient();
		const results = await client.search('查询', { ...config, provider: 'parallel', apiKey: '' });
		expect(results).toEqual([{ title: 'P', url: 'https://p', snippet: 'one\n\ntwo' }]);
		const [url, init] = fetchSpy.mock.calls[0]!;
		expect(String(url)).toBe('https://mcp.parallel.ai/mcp');
		expect((init!.headers as Record<string, string>).Authorization).toBeUndefined();
		expect((init!.headers as Record<string, string>).Accept).toBe(
			'application/json, text/event-stream'
		);
		expect(JSON.parse(String(init!.body))).toMatchObject({
			method: 'tools/call',
			params: {
				name: 'web_search',
				arguments: { objective: '查询', search_queries: ['查询'] }
			}
		});
	});

	it('TinyFish 无 Key 使用 keyless MCP 适配器并解析 JSON 文本', async () => {
		const fetchSpy = vi.fn<typeof fetch>();
		fetchSpy.mockResolvedValue(
			mcpResponse({
				content: [
					{
						type: 'text',
						text: JSON.stringify({
							results: [{ title: 'T', url: 'https://t', snippet: 'TinyFish snippet' }]
						})
					}
				]
			})
		);
		vi.stubGlobal('fetch', fetchSpy);
		const client = new WebSearchClient();
		const results = await client.search('查询', { ...config, provider: 'tinyfish', apiKey: '' });
		expect(results).toEqual([{ title: 'T', url: 'https://t', snippet: 'TinyFish snippet' }]);
		const [url, init] = fetchSpy.mock.calls[0]!;
		expect(String(url)).toBe('https://agent.tinyfish.ai/mcp');
		const headers = init!.headers as Record<string, string>;
		expect(headers['X-TinyFish-Access-Mode']).toBe('keyless');
		expect(headers['X-API-Key']).toBeUndefined();
		expect(JSON.parse(String(init!.body))).toMatchObject({
			method: 'tools/call',
			params: { name: 'search', arguments: { query: '查询' } }
		});
	});

	it('Serper 使用 X-API-KEY 并解析 organic', async () => {
		const fetchSpy = vi.fn<typeof fetch>();
		fetchSpy.mockResolvedValue(
			jsonResponse({ organic: [{ title: 'T', link: 'https://s', snippet: 'S' }] })
		);
		vi.stubGlobal('fetch', fetchSpy);
		const client = new WebSearchClient();
		const results = await client.search('查询', { ...config, provider: 'serper' });
		expect(results[0]).toEqual({ title: 'T', url: 'https://s', snippet: 'S' });
		const [url, init] = fetchSpy.mock.calls[0]!;
		expect(String(url)).toBe('https://google.serper.dev/search');
		expect((init!.headers as Record<string, string>)['X-API-KEY']).toBe('key');
	});

	it('Brave 使用 GET 查询参数并解析 web.results', async () => {
		const fetchSpy = vi.fn<typeof fetch>();
		fetchSpy.mockResolvedValue(
			jsonResponse({ web: { results: [{ title: 'T', url: 'https://b', description: 'D' }] } })
		);
		vi.stubGlobal('fetch', fetchSpy);
		const client = new WebSearchClient();
		const results = await client.search('查询', { ...config, provider: 'brave' });
		expect(results[0]).toEqual({ title: 'T', url: 'https://b', snippet: 'D' });
		const [url, init] = fetchSpy.mock.calls[0]!;
		expect(String(url)).toContain('api.search.brave.com');
		expect(String(url)).toContain('count=3');
		expect(init!.method).toBe('GET');
	});

	it('MCP JSON-RPC 错误转为 SearchError', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				jsonResponse({
					jsonrpc: '2.0',
					id: 1,
					error: { code: -32603, message: 'quota exhausted' }
				})
			)
		);
		const client = new WebSearchClient();
		await expect(
			client.search('x', { ...config, provider: 'parallel', apiKey: '' })
		).rejects.toThrow('quota exhausted');
	});

	it('MCP 工具 isError 转为 SearchError', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				mcpResponse({
					isError: true,
					content: [{ type: 'text', text: 'TinyFish quota exhausted' }]
				})
			)
		);
		const client = new WebSearchClient();
		await expect(
			client.search('x', { ...config, provider: 'tinyfish', apiKey: '' })
		).rejects.toThrow('TinyFish quota exhausted');
	});

	it('TinyFish 未知响应格式给出明确错误', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => mcpResponse({ content: [{ type: 'text', text: 'protocol changed' }] }))
		);
		const client = new WebSearchClient();
		await expect(
			client.search('x', { ...config, provider: 'tinyfish', apiKey: '' })
		).rejects.toThrow('TinyFish MCP 响应格式无法识别');
	});

	it('HTTP 错误抛 SearchError 并携带状态码', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => jsonResponse({}, false, 429))
		);
		const client = new WebSearchClient();
		const err = await client.search('x', config).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(SearchError);
		expect((err as SearchError).message).toContain('429');
	});

	it('响应缺少结果数组抛 SearchError', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => jsonResponse({}))
		);
		const client = new WebSearchClient();
		await expect(client.search('x', config)).rejects.toThrow(SearchError);
	});

	it('网络失败与取消分别转为友好文案', async () => {
		const client = new WebSearchClient();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Promise.reject(new TypeError('boom')))
		);
		await expect(client.search('x', config)).rejects.toThrow('无法连接搜索服务');
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Promise.reject(new DOMException('Aborted', 'AbortError')))
		);
		await expect(client.search('x', config)).rejects.toThrow('请求已取消');
	});
});
