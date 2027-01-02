import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings, openWorkspaceManager } from './utils';

test('@smoke 启动自动进入默认工作区，新建与切换工作区数据隔离', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await expect(page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')).toHaveText(
		'默认工作区'
	);

	await page.locator('[data-chat-input]').fill('只属于默认工作区');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();
	await expect(page.locator('.ws-side-item.active .ws-side-preview')).toContainText('我在听');

	await openWorkspaceManager(page);
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await manager.getByPlaceholder('新工作区名称').fill('新故事');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(manager).toHaveCount(0);
	await expect(page.locator('.settings-modal')).toHaveCount(0);
	await expect(page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')).toHaveText(
		'新故事'
	);
	await expect(page.locator('.message.user').filter({ hasText: '只属于默认工作区' })).toHaveCount(
		0
	);

	await page.locator('.workspace-sidebar .ws-side-item').filter({ hasText: '默认工作区' }).click();
	await expect(page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')).toHaveText(
		'默认工作区'
	);
	await expect(page.locator('.message.user').filter({ hasText: '只属于默认工作区' })).toHaveCount(
		1
	);
});

test('工作区管理：重命名、复制与删除非当前工作区', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.locator('[data-chat-input]').fill('复制前的对话');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	await openWorkspaceManager(page);
	let manager = page.getByRole('dialog', { name: '管理工作区' });
	const row = manager.locator('.ws-row').filter({ hasText: '默认工作区' });
	await row.getByRole('button', { name: '重命名' }).click();
	await manager.locator('.ws-row .ws-edit input').fill('改名后');
	await manager.locator('.ws-row .ws-edit').getByRole('button', { name: '保存' }).click();
	await expect(manager.locator('.ws-row').filter({ hasText: '改名后' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(manager).toHaveCount(0);
	await expect(page.locator('.settings-modal .sm-ws-chip')).toContainText('改名后');
	await page.locator('.settings-modal .sm-close-btn').click();
	await expect(page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')).toHaveText(
		'改名后'
	);

	await openWorkspaceManager(page);
	manager = page.getByRole('dialog', { name: '管理工作区' });
	await manager
		.locator('.ws-row')
		.filter({ hasText: '改名后' })
		.getByRole('button', { name: '复制工作区' })
		.click();
	await expect(page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')).toHaveText(
		'改名后 副本'
	);
	await expect(page.locator('.message.user').filter({ hasText: '复制前的对话' })).toHaveCount(1);

	await openWorkspaceManager(page);
	manager = page.getByRole('dialog', { name: '管理工作区' });
	await manager.getByPlaceholder('新工作区名称').fill('待删除');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')).toHaveText(
		'待删除'
	);
	await page.locator('.workspace-sidebar .ws-side-item').filter({ hasText: '改名后 副本' }).click();
	await expect(page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')).toHaveText(
		'改名后 副本'
	);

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
	await page.locator('[data-chat-input]').fill('导出前的对话');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	await openSettings(page, 'data');
	const downloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: '导出工作区' }).click();
	const download = await downloadPromise;
	const filePath = await download.path();

	await page.locator('.settings-modal .sm-topbar .sm-ws-chip').click();
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await manager.locator('input[type="file"]').setInputFiles(filePath!);
	await expect(page.locator('.workspace-sidebar .ws-side-item.active .ws-side-title')).toHaveText(
		'默认工作区 2'
	);
	await expect(page.locator('.message.user').filter({ hasText: '导出前的对话' })).toHaveCount(1);
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();
});

test('@smoke 存储标记存在但工作区注册表为空时进入恢复页，不静默首启', async ({ page }) => {
	await page.addInitScript(() => window.localStorage.setItem('cosbox.storage.initialized', '1'));
	await page.goto(APP_URL);
	await expect(page.getByRole('heading', { name: '需要恢复工作区' })).toBeVisible();
	await expect(page.getByRole('button', { name: '选择 .cbox 备份' })).toBeVisible();
	await expect(page.locator('.workspace-sidebar')).toHaveCount(0);
	await expect(page.getByText('默认工作区')).toHaveCount(0);
});
