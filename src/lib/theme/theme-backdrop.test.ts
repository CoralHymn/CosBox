// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { applyThemeToDocument, DEFAULT_THEME_CONFIG, type ThemeConfig } from './theme';

function theme(officialBackgroundId: string, backgroundOpacity: number): ThemeConfig {
	return {
		...DEFAULT_THEME_CONFIG,
		officialBackgroundId,
		backgroundOpacity
	};
}

describe('页面背景应用', () => {
	beforeEach(() => {
		document.documentElement.removeAttribute('style');
		document.documentElement.removeAttribute('data-theme');
		document.body.innerHTML = '<div class="theme-backdrop" aria-hidden="true"></div>';
	});

	it('切换工作区主题时立即替换背景图层', () => {
		const backdrop = document.querySelector<HTMLElement>('.theme-backdrop')!;
		applyThemeToDocument(theme('hourglass', 0.5));
		expect(backdrop.style.backgroundImage).toContain('/backgrounds/hourglass.webp');
		expect(backdrop.style.opacity).toBe('0.5');

		applyThemeToDocument(theme('dark-grid', 0.8));
		expect(backdrop.style.backgroundImage).toContain('/backgrounds/dark-grid.webp');
		expect(backdrop.style.opacity).toBe('0.8');
	});

	it('移除背景时清除图层并恢复不透明表面变量', () => {
		const backdrop = document.querySelector<HTMLElement>('.theme-backdrop')!;
		applyThemeToDocument(theme('hourglass', 0.5));
		applyThemeToDocument(theme('', 1));
		expect(backdrop.style.backgroundImage).toBe('');
		expect(backdrop.style.opacity).toBe('');
		expect(document.documentElement.style.getPropertyValue('--bg-app-header')).toBe('');
	});
});
