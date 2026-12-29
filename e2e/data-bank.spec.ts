import { expect, test, type Page } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings } from './utils';

function field(page: Page, label: string) {
	return page.locator('.settings-field-row').filter({ hasText: label }).locator('input');
}

test('Data Bank 默认关闭，验证后可索引并持久化，关闭后零嵌入请求', async ({ page }) => {
	let embeddingRequests = 0;
	await page.route('**/embeddings', async (route) => {
		embeddingRequests += 1;
		const body = route.request().postDataJSON() as { input: string[] };
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				data: body.input.map((_, index) => ({ index, embedding: [1, 0] }))
			})
		});
	});
	await page.route('**/llm-proxy/**', async (route) => {
		embeddingRequests += 1;
		const body = route.request().postDataJSON() as { input: string[] };
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				data: body.input.map((_, index) => ({ index, embedding: [1, 0] }))
			})
		});
	});

	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'data-bank');
	await expect(page.getByRole('heading', { name: 'Data Bank', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: '已关闭' })).toBeVisible();
	await expect(page.getByText('验证嵌入模型后才能索引与检索。')).toBeVisible();

	await page.getByRole('textbox', { name: '来源名称' }).fill('设定.md');
	await page.getByRole('textbox', { name: '粘贴文本' }).fill('图书馆安静且禁止饮食。');
	await page.getByRole('button', { name: '保存文本' }).click();
	await expect(page.getByText('设定.md', { exact: true })).toBeVisible();
	expect(embeddingRequests).toBe(0);

	await page.getByRole('button', { name: '已关闭' }).click();
	await field(page, 'Base URL').fill('https://embedding.test/v1');
	await field(page, 'Base URL').blur();
	await field(page, 'API Key').fill('test-embedding-key');
	await field(page, 'API Key').blur();
	await field(page, '模型名').fill('mock-embedding');
	await field(page, '模型名').blur();
	await page.getByRole('button', { name: '测试连接' }).click();
	await expect(page.getByText('连接成功，维度 2')).toBeVisible();

	await page.getByRole('button', { name: '重建索引' }).click();
	await expect(page.getByText('索引重建完成')).toBeVisible();
	await expect(page.getByText('1 条可检索')).toBeVisible();
	expect(embeddingRequests).toBeGreaterThan(0);

	await page.reload();
	await enterDefaultWorkspace(page);
	await openSettings(page, 'data-bank');
	await expect(page.getByText('设定.md', { exact: true })).toBeVisible();
	await expect(page.getByText('1 条可检索')).toBeVisible();

	const beforeEnable = embeddingRequests;
	await page.locator('.sm-close-btn').click();
	await page.getByPlaceholder(/输入消息/).fill('图书馆有什么规则？');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message.assistant')).toHaveCount(1);
	expect(embeddingRequests).toBeGreaterThan(beforeEnable);

	await openSettings(page, 'data-bank');
	const beforeDisable = embeddingRequests;
	await page.getByRole('button', { name: '已开启' }).click();
	await expect(page.getByRole('button', { name: '已关闭' })).toBeVisible();
	await page.locator('.sm-close-btn').click();
	await page.getByPlaceholder(/输入消息/).fill('图书馆有什么规则？');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message.assistant')).toHaveCount(2);
	expect(embeddingRequests).toBe(beforeDisable);
});
