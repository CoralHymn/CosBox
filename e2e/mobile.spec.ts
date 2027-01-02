import { expect, test } from '@playwright/test';
import { APP_URL, chooseSelect } from './utils';

// 移动端视口：首屏为「对话」根 Tab 的工作区/对话列表，点击进入推送聊天页；设置等其余 Tab 为原生分页。
test.use({ viewport: { width: 390, height: 844 } });

test('移动端：对话根 Tab、推送聊天页、底部 Sheet、输入条与返回栈', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.goto(APP_URL);

	const sessions = page.locator('.mp-root-page[data-mobile-page="sessions"]');
	await expect(sessions).toBeVisible();
	await expect(page.locator('[data-chat-input]')).toHaveCount(0);
	await expect(page.locator('.mp-world-pill')).toContainText('默认工作区');
	await expect(page.locator('.mp-sess-row').first()).toContainText('默认工作区');
	await expect(page.locator('.mp-tabbar .mp-tab')).toHaveCount(5);
	await expect(page.locator('.mp-tabbar .mp-tab[data-primary="chat"]')).toHaveClass(/active/);

	// 列表搜索：无匹配时显示空态，清空后恢复。
	const sessionSearch = sessions.getByPlaceholder('搜索对话或工作区…');
	await sessionSearch.fill('不存在xyz');
	await expect(sessions.getByText('没有匹配的工作区')).toBeVisible();
	await sessionSearch.fill('');
	await expect(page.locator('.mp-sess-row').first()).toBeVisible();

	// 点击会话行进入推送聊天页。
	await page.locator('.mp-sess-row').first().click();
	const chatPage = page.locator('.mp-push-page[data-mobile-page="chat"]');
	await expect(chatPage).toBeVisible();
	await expect(page.getByRole('button', { name: '返回对话' })).toBeVisible();
	await expect(chatPage.locator('.mp-chat-head-title')).toHaveText('默认工作区');
	await expect(page.locator('.mp-tabbar')).toHaveCount(0);

	// 移动端 Enter 只换行不发送；只有发送按钮可以发送。
	const input = page.locator('.mp-comp-input');
	await expect(input).toBeVisible();
	await input.fill('第一行');
	await input.press('Enter');
	await input.type('第二行');
	await expect(input).toHaveValue('第一行\n第二行');
	await expect(page.locator('.messages .message-row')).toHaveCount(0);
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages .message-row').first()).toContainText('第一行');
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	// 「+」菜单只保留模型切换与联网增强。
	await page.getByRole('button', { name: '更多操作' }).click();
	await expect(page.getByRole('menuitem', { name: '改状态' })).toHaveCount(0);
	await expect(page.getByRole('menuitem', { name: '+30分钟' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: '切换模型' })).toBeVisible();
	await page.getByRole('button', { name: '切换模型' }).click();
	await expect(page.getByRole('dialog', { name: '切换模型' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menuitem', { name: '联网增强' })).toBeVisible();

	await page.getByRole('button', { name: '实时状态' }).click();
	const sheet = page.getByRole('dialog', { name: '状态检视器' });
	await expect(sheet).toBeVisible();
	for (const label of ['状态', '衣柜', '时间线', '上下文']) {
		await expect(sheet.getByRole('radio', { name: label, exact: true })).toBeVisible();
	}
	await sheet.getByRole('radio', { name: '衣柜', exact: true }).click();
	await expect(sheet.getByRole('heading', { name: '衣柜日程' })).toBeVisible();
	await sheet.getByRole('radio', { name: '时间线', exact: true }).click();
	await expect(sheet.getByRole('heading', { name: '版本与分支' })).toBeVisible();
	await sheet.getByRole('radio', { name: '上下文', exact: true }).click();
	await expect(sheet.locator('.ctxp')).toBeVisible();
	await expect(sheet.locator('.wsp')).toBeVisible();

	// 返回键：先关底部 Sheet，再退出聊天页回到会话列表。
	await page.goBack();
	await expect(sheet).toHaveCount(0);
	await expect(chatPage).toBeVisible();
	await page.goBack();
	await expect(sessions).toBeVisible();
	await expect(page.locator('.mp-tabbar .mp-tab[data-primary="chat"]')).toHaveClass(/active/);

	// 工作区胶囊 → 管理工作区弹层。
	await page.locator('.mp-world-pill').click();
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await expect(manager.locator('.ws-row').filter({ hasText: '默认工作区' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(manager).toHaveCount(0);
	expect(errors).toEqual([]);
});

test('移动端：状态 Sheet 可拖动并下滑关闭', async ({ page }) => {
	await page.goto(APP_URL);
	await page.locator('.mp-sess-row').first().click();
	await page.getByRole('button', { name: '实时状态' }).click();
	let sheet = page.getByRole('dialog', { name: '状态检视器' });
	await expect(sheet).toBeVisible();

	const grab = await page.locator('.mp-sheet-grab').boundingBox();
	expect(grab).not.toBeNull();
	await page.mouse.move(grab!.x + grab!.width / 2, grab!.y + grab!.height / 2);
	await page.mouse.down();
	await page.mouse.move(grab!.x + grab!.width / 2, grab!.y + grab!.height / 2 + 600, {
		steps: 8
	});
	await page.mouse.up();
	await expect(sheet).toHaveCount(0);

	await page.getByRole('button', { name: '实时状态' }).click();
	sheet = page.getByRole('dialog', { name: '状态检视器' });
	await expect(sheet).toBeVisible();
	await page.locator('.mp-sheet-grab').click();
	await expect(sheet).toHaveCount(0);
});

test('移动端：设置根 Tab 原生分组列表与独立详情页', async ({ page }) => {
	await page.goto(APP_URL);
	await expect(page.locator('.mp-root-page[data-mobile-page="sessions"]')).toBeVisible();

	await page.locator('.mp-tabbar .mp-tab[data-primary="settings"]').click();
	const settingsPage = page.locator('.mp-root-page[data-mobile-page="settings"]');
	await expect(settingsPage).toBeVisible();
	await expect(page.locator('.mp-tabbar')).toBeVisible();
	await expect(settingsPage.locator('.mp-set-row').first()).toContainText('模型服务');

	const search = settingsPage.getByPlaceholder('搜索设置');
	await search.fill('主题');
	await expect(settingsPage.getByRole('option', { name: /主题目录/ })).toBeVisible();
	await search.fill('不存在xyz');
	await expect(settingsPage.getByText('没有匹配的设置项')).toBeVisible();
	await search.fill('');
	await expect(settingsPage.locator('.mp-set-row').first()).toContainText('模型服务');

	await settingsPage.locator('.mp-set-row[data-section="model"]').click();
	const detail = page.locator('.mp-push-page[data-mobile-page="settings-detail"]');
	await expect(detail).toBeVisible();
	await expect(detail.locator('.mp-header-title')).toHaveText('模型服务');
	await expect(page.locator('.mp-tabbar')).toHaveCount(0);
	await expect(detail.getByRole('button', { name: '返回设置' })).toBeVisible();

	await page.goBack();
	await expect(settingsPage).toBeVisible();
	await page.goBack();
	await expect(page.locator('.mp-root-page[data-mobile-page="sessions"]')).toBeVisible();
	await expect(page.locator('.mp-tabbar .mp-tab[data-primary="chat"]')).toHaveClass(/active/);

	await page.locator('.mp-tabbar .mp-tab[data-primary="settings"]').click();
	await settingsPage.locator('.mp-set-row[data-section="monitor"]').click();
	await expect(detail).toBeVisible();
	await expect(detail.locator('.mp-header-title')).toHaveText('统计');
	await detail.getByRole('button', { name: '返回设置' }).click();
	await expect(settingsPage).toBeVisible();
});

test('移动端：角色/世界/记忆根 Tab 使用移动容器与底部导航', async ({ page }) => {
	await page.goto(APP_URL);
	const sessions = page.locator('.mp-root-page[data-mobile-page="sessions"]');
	await expect(sessions).toBeVisible();

	await page.locator('.mp-tabbar .mp-tab[data-primary="characters"]').click();
	const characters = page.locator('.mp-root-page[data-mobile-page="characters"]');
	await expect(characters).toBeVisible();
	await expect(page.locator('.mp-tabbar .mp-tab[data-primary="characters"]')).toHaveClass(/active/);
	await page.locator('.mp-root-page .workspace-subnav [data-tab="state"]').click();
	await expect(page.getByRole('heading', { name: '角色状态编辑器' })).toBeVisible();
	await expect(page.locator('#outfit-top')).toBeVisible();
	await chooseSelect(page, '#outfit-top', '黑色卫衣');
	await expect(page.locator('.mp-root-page .workspace-subnav [data-tab="state"]')).toHaveClass(
		/active/
	);

	await page.locator('.mp-tabbar .mp-tab[data-primary="world"]').click();
	const world = page.locator('.mp-root-page[data-mobile-page="world"]');
	await expect(world).toBeVisible();
	await expect(page.locator('.mp-tabbar .mp-tab[data-primary="world"]')).toHaveClass(/active/);
	await expect(world.locator('.workspace-subnav')).toBeVisible();

	await page.locator('.mp-tabbar .mp-tab[data-primary="memory"]').click();
	const memory = page.locator('.mp-root-page[data-mobile-page="memory"]');
	await expect(memory).toBeVisible();

	await page.goBack();
	await expect(sessions).toBeVisible();
	await expect(page.locator('.mp-tabbar .mp-tab[data-primary="chat"]')).toHaveClass(/active/);
});
