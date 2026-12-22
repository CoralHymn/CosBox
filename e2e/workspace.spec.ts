import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings, openWorkspaceManager } from './utils';

test('启动自动进入默认工作区；新建工作区在原工作区之外隔离数据', async ({ page }) => {
	await page.goto(APP_URL);
	// 启动即进入工作区：不再出现工作区选择页或退出入口。
	await enterDefaultWorkspace(page);
	await expect(page.locator('.home')).toHaveCount(0);
	await expect(page.locator('.ws-enter')).toHaveCount(0);
	await expect(page.getByText('选择一个工作区开始')).toHaveCount(0);
	await expect(page.getByRole('button', { name: '退出到工作区选择' })).toHaveCount(0);
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('默认工作区');

	// 默认工作区先留一条消息。
	await page.getByPlaceholder(/输入消息/).fill('只属于默认工作区');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();
	// 侧栏展示真实 lastMessagePreview，而非占位文案。
	await expect(page.locator('.ws-side-item.active .ws-side-preview')).toContainText(
		'我在听'
	);

	// 设置浮层右上角工作区入口 → 真实管理工作区弹层 → 新建并进入。
	await openWorkspaceManager(page);
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await manager.getByPlaceholder('新工作区名称').fill('新故事');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(manager).toHaveCount(0);
	await expect(page.locator('.settings-modal')).toHaveCount(0);
	await expect(page.locator('.chip').first()).toContainText('周一 08:00');
	// 新工作区没有旧消息。
	await expect(page.locator('.message.user').filter({ hasText: '只属于默认工作区' })).toHaveCount(
		0
	);
	await expect(page.getByText('开始一段新的故事吧')).toBeVisible();
	// 侧栏当前项显示新工作区名。
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('新故事');
});

test('工作区切换：侧栏列表直接切换，数据互相隔离', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.getByPlaceholder(/输入消息/).fill('只属于默认工作区');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	// 设置右上角入口 → 新建「第二」→ 自动进入。
	await openWorkspaceManager(page);
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await manager.getByPlaceholder('新工作区名称').fill('第二');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('第二');
	await expect(page.locator('.message.user').filter({ hasText: '只属于默认工作区' })).toHaveCount(
		0
	);

	// 侧栏列表切回默认：消息还在。
	await page
		.locator('.workspace-sidebar .ws-side-item')
		.filter({ hasText: '默认工作区' })
		.click();
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('默认工作区');
	await expect(page.locator('.message.user').filter({ hasText: '只属于默认工作区' })).toHaveCount(
		1
	);
});

test('重命名工作区', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openWorkspaceManager(page);
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	const row = manager.locator('.ws-row').filter({ hasText: '默认工作区' });
	await row.getByRole('button', { name: '重命名' }).click();
	// 进入编辑态后行内只剩 input（input 的值不参与 hasText 匹配），改用编辑区定位。
	const editInput = manager.locator('.ws-row .ws-edit input');
	await editInput.fill('改名后');
	await manager.locator('.ws-row .ws-edit').getByRole('button', { name: '保存' }).click();
	await expect(manager.locator('.ws-row').filter({ hasText: '改名后' })).toBeVisible();
	await expect(manager).toHaveCount(1);
	// 关闭管理弹层后回到设置浮层：右上角工作区入口同步新名称。
	await page.keyboard.press('Escape');
	await expect(manager).toHaveCount(0);
	await expect(page.locator('.settings-modal .sm-ws-chip')).toContainText('改名后');
	await page.locator('.settings-modal .sm-close-btn').click();
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('改名后');
});

test('复制工作区：副本包含原对话并自动切换', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.getByPlaceholder(/输入消息/).fill('复制前的对话');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	await openWorkspaceManager(page);
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await manager
		.locator('.ws-row')
		.filter({ hasText: '默认工作区' })
		.getByRole('button', { name: '复制工作区' })
		.click();
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('默认工作区 副本');
	await expect(page.locator('.message.user').filter({ hasText: '复制前的对话' })).toHaveCount(1);
});

test('删除非当前工作区', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	// 新建「待删除」（当前），再切回默认。
	await openWorkspaceManager(page);
	let manager = page.getByRole('dialog', { name: '管理工作区' });
	await manager.getByPlaceholder('新工作区名称').fill('待删除');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('待删除');
	await page
		.locator('.workspace-sidebar .ws-side-item')
		.filter({ hasText: '默认工作区' })
		.click();
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('默认工作区');

	// 删除「待删除」：确认弹窗 → 列表移除。
	await openWorkspaceManager(page);
	manager = page.getByRole('dialog', { name: '管理工作区' });
	await manager
		.locator('.ws-row')
		.filter({ hasText: '待删除' })
		.getByRole('button', { name: '删除工作区' })
		.click();
	const confirmation = page.getByRole('alertdialog', { name: '删除工作区' });
	await expect(confirmation).toBeVisible();
	await confirmation.getByRole('button', { name: '删除工作区' }).click();
	await expect(manager.locator('.ws-row').filter({ hasText: '待删除' })).toHaveCount(0);
});

test('导出 .cbox 并导入为新工作区', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.getByPlaceholder(/输入消息/).fill('导出前的对话');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	// 设置 → 工作区与同步 → 导出当前工作区（浏览器下载）。
	await openSettings(page, 'data');
	const downloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: '导出工作区' }).click();
	const download = await downloadPromise;
	const filePath = await download.path();

	// 设置右上角工作区入口 → 管理弹层导入为新工作区（名称冲突 → 自动追加编号）。
	await page.locator('.settings-modal .sm-topbar .sm-ws-chip').click();
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await manager.locator('input[type="file"]').setInputFiles(filePath!);
	await expect(
		page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')
	).toHaveText('默认工作区 2');
	// 导入后落在对话页，用户消息与回复完整。
	await expect(page.locator('.message.user').filter({ hasText: '导出前的对话' })).toHaveCount(1);
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();
});

test('存储标记存在但工作区注册表为空时进入恢复页，不静默首启', async ({ page }) => {
	await page.addInitScript(() => window.localStorage.setItem('cosbox.storage.initialized', '1'));
	await page.goto(APP_URL);
	await expect(page.getByRole('heading', { name: '需要恢复工作区' })).toBeVisible();
	await expect(page.getByRole('button', { name: '选择 .cbox 备份' })).toBeVisible();
	await expect(page.locator('.workspace-sidebar')).toHaveCount(0);
	await expect(page.getByText('默认工作区')).toHaveCount(0);
});
