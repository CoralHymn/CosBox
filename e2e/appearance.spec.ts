import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings } from './utils';

test('外观设置：主题搜索切换、背景图与参数持久化', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');

	const settings = page.getByRole('dialog', { name: '设置' });
	await settings
		.getByRole('radiogroup', { name: '颜色模式' })
		.getByRole('radio', { name: '深色' })
		.click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

	const search = settings.getByRole('textbox', { name: '搜索主题' });
	await search.fill('Catppuccin');
	await expect(settings.getByRole('option')).toHaveCount(1);
	await settings.getByRole('option', { name: 'Catppuccin' }).click();
	await expect(settings.getByRole('option', { name: 'Catppuccin' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(settings.getByRole('button', { name: '恢复默认主题' })).toBeEnabled();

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

	const svg =
		"<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8'><rect width='8' height='8' fill='#ff0000'/></svg>";
	await settings
		.locator('input[type="file"]')
		.setInputFiles({ name: 'bg.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg, 'utf8') });
	await expect
		.poll(() =>
			page.evaluate(
				() => document.querySelector<HTMLElement>('.theme-backdrop')!.style.backgroundImage
			)
		)
		.toContain('data:image/svg+xml');

	await settings.getByRole('slider', { name: /背景图透明度/ }).fill('50');
	await expect
		.poll(() =>
			page.evaluate(() => document.querySelector<HTMLElement>('.theme-backdrop')!.style.opacity)
		)
		.toBe('0.5');
	await settings.getByRole('slider', { name: /磨砂程度/ }).fill('20');
	await expect
		.poll(() =>
			page.evaluate(() => document.querySelector<HTMLElement>('.theme-backdrop')!.style.filter)
		)
		.toBe('blur(20px)');
});

test('旧主题恢复与窗口外观设置持久化，透明效果调用 Tauri', async ({ page }) => {
	await page.addInitScript(() => {
		const target = window as unknown as {
			__TAURI_INTERNALS__: { invoke?: (command: string) => Promise<null> };
		};
		target.__TAURI_INTERNALS__ = {};
	});
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const captureWindowCalls = () =>
		page.evaluate(() => {
			const target = window as unknown as {
				__tauriWindowCalls?: string[];
				__TAURI_INTERNALS__: {
					metadata?: { currentWindow: { label: string } };
					invoke?: (command: string) => Promise<null>;
				};
			};
			target.__tauriWindowCalls = [];
			target.__TAURI_INTERNALS__.metadata = { currentWindow: { label: 'main' } };
			target.__TAURI_INTERNALS__.invoke = async (command: string) => {
				target.__tauriWindowCalls?.push(command);
				return null;
			};
		});
	await captureWindowCalls();
	await openSettings(page, 'theme');

	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings.getByRole('option', { name: 'OpenChamber', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await settings.getByRole('option', { name: 'The Verge', exact: true }).click();
	await settings.getByRole('radio', { name: '左侧', exact: true }).click();
	await settings.getByRole('radio', { name: '红绿灯' }).click();
	await expect(settings.getByRole('button', { name: '恢复默认主题' })).toBeEnabled();

	await page.reload();
	await enterDefaultWorkspace(page);
	await captureWindowCalls();
	await expect(page.locator('.titlebar')).toHaveClass(/controls-left/);
	await expect(page.locator('.titlebar')).toHaveClass(/traffic-lights/);
	await openSettings(page, 'theme');
	await expect(settings.getByRole('option', { name: 'The Verge', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);

	await settings.getByRole('button', { name: '恢复默认主题' }).click();
	await expect(settings.getByRole('radio', { name: '跟随系统' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await expect(settings.getByRole('option', { name: 'OpenChamber', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);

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
							__tauriWindowCalls?: string[];
						}
					).__tauriWindowCalls ?? []
			)
		)
		.toContain('plugin:window|set_effects');

	await toggle.uncheck();
	await expect(page.locator('html')).not.toHaveClass(/window-transparent/);
	await expect(page.locator('html')).toHaveAttribute('data-window-transparency', 'false');
});
