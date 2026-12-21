import {
	APP_VERSION,
	detectUpdateRegion,
	isAndroidTauri,
	resolveCnbReleaseAssetUrl,
	type InstallProgress
} from './updater';

const GITHUB_MOBILE_MANIFEST_URL =
	'https://github.com/CoralHymn/CosBox/releases/latest/download/latest-mobile.json';
const MOBILE_MANIFEST_FILENAME = 'latest-mobile.json';
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

type UpdateRegion = 'cn' | 'global';

interface MobileManifest {
	version?: unknown;
	notes?: unknown;
	platforms?: unknown;
}

interface MobilePlatformAsset {
	url?: unknown;
	sha256?: unknown;
}

export interface MobileUpdateInfo {
	version: string;
	notes: string;
	url: string;
	filename: string;
	sha256?: string;
}

export interface MobileDownloadResult {
	info: MobileUpdateInfo;
	status: 'installer_opened' | 'permission_required';
}

function parseVersion(version: string): [number, number, number] | null {
	const match = version.replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)$/);
	if (match === null) return null;
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** 简单 SemVer 比较；本项目 Release 版本均为 x.y.z。 */
export function isNewerVersion(candidate: string, current: string): boolean {
	const left = parseVersion(candidate);
	const right = parseVersion(current);
	if (left === null || right === null) return false;
	for (const [index, value] of left.entries()) {
		const other = right[index] ?? 0;
		if (value !== other) return value > other;
	}
	return false;
}

function filenameFromUrl(url: string): string {
	try {
		const name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '');
		return name.toLowerCase().endsWith('.apk') ? name : '';
	} catch {
		return '';
	}
}

function parseMobileManifest(payload: unknown): MobileUpdateInfo | null {
	if (payload === null || typeof payload !== 'object') {
		throw new Error('移动端更新清单格式异常');
	}
	const manifest = payload as MobileManifest;
	if (typeof manifest.version !== 'string' || manifest.version.trim() === '') {
		throw new Error('移动端更新清单缺少版本号');
	}
	if (manifest.platforms === null || typeof manifest.platforms !== 'object') {
		throw new Error('移动端更新清单缺少安装包信息');
	}
	const platforms = manifest.platforms as Record<string, MobilePlatformAsset>;
	const asset = platforms['android-arm64'];
	if (asset === undefined || typeof asset.url !== 'string') {
		throw new Error('移动端更新清单缺少 Android 安装包地址');
	}
	const filename = filenameFromUrl(asset.url);
	if (filename === '') {
		throw new Error('移动端更新清单中的安装包地址无效');
	}
	return {
		version: manifest.version,
		notes: typeof manifest.notes === 'string' ? manifest.notes : '',
		url: asset.url,
		filename,
		...(typeof asset.sha256 === 'string' && asset.sha256 !== '' ? { sha256: asset.sha256 } : {})
	};
}

async function fetchMobileManifest(endpoint: string): Promise<MobileUpdateInfo | null> {
	const { platformFetch } = await import('./http');
	const response = await platformFetch(endpoint, {
		signal: AbortSignal.timeout(10_000)
	});
	if (!response.ok) {
		throw new Error(`移动端更新清单获取失败（${response.status}）`);
	}
	return parseMobileManifest(await response.json());
}

/** 检查 Android 更新；不缓存地区结果，每次实时探测。 */
export async function checkMobileUpdate(): Promise<MobileUpdateInfo | null> {
	if (!isAndroidTauri()) return null;
	const region = await detectUpdateRegion();
	const sources: UpdateRegion[] = region === 'cn' ? ['cn', 'global'] : ['global', 'cn'];
	let lastError: unknown;

	for (const source of sources) {
		try {
			const endpoint =
				source === 'cn'
					? await resolveCnbReleaseAssetUrl(MOBILE_MANIFEST_FILENAME)
					: GITHUB_MOBILE_MANIFEST_URL;
			const info = await fetchMobileManifest(endpoint);
			if (info === null || !isNewerVersion(info.version, APP_VERSION)) return null;
			return info;
		} catch (err) {
			lastError = err;
		}
	}

	throw lastError instanceof Error ? lastError : new Error('移动端更新检查失败');
}

async function verifySha256(bytes: Uint8Array, expected: string): Promise<void> {
	const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer);
	const actual = Array.from(new Uint8Array(digest))
		.map((value) => value.toString(16).padStart(2, '0'))
		.join('');
	if (actual.toLowerCase() !== expected.toLowerCase()) {
		throw new Error('更新包 SHA-256 校验失败');
	}
}

function bytesToBase64(bytes: Uint8Array): string {
	const chunkSize = 0x8000;
	let binary = '';
	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
	}
	return btoa(binary);
}

/** 下载 Android 更新包并调起系统安装器。 */
export async function downloadMobileUpdate(
	onProgress?: (progress: InstallProgress) => void
): Promise<MobileDownloadResult> {
	if (!isAndroidTauri()) {
		throw new Error('当前环境不支持下载 Android 更新包');
	}
	const info = await checkMobileUpdate();
	if (info === null) {
		throw new Error('没有待下载的更新');
	}

	const { platformFetch } = await import('./http');
	const response = await platformFetch(info.url, {
		signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
	});
	if (!response.ok) {
		throw new Error(`更新包下载失败（${response.status}）`);
	}
	const headerTotal = Number(response.headers.get('content-length'));
	const total = Number.isFinite(headerTotal) && headerTotal > 0 ? headerTotal : null;
	let bytes: Uint8Array;

	if (response.body === null) {
		bytes = new Uint8Array(await response.arrayBuffer());
		onProgress?.({ downloaded: bytes.byteLength, total: bytes.byteLength });
	} else {
		const reader = response.body.getReader();
		const chunks: Uint8Array[] = [];
		let downloaded = 0;
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			chunks.push(value);
			downloaded += value.byteLength;
			onProgress?.({ downloaded, total });
		}
		const buffer = new Uint8Array(downloaded);
		let offset = 0;
		for (const chunk of chunks) {
			buffer.set(chunk, offset);
			offset += chunk.byteLength;
		}
		bytes = buffer;
	}

	if (info.sha256 !== undefined) {
		await verifySha256(bytes, info.sha256);
	}
	const { invoke } = await import('@tauri-apps/api/core');
	const status = await invoke<'installer_opened' | 'permission_required'>(
		'install_android_update',
		{ filename: info.filename, bytes: bytesToBase64(bytes) }
	);
	return { info, status };
}
