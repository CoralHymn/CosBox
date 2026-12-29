import { expect, test, type Page } from '@playwright/test';

async function enterDemo(page: Page): Promise<void> {
	await page.goto('/?demo=guided');
	await page.getByRole('button', { name: '直接进入工作台' }).click();
	await expect(page.locator('.message-row')).toHaveCount(5);
}

async function expectAssistantFlow(page: Page): Promise<void> {
	const style = await page
		.locator('.message-row.assistant .message')
		.first()
		.evaluate((element) => {
			const computed = getComputedStyle(element);
			return {
				background: computed.backgroundColor,
				border: computed.borderTopWidth,
				shadow: computed.boxShadow
			};
		});
	expect(style.background).toBe('rgba(0, 0, 0, 0)');
	expect(style.border).toBe('0px');
	expect(style.shadow).toBe('none');

	const userBackground = await page
		.locator('.message-row.user .message')
		.first()
		.evaluate((element) => getComputedStyle(element).backgroundColor);
	expect(userBackground).not.toBe('rgba(0, 0, 0, 0)');
}

async function expectControlsBelowMessage(page: Page): Promise<void> {
	const positions = await page
		.locator('.message-row')
		.first()
		.evaluate((row) => {
			const message = row.querySelector('.message')!.getBoundingClientRect();
			const controls = row.querySelector('.message-controls')!.getBoundingClientRect();
			return { messageBottom: message.bottom, controlsTop: controls.top };
		});
	expect(positions.controlsTop).toBeGreaterThanOrEqual(positions.messageBottom - 1);
}

test('桌面真实消息采用连续内容流且操作保持在正文下方', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await enterDemo(page);
	await expect
		.poll(() =>
			page.evaluate(() =>
				Math.round(document.querySelector<HTMLElement>('.app')?.getBoundingClientRect().width ?? 0)
			)
		)
		.toBe(1440);
	await expectAssistantFlow(page);
	await expectControlsBelowMessage(page);
	await page.screenshot({ path: 'test-results/model-output-desktop.png' });
});

test('手机真实消息采用连续内容流且无横向溢出', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await enterDemo(page);
	await expect(page.locator('.mobile-chat-layout')).toBeVisible();
	await expect
		.poll(() =>
			page.evaluate(() =>
				Math.round(document.querySelector<HTMLElement>('.app')?.getBoundingClientRect().width ?? 0)
			)
		)
		.toBe(390);
	await expectAssistantFlow(page);
	await expectControlsBelowMessage(page);
	expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
		false
	);
	await page.screenshot({ path: 'test-results/model-output-mobile.png' });
});

test('编辑、复制与 Markdown 代码块使用真实消息操作', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.setViewportSize({ width: 1280, height: 900 });
	await enterDemo(page);

	const firstAssistant = page.locator('.message-row.assistant').first();
	await firstAssistant.getByRole('button', { name: '编辑消息' }).click();
	await firstAssistant
		.getByRole('textbox', { name: '编辑消息正文' })
		.fill('## 收尾\n\n- 固定展板\n- 收起工具\n\n```ts\nconst done = true;\n```');
	await firstAssistant.getByRole('button', { name: '保存', exact: true }).click();
	await expect(firstAssistant.locator('.markdown-code pre')).toHaveText('const done = true;');
	await expect(firstAssistant.locator('.markdown-content h2')).toHaveText('收尾');

	await firstAssistant.getByRole('button', { name: '复制消息' }).click();
	await expect(firstAssistant.getByRole('button', { name: '复制消息' })).toHaveAttribute(
		'title',
		'已复制'
	);

	const firstUser = page.locator('.message-row.user').first();
	const retry = firstUser.getByRole('button', { name: '重新生成' });
	await expect(retry).toBeVisible();
	const retryBox = await retry.boundingBox();
	const messageBox = await firstUser.locator('.message').boundingBox();
	expect(retryBox!.y).toBeGreaterThanOrEqual(messageBox!.y + messageBox!.height - 1);
});
