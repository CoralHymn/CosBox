import type { ResolvedTheme, ThemeConfig } from '../theme/theme';

function isDesktopRuntime(): boolean {
	return (
		typeof window !== 'undefined' &&
		'__TAURI_INTERNALS__' in window &&
		!/(Android|iPhone|iPad|iPod)/i.test(navigator.userAgent)
	);
}

function hexToRgba(value: string | undefined, alpha: number): [number, number, number, number] {
	const match = value?.trim().match(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i);
	if (match === null || match === undefined) {
		return [0, 0, 0, alpha];
	}
	let hex = match[1]!;
	if (hex.length === 3) {
		hex = hex
			.split('')
			.map((char) => char + char)
			.join('');
	}
	if (hex.length === 8) {
		hex = hex.slice(0, 6);
	}
	const int = Number.parseInt(hex, 16);
	return [(int >> 16) & 255, (int >> 8) & 255, int & 255, alpha];
}

/** 将主题中的窗口选项应用到 Tauri 原生窗口；Web 环境保持纯 CSS 外观。 */
export async function applyWindowAppearance(
	theme: ThemeConfig,
	resolved: ResolvedTheme
): Promise<void> {
	const root = document.documentElement;
	if (!isDesktopRuntime()) {
		root.classList.remove('window-transparent');
		root.dataset.windowTransparency = 'false';
		return;
	}
	try {
		const { getCurrentWindow, Effect } = await import('@tauri-apps/api/window');
		const win = getCurrentWindow();
		if (theme.windowTransparency === true) {
			const backdrop = document.querySelector<HTMLElement>('.theme-backdrop');
			const opacity = Number.parseFloat(backdrop?.style.opacity || '1');
			const tintOpacity = resolved.variant === 'dark' ? 0.68 : 0.9;
			backdrop?.style.setProperty(
				'--window-backdrop-opacity',
				String(Number.isFinite(opacity) ? opacity * tintOpacity : tintOpacity)
			);
			await win.setEffects({
				effects: [Effect.Acrylic],
				color: hexToRgba(resolved.colors.bg, 190)
			});
			await win.setBackgroundColor(hexToRgba(resolved.colors.bg, 0));
			root.classList.add('window-transparent');
			root.dataset.windowTransparency = 'true';
		} else {
			root.classList.remove('window-transparent');
			root.dataset.windowTransparency = 'false';
			document
				.querySelector<HTMLElement>('.theme-backdrop')
				?.style.removeProperty('--window-backdrop-opacity');
			await win.clearEffects();
			await win.setBackgroundColor(hexToRgba(resolved.colors.bg, 255));
		}
	} catch {
		root.classList.remove('window-transparent');
		root.dataset.windowTransparency = 'false';
		document
			.querySelector<HTMLElement>('.theme-backdrop')
			?.style.removeProperty('--window-backdrop-opacity');
	}
}
