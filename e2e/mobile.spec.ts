import { expect, test } from '@playwright/test';
import { APP_URL } from './utils';

// 移动端视口：微信式会话列表首屏、底部「对话/设置」栏、聊天沉浸页 + 「⋯」功能抽屉、无横向溢出
test.use({ viewport: { width: 390, height: 844 } });

test('移动端：会话列表首屏 + 底部标签栏 + 聊天沉浸页 + 功能抽屉 + 无横向溢出', async ({ page }) => {
	await page.goto(APP_URL);
	await expect(page.getByText('CosBox').first()).toBeVisible();

	// 首屏 = 工作区会话列表（微信式）：列表项与底部「对话/设置」标签栏。
	const listItem = page.locator('.ws-home-item').filter({ hasText: '默认工作区' });
	await expect(listItem).toBeVisible();
	await expect(page.getByRole('button', { name: '管理工作区' })).toBeVisible();
	const chatTab = page.locator('.mobile-home-tab', { hasText: '对话' });
	const settingsTab = page.locator('.mobile-home-tab', { hasText: '设置' });
	await expect(chatTab).toBeVisible();
	await expect(settingsTab).toBeVisible();
	// 移动端底部 5 个主导航入口。
	for (const label of ['角色', '世界', '记忆']) {
		await expect(page.locator('.mobile-home-tab', { hasText: label })).toBeVisible();
	}

	// 底部「设置」tab：分区菜单 → 全屏设置详情 → 返回。
	await settingsTab.click();
	await expect(page.locator('.mobile-settings-title')).toHaveText('设置');
	await expect(page.locator('.mobile-settings-group-label').first()).toBeVisible();
	await page.locator('.mobile-settings-item').first().click();
	await expect(page.getByText('模型服务管理')).toBeVisible();
	await page.getByRole('button', { name: '返回设置菜单' }).click();
	await expect(page.locator('.mobile-settings-title')).toBeVisible();
	await chatTab.click();
	await expect(listItem).toBeVisible();

	// 点头像打开头像编辑器（全屏形态），可直接关闭。
	await listItem.getByRole('button', { name: /编辑「默认工作区」的头像/ }).click();
	await expect(page.getByRole('dialog', { name: '编辑角色头像' })).toBeVisible();
	await page.getByRole('dialog', { name: '编辑角色头像' }).getByText('恢复默认').click();
	// 保存后回到列表（toast 提示头像已保存）。
	await expect(page.getByText('头像已保存')).toBeVisible();

	// 点会话进入聊天沉浸页：顶栏 = 返回 + 工作区名 + 「⋯」。
	await listItem.locator('.ws-home-main').click();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
	const chatHead = page.locator('.mobile-chat-head');
	await expect(chatHead).toBeVisible();
	await expect(chatHead).toContainText('默认工作区');
	await expect(chatHead).toContainText('周一 08:00');

	// 点标题（实时状态）打开底部 Sheet：与桌面一致的状态 / 衣柜日程 / 时间线 / 上下文。
	await page.getByRole('button', { name: '实时状态' }).click();
	const sheet = page.getByRole('dialog', { name: '状态检视器' });
	await expect(sheet).toBeVisible();
	for (const label of ['状态', '衣柜日程', '时间线', '上下文']) {
		await expect(sheet.getByRole('button', { name: label, exact: true })).toBeVisible();
	}
	await sheet.getByRole('button', { name: '状态', exact: true }).click();
	await expect(page.getByRole('heading', { name: '角色状态编辑器' })).toBeVisible();
	await sheet.getByRole('button', { name: '衣柜日程', exact: true }).click();
	await expect(sheet.getByRole('heading', { name: '衣柜日程' })).toBeVisible();
	await expect(sheet.getByText('晨会').first()).toBeVisible();
	await expect(sheet.getByRole('button', { name: '上衣：黑色卫衣' })).toBeVisible();
	await sheet.getByRole('button', { name: '时间线', exact: true }).click();
	await expect(sheet.getByRole('heading', { name: '版本与分支' })).toBeVisible();
	await sheet.getByRole('button', { name: '上下文', exact: true }).click();
	await expect(sheet.getByText('上下文用量（估算）')).toBeVisible();
	await sheet.getByRole('button', { name: '状态', exact: true }).click();
	await expect(page.getByRole('heading', { name: '角色状态编辑器' })).toBeVisible();
	await page.getByRole('button', { name: '关闭状态检视器' }).click();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();

	// 「⋯」打开功能抽屉：选「地点」进入功能页，顶栏返回箭头回到对话。
	await page.getByRole('button', { name: '功能菜单' }).click();
	const drawer = page.getByRole('dialog', { name: '功能菜单' });
	await expect(drawer).toBeVisible();
	await expect(drawer.getByText('角色与世界')).toBeVisible();
	await expect(drawer.getByRole('button', { name: '角色档案', exact: true })).toBeVisible();
	await expect(drawer.getByRole('button', { name: '地点', exact: true })).toBeVisible();
	await drawer.getByRole('button', { name: '地点', exact: true }).click();
	await expect(page.getByRole('heading', { name: '地点', exact: true })).toBeVisible();
	await page.getByRole('button', { name: '返回对话' }).click();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();

	// 聊天可用：发送消息并收到演示回复。
	await page.getByPlaceholder(/输入消息/).fill('你好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	// 工作区抽屉同样显示真实 lastMessagePreview。
	await page.getByRole('button', { name: '功能菜单' }).click();
	await page
		.getByRole('dialog', { name: '功能菜单' })
		.getByRole('button', { name: '切换工作区' })
		.click();
	const wsDrawer = page.getByRole('dialog', { name: '工作区列表' });
	await expect(wsDrawer).toBeVisible();
	await expect(wsDrawer.locator('.ws-side-preview').first()).toContainText('我在听');
	await wsDrawer.getByRole('button', { name: '关闭工作区列表' }).click();

	// 返回箭头回到会话列表，且列表预览更新为最近消息。
	await page.getByRole('button', { name: '返回会话列表' }).click();
	await expect(listItem).toBeVisible();
	await expect(listItem).toContainText('我在听');

	// 无横向溢出
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth > window.innerWidth
	);
	expect(overflow).toBe(false);
});

// Android 硬件返回键在 Tauri 里等价于 webView.goBack()，所以浏览器后退能覆盖同一条路径：
// 逐层退出设置详情 / 功能页 / 工作区，而不是一路退到桌面。
test('移动端：返回键逐层回退（设置详情 → 设置 → 会话列表，工作区 → 功能页 → 对话）', async ({
	page
}) => {
	await page.goto(APP_URL);
	const listItem = page.locator('.ws-home-item').filter({ hasText: '默认工作区' });
	await expect(listItem).toBeVisible();

	// 首屏：设置 tab → 全屏设置详情，返回键逐层退回会话列表。
	await page.locator('.mobile-home-tab', { hasText: '设置' }).click();
	await expect(page.locator('.mobile-settings-title')).toBeVisible();
	await page.locator('.mobile-settings-item').first().click();
	await expect(page.getByText('模型服务管理')).toBeVisible();

	await page.goBack();
	await expect(page.locator('.mobile-settings-title')).toBeVisible();
	await page.goBack();
	await expect(listItem).toBeVisible();

	// 进入工作区 → 「实时状态」底部 Sheet：返回键先关 Sheet 回对话，再回会话列表。
	await listItem.locator('.ws-home-main').click();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
	await page.getByRole('button', { name: '实时状态' }).click();
	await page
		.getByRole('dialog', { name: '状态检视器' })
		.getByRole('button', { name: '状态', exact: true })
		.click();
	await expect(page.getByRole('heading', { name: '角色状态编辑器' })).toBeVisible();

	await page.goBack();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();

	await page.goBack();
	await expect(listItem).toBeVisible();
});

test('移动端设置：分组搜索与空态', async ({ page }) => {
	await page.goto(APP_URL);
	await page.locator('.mobile-home-tab', { hasText: '设置' }).click();
	await expect(page.locator('.mobile-settings-title')).toHaveText('设置');
	const search = page.getByPlaceholder('搜索设置');
	await expect(search).toBeVisible();

	await search.fill('主题');
	await expect(page.locator('.mobile-settings-item')).toHaveCount(1);
	await expect(page.locator('.mobile-settings-item')).toContainText('主题与外观');
	await expect(page.locator('.mobile-settings-item').filter({ hasText: '模型服务' })).toHaveCount(0);

	await search.fill('不存在xyz');
	await expect(page.locator('.mobile-settings-empty')).toBeVisible();
	await expect(page.getByText('没有匹配的设置分组')).toBeVisible();

	await search.fill('');
	await expect(page.locator('.mobile-settings-item').first()).toContainText('模型服务');
});
