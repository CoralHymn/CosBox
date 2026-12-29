import { expect, test } from '@playwright/test';
import { devices } from '@playwright/test';
import { enterDefaultWorkspace } from './utils';

async function expectNoDemoUI(page: import('@playwright/test').Page): Promise<void> {
	await expect(page.locator('.director-opening, .director-layer')).toHaveCount(0);
	await expect(page.locator('.dock, .cue')).toHaveCount(0);
	await expect(page.getByText('演示剧本')).toHaveCount(0);
}

test('浏览器 WebUI：?demo=guided 启用开场与导演层', async ({ page }) => {
	await page.goto('/?demo=guided');
	await expect(page.getByRole('dialog', { name: 'CosBox 三分钟导览' })).toBeVisible();
	await page.getByRole('button', { name: '开始三分钟导览' }).click();
	await expect(page.getByRole('region', { name: '当前导览章节' })).toBeVisible();
	await expect(page.getByText('校庆前夜').first()).toBeVisible();
});

test('桌面 Tauri：?demo=guided 不播种示例也不启动导演层', async ({ browser }) => {
	const baseURL = test.info().project.use.baseURL;
	const context = await browser.newContext({ baseURL });
	await context.addInitScript('window.__TAURI_INTERNALS__ = {};');
	const page = await context.newPage();
	await page.goto('/?demo=guided');
	await enterDefaultWorkspace(page);
	await expect(page.locator('.titlebar')).toBeVisible();
	await expect(page.locator('.ws-side-item')).toHaveCount(1);
	await expect(page.locator('.ws-side-item').filter({ hasText: '示例：校庆前夜' })).toHaveCount(0);
	await expectNoDemoUI(page);
	await context.close();
});

test('Android Tauri：真实 Android UA 与 Tauri 标识下不启动演示且保留移动外壳', async ({
	browser
}) => {
	const baseURL = test.info().project.use.baseURL;
	const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
	await context.addInitScript('window.__TAURI_INTERNALS__ = {};');
	const page = await context.newPage();
	await page.goto('/?demo=guided');
	await expect(page.locator('.mp-root-page[data-mobile-page="sessions"]')).toBeVisible();
	await expect(page.locator('.mp-sess-row')).toHaveCount(1);
	await expect(page.locator('.mp-sess-row')).toContainText('默认工作区');
	await expect(page.locator('.titlebar')).toHaveCount(0);
	await expectNoDemoUI(page);
	await context.close();
});

test('Android Tauri：已有示例工作区作为普通工作区可用且不能被 guided 强制启动', async ({
	browser
}) => {
	const baseURL = test.info().project.use.baseURL;
	const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
	const page = await context.newPage();
	await page.goto('/');
	await expect(page.getByRole('dialog', { name: 'CosBox 三分钟导览' })).toBeVisible();
	await page.getByRole('button', { name: '直接进入工作台' }).click();
	await expect(page.locator('.mp-push-page[data-mobile-page="chat"]')).toBeVisible();
	await expect(page.getByText('示例：校庆前夜').first()).toBeVisible();

	await context.addInitScript('window.__TAURI_INTERNALS__ = {};');
	await page.goto('/?demo=guided');
	await expect(page.locator('.mp-root-page[data-mobile-page="sessions"]')).toBeVisible();
	await expect(page.locator('.mp-sess-row')).toHaveCount(2);
	await expect(page.locator('.mp-sess-row').filter({ hasText: '示例：校庆前夜' })).toBeVisible();
	await expect(page.locator('.titlebar')).toHaveCount(0);
	await expectNoDemoUI(page);

	await page.locator('.mp-sess-row').filter({ hasText: '示例：校庆前夜' }).click();
	await expect(page.locator('.mp-push-page[data-mobile-page="chat"]')).toBeVisible();
	await expect(page.getByText('示例：校庆前夜').first()).toBeVisible();
	await expectNoDemoUI(page);
	await context.close();
});
