import { SearchError } from '../core/errors';
import { platformFetch } from '../platform/http';
import { callMcpTool } from './mcp-client';
import { WEB_SEARCH_PROVIDERS } from './providers';
import type { SearchClient, SearchResult, WebSearchConfig } from './types';

/** 归一化搜索结果。 */
export interface RawSearchItem {
	[key: string]: unknown;
	title?: unknown;
	url?: unknown;
	link?: unknown;
	snippet?: unknown;
	content?: unknown;
	description?: unknown;
	text?: unknown;
	excerpts?: unknown;
	highlights?: unknown;
}

/**
 * 网页搜索客户端：支持 Tavily / Firecrawl / Exa / Parallel / TinyFish / Serper / Brave。
 * 统一返回归一化结果；任何失败都抛 SearchError。
 */
export class WebSearchClient implements SearchClient {
	/** 执行搜索。空 query、无效条数或缺少必需 Key 时抛 SearchError。 */
	async search(
		query: string,
		config: WebSearchConfig,
		signal?: AbortSignal
	): Promise<SearchResult[]> {
		const trimmed = query.trim();
		if (trimmed === '') {
			throw new SearchError('搜索关键词不能为空');
		}
		const provider = WEB_SEARCH_PROVIDERS[config.provider];
		if (!provider) {
			throw new SearchError('不支持的搜索服务商');
		}
		const key = config.apiKey.trim();
		if (provider.requiresApiKey && key === '') {
			throw new SearchError('未配置搜索 API Key');
		}
		if (!Number.isInteger(config.maxResults) || config.maxResults < 1 || config.maxResults > 10) {
			throw new SearchError('搜索条数需在 1-10 之间');
		}

		switch (config.provider) {
			case 'tavily':
				return this.searchTavily(trimmed, key, config.maxResults, signal);
			case 'firecrawl':
				return this.searchFirecrawl(trimmed, key, config.maxResults, signal);
			case 'exa':
				return this.searchExa(trimmed, key, config.maxResults, signal);
			case 'parallel':
				return this.searchParallel(trimmed, key, config.maxResults, signal);
			case 'tinyfish':
				return this.searchTinyFish(trimmed, key, config.maxResults, signal);
			case 'serper':
				return this.searchSerper(trimmed, key, config.maxResults, signal);
			case 'brave':
				return this.searchBrave(trimmed, key, config.maxResults, signal);
			default:
				throw new SearchError('不支持的搜索服务商');
		}
	}

	private async searchTavily(
		query: string,
		apiKey: string,
		maxResults: number,
		signal?: AbortSignal
	): Promise<SearchResult[]> {
		const headers: Record<string, string> = apiKey
			? { Authorization: `Bearer ${apiKey}` }
			: { 'X-Tavily-Access-Mode': 'keyless' };
		const data = await this.post(
			'https://api.tavily.com/search',
			{ query, max_results: maxResults, search_depth: 'basic' },
			headers,
			signal
		);
		return normalizeResults(readArray(data, 'results'), ['content', 'snippet', 'text']).slice(
			0,
			maxResults
		);
	}

	private async searchFirecrawl(
		query: string,
		apiKey: string,
		maxResults: number,
		signal?: AbortSignal
	): Promise<SearchResult[]> {
		const data = await this.post(
			'https://api.firecrawl.dev/v2/search',
			{ query, limit: maxResults, sources: ['web'] },
			apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
			signal
		);
		const payload = isRecord(data) && isRecord(data.data) ? data.data : {};
		return normalizeResults(readArray(payload, 'web'), ['description', 'snippet', 'content']).slice(
			0,
			maxResults
		);
	}

	private async searchExa(
		query: string,
		apiKey: string,
		maxResults: number,
		signal?: AbortSignal
	): Promise<SearchResult[]> {
		const payload = await callMcpTool({
			url: 'https://mcp.exa.ai/mcp',
			tool: 'web_search_exa',
			arguments: { query, numResults: maxResults },
			headers: apiKey ? { 'x-api-key': apiKey } : {},
			signal
		});
		return parseExaResults(payload).slice(0, maxResults);
	}

	private async searchParallel(
		query: string,
		apiKey: string,
		maxResults: number,
		signal?: AbortSignal
	): Promise<SearchResult[]> {
		const payload = await callMcpTool({
			url: 'https://mcp.parallel.ai/mcp',
			tool: 'web_search',
			arguments: { objective: query, search_queries: [query] },
			headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
			signal
		});
		return normalizeResults(readArray(payload, 'results'), [
			'excerpts',
			'snippet',
			'description'
		]).slice(0, maxResults);
	}

	private async searchTinyFish(
		query: string,
		apiKey: string,
		maxResults: number,
		signal?: AbortSignal
	): Promise<SearchResult[]> {
		const payload = await callMcpTool({
			url: 'https://agent.tinyfish.ai/mcp',
			tool: 'search',
			arguments: { query },
			headers: apiKey ? { 'X-API-Key': apiKey } : { 'X-TinyFish-Access-Mode': 'keyless' },
			signal
		});
		if (typeof payload === 'string') {
			throw new SearchError('TinyFish MCP 响应格式无法识别');
		}
		return normalizeResults(readArray(payload, 'results'), [
			'snippet',
			'content',
			'description'
		]).slice(0, maxResults);
	}

	private async searchSerper(
		query: string,
		apiKey: string,
		maxResults: number,
		signal?: AbortSignal
	): Promise<SearchResult[]> {
		const data = await this.post(
			'https://google.serper.dev/search',
			{ q: query, num: maxResults, gl: 'cn', hl: 'zh-cn' },
			{ 'X-API-KEY': apiKey },
			signal
		);
		return normalizeResults(readArray(data, 'organic'), [
			'snippet',
			'description',
			'content'
		]).slice(0, maxResults);
	}

	private async searchBrave(
		query: string,
		apiKey: string,
		maxResults: number,
		signal?: AbortSignal
	): Promise<SearchResult[]> {
		const url = new URL('https://api.search.brave.com/res/v1/web/search');
		url.searchParams.set('q', query);
		url.searchParams.set('count', String(maxResults));
		const data = await this.fetchJson(
			url.toString(),
			{ 'X-Subscription-Token': apiKey },
			undefined,
			signal
		);
		const web = isRecord(data) && isRecord(data.web) ? data.web : {};
		return normalizeResults(readArray(web, 'results'), ['description', 'snippet', 'content']).slice(
			0,
			maxResults
		);
	}

	private async post(
		url: string,
		body: Record<string, unknown>,
		headers: Record<string, string>,
		signal?: AbortSignal
	): Promise<unknown> {
		return this.fetchJson(
			url,
			{ 'Content-Type': 'application/json', ...headers },
			JSON.stringify(body),
			signal
		);
	}

	private async fetchJson(
		url: string,
		headers: Record<string, string>,
		body: string | undefined,
		signal?: AbortSignal
	): Promise<unknown> {
		const response = await this.request(url, headers, body, signal);
		try {
			return await response.json();
		} catch (err) {
			throw new SearchError(
				`搜索服务返回了无法解析的响应：${err instanceof Error ? err.message : 'JSON 错误'}`
			);
		}
	}

	private async request(
		url: string,
		headers: Record<string, string>,
		body: string | undefined,
		signal?: AbortSignal
	): Promise<Response> {
		let response: Response;
		try {
			response = await platformFetch(url, {
				method: body === undefined ? 'GET' : 'POST',
				headers,
				body,
				signal
			});
		} catch (err) {
			if (err instanceof Error && err.name === 'AbortError') {
				throw new SearchError('搜索请求已取消');
			}
			throw new SearchError(`无法连接搜索服务：${err instanceof Error ? err.message : '网络错误'}`);
		}
		if (!response.ok) {
			const detail = await response.text().catch(() => '');
			throw new SearchError(
				`搜索服务返回 ${response.status}${detail ? `：${detail.slice(0, 160)}` : ''}`
			);
		}
		return response;
	}
}

function parseExaResults(payload: unknown): SearchResult[] {
	if (typeof payload === 'string') {
		return parseExaText(payload);
	}
	return normalizeResults(readArray(payload, 'results'), [
		'snippet',
		'content',
		'text',
		'highlights'
	]);
}

function parseExaText(text: string): SearchResult[] {
	text = text.replace(/\r\n?/g, '\n');
	if (/no search results found/i.test(text)) {
		return [];
	}
	const results: SearchResult[] = [];
	for (const block of text.split(/\n[\t ]*---[\t ]*\n/)) {
		const url = readLabel(block, 'URL');
		if (url === '') {
			continue;
		}
		const highlightsIndex = block.search(/^Highlights:/im);
		const textIndex = block.search(/^Text:/im);
		let snippet = '';
		if (highlightsIndex >= 0) {
			snippet = block
				.slice(highlightsIndex)
				.replace(/^Highlights:\s*/i, '')
				.trim();
		} else if (textIndex >= 0) {
			snippet = block
				.slice(textIndex)
				.replace(/^Text:\s*/i, '')
				.trim();
		} else {
			snippet = block
				.split('\n')
				.filter((line) => !/^(Title|URL|Published|Author):/i.test(line))
				.join('\n')
				.trim();
		}
		results.push({ title: readLabel(block, 'Title'), url, snippet });
	}
	if (results.length === 0) {
		throw new SearchError('Exa MCP 响应缺少搜索结果');
	}
	return results;
}

function readLabel(block: string, label: string): string {
	const match = block.match(new RegExp(`^${label}:\\s*(.*)$`, 'im'));
	return match?.[1]?.trim() ?? '';
}

function normalizeResults(items: RawSearchItem[], snippetKeys: string[]): SearchResult[] {
	return items.map((item) => ({
		title: readString(item, 'title'),
		url: readString(item, 'url') || readString(item, 'link'),
		snippet: readSnippet(item, snippetKeys)
	}));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readArray(data: unknown, key: string): RawSearchItem[] {
	const value = isRecord(data) ? data[key] : undefined;
	if (!Array.isArray(value)) {
		throw new SearchError(`搜索响应缺少 ${key} 数组`);
	}
	return value as RawSearchItem[];
}

function readString(item: RawSearchItem, key: keyof RawSearchItem): string {
	if (!isRecord(item)) {
		return '';
	}
	const value = item[key];
	return typeof value === 'string' ? value : '';
}

function readSnippet(item: RawSearchItem, keys: string[]): string {
	if (!isRecord(item)) {
		return '';
	}
	for (const key of keys) {
		const value = item[key];
		if (typeof value === 'string' && value !== '') {
			return value;
		}
		if (Array.isArray(value)) {
			const parts = value.filter((part): part is string => typeof part === 'string');
			if (parts.length > 0) {
				return parts.join('\n\n');
			}
		}
	}
	return '';
}
