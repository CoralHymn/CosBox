import { expect, test } from '@playwright/test';
import { THEME_CATALOG } from '../src/lib/theme/catalog';
import { APP_URL, enterDefaultWorkspace, openSettings } from './utils';

function catalogThemeLabels(variant: 'light' | 'dark'): string[] {
	const suffix = variant === 'dark' ? ' Dark' : ' Light';
	return THEME_CATALOG.filter((theme) => theme.metadata.variant === variant).map((theme) =>
		theme.metadata.name.endsWith(suffix)
			? theme.metadata.name.slice(0, -suffix.length)
			: theme.metadata.name
	);
}

test('外观设置提供完整主题目录、搜索、实时切换与持久化', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');

	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings.getByRole('radio', { name: '跟随系统' })).toBeVisible();
	await expect(
		settings.getByRole('radiogroup', { name: '颜色模式' }).getByRole('radio', { name: '浅色' })
	).toBeVisible();
	await expect(
		settings.getByRole('radiogroup', { name: '颜色模式' }).getByRole('radio', { name: '深色' })
	).toBeVisible();
	await expect(settings.getByRole('option')).toHaveCount(35);
	await settings
		.getByRole('radiogroup', { name: '颜色模式' })
		.getByRole('radio', { name: '深色' })
		.click();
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
	await settings
		.getByRole('radiogroup', { name: '颜色模式' })
		.getByRole('radio', { name: '浅色' })
		.click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('旧主题恢复且默认配色不变，Discord 不可选，旧主题切换持久化', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');

	const settings = page.getByRole('dialog', { name: '设置' });
	const colorMode = settings.getByRole('radiogroup', { name: '颜色模式' });
	const search = settings.getByRole('textbox', { name: '搜索主题' });
	const cssVar = (name: string) =>
		page.evaluate(
			(key) => getComputedStyle(document.documentElement).getPropertyValue(key).trim(),
			name
		);
	const reloadSettings = async () => {
		await page.reload();
		await enterDefaultWorkspace(page);
		await openSettings(page, 'theme');
	};

	await expect(settings.getByRole('option', { name: 'OpenChamber', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect.poll(() => cssVar('--bg')).toBe('#120f0e');
	await expect.poll(() => cssVar('--accent')).toBe('#da7c47');
	await expect(settings.getByRole('option')).toHaveCount(35);
	expect(
		(await settings.getByRole('option').allTextContents()).map((label) => label.trim())
	).toEqual([...catalogThemeLabels('dark'), 'CosBox Dark', 'The Verge']);
	await expect(settings.getByRole('option', { name: /Discord/i })).toHaveCount(0);

	await settings.getByRole('option', { name: 'The Verge', exact: true }).click();
	await expect.poll(() => cssVar('--bg')).toBe('#131313');
	await expect.poll(() => cssVar('--accent')).toBe('#3cffd0');
	await reloadSettings();
	await expect(settings.getByRole('option', { name: 'The Verge', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect.poll(() => cssVar('--bg')).toBe('#131313');

	await colorMode.getByRole('radio', { name: '浅色' }).click();
	await search.fill('');
	await expect(settings.getByRole('option')).toHaveCount(35);
	expect(
		(await settings.getByRole('option').allTextContents()).map((label) => label.trim())
	).toEqual([...catalogThemeLabels('light'), 'Claude', 'Light']);
	await settings.getByRole('option', { name: 'Claude', exact: true }).click();
	await expect.poll(() => cssVar('--bg')).toBe('#faf9f5');
	await expect.poll(() => cssVar('--accent')).toBe('#cc785c');
	await reloadSettings();
	await expect(settings.getByRole('option', { name: 'Claude', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect.poll(() => cssVar('--bg')).toBe('#faf9f5');

	await colorMode.getByRole('radio', { name: '深色' }).click();
	await search.fill('Discord');
	await expect(settings.getByRole('option')).toHaveCount(0);
	await search.fill('OpenChamber');
	await expect(settings.getByRole('option', { name: 'OpenChamber', exact: true })).toBeVisible();
	await settings.getByRole('option', { name: 'OpenChamber', exact: true }).click();
	await expect.poll(() => cssVar('--bg')).toBe('#120f0e');
	await expect.poll(() => cssVar('--accent')).toBe('#da7c47');

	await search.fill('');
	await settings.getByRole('option', { name: 'CosBox Dark', exact: true }).click();
	await expect.poll(() => cssVar('--bg')).toBe('#0e1016');
	await settings.getByRole('button', { name: '恢复默认主题' }).click();
	await expect(settings.getByRole('radio', { name: '跟随系统' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await expect(settings.getByRole('option', { name: 'OpenChamber', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect.poll(() => cssVar('--bg')).toBe('#120f0e');
	await expect.poll(() => cssVar('--accent')).toBe('#da7c47');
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
