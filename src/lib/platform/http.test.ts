import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tauriMock = vi.hoisted(() => ({ isTauri: vi.fn(() => false) }));
vi.mock('./updater', () => ({ isTauri: tauriMock.isTauri }));
const pluginFetch = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: pluginFetch }));

import { platformFetch, resolveProxyUrl } from './http';
import { parseRelayRequest, toRelayUrl } from './relay-host';

const endpoint = 'https://opencode.ai/zen/go/v1/models?key=value';
const relayUrl = `/llm-proxy/?url=${encodeURIComponent(endpoint)}`;

function relayUnavailable(status: number, contentType = 'text/plain'): Response {
	return new Response('unavailable', { status, headers: { 'Content-Type': contentType } });
}

describe('resolveProxyUrl', () => {
	it('还原查询参数形式与旧 host 前缀，保留普通相对地址', () => {
		expect(resolveProxyUrl(relayUrl)).toBe(endpoint);
		expect(resolveProxyUrl('/llm-proxy/opencode.ai/zen/go/v1/models')).toBe(
			'https://opencode.ai/zen/go/v1/models'
		);
		expect(resolveProxyUrl('https://api.openai.com/v1/models')).toBe(
			'https://api.openai.com/v1/models'
		);
		expect(resolveProxyUrl('/api/health')).toBe('/api/health');
	});

	it('拒绝非法转发目标，不猜测旧式路径的 host', () => {
		expect(resolveProxyUrl('/llm-proxy/?url=file%3A%2F%2F%2Fetc%2Fpasswd')).toBe(
			'/llm-proxy/?url=file%3A%2F%2F%2Fetc%2Fpasswd'
		);
		expect(resolveProxyUrl('/llm-proxy/?url=https%3A%2F%2Fuser%3Apass%40example.com')).toBe(
			'/llm-proxy/?url=https%3A%2F%2Fuser%3Apass%40example.com'
		);
		expect(resolveProxyUrl('/llm-proxy/zen/go/v1/models')).toBe(
			'https://opencode.ai/zen/go/v1/models'
		);
	});
});

describe('relay request URLs', () => {
	it('目标编码后放入查询参数，支持 http、IPv6 与本地服务', () => {
		for (const target of [
			'http://localhost:11434/v1/models',
			'http://[::1]:4000/v1/chat/completions',
			endpoint
		]) {
			const url = toRelayUrl(target)!;
			expect(url.startsWith('/llm-proxy/?url=')).toBe(true);
			expect(url).not.toContain(target);
			expect(parseRelayRequest(url)).toBe(new URL(target).href);
		}
	});

	it('拒绝非 HTTP(S)、凭据与畸形地址', () => {
		for (const target of [
			'file:///etc/passwd',
			'ftp://example.com/file',
			'https://user:pass@example.com/v1',
			'not a url',
			'/api/relative'
		]) {
			expect(toRelayUrl(target)).toBeNull();
		}
		expect(parseRelayRequest('/llm-proxy/')).toBeNull();
		expect(parseRelayRequest('/llm-proxy/?url=javascript%3Aalert(1)')).toBeNull();
		expect(parseRelayRequest('/llm-proxy/?url=%2Fapi%2Fhealth')).toBeNull();
	});
});

describe('platformFetch', () => {
	let nativeFetch: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		nativeFetch = vi.fn();
		vi.stubGlobal('fetch', nativeFetch);
		pluginFetch.mockReset();
		tauriMock.isTauri.mockReturnValue(false);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('Web 始终优先内置转发，并保留方法、头与请求体', async () => {
		const ok = new Response('{}', { headers: { 'Content-Type': 'application/json' } });
		nativeFetch.mockResolvedValue(ok);
		const init = {
			method: 'POST',
			headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
			body: '{"model":"m"}'
		};
		expect(await platformFetch(endpoint, init)).toBe(ok);
		expect(nativeFetch).toHaveBeenCalledExactlyOnceWith(relayUrl, init);
		expect(pluginFetch).not.toHaveBeenCalled();
	});

	it.each([
		['网络错误', () => Promise.reject(new TypeError('fetch failed'))],
		['502', () => Promise.resolve(relayUnavailable(502))],
		['503', () => Promise.resolve(relayUnavailable(503))],
		['HTML fallback', () => Promise.resolve(relayUnavailable(200, 'text/html; charset=utf-8'))]
	])('Web 遇到 %s 自动直连原 URL', async (_label, reply) => {
		const ok = new Response('direct');
		nativeFetch.mockImplementationOnce(reply).mockResolvedValueOnce(ok);
		const init = { method: 'POST', body: 'payload' };
		expect(await platformFetch(endpoint, init)).toBe(ok);
		expect(nativeFetch).toHaveBeenNthCalledWith(1, relayUrl, init);
		expect(nativeFetch).toHaveBeenNthCalledWith(2, endpoint, init);
	});

	it('静态部署的 HTML 错误页同样直连', async () => {
		nativeFetch
			.mockResolvedValueOnce(relayUnavailable(404, 'TEXT/HTML'))
			.mockResolvedValueOnce(new Response('ok'));
		await platformFetch(endpoint);
		expect(nativeFetch).toHaveBeenNthCalledWith(2, endpoint, undefined);
	});

	it.each([400, 401, 403, 404, 429])('上游真实 %s 响应不触发重试', async (status) => {
		const response = relayUnavailable(status);
		nativeFetch.mockResolvedValue(response);
		expect(await platformFetch(endpoint)).toBe(response);
		expect(nativeFetch).toHaveBeenCalledTimes(1);
		expect(response.bodyUsed).toBe(false);
	});

	it('流式响应直接返回，不读取或重放响应体', async () => {
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('data: first\n\n'));
				controller.close();
			}
		});
		const response = new Response(stream, {
			headers: { 'Content-Type': 'text/event-stream' }
		});
		nativeFetch.mockResolvedValue(response);
		expect(await platformFetch(endpoint)).toBe(response);
		expect(response.bodyUsed).toBe(false);
		expect(await response.text()).toBe('data: first\n\n');
		expect(nativeFetch).toHaveBeenCalledTimes(1);
	});

	it('中止请求不触发直连重试', async () => {
		const controller = new AbortController();
		controller.abort();
		const error = new DOMException('Aborted', 'AbortError');
		nativeFetch.mockRejectedValue(error);
		await expect(platformFetch(endpoint, { signal: controller.signal })).rejects.toBe(error);
		expect(nativeFetch).toHaveBeenCalledTimes(1);
	});

	it('普通相对地址直接请求，不尝试转发', async () => {
		nativeFetch.mockResolvedValue(new Response('ok'));
		await platformFetch('/api/health');
		expect(nativeFetch).toHaveBeenCalledExactlyOnceWith('/api/health', undefined);
	});

	it('旧 /llm-proxy 地址在 Web 也升级后转发', async () => {
		nativeFetch.mockResolvedValue(new Response('{}'));
		await platformFetch('/llm-proxy/zen/go/v1/models');
		expect(nativeFetch).toHaveBeenCalledExactlyOnceWith(
			`/llm-proxy/?url=${encodeURIComponent('https://opencode.ai/zen/go/v1/models')}`,
			undefined
		);
	});

	it('直连也失败时抛出直连错误，不打印密钥', async () => {
		const directError = new TypeError('direct failed');
		nativeFetch
			.mockRejectedValueOnce(new TypeError('relay failed'))
			.mockRejectedValueOnce(directError);
		await expect(
			platformFetch(endpoint, { headers: { Authorization: 'Bearer top-secret' } })
		).rejects.toBe(directError);
		expect(nativeFetch).toHaveBeenCalledTimes(2);
	});

	it('Tauri 固定走 HTTP 插件，不尝试 Web relay', async () => {
		tauriMock.isTauri.mockReturnValue(true);
		pluginFetch.mockResolvedValue(new Response('{}'));
		const init = { method: 'GET' };
		await platformFetch(endpoint, init);
		expect(pluginFetch).toHaveBeenCalledExactlyOnceWith(endpoint, init);
		expect(nativeFetch).not.toHaveBeenCalled();
	});

	it('Tauri 仍能重写旧 /llm-proxy 地址', async () => {
		tauriMock.isTauri.mockReturnValue(true);
		pluginFetch.mockResolvedValue(new Response('{}'));
		await platformFetch('/llm-proxy/zen/go/v1/models');
		expect(pluginFetch).toHaveBeenCalledExactlyOnceWith(
			'https://opencode.ai/zen/go/v1/models',
			undefined
		);
		expect(nativeFetch).not.toHaveBeenCalled();
	});
});
