// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME_CONFIG, resolveThemePalette, type ThemeConfig } from '../theme/theme';

const setEffects = vi.hoisted(() =>
	vi.fn<(options: { effects: string[]; color: number[] }) => Promise<void>>()
);
const setBackgroundColor = vi.hoisted(() => vi.fn<(color: number[]) => Promise<void>>());
const clearEffects = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('@tauri-apps/api/window', () => ({
	getCurrentWindow: () => ({ setEffects, setBackgroundColor, clearEffects }),
	Effect: { Acrylic: 'acrylic' }
}));

import { applyWindowAppearance } from './window-appearance';

function desktopRuntime(userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'): void {
	(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
	vi.stubGlobal('navigator', { userAgent });
}

function theme(overrides: Partial<ThemeConfig> = {}): ThemeConfig {
	return {
		...DEFAULT_THEME_CONFIG,
		presetId: 'openchamber-dark',
		themeMode: 'dark',
		officialBackgroundId: '',
		backgroundImage: '',
		...overrides
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	document.documentElement.className = '';
	delete document.documentElement.dataset.windowTransparency;
	document.body.innerHTML = '<div class="theme-backdrop" style="opacity: 0.5"></div>';
});

afterEach(() => {
	vi.unstubAllGlobals();
	delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe('applyWindowAppearance', () => {
	it('keeps Web appearance pure CSS without touching native windows', async () => {
		const config = theme({ windowTransparency: true });
		await applyWindowAppearance(config, resolveThemePalette(config, true));
		expect(document.documentElement.classList.contains('window-transparent')).toBe(false);
		expect(document.documentElement.dataset.windowTransparency).toBe('false');
		expect(setEffects).not.toHaveBeenCalled();
		expect(setBackgroundColor).not.toHaveBeenCalled();
		expect(clearEffects).not.toHaveBeenCalled();
	});

	it('enables Acrylic effects and transparent background on desktop', async () => {
		desktopRuntime();
		const config = theme({ windowTransparency: true });
		const resolved = resolveThemePalette(config, true);
		await applyWindowAppearance(config, resolved);

		expect(setEffects).toHaveBeenCalledTimes(1);
		const effects = setEffects.mock.calls[0]![0];
		expect(effects.effects).toEqual(['acrylic']);
		expect(effects.color).toHaveLength(4);
		expect(effects.color[3]).toBe(190);
		expect(setBackgroundColor).toHaveBeenCalledTimes(1);
		const background = setBackgroundColor.mock.calls[0]![0];
		expect(background).toHaveLength(4);
		expect(background[3]).toBe(0);
		expect(document.documentElement.classList.contains('window-transparent')).toBe(true);
		expect(document.documentElement.dataset.windowTransparency).toBe('true');
		const backdrop = document.querySelector<HTMLElement>('.theme-backdrop')!;
		expect(backdrop.style.getPropertyValue('--window-backdrop-opacity')).toBe('0.34');
	});

	it('clears native effects and restores an opaque background when disabled', async () => {
		desktopRuntime();
		document.documentElement.classList.add('window-transparent');
		document.documentElement.dataset.windowTransparency = 'true';
		const backdrop = document.querySelector<HTMLElement>('.theme-backdrop')!;
		backdrop.style.setProperty('--window-backdrop-opacity', '0.34');

		const config = theme({ windowTransparency: false });
		await applyWindowAppearance(config, resolveThemePalette(config, true));

		expect(clearEffects).toHaveBeenCalledTimes(1);
		expect(setEffects).not.toHaveBeenCalled();
		const background = setBackgroundColor.mock.calls[0]![0];
		expect(background[3]).toBe(255);
		expect(document.documentElement.classList.contains('window-transparent')).toBe(false);
		expect(document.documentElement.dataset.windowTransparency).toBe('false');
		expect(backdrop.style.getPropertyValue('--window-backdrop-opacity')).toBe('');
	});

	it('falls back to an opaque page when the native window call fails', async () => {
		desktopRuntime();
		setEffects.mockRejectedValueOnce(new Error('window unavailable'));
		const config = theme({ windowTransparency: true });
		await applyWindowAppearance(config, resolveThemePalette(config, true));

		expect(document.documentElement.classList.contains('window-transparent')).toBe(false);
		expect(document.documentElement.dataset.windowTransparency).toBe('false');
		const backdrop = document.querySelector<HTMLElement>('.theme-backdrop')!;
		expect(backdrop.style.getPropertyValue('--window-backdrop-opacity')).toBe('');
	});
});
