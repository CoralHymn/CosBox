import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { APP_URL, enterDefaultWorkspace, openTab } from './utils';

const CARD = {
	spec: 'chara_card_v3',
	spec_version: '3.0',
	x_root: { keep: true },
	data: {
		name: '兼容测试角色',
		description: '背景设定',
		first_mes: '第一条问候',
		alternate_greetings: ['备用一', '备用二'],
		post_history_instructions: '保持历史后指令',
		creator_notes: '作者注释',
		mes_example: '{{char}}: 示例',
		x_future: { nested: [1, true, null, '原样'] },
		extensions: { cosbox: { keep: 'yes' } },
		character_book: {
			scan_depth: 5,
			entries: [
				{
					keys: ['港口'],
					content: '港口在暴风雨后关闭',
					secondary_keys: ['关闭'],
					selective: true,
					insertion_order: 7,
					case_sensitive: true,
					match_whole_words: true,
					use_probability: true,
					probability: 1,
					extensions: { position: 'after_char', depth: 2 },
					x_entry: { keep: 42 }
				}
			]
		}
	}
};

test('@smoke 角色卡 JSON/PNG 导入导出闭环', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'transfer');

	const importButton = page.getByRole('button', { name: '导入角色卡', exact: true });
	await page.getByLabel('粘贴角色卡 JSON').fill(JSON.stringify(CARD));
	await importButton.click();
	await expect(page.getByLabel('粘贴角色卡 JSON')).toHaveValue('');
	await expect(page.locator('.import-impact strong')).toContainText(
		/已转换 \d+ · 保留 \d+ · 已忽略 \d+/
	);
	await page.getByText('查看导入影响').click();
	await expect(page.getByText('data.x_future', { exact: true })).toBeVisible();

	const jsonDownloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: '导出 .chara-v3.json' }).click();
	const jsonDownload = await jsonDownloadPromise;
	const exportedJson = JSON.parse(readFileSync((await jsonDownload.path())!, 'utf8'));
	expect(exportedJson.data.name).toBe(CARD.data.name);
	expect(exportedJson.data.x_future).toEqual(CARD.data.x_future);
	expect(exportedJson.data.character_book.scan_depth).toBe(5);

	const pngDownloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: '导出 PNG 角色卡' }).click();
	const pngDownload = await pngDownloadPromise;
	expect(pngDownload.suggestedFilename()).toBe('兼容测试角色.png');
	const png = readFileSync((await pngDownload.path())!);

	await page.locator('input[type="file"][accept*=".png"]').setInputFiles({
		name: 'returned-card.png',
		mimeType: 'image/png',
		buffer: png
	});
	await expect(page.locator('.import-impact strong')).toContainText(
		/已转换 \d+ · 保留 \d+ · 已忽略 \d+/
	);
	await expect(page.getByText('data.x_future', { exact: true })).toBeVisible();
});
