import { expect, test } from '@playwright/test';
import { APP_URL } from './utils';

// 移动端视口：启动直接进入工作区聊天页，无工作区选择页；功能抽屉 + 底部标签栏 + 只读状态 Sheet + 设置悬浮窗。
test.use({ viewport: { width: 390, height: 844 } });

test('移动端：自动进入工作区 + 功能抽屉 + 只读检视器 + 设置悬浮窗 + 角色状态编辑 + 无横向溢出', async ({
	page
}) => {
	await page.goto(APP_URL);
	// 启动即进入默认工作区：不再有工作区选择页/会话列表首屏。
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
	await expect(page.locator('.home')).toHaveCount(0);
	await expect(page.locator('.ws-home-item')).toHaveCount(0);
	await expect(page.getByText('选择一个工作区开始')).toHaveCount(0);
	await expect(page.getByRole('button', { name: '退出到工作区选择' })).toHaveCount(0);

	// 聊天沉浸页顶栏 = 工作区标题（实时状态）+ 功能菜单；根界面没有返回选择页按钮。
	const chatHead = page.locator('.mobile-chat-head');
	await expect(chatHead).toBeVisible();
	await expect(chatHead).toContainText('默认工作区');
	await expect(chatHead).toContainText('周一 08:00');
	await expect(page.getByRole('button', { name: '返回会话列表' })).toHaveCount(0);

	// 「⋯」打开功能抽屉：角色与世界分组包含状态编辑；选「地点」进入功能页。
	await page.getByRole('button', { name: '功能菜单' }).click();
	const drawer = page.getByRole('dialog', { name: '功能菜单' });
	await expect(drawer).toBeVisible();
	await expect(drawer.getByText('角色与世界')).toBeVisible();
	await expect(drawer.getByRole('button', { name: '角色档案', exact: true })).toBeVisible();
	await expect(drawer.getByRole('button', { name: '状态编辑', exact: true })).toBeVisible();
	await drawer.getByRole('button', { name: '地点', exact: true }).click();
	await expect(page.getByRole('heading', { name: '地点', exact: true })).toBeVisible();
	// 功能页出现底部 5 个主导航入口。
	for (const label of ['对话', '角色', '世界', '记忆', '设置']) {
		await expect(page.locator('.mobile-home-tab', { hasText: label })).toBeVisible();
	}

	// 底部「设置」打开悬浮窗（覆盖主界面，主界面仍保留挂载）。
	await page.locator('.mobile-home-tab', { hasText: '设置' }).click();
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	await expect(settings.locator('.mobile-settings-title')).toHaveText('设置');
	await expect(settings.locator('.mobile-settings-group-label').first()).toBeVisible();
	await expect(settings.locator('.mobile-settings-head .sm-ws-chip')).toContainText('默认工作区');
	await expect(page.locator('.mobile-feature-content')).toBeAttached();
	await expect(page.getByRole('heading', { name: '地点', exact: true })).toBeAttached();

	// 分组菜单 → 钻取详情 → 返回菜单 → 关闭悬浮窗，主界面仍是地点页。
	await settings.locator('.mobile-settings-item').first().click();
	await expect(page.getByText('模型服务管理')).toBeVisible();
	await page.getByRole('button', { name: '返回设置菜单' }).click();
	await expect(settings.locator('.mobile-settings-title')).toHaveText('设置');
	await settings.getByRole('button', { name: '关闭设置' }).click();
	await expect(settings).toHaveCount(0);
	await expect(page.getByRole('heading', { name: '地点', exact: true })).toBeVisible();

	// 设置右上角工作区入口 → 真实管理工作区弹层；头像编辑在移动端全屏且可保存。
	await page.locator('.mobile-home-tab', { hasText: '设置' }).click();
	await settings.locator('.mobile-settings-head .sm-ws-chip').click();
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	const defaultRow = manager.locator('.ws-row').filter({ hasText: '默认工作区' });
	await expect(defaultRow.getByRole('button', { name: '重命名' })).toBeVisible();
	await defaultRow.getByRole('button', { name: /编辑「默认工作区」的头像/ }).click();
	const avatarDialog = page.getByRole('dialog', { name: '编辑角色头像' });
	await expect(avatarDialog).toBeVisible();
	await avatarDialog.getByText('恢复默认').click();
	await expect(page.getByText('头像已保存')).toBeVisible();
	await expect(manager).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(manager).toHaveCount(0);
	await expect(settings).toBeVisible();
	await settings.getByRole('button', { name: '关闭设置' }).click();
	await expect(settings).toHaveCount(0);

	// 返回对话并发送消息。
	await page.getByRole('button', { name: '返回对话' }).click();
	await page.getByPlaceholder(/输入消息/).fill('你好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	// 点标题（实时状态）打开底部 Sheet：状态/衣柜日程只读，时间线/上下文保留。
	await page.getByRole('button', { name: '实时状态' }).click();
	const sheet = page.getByRole('dialog', { name: '状态检视器' });
	await expect(sheet).toBeVisible();
	for (const label of ['状态', '衣柜日程', '时间线', '上下文']) {
		await expect(sheet.getByRole('button', { name: label, exact: true })).toBeVisible();
	}
	await sheet.getByRole('button', { name: '状态', exact: true }).click();
	await expect(sheet.getByText('场景与时间')).toBeVisible();
	await expect(sheet.getByText('当前穿着', { exact: true })).toBeVisible();
	await expect(sheet.getByRole('heading', { name: '角色状态编辑器' })).toHaveCount(0);
	await expect(
		sheet.locator('.inspector-body input, .inspector-body select, .inspector-body button')
	).toHaveCount(0);
	await sheet.getByRole('button', { name: '衣柜日程', exact: true }).click();
	await expect(sheet.getByRole('heading', { name: '衣柜日程' })).toBeVisible();
	await expect(sheet.getByText('晨会').first()).toBeVisible();
	await expect(sheet.getByRole('heading', { name: '衣柜预设' })).toBeVisible();
	await expect(
		sheet.locator('.inspector-body input, .inspector-body select, .inspector-body button')
	).toHaveCount(0);
	await sheet.getByRole('button', { name: '时间线', exact: true }).click();
	await expect(sheet.getByRole('heading', { name: '版本与分支' })).toBeVisible();
	await sheet.getByRole('button', { name: '上下文', exact: true }).click();
	await expect(sheet.getByText('上下文用量（估算）')).toBeVisible();
	await page.getByRole('button', { name: '关闭状态检视器' }).click();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();

	// 完整状态编辑在角色二级页面：角色档案 → 状态 → 可编辑并生成快照。
	await page.getByRole('button', { name: '功能菜单' }).click();
	await page
		.getByRole('dialog', { name: '功能菜单' })
		.getByRole('button', { name: '角色档案', exact: true })
		.click();
	await expect(page.getByRole('heading', { name: '角色档案' })).toBeVisible();
	await expect(
		page.locator('.character-capabilities').getByRole('button', { name: '状态', exact: true })
	).toHaveCount(0);
	await page.locator('.mobile-subnav [data-tab="state"]').click();
	await expect(page.getByRole('heading', { name: '角色状态编辑器' })).toBeVisible();
	await expect(page.locator('#outfit-top')).toBeVisible();
	await page.locator('#outfit-top').selectOption('黑色卫衣');
	await expect(page.locator('.mobile-subnav [data-tab="state"]')).toHaveClass(/active/);
	await page.getByRole('button', { name: '返回对话' }).click();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();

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

	// 无横向溢出
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth > window.innerWidth
	);
	expect(overflow).toBe(false);
});

// Android 硬件返回键在 Tauri 里等价于 webView.goBack()，所以浏览器后退能覆盖同一条路径：
// 逐层退出设置钻取 / 设置悬浮窗 / 功能页 / Sheet，最后回到聊天根界面，不会回到选择页。
test('移动端：返回键逐层回退到聊天根界面，不返回工作区选择页', async ({ page }) => {
	await page.goto(APP_URL);
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();

	// 功能页（1 层）→ 设置悬浮窗（+1）→ 设置详情（+1）。
	await page.getByRole('button', { name: '功能菜单' }).click();
	await page
		.getByRole('dialog', { name: '功能菜单' })
		.getByRole('button', { name: '地点', exact: true })
		.click();
	await expect(page.getByRole('heading', { name: '地点', exact: true })).toBeVisible();

	await page.locator('.mobile-home-tab', { hasText: '设置' }).click();
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	await settings.locator('.mobile-settings-item').first().click();
	await expect(page.getByText('模型服务管理')).toBeVisible();

	await page.goBack();
	await expect(settings.locator('.mobile-settings-title')).toHaveText('设置');
	await page.goBack();
	await expect(settings).toHaveCount(0);
	await expect(page.getByRole('heading', { name: '地点', exact: true })).toBeVisible();
	await page.goBack();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
	await expect(page.getByText('选择一个工作区开始')).toHaveCount(0);

	// 「实时状态」底部 Sheet：返回键先关 Sheet 回对话。
	await page.getByRole('button', { name: '实时状态' }).click();
	await expect(page.getByRole('dialog', { name: '状态检视器' })).toBeVisible();
	await page.goBack();
	await expect(page.getByRole('dialog', { name: '状态检视器' })).toHaveCount(0);
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();

	// 角色状态编辑页：返回键回对话根界面。
	await page.getByRole('button', { name: '功能菜单' }).click();
	await page
		.getByRole('dialog', { name: '功能菜单' })
		.getByRole('button', { name: '状态编辑', exact: true })
		.click();
	await expect(page.getByRole('heading', { name: '角色状态编辑器' })).toBeVisible();
	await page.goBack();
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
	await expect(page.getByRole('button', { name: '返回会话列表' })).toHaveCount(0);
});

test('移动端设置悬浮窗：分组搜索与空态', async ({ page }) => {
	await page.goto(APP_URL);
	await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
	// 从功能菜单「系统 → 设置」打开浮动设置窗。
	await page.getByRole('button', { name: '功能菜单' }).click();
	await page
		.getByRole('dialog', { name: '功能菜单' })
		.getByRole('button', { name: '设置', exact: true })
		.click();
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	await expect(settings.locator('.mobile-settings-title')).toHaveText('设置');
	const search = settings.getByPlaceholder('搜索设置');
	await expect(search).toBeVisible();

	await search.fill('主题');
	await expect(settings.locator('.mobile-settings-item')).toHaveCount(1);
	await expect(settings.locator('.mobile-settings-item')).toContainText('主题与外观');
	await expect(settings.locator('.mobile-settings-item').filter({ hasText: '模型服务' })).toHaveCount(
		0
	);

	await search.fill('不存在xyz');
	await expect(settings.locator('.mobile-settings-empty')).toBeVisible();
	await expect(settings.getByText('没有匹配的设置分组')).toBeVisible();

	await search.fill('');
	await expect(settings.locator('.mobile-settings-item').first()).toContainText('模型服务');
});
