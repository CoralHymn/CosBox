import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace } from './utils';

// 注入 Tauri 桌面环境标识：isTauri() 为 true，UA 不含 Android → 自定义标题栏模式。
test.beforeEach(async ({ page }) => {
	await page.addInitScript('window.__TAURI_INTERNALS__ = {};');
});

test('Tauri 桌面：标题栏仅展示当前工作区与状态，侧栏是唯一切换/管理入口', async ({ page }) => {
	await page.goto(APP_URL);
	// 标题栏：40px，只含当前工作区展示、状态信息、窗口控制。
	const titlebarBox = await page.locator('.titlebar').boundingBox();
	expect(titlebarBox).not.toBeNull();
	expect(titlebarBox!.height).toBe(40);
	await expect(page.getByRole('button', { name: '最小化' })).toBeVisible();
	await expect(page.getByRole('button', { name: '最大化/还原' })).toBeVisible();
	await expect(page.getByRole('button', { name: '关闭' })).toBeVisible();
	// 标题栏工作区展示不是按钮，也没有下拉箭头。
	expect(await page.locator('.titlebar-ws').evaluate((el) => el.tagName)).toBe('DIV');
	await expect(page.locator('button.titlebar-ws')).toHaveCount(0);
	await expect(page.locator('.titlebar .titlebar-caret')).toHaveCount(0);

	// 初始界面占满标题栏以下的空间。
	const homeBox = await page.locator('.home').boundingBox();
	expect(homeBox).not.toBeNull();
	expect(homeBox!.height).toBeGreaterThan(500);

	await enterDefaultWorkspace(page);

	// 进入工作区后：不再有独立 54px 顶栏，状态 chips 并入标题栏，
	// 内容区占满剩余空间（回归护栏：曾被压成 54px 细条）。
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

	// 侧栏是唯一切换与管理入口：管理弹层保留新建/导入/重命名/复制/删除/导出/头像编辑。
	const sidebarSwitch = page.locator('.workspace-sidebar .nav-workspace-switch');
	await expect(sidebarSwitch).toBeVisible();
	await expect(sidebarSwitch).toContainText('默认工作区');
	await sidebarSwitch.click();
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

	// 在侧栏管理弹层新建工作区 → 自动进入，标题栏仅同步展示新工作区名。
	await manager.getByPlaceholder('新工作区名称').fill('第二');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(manager).toHaveCount(0);
	await expect(page.locator('.titlebar-ws')).toContainText('第二');

	// 侧栏列表切换回默认工作区，标题栏展示同步更新。
	const sidebarList = page.locator('.workspace-sidebar .ws-side-list');
	await sidebarList.locator('.ws-side-item').filter({ hasText: '默认工作区' }).click();
	await expect(page.locator('.titlebar-ws')).toContainText('默认工作区');
	await expect(page.locator('.titlebar-ws')).not.toContainText('第二');
});

test('Tauri 桌面不初始化示例剧本：已有示例工作区只作为普通工作区展示', async ({ browser }) => {
	const baseURL = test.info().project.use.baseURL;
	const context = await browser.newContext({ baseURL });
	const web = await context.newPage();
	// 先在 Web 环境生成示例工作区数据。
	await web.goto('/');
	await expect(web.getByText('一个会记住角色此刻处境的叙事引擎')).toBeVisible();
	await web.getByRole('button', { name: '开始 3 分钟体验' }).click();
	await web.getByRole('button', { name: '跳过导览' }).click();
	await expect(web.getByText('演示剧本')).toBeVisible();

	// 同一份本地数据在 Tauri 桌面环境重新打开：不自动进入、不弹介绍、不显示演示 Dock。
	await context.addInitScript('window.__TAURI_INTERNALS__ = {};');
	await web.reload();
	await expect(web.locator('.home')).toBeVisible();
	await expect(web.locator('.titlebar')).toBeVisible();
	await expect(web.getByText('一个会记住角色此刻处境的叙事引擎')).toHaveCount(0);
	await expect(web.locator('.ws-row').filter({ hasText: '示例：校庆前夜' })).toBeVisible();
	await expect(web.locator('.ws-row').filter({ hasText: '默认工作区' })).toBeVisible();

	await web.locator('.ws-enter').filter({ hasText: '示例：校庆前夜' }).click();
	await expect(web.locator('.titlebar .chip').first()).toContainText('周五 18:40');
	await expect(web.getByText('演示剧本')).toHaveCount(0);
	await context.close();
});
