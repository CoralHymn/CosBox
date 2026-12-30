import { isDesktopTauri } from './updater';

export const MINI_CHAT_WINDOW_LABEL = 'mini-chat';
export const MINI_CHAT_SHORTCUT = 'Ctrl/⌘+Alt+M';

/** The dedicated native window loads the same SvelteKit app in compact chat mode. */
export function isMiniChatWindow(): boolean {
	if (!isDesktopTauri() || typeof window === 'undefined') return false;
	const injected = (window as Window & { __COSBOX_MINI_WINDOW__?: boolean }).__COSBOX_MINI_WINDOW__;
	return injected === true || new URLSearchParams(window.location.search).get('window') === 'mini';
}

/** The Rust command owns singleton creation so rapid repeated clicks cannot create duplicates. */
export async function openMiniChatWindow(): Promise<void> {
	if (!isDesktopTauri()) return;
	const { invoke } = await import('@tauri-apps/api/core');
	await invoke('open_mini_chat_window');
}

export async function focusMainWindow(): Promise<void> {
	if (!isDesktopTauri()) return;
	const { invoke } = await import('@tauri-apps/api/core');
	await invoke('focus_main_window');
}
