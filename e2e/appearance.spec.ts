import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings } from './utils';

test('外观设置提供完整主题目录、搜索、实时切换与持久化', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');

	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings.getByRole('radio', { name: '跟随系统' })).toBeVisible();
	await expect(settings.getByRole('radiogroup', { name: '颜色模式' }).getByRole('radio', { name: '浅色' })).toBeVisible();
	await expect(settings.getByRole('radiogroup', { name: '颜色模式' }).getByRole('radio', { name: '深色' })).toBeVisible();
	await expect(settings.getByRole('option')).toHaveCount(33);
	await settings.getByRole('radiogroup', { name: '颜色模式' }).getByRole('radio', { name: '深色' }).click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

	const search = settings.getByRole('textbox', { name: '搜索主题' });
	await search.fill('Catppuccin');
	await expect(settings.getByRole('option')).toHaveCount(1);
	const before = await page.evaluate(() =>
		getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
	);
	await settings.getByRole('option', { name: 'Catppuccin' }).click();
	await expect
		.poll(() =>
			page.evaluate(() =>
				getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
			)
		)
		.not.toBe(before);
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

	await page.reload();
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');
	await expect(settings.getByRole('option', { name: 'Catppuccin' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await settings.getByRole('radiogroup', { name: '颜色模式' }).getByRole('radio', { name: '浅色' }).click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('透明窗口开关调用 Tauri 效果并同步页面透明样式', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.evaluate(() => {
		const target = window as unknown as {
			__tauriWindowCalls?: { command: string; args?: unknown }[];
			__TAURI_INTERNALS__?: unknown;
		};
		target.__tauriWindowCalls = [];
		target.__TAURI_INTERNALS__ = {
			metadata: { currentWindow: { label: 'main' } },
			invoke: async (command: string, args?: unknown) => {
				target.__tauriWindowCalls?.push({ command, args });
				return null;
			}
		};
	});
	await openSettings(page, 'theme');

	const settings = page.getByRole('dialog', { name: '设置' });
	const toggle = settings.getByRole('checkbox', { name: '窗口透明效果' });
	await toggle.check();
	await expect(page.locator('html')).toHaveClass(/window-transparent/);
	await expect(page.locator('html')).toHaveAttribute('data-window-transparency', 'true');
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(
						window as unknown as {
							__tauriWindowCalls?: { command: string }[];
						}
					).__tauriWindowCalls?.map((call) => call.command) ?? []
			)
		)
		.toContain('plugin:window|set_effects');

	await toggle.uncheck();
	await expect(page.locator('html')).not.toHaveClass(/window-transparent/);
	await expect(page.locator('html')).toHaveAttribute('data-window-transparency', 'false');
});

test('桌面窗口控制位置与样式实时生效并持久化', async ({ page }) => {
	await page.addInitScript('window.__TAURI_INTERNALS__ = {};');
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');

	const settings = page.getByRole('dialog', { name: '设置' });
	await settings.getByRole('radio', { name: '左侧', exact: true }).click();
	await expect(page.locator('.titlebar')).toHaveClass(/controls-left/);
	await settings.getByRole('radio', { name: '红绿灯' }).click();
	await expect(page.locator('.titlebar')).toHaveClass(/traffic-lights/);
	await expect(settings.getByText('保存中…')).toHaveCount(0);

	await page.reload();
	await enterDefaultWorkspace(page);
	await expect(page.locator('.titlebar')).toHaveClass(/controls-left/);
	await expect(page.locator('.titlebar')).toHaveClass(/traffic-lights/);
});
