import { describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { relayLlmRequest } from '../../../vite.config';
import {
	isRelayHost,
	isRelayPath,
	normalizeLegacyRelayUrl,
	parseRelayRequest,
	parseRelayTarget,
	RELAY_PREFIX,
	toRelayUrl
} from './relay-host';

describe('RELAY_PREFIX / isRelayPath', () => {
	it('只认通道前缀开头的路径', () => {
		expect(RELAY_PREFIX).toBe('/llm-proxy/');
		expect(isRelayPath('/llm-proxy/opencode.ai/zen/v1/models')).toBe(true);
		expect(isRelayPath('/api/health')).toBe(false);
	});
});

describe('isRelayHost', () => {
	it('接受裸主机名、IP 与可选端口', () => {
		for (const host of ['opencode.ai', '127.0.0.1:8787', 'localhost:4000', 'a-b.example.com']) {
			expect(isRelayHost(host)).toBe(true);
		}
	});

	it('拒绝不含点也不含冒号的段（未迁移的老式前缀把这里当成了路径）', () => {
		expect(isRelayHost('')).toBe(false);
		expect(isRelayHost('zen')).toBe(false);
	});

	it('拒绝凭据、空标签、首尾连字符等畸形值', () => {
		for (const host of ['evil.com@real.com', 'a..b', '-bad.com', 'bad-.com', 'a.com:port']) {
			expect(isRelayHost(host)).toBe(false);
		}
	});
});

describe('parseRelayTarget', () => {
	it('把前缀还原成 https 目标，端口与查询串一并保留', () => {
		expect(parseRelayTarget('/llm-proxy/opencode.ai/zen/go/v1/models')).toBe(
			'https://opencode.ai/zen/go/v1/models'
		);
		expect(parseRelayTarget('/llm-proxy/127.0.0.1:8787/v1/chat/completions?a=1')).toBe(
			'https://127.0.0.1:8787/v1/chat/completions?a=1'
		);
		expect(parseRelayTarget('/llm-proxy/opencode.ai')).toBe('https://opencode.ai');
	});

	it('非前缀与畸形 host 返回 null，交给调用方决定怎么兜底', () => {
		expect(parseRelayTarget('/llm-proxy/zen/go/v1/models')).toBeNull();
		expect(parseRelayTarget('https://api.openai.com/v1/models')).toBeNull();
	});
});

describe('query relay requests', () => {
	it('编码任意 HTTP(S) 目标并无损还原', () => {
		for (const target of [
			'https://api.example.com/v1/models?a=1&b=two',
			'http://localhost:11434/v1/models',
			'http://[::1]:4000/v1/chat/completions'
		]) {
			const relay = toRelayUrl(target)!;
			expect(relay.startsWith(`${RELAY_PREFIX}?url=`)).toBe(true);
			expect(parseRelayRequest(relay)).toBe(new URL(target).href);
		}
	});

	it('拒绝非 HTTP(S)、凭据、相对地址与畸形查询', () => {
		for (const target of [
			'file:///etc/passwd',
			'ftp://example.com/file',
			'https://user:pass@example.com/v1',
			'/api/health',
			'not a url'
		]) {
			expect(toRelayUrl(target)).toBeNull();
		}
		expect(parseRelayRequest('/llm-proxy/')).toBeNull();
		expect(parseRelayRequest('/llm-proxy/?url=file%3A%2F%2F%2Fetc%2Fpasswd')).toBeNull();
		expect(parseRelayRequest('/llm-proxy/?url=https%3A%2F%2Fu%3Ap%40example.com')).toBeNull();
		expect(parseRelayRequest('/other/?url=https%3A%2F%2Fexample.com')).toBeNull();
	});
});

describe('relay middleware', () => {
	function request(url: string): IncomingMessage {
		return {
			url,
			method: 'GET',
			headers: { authorization: 'Bearer secret', host: 'localhost:5173', cookie: 'private' }
		} as unknown as IncomingMessage;
	}

	function response(): ServerResponse & { end: ReturnType<typeof vi.fn> } {
		const res = {
			statusCode: 200,
			headersSent: false,
			writableEnded: false,
			on: vi.fn(),
			setHeader: vi.fn(),
			end: vi.fn()
		};
		res.end.mockImplementation(() => {
			res.writableEnded = true;
		});
		return res as unknown as ServerResponse & { end: ReturnType<typeof vi.fn> };
	}

	it('转发查询参数目标并去除浏览器私有头', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null));
		const res = response();
		await relayLlmRequest(
			request(`/llm-proxy/?url=${encodeURIComponent('http://localhost:11434/v1/models?a=1')}`),
			res,
			vi.fn()
		);
		expect(fetchSpy).toHaveBeenCalledWith(
			'http://localhost:11434/v1/models?a=1',
			expect.objectContaining({
				method: 'GET',
				headers: { authorization: 'Bearer secret' }
			})
		);
		expect(res.end).toHaveBeenCalled();
		fetchSpy.mockRestore();
	});

	it('非法目标返回 400，普通路径交给后续中间件', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch');
		const res = response();
		await relayLlmRequest(request('/llm-proxy/?url=file%3A%2F%2F%2Fetc%2Fpasswd'), res, vi.fn());
		expect(res.statusCode).toBe(400);
		expect(fetchSpy).not.toHaveBeenCalled();
		const next = vi.fn();
		await relayLlmRequest(request('/api/health'), response(), next);
		expect(next).toHaveBeenCalledOnce();
		fetchSpy.mockRestore();
	});

	it('上游失败返回通用 502，不泄露目标或密钥', async () => {
		const fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockRejectedValue(new Error('https://example.com/?key=top-secret failed'));
		const res = response();
		await relayLlmRequest(
			request(`/llm-proxy/?url=${encodeURIComponent('https://example.com/?key=top-secret')}`),
			res,
			vi.fn()
		);
		expect(res.statusCode).toBe(502);
		expect(res.end).toHaveBeenCalledWith('内置转发失败');
		fetchSpy.mockRestore();
	});
});

describe('normalizeLegacyRelayUrl', () => {
	it('升级旧 OpenCode 路径与后续 host 前缀', () => {
		expect(normalizeLegacyRelayUrl('/llm-proxy/zen/go/v1')).toBe('https://opencode.ai/zen/go/v1');
		expect(normalizeLegacyRelayUrl('/llm-proxy/api.example.com/v1')).toBe(
			'https://api.example.com/v1'
		);
		expect(toRelayUrl('/llm-proxy/zen/go/v1')).toBe(
			`${RELAY_PREFIX}?url=${encodeURIComponent('https://opencode.ai/zen/go/v1')}`
		);
	});

	it('普通绝对与相对地址保持不变', () => {
		expect(normalizeLegacyRelayUrl('https://api.example.com/v1')).toBe(
			'https://api.example.com/v1'
		);
		expect(normalizeLegacyRelayUrl('/api/health')).toBe('/api/health');
	});
});
