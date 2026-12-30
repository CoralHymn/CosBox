// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMiniChatWindow } from './mini-chat-window';

afterEach(() => {
	vi.unstubAllGlobals();
	window.history.replaceState({}, '', '/');
	delete (window as Window & { __COSBOX_MINI_WINDOW__?: boolean }).__COSBOX_MINI_WINDOW__;
	delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

function stubRuntime(userAgent: string): void {
	Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
	vi.stubGlobal('navigator', { userAgent });
}

describe('mini chat window routing', () => {
	it('recognizes the native initialization flag', () => {
		stubRuntime('Mozilla/5.0 Windows NT 10.0');
		(window as Window & { __COSBOX_MINI_WINDOW__?: boolean }).__COSBOX_MINI_WINDOW__ = true;
		expect(isMiniChatWindow()).toBe(true);
	});

	it('recognizes the explicit mini route for browser automation', () => {
		stubRuntime('Mozilla/5.0 Windows NT 10.0');
		window.history.replaceState({}, '', '/?window=mini');
		expect(isMiniChatWindow()).toBe(true);
	});

	it('rejects browser Web even with the mini query', () => {
		vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Windows NT 10.0' });
		window.history.replaceState({}, '', '/?window=mini');
		expect(isMiniChatWindow()).toBe(false);
	});

	it('rejects Android even with the native flag and mini query', () => {
		stubRuntime('Mozilla/5.0 Android');
		(window as Window & { __COSBOX_MINI_WINDOW__?: boolean }).__COSBOX_MINI_WINDOW__ = true;
		window.history.replaceState({}, '', '/?window=mini');
		expect(isMiniChatWindow()).toBe(false);
	});
});
