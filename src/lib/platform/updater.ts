/**
 * Desktop updater adapter.
 *
 * Release manifests are hosted by GitHub and CNB. The client picks a source by
 * the user's network region, then hands the selected manifest URL to a small
 * Tauri command so the official updater still performs signature verification,
 * download and installation.
 */

import type { Update as TauriUpdate } from '@tauri-apps/plugin-updater';

/** 应用版本号（SemVer）。与 package.json / src-tauri/Cargo.toml / tauri.conf.json 保持一致。 */
export const APP_VERSION = '0.1.5';

const GITHUB_REPOSITORY = 'CoralHymn/CosBox';
const CNB_REPOSITORY = 'dynia/CosBox';
const GITHUB_MANIFEST_URL = `https://github.com/${GITHUB_REPOSITORY}/releases/latest/download/latest.json`;
const CNB_LATEST_RELEASE_URL = `https://cnb.cool/${CNB_REPOSITORY}/-/releases/latest`;
const CNB_RELEASE_DOWNLOAD_BASE = `https://cnb.cool/${CNB_REPOSITORY}/-/releases/download`;
const REQUEST_TIMEOUT_MS = 3500;

type UpdateRegion = 'cn' | 'global';

interface UpdateMetadata {
	rid: number;
	currentVersion: string;
	version: string;
	date?: string;
	body?: string;
	rawJson: Record<string, unknown>;
}

/** 可用更新的摘要信息。 */
export interface UpdateInfo {
	version: string;
	notes: string;
}

/** 是否运行在 Tauri WebView 内（桌面 / 移动）。 */
export function isTauri(): boolean {
	return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** 自动更新仅在桌面端可用；Android/iOS 走应用商店或手动安装。 */
export function isDesktopTauri(): boolean {
	return (
		isTauri() &&
		typeof navigator !== 'undefined' &&
		!/(Android|iPhone|iPad|iPod)/i.test(navigator.userAgent)
	);
}

/** 是否运行在 Tauri Android WebView 内。 */
export function isAndroidTauri(): boolean {
	return isTauri() && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

/** 国家码是否属于中国大陆。 */
export function isMainlandCountry(country: string | undefined): boolean {
	return country?.trim().toUpperCase() === 'CN';
}

/** 从 CNB 最新 Release 的跳转地址中提取 tag。 */
export function extractCnbReleaseTag(url: string): string | null {
	try {
		const tag = new URL(url).pathname.match(/\/-\/releases\/tag\/([^/]+)$/)?.[1];
		return tag === undefined ? null : decodeURIComponent(tag);
	} catch {
		return null;
	}
}

/** 生成 CNB Release 清单地址。 */
export function buildCnbManifestUrl(tag: string): string {
	return `${CNB_RELEASE_DOWNLOAD_BASE}/${encodeURIComponent(tag)}/latest.json`;
}

function countryFromPayload(payload: unknown): string | undefined {
	if (payload === null || typeof payload !== 'object') return undefined;
	const record = payload as Record<string, unknown>;
	if (typeof record.country === 'string') return record.country;
	if (typeof record.country_code === 'string') return record.country_code;
	if (typeof record.countryCode === 'string') return record.countryCode;
	return undefined;
}

async function detectCountry(): Promise<string | undefined> {
	const { platformFetch } = await import('./http');
	const providers = [
		{
			url: 'https://ipinfo.io/json',
			parse: (payload: unknown) => countryFromPayload(payload)
		},
		{
			url: 'https://api.ip.sb/geoip',
			parse: (payload: unknown) => countryFromPayload(payload)
		}
	];

	for (const provider of providers) {
		try {
			const response = await platformFetch(provider.url, {
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
			});
			if (!response.ok) continue;
			const country = provider.parse(await response.json());
			if (country !== undefined && country.trim() !== '') return country;
		} catch {
			// 单个 IP 服务不可用时尝试下一个。
		}
	}
	return undefined;
}

/** 每次实时检测用户所在网络；大陆走 CNB，其他地区走 GitHub。 */
export async function detectUpdateRegion(): Promise<UpdateRegion> {
	const country = await detectCountry();
	return isMainlandCountry(country) ? 'cn' : 'global';
}

/** 解析 CNB 最新 Release 中指定附件的下载地址。 */
export async function resolveCnbReleaseAssetUrl(filename: string): Promise<string> {
	const { platformFetch } = await import('./http');
	const response = await platformFetch(CNB_LATEST_RELEASE_URL, {
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
	});
	if (!response.ok) {
		throw new Error(`CNB 最新 Release 获取失败（${response.status}）`);
	}
	const redirected = response.headers.get('location');
	const tag =
		extractCnbReleaseTag(response.url || CNB_LATEST_RELEASE_URL) ??
		(redirected === null
			? null
			: extractCnbReleaseTag(new URL(redirected, CNB_LATEST_RELEASE_URL).href));
	if (tag === null) {
		throw new Error('无法解析 CNB 最新 Release 标签');
	}
	return `${CNB_RELEASE_DOWNLOAD_BASE}/${encodeURIComponent(tag)}/${encodeURIComponent(filename)}`;
}

async function resolveCnbManifestUrl(): Promise<string> {
	return resolveCnbReleaseAssetUrl('latest.json');
}

async function checkUpdateFromBestSource(): Promise<TauriUpdate | null> {
	if (!isDesktopTauri()) return null;
	const [{ invoke }, { Update }] = await Promise.all([
		import('@tauri-apps/api/core'),
		import('@tauri-apps/plugin-updater')
	]);
	const region = await detectUpdateRegion();
	const sources: UpdateRegion[] = region === 'cn' ? ['cn', 'global'] : ['global', 'cn'];
	let lastError: unknown;

	for (const source of sources) {
		try {
			const endpoint = source === 'cn' ? await resolveCnbManifestUrl() : GITHUB_MANIFEST_URL;
			const metadata = await invoke<UpdateMetadata | null>('check_update_from', { endpoint });
			return metadata === null ? null : new Update(metadata);
		} catch (err) {
			lastError = err;
		}
	}

	throw lastError instanceof Error ? lastError : new Error('更新检查失败');
}

/** 检查更新。非 Tauri 桌面环境或已是最新版本时返回 null。 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
	const update = await checkUpdateFromBestSource();
	return update === null ? null : { version: update.version, notes: update.body ?? '' };
}

/** 下载进度回调：已下载字节数与总字节数（未知时为 null）。 */
export type InstallProgress = { downloaded: number; total: number | null };

let preparedUpdate: TauriUpdate | null = null;

/** 下载更新包并保留安装句柄，允许用户稍后重启。 */
export async function downloadUpdate(
	onProgress?: (progress: InstallProgress) => void
): Promise<UpdateInfo> {
	if (!isDesktopTauri()) {
		throw new Error('当前环境不支持自动更新');
	}
	// 下载前重新探测地区并检查清单，避免使用检查阶段的缓存结果。
	const update = await checkUpdateFromBestSource();
	if (update === null) {
		throw new Error('没有待安装的更新');
	}
	let total: number | null = null;
	let downloaded = 0;
	await update.download((event) => {
		switch (event.event) {
			case 'Started':
				total = event.data.contentLength ?? null;
				downloaded = 0;
				onProgress?.({ downloaded, total });
				break;
			case 'Progress':
				downloaded += event.data.chunkLength;
				onProgress?.({ downloaded, total });
				break;
			case 'Finished':
				downloaded = total ?? downloaded;
				onProgress?.({ downloaded, total });
				break;
		}
	});
	preparedUpdate = update;
	return { version: update.version, notes: update.body ?? '' };
}

/** 安装已下载的更新并重启应用（桌面端）。 */
export async function installUpdate(): Promise<void> {
	if (!isDesktopTauri()) {
		throw new Error('当前环境不支持自动更新');
	}
	const update = preparedUpdate;
	if (update === null) {
		throw new Error('更新包尚未下载');
	}
	await update.install();
	preparedUpdate = null;
	const { relaunch } = await import('@tauri-apps/plugin-process');
	await relaunch();
}

/** 下载并安装更新，安装完成后自动重启应用（桌面端）。 */
export async function downloadAndInstall(
	onProgress?: (progress: InstallProgress) => void
): Promise<void> {
	await downloadUpdate(onProgress);
	await installUpdate();
}
