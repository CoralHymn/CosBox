import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace } from './utils';

test.beforeEach(async ({ page }) => {
	await page.addInitScript('window.__TAURI_INTERNALS__ = {};');
});

test('Tauri 桌面标题栏：工作区展示、侧栏开关、设置层级与管理入口', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	const titlebar = page.locator('.titlebar');
	await expect(titlebar).toBeVisible();
	await expect(page.locator('.titlebar-ws')).toContainText('默认工作区');
	await expect(page.locator('.titlebar .chip').first()).toBeVisible();
	await expect(page.locator('.titlebar').getByText('演示模式')).toBeVisible();
	await expect(page.locator('.titlebar').getByText(/快照/)).toBeVisible();
	await expect(page.locator('button.titlebar-ws')).toHaveCount(0);
	await page.locator('.titlebar-ws').click();
	await expect(page.getByRole('dialog', { name: '切换工作区' })).toHaveCount(0);

	const sidebarToggle = page.locator('.titlebar').getByRole('button', { name: '切换工作区侧栏' });
	const inspectorToggle = page.locator('.titlebar').getByRole('button', { name: '切换检视器' });
	await sidebarToggle.click();
	await expect(page.locator('.workspace-sidebar')).toHaveClass(/collapsed/);
	await sidebarToggle.click();
	await expect(page.locator('.workspace-sidebar')).not.toHaveClass(/collapsed/);
	await expect(inspectorToggle).toHaveAttribute('aria-pressed', 'true');
	await inspectorToggle.click();
	await expect(inspectorToggle).toHaveAttribute('aria-pressed', 'false');
	await expect(page.locator('.inspector')).not.toHaveClass(/open/);
	await inspectorToggle.click();
	await expect(page.locator('.inspector')).toHaveClass(/open/);

	// 设置浮层覆盖标题栏时窗口控制仍可点击。
	await page.locator('.app-rail [data-primary="settings"]').click();
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	await expect(page.locator('.settings-overlay')).toBeVisible();
	const minimize = page.getByRole('button', { name: '最小化' });
	await minimize.evaluate((el) => {
		el.addEventListener('click', () => el.setAttribute('data-clicked', 'true'), { once: true });
	});
	await minimize.click();
	await expect(minimize).toHaveAttribute('data-clicked', 'true');
	await settings.locator('.sm-close-btn').click();
	await expect(page.locator('.settings-overlay')).toHaveCount(0);

	// 右上角工作区入口打开真实管理弹层，新建后标题栏同步展示。
	await page.locator('.app-rail [data-primary="settings"]').click();
	await expect(settings).toBeVisible();
	const wsChip = settings.locator('.sm-topbar .sm-ws-chip');
	await expect(wsChip).toContainText('默认工作区');
	await wsChip.click();
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await expect(manager.getByPlaceholder('新工作区名称')).toBeVisible();
	await expect(manager.getByRole('button', { name: '导入 .cbox 为新工作区' })).toBeVisible();
	const defaultRow = manager.locator('.ws-row').filter({ hasText: '默认工作区' });
	await expect(defaultRow.getByRole('button', { name: '删除工作区' })).toBeDisabled();
	await manager.getByPlaceholder('新工作区名称').fill('第二');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(manager).toHaveCount(0);
	await expect(page.locator('.titlebar-ws')).toContainText('第二');

	await page.locator('.workspace-sidebar .ws-side-item').filter({ hasText: '默认工作区' }).click();
	await expect(page.locator('.titlebar-ws')).toContainText('默认工作区');

	await page.setViewportSize({ width: 800, height: 700 });
	await expect(page.locator('.titlebar-ws')).toBeVisible();
	await expect(titlebar.getByRole('button', { name: '最小化' })).toBeVisible();
	await expect(titlebar.getByRole('button', { name: '最大化/还原' })).toBeVisible();
	await expect(titlebar.getByRole('button', { name: '关闭' })).toBeVisible();
});
