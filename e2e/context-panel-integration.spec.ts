import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openInspectorTab, openTab } from './utils';

test.describe('真实面板数据接线', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('@smoke 桌面右侧栏与统计页显示真实上下文与生成指标', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(APP_URL);
		await enterDefaultWorkspace(page);
		await page.locator('[data-chat-input]').fill('早上好');
		await page.getByRole('button', { name: '发送' }).click();
		await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

		await openInspectorTab(page, 'context');
		const inspector = page.locator('.inspector');
		const context = inspector.locator('.ctxp');
		const work = inspector.locator('.wsp');

		await expect(context).toHaveAttribute('data-status', 'ready');
		await expect(context.locator('.ctxp-used-value')).not.toHaveText('—');
		await expect(context.locator('.ctxp-percent')).not.toHaveText('—');
		await expect(context.locator('.ctxp-legend-row')).toHaveCount(4);
		await expect(context.locator('.ctxp-section-total')).not.toHaveText('0 tokens');

		await expect(work).toHaveAttribute('data-status', 'ready');
		await expect(work.locator('.wsp-model-value')).toHaveText('gpt-4o-mini');
		const metrics = work.locator('.wsp-metric-value');
		await expect(metrics).toHaveCount(4);
		for (const text of await metrics.allTextContents()) {
			expect(text.trim()).not.toBe('—');
		}

		// 手动压缩在短对话上不改变聊天记录。
		await page.getByRole('button', { name: '立即压缩' }).click();
		await expect(page.getByText('对话较短，暂无需压缩')).toBeVisible();
		await expect(page.locator('.message.user')).toHaveCount(1);
		await expect(page.locator('.message.assistant')).toHaveCount(1);

		await openTab(page, 'monitor');
		const statisticsPage = page.locator('.settings-modal');
		await expect(statisticsPage.locator('.settings-page-title')).toHaveText('统计');
		await expect(
			statisticsPage.locator('.summary-grid[data-settings-item="statistics.usage"]')
		).toContainText('对话轮次');

		expect(errors).toEqual([]);
	});
});

test.describe('移动端真实面板数据接线', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('移动端状态 Sheet 显示真实上下文与工作状态', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(APP_URL);
		await page.locator('.mp-sess-row').first().click();
		await page.locator('.mp-comp-input').fill('早上好');
		await page.getByRole('button', { name: '发送' }).click();
		await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

		await page.getByRole('button', { name: '实时状态' }).click();
		const sheet = page.getByRole('dialog', { name: '状态检视器' });
		await expect(sheet).toBeVisible();
		await sheet.getByRole('radio', { name: '上下文', exact: true }).click();

		const context = sheet.locator('.ctxp');
		const work = sheet.locator('.wsp');
		await expect(context).toHaveAttribute('data-status', 'ready');
		await expect(context.locator('.ctxp-used-value')).not.toHaveText('—');
		await expect(context.locator('.ctxp-legend-row')).toHaveCount(4);

		await expect(work).toHaveAttribute('data-status', 'ready');
		await expect(work.locator('.wsp-model-value')).toHaveText('gpt-4o-mini');
		await expect(work.locator('.wsp-metric-value')).toHaveCount(4);
		expect(errors).toEqual([]);
	});
});
