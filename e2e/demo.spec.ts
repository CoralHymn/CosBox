import { expect, test, type Page } from '@playwright/test';

test.setTimeout(60_000);

async function expectScene(page: Page, title: string): Promise<void> {
	await expect(
		page.getByRole('region', { name: '当前导览章节' }).getByRole('heading', { name: title })
	).toBeVisible();
}

async function beginAndPause(page: Page): Promise<void> {
	await page.getByRole('button', { name: '开始三分钟导览' }).click();
	await expectScene(page, '一个会记住故事的工作台');
	await page.getByRole('button', { name: '暂停运镜' }).first().click();
}

async function continueScene(page: Page): Promise<void> {
	await page.locator('.director-primary').click();
}

test('桌面 Web：发布式导演层与真实 CosBox 六段流程', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/demo');
	await expect(page).toHaveURL(/\/\?demo=guided$/);
	await expect(page.getByRole('dialog', { name: 'CosBox 三分钟导览' })).toBeVisible();
	await page.waitForTimeout(800);
	await page.screenshot({ path: 'test-results/demo-v3-desktop-opening.png' });

	await beginAndPause(page);
	await page.screenshot({ path: 'test-results/demo-v3-desktop-start.png' });
	await continueScene(page);

	await expectScene(page, '先认识林夏，也认识她的世界');
	await expect(page.getByRole('heading', { name: '角色档案' })).toBeVisible();
	await page.locator('.app-rail [data-primary="world"]').click();
	await page.locator('.workspace-subnav [data-tab="world"]').click();
	await expect(page.getByRole('heading', { name: '世界书' })).toBeVisible();
	await page.screenshot({ path: 'test-results/demo-v3-desktop-world.png' });
	await continueScene(page);

	await expectScene(page, '一句话，世界就向前一步');
	await page.getByRole('button', { name: '填入示例' }).click();
	await expect(page.locator('[data-chat-input]')).toHaveValue('风把展板吹倒了');
	await page.getByRole('button', { name: '发送', exact: true }).click();
	await expect(page.locator('.observation-list .seen')).toContainText('工具与状态', {
		timeout: 10_000
	});
	await expect(
		page.locator('.stage-content, .mp-chat-main').getByText(/风从连廊灌进来/)
	).toBeVisible({
		timeout: 10_000
	});
	await expect(page.locator('.inspector')).toContainText('倒塌');
	await page.screenshot({ path: 'test-results/demo-v3-desktop-story.png' });
	await page
		.getByRole('region', { name: '当前导览章节' })
		.getByRole('button', { name: '记忆', exact: true })
		.click();
	await expect(page.getByRole('heading', { name: '长期记忆' })).toBeVisible();
	await expect(page.getByText('记忆在工作区内共享，不随对话分支回滚。')).toBeVisible();
	await expect(page.getByRole('heading', { name: '本地诊断' })).toBeVisible();
	await continueScene(page);

	await expectScene(page, '模型是能力，不是主角');
	await expect(page.getByRole('heading', { name: '连接提供商' })).toBeVisible();
	await page.getByRole('button', { name: /自定义提供商/ }).click();
	await expect(page.locator('#svc-protocol')).toBeVisible();
	await page.locator('#svc-protocol').click();
	for (const label of [
		'OpenAI Chat Completions',
		'OpenAI Responses',
		'Anthropic Messages',
		'Gemini Native'
	]) {
		await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
	}
	await page.getByRole('option', { name: 'Anthropic Messages', exact: true }).click();
	await page.locator('#svc-model').fill('guided-model');
	await page.getByRole('button', { name: '添加模型', exact: true }).click();
	const modelRow = page.locator('.editor-model-row').first();
	await expect(modelRow.getByRole('button', { name: '上下文', exact: true })).toHaveText('256k');
	await modelRow.getByRole('button', { name: '上下文', exact: true }).click();
	await page.getByRole('option', { name: '512k', exact: true }).click();
	await expect(modelRow.getByRole('button', { name: '上下文', exact: true })).toHaveText('512k');
	await expect(modelRow.getByRole('spinbutton', { name: '输出', exact: true })).toHaveValue('');
	await page.screenshot({ path: 'test-results/demo-v3-desktop-model.png' });
	await continueScene(page);

	await expectScene(page, '把工作台变成你的空间');
	await page.getByRole('button', { name: '琥珀沙漏', exact: true }).click();
	await page.getByRole('radio', { name: '浅色', exact: true }).first().click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await page.screenshot({ path: 'test-results/demo-v3-desktop-appearance.png' });
	await continueScene(page);

	await expectScene(page, '故事不只在桌面继续');
	await expect(page.getByRole('button', { name: '手机入口' })).toBeVisible();
	await page.getByRole('button', { name: '完成导览' }).click();
	await expect(page.getByRole('region', { name: '当前导览章节' })).toHaveCount(0);
	await expect(page.locator('[data-chat-input]')).toBeVisible();
});

test('手机 Web：导演层紧凑布局与真实移动端六段流程', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/demo');
	await expect(page).toHaveURL(/\/\?demo=guided$/);
	await expect(page.getByRole('dialog', { name: 'CosBox 三分钟导览' })).toBeVisible();
	await page.waitForTimeout(800);
	await page.screenshot({ path: 'test-results/demo-v3-mobile-opening.png' });

	await beginAndPause(page);
	await expect(page.locator('.mp-push-page[data-mobile-page="chat"]')).toBeVisible();
	await page.screenshot({ path: 'test-results/demo-v3-mobile-start.png' });
	await continueScene(page);

	await expectScene(page, '先认识林夏，也认识她的世界');
	await expect(page.getByRole('heading', { name: '角色档案' })).toBeVisible();
	await page.locator('.mp-tabbar [data-primary="world"]').click();
	await page.locator('.mobile-subnav [data-tab="world"]').click();
	await expect(page.getByRole('heading', { name: '世界书' })).toBeVisible();
	await continueScene(page);

	await expectScene(page, '一句话，世界就向前一步');
	await page.getByRole('button', { name: '填入示例' }).click();
	await expect(page.locator('[data-chat-input]')).toHaveValue('风把展板吹倒了');
	await page.getByRole('button', { name: '发送', exact: true }).click();
	await expect(page.locator('.observation-list .seen')).toContainText('工具与状态', {
		timeout: 10_000
	});
	await expect(
		page.locator('.stage-content, .mp-chat-main').getByText(/风从连廊灌进来/)
	).toBeVisible({
		timeout: 10_000
	});
	await page.getByRole('button', { name: '实时状态' }).click();
	await expect(page.getByRole('dialog', { name: '状态检视器' })).toContainText('倒塌');
	await page.getByRole('button', { name: '关闭状态检视器' }).click();
	await page.screenshot({ path: 'test-results/demo-v3-mobile-story.png' });
	await continueScene(page);

	await expectScene(page, '模型是能力，不是主角');
	await expect(page.getByRole('heading', { name: '连接提供商' })).toBeVisible();
	await page.getByRole('button', { name: /自定义提供商/ }).click();
	await expect(page.locator('#svc-protocol')).toBeVisible();
	await page.locator('#svc-protocol').click();
	await page.getByRole('option', { name: 'Gemini Native', exact: true }).click();
	await page.locator('#svc-model').fill('guided-model');
	await page.getByRole('button', { name: '添加模型', exact: true }).click();
	const modelRow = page.locator('.editor-model-row').first();
	await modelRow.getByRole('button', { name: '上下文', exact: true }).click();
	await page.getByRole('option', { name: '1M', exact: true }).click();
	await expect(modelRow.getByRole('button', { name: '上下文', exact: true })).toHaveText('1M');
	await page.screenshot({ path: 'test-results/demo-v3-mobile-model.png' });
	await continueScene(page);

	await expectScene(page, '把工作台变成你的空间');
	await page.getByRole('button', { name: '暗色网格', exact: true }).click();
	await page.getByRole('radio', { name: '浅色', exact: true }).first().click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await page.screenshot({ path: 'test-results/demo-v3-mobile-appearance.png' });
	await continueScene(page);

	await expectScene(page, '故事不只在桌面继续');
	await expect(page.getByRole('button', { name: '手机入口' })).toHaveCount(0);
	await page.getByRole('button', { name: '完成导览' }).click();
	await expect(page.getByRole('region', { name: '当前导览章节' })).toHaveCount(0);
	await expect(page.locator('.mp-push-page[data-mobile-page="chat"]')).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
		false
	);
});
