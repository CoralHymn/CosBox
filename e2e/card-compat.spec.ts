import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { APP_URL, enterDefaultWorkspace, openTab } from './utils';

function readCcv3(png: Buffer): { data: Record<string, unknown> } {
	const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
	expect(png.subarray(0, 8).equals(signature)).toBe(true);
	let offset = 8;
	while (offset + 12 <= png.length) {
		const length = png.readUInt32BE(offset);
		const type = png.toString('ascii', offset + 4, offset + 8);
		const dataStart = offset + 8;
		const dataEnd = dataStart + length;
		expect(dataEnd + 4).toBeLessThanOrEqual(png.length);
		if (type === 'tEXt') {
			const chunk = png.subarray(dataStart, dataEnd);
			const separator = chunk.indexOf(0);
			if (chunk.toString('latin1', 0, separator) === 'ccv3') {
				const json = Buffer.from(chunk.toString('latin1', separator + 1), 'base64').toString(
					'utf8'
				);
				return JSON.parse(json);
			}
		}
		offset = dataEnd + 4;
	}
	throw new Error('PNG 缺少 ccv3 数据块');
}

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

test('角色卡 JSON/PNG 导入导出闭环与影响报告', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'transfer');

	const importButton = page.getByRole('button', { name: '导入角色卡', exact: true });
	const fileButton = page.getByRole('button', { name: '选择 PNG 或 JSON 文件' });
	const importReport = page.locator('.import-impact strong');
	await page.getByLabel('粘贴角色卡 JSON').fill(JSON.stringify(CARD));
	await importButton.click();
	await expect(page.getByLabel('粘贴角色卡 JSON')).toHaveValue('');
	await expect(importButton).toHaveText('导入角色卡');
	await expect(importReport).toContainText(
		/已转换 \d+ · 保留 \d+ · 已忽略 \d+/
	);
	await page.getByText('查看导入影响').click();
	await expect(page.getByText('data.x_future', { exact: true })).toBeVisible();
	await expect(page.getByText('data.character_book.scan_depth', { exact: true })).toBeVisible();

	const jsonDownloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: '导出 .chara-v3.json' }).click();
	const jsonDownload = await jsonDownloadPromise;
	const jsonPath = await jsonDownload.path();
	const exportedJson = JSON.parse(readFileSync(jsonPath!, 'utf8'));
	expect(exportedJson.x_root).toEqual(CARD.x_root);
	expect(exportedJson.data.x_future).toEqual(CARD.data.x_future);
	expect(exportedJson.data.extensions).toEqual(CARD.data.extensions);
	expect(exportedJson.data.creator_notes).toBe(CARD.data.creator_notes);
	expect(exportedJson.data.post_history_instructions).toBe(CARD.data.post_history_instructions);
	expect(exportedJson.data.mes_example).toBe(CARD.data.mes_example);
	expect(exportedJson.data.alternate_greetings).toEqual(CARD.data.alternate_greetings);
	expect(exportedJson.data.character_book.scan_depth).toBe(5);
	expect(exportedJson.data.character_book.entries[0]).toMatchObject({
		secondary_keys: ['关闭'],
		selective: true,
		insertion_order: 7,
		case_sensitive: true,
		match_whole_words: true,
		use_probability: true,
		probability: 1,
		extensions: { position: 'after_char', depth: 2 },
		x_entry: { keep: 42 }
	});

	const pngDownloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: '导出 PNG 角色卡' }).click();
	const pngDownload = await pngDownloadPromise;
	expect(pngDownload.suggestedFilename()).toBe('兼容测试角色.png');
	const pngPath = await pngDownload.path();
	const png = readFileSync(pngPath!);
	const parsedPng = readCcv3(png);
	expect(parsedPng.data.name).toBe(CARD.data.name);
	expect((parsedPng.data as typeof CARD.data).x_future).toEqual(CARD.data.x_future);

	await page.locator('input[type="file"][accept*=".png"]').setInputFiles({
		name: 'returned-card.png',
		mimeType: 'image/png',
		buffer: png
	});
	await expect(fileButton).toBeEnabled();
	await expect(importButton).toHaveText('导入角色卡');
	await expect(importReport).toContainText(/已转换 \d+ · 保留 \d+ · 已忽略 \d+/);
	await expect(page.getByText('data.x_future', { exact: true })).toBeVisible();

	const replacement = {
		spec: 'chara_card_v3',
		spec_version: '3.0',
		data: { name: '无作者配置角色', description: '新的背景' }
	};
	await page.getByLabel('粘贴角色卡 JSON').fill(JSON.stringify(replacement));
	await importButton.click();
	await expect(page.getByLabel('粘贴角色卡 JSON')).toHaveValue('');
	await expect(importButton).toHaveText('导入角色卡');
	await expect(importReport).toContainText(/已转换 \d+ · 保留 \d+ · 已忽略 \d+/);
	const replacementDownloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: '导出 .chara-v3.json' }).click();
	const replacementDownload = await replacementDownloadPromise;
	const replacementPath = await replacementDownload.path();
	const replacementJson = JSON.parse(readFileSync(replacementPath!, 'utf8'));
	expect(replacementJson.data.name).toBe('无作者配置角色');
	expect(replacementJson.data.creator_notes).toBeUndefined();
	expect(replacementJson.data.post_history_instructions).toBeUndefined();
	expect(replacementJson.data.mes_example).toBeUndefined();
	expect(replacementJson.data.character_book).toBeUndefined();
});
