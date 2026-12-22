import { SearchError } from '../core/errors';
import { platformFetch } from '../platform/http';

export interface McpToolCallOptions {
	url: string;
	tool: string;
	arguments: Record<string, unknown>;
	headers?: Record<string, string>;
	signal?: AbortSignal;
}

/** 调用 MCP JSON-RPC 工具，并把工具输出还原为结构化对象或文本。 */
export async function callMcpTool(options: McpToolCallOptions): Promise<unknown> {
	const body = JSON.stringify({
		jsonrpc: '2.0',
		id: 1,
		method: 'tools/call',
		params: { name: options.tool, arguments: options.arguments }
	});
	const response = await request(
		options.url,
		{
			Accept: 'application/json, text/event-stream',
			'Content-Type': 'application/json',
			...options.headers
		},
		body,
		options.signal
	);
	const text = await response.text().catch(() => '');
	const message = parseMcpResponse(text);
	if (!isRecord(message)) {
		throw new SearchError('MCP 响应格式无效');
	}
	if (isRecord(message.error)) {
		const detail =
			typeof message.error.message === 'string' ? message.error.message : '未知 JSON-RPC 错误';
		throw new SearchError(`MCP 请求失败：${detail}`);
	}
	if (!('result' in message)) {
		throw new SearchError('MCP 响应缺少 result');
	}
	return readToolPayload(message.result);
}

async function request(
	url: string,
	headers: Record<string, string>,
	body: string,
	signal?: AbortSignal
): Promise<Response> {
	let response: Response;
	try {
		response = await platformFetch(url, { method: 'POST', headers, body, signal });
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

function parseMcpResponse(body: string): unknown {
	const trimmed = body.trim();
	if (trimmed === '') {
		throw new SearchError('MCP 响应为空');
	}
	const direct = tryParseJson(trimmed);
	if (direct !== undefined) {
		return direct;
	}
	for (const event of readSseEvents(trimmed)) {
		const message = tryParseJson(event);
		if (isJsonRpcResponse(message)) {
			return message;
		}
	}
	throw new SearchError('MCP 响应无法解析为 JSON 或 SSE');
}

function readSseEvents(body: string): string[] {
	const events: string[] = [];
	let data: string[] = [];
	for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
		if (line === '') {
			if (data.length > 0) {
				events.push(data.join('\n'));
				data = [];
			}
			continue;
		}
		if (!line.startsWith('data:')) {
			continue;
		}
		const value = line.slice(5);
		data.push(value.startsWith(' ') ? value.slice(1) : value);
	}
	if (data.length > 0) {
		events.push(data.join('\n'));
	}
	return events;
}

function isJsonRpcResponse(value: unknown): value is Record<string, unknown> {
	return isRecord(value) && !('method' in value) && ('result' in value || 'error' in value);
}

function readToolPayload(result: unknown): unknown {
	if (!isRecord(result)) {
		throw new SearchError('MCP 工具结果格式无效');
	}
	const texts = readContentText(result);
	if (result.isError === true) {
		const detail = texts.join('\n').trim();
		throw new SearchError(`MCP 工具调用失败${detail ? `：${detail.slice(0, 300)}` : ''}`);
	}
	if ('structuredContent' in result) {
		return result.structuredContent;
	}
	if (texts.length === 0) {
		throw new SearchError('MCP 工具结果缺少 content');
	}
	for (const text of texts) {
		const parsed = tryParseJson(text);
		if (parsed !== undefined) {
			return parsed;
		}
	}
	return texts.join('\n\n');
}

function readContentText(result: Record<string, unknown>): string[] {
	if (!Array.isArray(result.content)) {
		return [];
	}
	return result.content.flatMap((item) =>
		isRecord(item) && typeof item.text === 'string' ? [item.text] : []
	);
}

function tryParseJson(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}
