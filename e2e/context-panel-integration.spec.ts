import { expect, test } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openInspectorTab, openTab } from './utils';

test.describe('真实面板数据接线', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('桌面右侧栏与统计页显示真实上下文与生成指标', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(APP_URL);
		await enterDefaultWorkspace(page);
		await page.getByPlaceholder(/输入消息/).fill('早上好');
		await page.getByRole('button', { name: '发送' }).click();
		await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

		await openInspectorTab(page, 'context');
		const inspector = page.locator('.inspector');
		const context = inspector.locator('.ctxp');
		const work = inspector.locator('.wsp');

		await expect(context).toHaveAttribute('data-status', 'ready');
		await expect(context.locator('.ctxp-used-value')).not.toHaveText('—');
		await expect(context.locator('.ctxp-used-total')).toContainText('/ 窗口');
		await expect(context.locator('.ctxp-used-total')).not.toContainText('未知');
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
		await expect(work.locator('.wsp-row')).toContainText(['耗时', '阶段 已完成', '停止原因']);

		// 设置 → 统计页展示跨工作区汇总；右侧栏仍保留单轮工作状态。
		await openTab(page, 'monitor');
		const statisticsPage = page.locator('.settings-modal');
		await expect(statisticsPage.locator('.settings-page-title')).toHaveText('统计');
		await expect(statisticsPage).toContainText('所有工作区共用一份本地统计数据');
		await expect(
			statisticsPage.locator('.summary-grid[data-settings-item="statistics.usage"]')
		).toContainText('对话轮次');
		await expect(statisticsPage).toContainText('活动趋势');
		await expect(statisticsPage).toContainText('Token 构成');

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
		await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

		await page.getByRole('button', { name: '实时状态' }).click();
		const sheet = page.getByRole('dialog', { name: '状态检视器' });
		await expect(sheet).toBeVisible();
		await sheet.getByRole('radio', { name: '上下文', exact: true }).click();

		const context = sheet.locator('.ctxp');
		const work = sheet.locator('.wsp');
		await expect(context).toHaveAttribute('data-status', 'ready');
		await expect(context.locator('.ctxp-used-value')).not.toHaveText('—');
		await expect(context.locator('.ctxp-percent')).not.toHaveText('—');
		await expect(context.locator('.ctxp-legend-row')).toHaveCount(4);

		await expect(work).toHaveAttribute('data-status', 'ready');
		await expect(work.locator('.wsp-model-value')).toHaveText('gpt-4o-mini');
		await expect(work.locator('.wsp-metric-value')).toHaveCount(4);
		await expect(work.locator('.wsp-row')).toContainText(['耗时', '阶段 已完成', '停止原因']);

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth
		);
		expect(overflow).toBe(false);
		expect(errors).toEqual([]);
	});
});
