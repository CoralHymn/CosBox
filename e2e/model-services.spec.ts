import { expect, test, type Page } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings } from './utils';

async function openModelEditor(page: Page): Promise<void> {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: 'DeepSeek' }).click();
}

async function chooseContext(row: ReturnType<Page['locator']>, label: string): Promise<void> {
	await row.getByRole('button', { name: '上下文', exact: true }).click();
	await row.getByRole('option', { name: label, exact: true }).click();
}

test('模型编辑：默认上下文与输出、自动拉取自定义值、连接测试与持久化', async ({ page }) => {
	await page.route('**/llm-proxy/**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				data: [{ id: 'mock-model-a', context_window: 64000 }, { id: 'mock-model-b' }]
			})
		})
	);
	await openModelEditor(page);
	const row = page.locator('.editor-model-row').first();
	const context = row.getByRole('button', { name: '上下文', exact: true });
	await expect(context).toHaveText('256k');
	await context.click();
	for (const label of ['128k', '256k', '512k', '1M']) {
		await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
	}
	await page.getByRole('option', { name: '512k', exact: true }).click();
	await expect(context).toHaveText('512k');
	await chooseContext(row, '256k');

	// 自动拉取的 64000 不是下拉预设，应作为独立自定义值保留。
	await page.getByRole('radio', { name: '自动', exact: true }).click();
	await page.getByRole('button', { name: '获取模型列表' }).click();
	await expect(page.getByText(/已获取 2 个模型/)).toBeVisible();
	await page.getByRole('button', { name: '连接测试' }).first().click();
	await expect(page.getByText('连接成功，API 可用')).toBeVisible();
	await page.getByRole('checkbox', { name: '选择模型 mock-model-a' }).check();
	await page.getByRole('checkbox', { name: '选择模型 mock-model-b' }).check();
	await page.getByRole('button', { name: '导入所选（2）' }).click();
	const customRow = page.locator('.editor-model-row').nth(1);
	await expect(customRow.getByRole('textbox', { name: '模型 ID', exact: true })).toHaveValue(
		'mock-model-a'
	);
	await expect(customRow.getByRole('button', { name: '上下文', exact: true })).toHaveText(
		'64000（自定义）'
	);
	await expect(
		page.locator('.editor-model-row').nth(2).getByRole('button', { name: '上下文', exact: true })
	).toHaveText('256k');
	await chooseContext(customRow, '128k');
	await expect(customRow.getByRole('button', { name: '上下文', exact: true })).toHaveText('128k');

	const output = row.getByRole('spinbutton', { name: '输出', exact: true });
	await expect(output).toHaveValue('');
	await expect(output).not.toHaveAttribute('placeholder', /./);
	await page.locator('#svc-model').fill('manual-model');
	await page.getByRole('button', { name: '添加模型', exact: true }).click();
	const manualRow = page.locator('.editor-model-row').nth(3);
	await expect(manualRow.getByRole('textbox', { name: '模型 ID', exact: true })).toHaveValue(
		'manual-model'
	);
	await expect(manualRow.getByRole('button', { name: '上下文', exact: true })).toHaveText('256k');
	await output.fill('');
	await page.getByRole('button', { name: '保存', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'DeepSeek', exact: true })).toBeVisible();
	await expect(
		page.locator('.provider-model-row').filter({ hasText: 'deepseek-v4-flash' })
	).toContainText('输出 32768');
	const savedModels = await page.evaluate(async () => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('cosbox');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const record = await new Promise<{
			value?: { modelServices?: { models?: { model: string; contextWindow?: number }[] }[] };
		}>((resolve, reject) => {
			const request = db.transaction('kv').objectStore('kv').get('settings.llm');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		db.close();
		return record.value?.modelServices?.[0]?.models;
	});
	expect(savedModels?.[0]?.contextWindow).toBe(262144);
	expect(savedModels?.find((entry) => entry.model === 'manual-model')?.contextWindow).toBe(262144);

	await page.getByRole('button', { name: '编辑', exact: true }).first().click();
	await expect(
		page.locator('.editor-model-row').first().getByRole('button', { name: '上下文', exact: true })
	).toHaveText('256k');
	await expect(
		page.locator('.editor-model-row').first().getByRole('spinbutton', { name: '输出', exact: true })
	).toHaveValue('32768');
});
