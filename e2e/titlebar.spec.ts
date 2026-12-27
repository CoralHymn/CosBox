import { expect, test, type Page } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace } from './utils';

async function backgroundAlpha(page: Page, selector: string): Promise<number> {
	return page.locator(selector).evaluate((el) => {
		const canvas = document.createElement('canvas');
		canvas.width = 1;
		canvas.height = 1;
		const context = canvas.getContext('2d');
		if (context === null) return 0;
		context.fillStyle = getComputedStyle(el).backgroundColor;
		context.fillRect(0, 0, 1, 1);
		return context.getImageData(0, 0, 1, 1).data[3]! / 255;
	});
}

// 注入 Tauri 桌面环境标识：isTauri() 为 true，UA 不含 Android → 自定义标题栏模式。
test.beforeEach(async ({ page }) => {
	await page.addInitScript('window.__TAURI_INTERNALS__ = {};');
});

test('Tauri 桌面：标题栏承载工作区展示、状态与左右栏开关，设置在右上角管理工作区', async ({
	page
}) => {
	await page.goto(APP_URL);
	// 启动自动进入当前/默认工作区，不再有选择界面。
	await enterDefaultWorkspace(page);
	await expect(page.locator('.home')).toHaveCount(0);
	await expect(page.locator('.ws-enter')).toHaveCount(0);

	// 标题栏：48px，与页面共享背景，只含品牌、侧栏开关、当前工作区展示、状态信息、窗口控制。
	const titlebar = page.locator('.titlebar');
	const titlebarBox = await titlebar.boundingBox();
	expect(titlebarBox).not.toBeNull();
	expect(titlebarBox!.height).toBe(48);
	await expect(titlebar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await expect(titlebar).toHaveCSS('border-bottom-width', '0px');
	await expect(titlebar).toHaveCSS('padding-right', '8px');
	await expect(page.locator('.titlebar-controls')).toHaveCSS('margin-left', '12px');
	await expect(page.getByRole('button', { name: '最小化' })).toHaveCSS('width', '44px');
	await expect(page.locator('.titlebar-brand')).toBeVisible();
	await expect(page.getByRole('button', { name: '最小化' })).toBeVisible();
	await expect(page.getByRole('button', { name: '最大化/还原' })).toBeVisible();
	await expect(page.getByRole('button', { name: '关闭' })).toBeVisible();
	// 标题栏工作区展示不是按钮，也没有下拉箭头。
	expect(await page.locator('.titlebar-ws').evaluate((el) => el.tagName)).toBe('DIV');
	await expect(page.locator('button.titlebar-ws')).toHaveCount(0);
	await expect(page.locator('.titlebar .titlebar-caret')).toHaveCount(0);

	// 左右侧栏开关位于系统标题栏，主工作区 topbar 不重复放置。
	const sidebarToggle = page
		.locator('.titlebar')
		.getByRole('button', { name: '切换工作区侧栏' });
	const inspectorToggle = page.locator('.titlebar').getByRole('button', { name: '切换检视器' });
	await expect(sidebarToggle).toBeVisible();
	await expect(inspectorToggle).toBeVisible();
	await expect(page.locator('.topbar [aria-label="切换工作区侧栏"]')).toHaveCount(0);
	await expect(page.locator('.topbar [aria-label="切换检视器"]')).toHaveCount(0);
	await sidebarToggle.click();
	await expect(page.locator('.workspace-sidebar')).toHaveClass(/collapsed/);
	await sidebarToggle.click();
	await expect(page.locator('.workspace-sidebar')).not.toHaveClass(/collapsed/);
	await expect(inspectorToggle).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('.inspector-inner')).toHaveCSS('padding-left', '12px');
	await expect(page.locator('.inspector-inner')).toHaveCSS('padding-right', '12px');
	await expect(page.locator('.inspector-body')).toHaveCSS('padding-right', '0px');
	await inspectorToggle.click();
	await expect(inspectorToggle).toHaveAttribute('aria-pressed', 'false');
	await expect(page.locator('.inspector')).not.toHaveClass(/open/);
	await inspectorToggle.click();
	await expect(page.locator('.inspector')).toHaveClass(/open/);

	// 标题栏模式不再渲染 Web 顶栏；状态 chips 并入标题栏，
	// 内容区占满剩余空间（回归护栏：曾被压成细条）。
	await expect(page.locator('.header')).toHaveCount(0);
	await expect(page.locator('.titlebar').locator('.chip').first()).toContainText('周一 08:00');
	await expect(page.locator('.titlebar').getByText('演示模式')).toBeVisible();
	await expect(page.locator('.titlebar').getByText(/快照/)).toBeVisible();
	await expect(page.locator('.titlebar-ws')).toContainText('默认工作区');
	const bodyBox = await page.locator('.body').boundingBox();
	expect(bodyBox).not.toBeNull();
	expect(bodyBox!.height).toBeGreaterThan(500);
	await expect(page.getByText('开始一段新的故事吧')).toBeVisible();

	// 点击标题栏工作区展示不会打开任何下拉面板。
	await page.locator('.titlebar-ws').click();
	await expect(page.getByRole('dialog', { name: '切换工作区' })).toHaveCount(0);

	// 左侧图标栏：无重复 logo/退出入口；侧栏保留真实列表直接切换。
	await expect(page.locator('.app-rail .rail-brand')).toHaveCount(0);
	await expect(page.getByRole('button', { name: '退出到工作区选择' })).toHaveCount(0);
	await expect(page.locator('.workspace-sidebar .nav-workspace-switch')).toHaveCount(0);
	await expect(page.locator('.workspace-sidebar .ws-side-exit')).toHaveCount(0);
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('默认工作区');

	// 设置遮罩覆盖标题栏与主工作区，窗口控制仍位于遮罩之上。
	const bodyBoxBeforeSettings = await page.locator('.body').boundingBox();
	const titlebarBoxBeforeSettings = await titlebar.boundingBox();
	await page.locator('.app-rail [data-primary="settings"]').click();
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	const settingsOverlayBox = await page.locator('.settings-overlay').boundingBox();
	const settingsBox = await settings.boundingBox();
	expect(settingsOverlayBox).not.toBeNull();
	expect(settingsBox).not.toBeNull();
	expect(Math.round(settingsOverlayBox!.y)).toBe(0);
	expect(Math.round(settingsBox!.y)).toBe(
		Math.round(titlebarBoxBeforeSettings!.y + titlebarBoxBeforeSettings!.height + 18)
	);
	expect(await page.locator('.body').boundingBox()).toEqual(bodyBoxBeforeSettings);
	expect(await titlebar.boundingBox()).toEqual(titlebarBoxBeforeSettings);
	expect(
		await page.evaluate(() => {
			const titlebarPoint = document.elementFromPoint(12, 24);
			return Boolean(titlebarPoint?.closest('.settings-overlay'));
		})
	).toBe(true);
	expect(await backgroundAlpha(page, '.settings-overlay')).toBeGreaterThan(0);
	await expect(page.locator('.titlebar-controls')).toHaveCSS('z-index', '110');
	const minimize = page.getByRole('button', { name: '最小化' });
	await expect(minimize).toBeVisible();
	await minimize.evaluate((el) => {
		el.addEventListener('click', () => el.setAttribute('data-clicked', 'true'), { once: true });
	});
	await minimize.click();
	await expect(minimize).toHaveAttribute('data-clicked', 'true');

	// 关闭设置后标题栏恢复原有层级与背景，页面几何保持不变。
	await settings.locator('.sm-close-btn').click();
	await expect(page.locator('.settings-overlay')).toHaveCount(0);
	await expect(titlebar).toHaveCSS('z-index', '40');
	await expect(titlebar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	expect(
		await page.evaluate(() => Boolean(document.elementFromPoint(12, 24)?.closest('.titlebar')))
	).toBe(true);
	expect(await page.locator('.body').boundingBox()).toEqual(bodyBoxBeforeSettings);
	expect(await titlebar.boundingBox()).toEqual(titlebarBoxBeforeSettings);

	// 右上角工作区入口打开真实管理弹层。
	await page.locator('.app-rail [data-primary="settings"]').click();
	await expect(settings).toBeVisible();
	const wsChip = settings.locator('.sm-topbar .sm-ws-chip');
	await expect(wsChip).toContainText('默认工作区');
	await expect(settings.locator('.sm-sidebar .sm-ws-chip')).toHaveCount(0);
	await wsChip.click();
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await expect(manager.getByPlaceholder('新工作区名称')).toBeVisible();
	await expect(manager.getByRole('button', { name: '导入 .cbox 为新工作区' })).toBeVisible();
	const defaultRow = manager.locator('.ws-row').filter({ hasText: '默认工作区' });
	await expect(defaultRow.getByRole('button', { name: '编辑「默认工作区」的头像' })).toBeVisible();
	await expect(defaultRow.getByRole('button', { name: '重命名' })).toBeVisible();
	await expect(defaultRow.getByRole('button', { name: '复制工作区' })).toBeVisible();
	await expect(defaultRow.getByRole('button', { name: '导出工作区' })).toBeVisible();
	await expect(defaultRow.getByRole('button', { name: '删除工作区' })).toBeDisabled();

	// 在管理弹层新建工作区 → 自动进入，标题栏仅同步展示新工作区名。
	await manager.getByPlaceholder('新工作区名称').fill('第二');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(manager).toHaveCount(0);
	await expect(settings).toHaveCount(0);
	await expect(page.locator('.titlebar-ws')).toContainText('第二');

	// 侧栏列表切换回默认工作区，标题栏展示同步更新。
	const sidebarList = page.locator('.workspace-sidebar .ws-side-list');
	await sidebarList.locator('.ws-side-item').filter({ hasText: '默认工作区' }).click();
	await expect(page.locator('.titlebar-ws')).toContainText('默认工作区');
	await expect(page.locator('.titlebar-ws')).not.toContainText('第二');
});

for (const colorScheme of ['light', 'dark'] as const) {
	test(`Tauri 桌面：${colorScheme === 'light' ? '浅色' : '深色'}主题下设置遮罩覆盖顶栏并在关闭后恢复`, async ({
		page
	}) => {
		await page.emulateMedia({ colorScheme });
		await page.goto(APP_URL);
		await enterDefaultWorkspace(page);
		await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);

		await page.locator('.app-rail [data-primary="settings"]').click();
		await expect(page.locator('.settings-overlay')).toBeVisible();
		expect(
			await page.evaluate(() =>
				Boolean(document.elementFromPoint(12, 24)?.closest('.settings-overlay'))
			)
		).toBe(true);
		expect(await backgroundAlpha(page, '.settings-overlay')).toBeGreaterThan(0);

		await page.locator('.settings-modal .sm-close-btn').click();
		await expect(page.locator('.settings-overlay')).toHaveCount(0);
		expect(
			await page.evaluate(() => Boolean(document.elementFromPoint(12, 24)?.closest('.titlebar')))
		).toBe(true);
	});
}

test('Tauri 桌面：窄窗口标题栏保持背景融合且窗口控制可达', async ({ page }) => {
	await page.setViewportSize({ width: 800, height: 700 });
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	const titlebar = page.locator('.titlebar');
	await expect(titlebar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await expect(page.locator('.titlebar-ws')).toBeVisible();
	const closeBox = await page.getByRole('button', { name: '关闭' }).boundingBox();
	expect(closeBox).not.toBeNull();
	expect(closeBox!.x + closeBox!.width).toBeLessThanOrEqual(800);
	await expect(page.getByRole('button', { name: '最小化' })).toBeVisible();
	await expect(page.getByRole('button', { name: '最大化/还原' })).toBeVisible();
});

test('Tauri 桌面不初始化 Web 示例剧本；已有示例工作区只作为普通工作区展示', async ({
	browser
}) => {
	const baseURL = test.info().project.use.baseURL;

	// 全新 Tauri 桌面环境：不播种示例，自动进入默认工作区且不展示演示界面。
	const freshContext = await browser.newContext({ baseURL });
	await freshContext.addInitScript('window.__TAURI_INTERNALS__ = {};');
	const fresh = await freshContext.newPage();
	await fresh.goto('/');
	await enterDefaultWorkspace(fresh);
	await expect(fresh.locator('.titlebar')).toBeVisible();
	await expect(fresh.locator('.titlebar-ws')).toContainText('默认工作区');
	await expect(fresh.getByRole('heading', { name: 'CosBox' })).toHaveCount(0);
	await expect(fresh.getByText('演示剧本')).toHaveCount(0);
	await expect(fresh.locator('.ws-side-item')).toHaveCount(1);
	await expect(fresh.locator('.ws-side-item').filter({ hasText: '示例：校庆前夜' })).toHaveCount(0);
	await freshContext.close();

	// 先在 Web 环境生成示例工作区数据。
	const context = await browser.newContext({ baseURL });
	const web = await context.newPage();
	await web.goto('/');
	await expect(web.getByRole('heading', { name: 'CosBox' })).toBeVisible();
	await web.getByRole('button', { name: '开始 3 分钟体验' }).click();
	await web.getByRole('button', { name: '跳过导览' }).click();
	await expect(web.getByText('演示剧本')).toBeVisible();

	// 同一份本地数据在 Tauri 桌面环境重新打开：自动进入当前工作区（示例作为普通工作区），
	// 不弹介绍、不显示演示剧本 Dock。
	await context.addInitScript('window.__TAURI_INTERNALS__ = {};');
	await web.reload();
	await expect(web.locator('.titlebar')).toBeVisible();
	await expect(web.locator('.home')).toHaveCount(0);
	await expect(web.locator('.titlebar-ws')).toContainText('示例：校庆前夜');
	await expect(web.locator('.titlebar .chip').first()).toContainText('周五 18:40');
	await expect(web.getByRole('heading', { name: 'CosBox' })).toHaveCount(0);
	await expect(web.getByText('演示剧本')).toHaveCount(0);
	await expect(web.locator('.ws-side-item').filter({ hasText: '示例：校庆前夜' })).toBeVisible();
	await expect(web.locator('.ws-side-item').filter({ hasText: '默认工作区' })).toBeVisible();
	await context.close();
});
