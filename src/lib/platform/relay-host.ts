/** 内置转发的逻辑地址；目标通过 url 查询参数编码，支持任意 HTTP(S) 端点。 */
export const RELAY_PREFIX = '/llm-proxy/';

/**
 * 前缀里的 host 段：裸主机名/IP + 可选端口（不含协议、不含凭据）。
 * 必须含点或冒号——既挡掉畸形值，也让未迁移的老式前缀
 * （/llm-proxy/zen/go/v1，第一段是路径而非 host）返回 null。
 */
export function isRelayHost(host: string): boolean {
	if (!host.includes('.') && !host.includes(':')) {
		return false;
	}
	return /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*(:\d{1,5})?$/.test(
		host
	);
}

/** 该请求路径是否命中通道前缀。 */
export function isRelayPath(url: string): boolean {
	return url.startsWith(RELAY_PREFIX);
}

/** 校验并读取内置转发目标；仅允许不含凭据的绝对 HTTP(S) 地址。 */
export function parseRelayRequest(url: string): string | null {
	try {
		const requestUrl = new URL(url, 'http://relay.invalid');
		if (requestUrl.pathname.replace(/\/+$/, '') !== RELAY_PREFIX.slice(0, -1)) {
			return null;
		}
		const target = requestUrl.searchParams.get('url');
		if (target === null) {
			return null;
		}
		const parsed = new URL(target);
		if (
			(parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
			parsed.username !== '' ||
			parsed.password !== ''
		) {
			return null;
		}
		parsed.hash = '';
		return parsed.href;
	} catch {
		return null;
	}
}

/** 绝对端点 → 内置转发地址；非 HTTP(S) 或带凭据的地址返回 null。 */
export function toRelayUrl(url: string): string | null {
	const target = normalizeLegacyRelayUrl(url);
	try {
		const parsed = new URL(target);
		if (
			(parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
			parsed.username !== '' ||
			parsed.password !== ''
		) {
			return null;
		}
		return `${RELAY_PREFIX}?url=${encodeURIComponent(target)}`;
	} catch {
		return null;
	}
}

/** 通道前缀 → 真实目标（固定 https）；非前缀或 host 非法返回 null。 */
export function parseRelayTarget(url: string): string | null {
	if (!isRelayPath(url)) {
		return null;
	}
	const rest = url.slice(RELAY_PREFIX.length);
	const separator = rest.indexOf('/');
	const host = separator === -1 ? rest : rest.slice(0, separator);
	const path = separator === -1 ? '' : rest.slice(separator);
	return isRelayHost(host) ? `https://${host}${path}` : null;
}

/**
 * 旧存档兼容：/llm-proxy/zen/... 是早期的 OpenCode 专属前缀；
 * 后来的 /llm-proxy/<host>/... 已带真实主机名。统一还原为绝对地址。
 */
export function normalizeLegacyRelayUrl(url: string): string {
	if (url.startsWith(`${RELAY_PREFIX}?`)) {
		return url;
	}
	const dynamicTarget = parseRelayTarget(url);
	if (dynamicTarget !== null) {
		return dynamicTarget;
	}
	if (!url.startsWith(RELAY_PREFIX)) {
		return url;
	}
	return `https://opencode.ai/${url.slice(RELAY_PREFIX.length)}`;
}
