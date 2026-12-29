/**
 * 跨平台 fetch：Tauri 固定由 HTTP 插件发出；Web 先走内置转发，失败再直连。
 * 密钥只存在于请求头，不写入 URL 或日志。
 */

import { isTauri } from './updater';
import { normalizeLegacyRelayUrl, parseRelayRequest, toRelayUrl } from './relay-host';

/** 旧 /llm-proxy 地址 → 真实端点；其它地址原样返回。 */
export function resolveProxyUrl(url: string): string {
	if (parseRelayRequest(url) !== null) {
		return parseRelayRequest(url)!;
	}
	return normalizeLegacyRelayUrl(url);
}

/** 插件 fetch 的加载缓存：Tauri 环境下只动态导入一次。 */
let tauriFetchPromise: Promise<typeof fetch> | null = null;

async function loadTauriFetch(): Promise<typeof fetch> {
	tauriFetchPromise ??= import('@tauri-apps/plugin-http').then((m) => m.fetch);
	return tauriFetchPromise;
}

/** 只有明确的上游失败或静态页面 fallback 才直连，不重试已经输出的流。 */
function shouldFallback(response: Response): boolean {
	return (
		response.status >= 500 ||
		response.headers?.get('content-type')?.toLowerCase().includes('text/html') === true
	);
}

async function discard(response: Response): Promise<void> {
	try {
		await response.body?.cancel();
	} catch {
		// 已消费或锁定的响应不阻断直连兜底。
	}
}

async function webFetch(url: string, init?: RequestInit): Promise<Response> {
	const target = normalizeLegacyRelayUrl(url);
	const relayUrl = toRelayUrl(target);
	if (relayUrl === null) {
		return fetch(target, init);
	}
	let response: Response;
	try {
		response = await fetch(relayUrl, init);
	} catch (err) {
		if (init?.signal?.aborted === true || (err instanceof Error && err.name === 'AbortError')) {
			throw err;
		}
		return fetch(target, init);
	}
	if (!shouldFallback(response)) {
		return response;
	}
	await discard(response);
	return fetch(target, init);
}

/** 平台自适应 fetch；支持 AbortSignal（打断生成 / 流式思考）。 */
export async function platformFetch(url: string, init?: RequestInit): Promise<Response> {
	if (!isTauri()) {
		return webFetch(url, init);
	}
	const doFetch = await loadTauriFetch();
	return doFetch(resolveProxyUrl(url), init);
}
