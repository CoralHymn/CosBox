import { isTauri } from './updater';

const WEB_MARKER_KEY = 'cosbox.storage.initialized';

function canUseNativeStorageMarker(): boolean {
	const internals = (
		window as Window & {
			__TAURI_INTERNALS__?: { invoke?: unknown };
		}
	).__TAURI_INTERNALS__;
	return isTauri() && typeof internals?.invoke === 'function';
}

/** 是否曾经成功初始化过存储；Tauri 使用 WebView 之外的原生标记。 */
export async function hasStorageInitializationMarker(): Promise<boolean> {
	if (canUseNativeStorageMarker()) {
		const { invoke } = await import('@tauri-apps/api/core');
		return invoke<boolean>('storage_marker_exists');
	}
	try {
		return window.localStorage.getItem(WEB_MARKER_KEY) === '1';
	} catch {
		return false;
	}
}

/** 读取原生存储标记版本；Web 环境返回 null。 */
export async function getStorageMarkerVersion(): Promise<string | null> {
	if (!canUseNativeStorageMarker()) return null;
	const { invoke } = await import('@tauri-apps/api/core');
	return invoke<string | null>('storage_marker_version');
}

/** 存储成功初始化后写入标记；用于下次启动识别“首启”与“存档消失”。 */
export async function markStorageInitialized(): Promise<void> {
	if (canUseNativeStorageMarker()) {
		const { invoke } = await import('@tauri-apps/api/core');
		await invoke<void>('mark_storage_initialized');
		return;
	}
	try {
		window.localStorage.setItem(WEB_MARKER_KEY, '1');
	} catch {
		// Web 隐私模式下 localStorage 可能不可用；不影响应用运行。
	}
}
