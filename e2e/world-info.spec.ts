import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openTab } from './utils';

test('世界书编辑语义字段并持久化，命中调试解释原因', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'world');

	const compose = page.locator('.wi-compose-card');
	await compose.getByLabel('触发关键词').fill('图书馆，!禁地');
	await compose.getByLabel('次级关键词').fill('安静，开放');
	await compose.getByLabel('设定内容').fill('图书馆在安静且开放时激活');
	await compose.getByRole('button', { name: '添加条目' }).click();

	const card = page.locator('.wi-entry').first();
	await expect(card.getByLabel('设定内容')).toHaveValue('图书馆在安静且开放时激活');
	await card.getByRole('checkbox', { name: '次级关键词必须全部命中' }).check();
	await card.getByRole('checkbox', { name: '常驻' }).check();
	await card.getByLabel('注入位置').selectOption('1');
	await card.getByRole('checkbox', { name: '英文全词匹配' }).check();
	await card.getByLabel('优先级').fill('77');

	const options = page.locator('.wi-options');
	await options.getByLabel('递归扫描深度').fill('3');
	await options.getByLabel('总 token 预算').fill('1024');
	await options.getByLabel('总 token 预算').blur();
	await expect(card.getByLabel('优先级')).toHaveValue('77');
	await expect(page.locator('.content-panel')).toHaveAttribute('data-saving', 'false');

	const persisted = await page.evaluate(async () => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('cosbox');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const [entries, settings] = await Promise.all([
			new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
				const request = db.transaction('worldInfo').objectStore('worldInfo').getAll();
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			}),
			new Promise<Array<{ key: string; value: { worldInfo?: Record<string, unknown> } }>>(
				(resolve, reject) => {
					const request = db.transaction('kv').objectStore('kv').getAll();
					request.onsuccess = () => resolve(request.result);
					request.onerror = () => reject(request.error);
				}
			)
		]);
		db.close();
		return {
			entries,
			worldInfo: settings.find((item) => item.key === 'settings.llm')?.value.worldInfo
		};
	});
	expect(persisted.entries).toHaveLength(1);
	expect(persisted.entries[0]).toMatchObject({
		keys: ['图书馆', '!禁地'],
		secondaryKeys: ['安静', '开放'],
		selective: true,
		constant: true,
		insertionPosition: 1,
		insertionOrder: 77,
		matchWholeWords: true
	});
	expect(persisted.worldInfo).toMatchObject({ scanDepth: 3, tokenBudget: 1024 });

	const debug = page.getByLabel('世界书命中调试');
	await expect(debug).toContainText('常驻条目');
	await expect(debug).toContainText('已注入');
});
