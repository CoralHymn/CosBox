import { expect, test, type Locator } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openInspectorTab, openSettings } from './utils';

async function expectIndicatorOn(group: Locator, option: Locator): Promise<void> {
	await expect
		.poll(async () => {
			const geometry = await group.evaluate((element) => {
				const selected = element.querySelector<HTMLElement>('[aria-checked="true"]')!;
				const indicator = element.querySelector<HTMLElement>('.segmented-indicator')!;
				const style = getComputedStyle(indicator);
				return {
					x: new DOMMatrixReadOnly(style.transform).m41,
					width: Number.parseFloat(style.width),
					left: selected.offsetLeft,
					selectedWidth: selected.offsetWidth
				};
			});
			return Math.abs(geometry.x - geometry.left) < 1 &&
				Math.abs(geometry.width - geometry.selectedWidth) < 1;
		})
		.toBe(true);
	await expect(option).toHaveAttribute('aria-checked', 'true');
}

test('检视器指示器跟随选项，方向键切换且焦点可见', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openInspectorTab(page, 'state');
	const group = page.getByRole('radiogroup', { name: '检视器分页' });
	await expect(group).toBeVisible();
	await expectIndicatorOn(group, page.locator('[data-itab="state"]'));

	await page.locator('[data-itab="timeline"]').click();
	await expectIndicatorOn(group, page.locator('[data-itab="timeline"]'));
	const transition = await group.locator('.segmented-indicator').evaluate(
		(element) => getComputedStyle(element).transitionDuration
	);
	expect(transition).not.toBe('0s');

	await page.locator('[data-itab="timeline"]').focus();
	await page.keyboard.press('ArrowRight');
	await expect(page.locator('[data-itab="context"]')).toBeFocused();
	await expectIndicatorOn(group, page.locator('[data-itab="context"]'));
	await expect(page.locator('[data-itab="context"]')).toHaveCSS('outline-style', 'solid');
	await page.keyboard.press('Home');
	await expectIndicatorOn(group, page.locator('[data-itab="state"]'));
});

test('外观设置的分段指示器宽度自适应，减少动态效果时关闭动画', async ({ page }) => {
	await page.addInitScript('window.__TAURI_INTERNALS__ = {};');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');
	const settings = page.getByRole('dialog', { name: '设置' });
	const position = settings.getByRole('radiogroup', { name: '窗口控制位置' });
	await position.getByRole('radio', { name: '左侧' }).click();
	await expectIndicatorOn(position, position.getByRole('radio', { name: '左侧' }));
	await position.getByRole('radio', { name: '右侧' }).click();
	await expectIndicatorOn(position, position.getByRole('radio', { name: '右侧' }));
	await expect(position.locator('.segmented-indicator')).toHaveCSS('transition-duration', '0s');

	const style = settings.getByRole('radiogroup', { name: '窗口控制样式' });
	await style.getByRole('radio', { name: '红绿灯' }).click();
	await expectIndicatorOn(style, style.getByRole('radio', { name: '红绿灯' }));
	const widths = await style.locator('.segmented-indicator, [role="radio"]').evaluateAll((elements) =>
		elements.map((element) => element.getBoundingClientRect().width)
	);
	expect(widths[0]).not.toBe(widths[1]);
	await expect(page.locator('.titlebar')).toHaveClass(/traffic-lights/);

	const modes = settings.getByRole('radiogroup', { name: '颜色模式' });
	await modes.getByRole('radio', { name: '浅色' }).click();
	await expectIndicatorOn(modes, modes.getByRole('radio', { name: '浅色' }));
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('窄屏下所有接入的分段控件保持完整且不横向溢出', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(APP_URL);
	await expect(page.locator('.mp-root-page[data-mobile-page="sessions"]')).toBeVisible();
	await page.locator('.mp-tabbar .mp-tab[data-primary="settings"]').click();
	await page.locator('.mp-root-page[data-mobile-page="settings"] .mp-set-row[data-section="theme"]').click();
	const settings = page.locator('.mp-push-page[data-mobile-page="settings-detail"]');
	await expect(settings).toBeVisible();
	for (const name of ['颜色模式', '主题明暗', '窗口控制位置', '窗口控制样式']) {
		const group = settings.getByRole('radiogroup', { name });
		await expect(group).toBeVisible();
		await expect
			.poll(
				async () =>
					group.evaluate(
						(element) =>
							element.scrollWidth <= element.clientWidth + 1 &&
							element.getBoundingClientRect().right <= innerWidth
					),
				{ message: `${name} 不应横向溢出` }
			)
			.toBe(true);
	}
});
