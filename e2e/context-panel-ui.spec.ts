import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = join(process.cwd(), 'docs', 'screenshots', 'context-panel');

test.beforeAll(() => {
	mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.describe('desktop right sidebar preview', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('shows context usage and work status and handles every state', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/demo/context-panel');

		const sidebar = page.getByRole('complementary', { name: '桌面右侧栏预览' });
		await expect(sidebar).toBeVisible();
		const context = sidebar.locator('.ctxp');
		const work = sidebar.locator('.wsp');

		await expect(context.locator('.ctxp-title')).toHaveText('上下文用量');
		await expect(context.locator('.ctxp-used-value')).toHaveText('64.0K');
		await expect(context.locator('.ctxp-used-total')).toContainText('/ 窗口 1.0M');
		await expect(context.locator('.ctxp-percent')).toHaveText('6.4%');
		await expect(context.getByRole('progressbar', { name: '上下文占比' })).toHaveAttribute(
			'aria-valuetext',
			'6.4%'
		);
		await expect(context.locator('.ctxp-legend-row')).toHaveCount(4);
		await expect(context.locator('.ctxp-legend-pct')).toHaveText([
			'17.5%',
			'15.0%',
			'28.8%',
			'38.8%'
		]);
		await expect(context.locator('.ctxp-legend-tokens')).toHaveText([
			'11.2K',
			'9.6K',
			'18.4K',
			'24.8K'
		]);
		await expect(context).toContainText('缓存命中 42.5%');

		await expect(work.locator('.wsp-model-value')).toHaveText('deepseek-v4.1-flash');
		await expect(work.locator('.wsp-metric-value')).toHaveText([
			'18,420',
			'2,368',
			'842 ms',
			'46.8 tok/s'
		]);
		await expect(work.locator('.wsp-row')).toContainText([
			'耗时 4.38 s',
			'阶段 已完成',
			'停止原因 正常结束（stop）'
		]);

		await page.screenshot({
			path: join(SCREENSHOT_DIR, 'desktop-loaded-dark.png'),
			fullPage: false
		});

		await page.getByRole('button', { name: '切换到浅色主题' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
		await page.screenshot({
			path: join(SCREENSHOT_DIR, 'desktop-loaded-light.png'),
			fullPage: false
		});
		await page.getByRole('button', { name: '切换到深色主题' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

		// High usage turns the bar critical and shows the threshold marker.
		await page
			.locator('.cp-toolbar')
			.getByRole('group', { name: '预览场景' })
			.getByRole('button', { name: '高占用' })
			.click();
		await expect(context.locator('.ctxp-percent')).toHaveText('93.2%');
		await expect(context.locator('.ctxp-badge')).toHaveText('接近上限');
		await expect(context).toHaveAttribute('data-tone', 'critical');
		await expect(work.locator('.wsp-badge')).toHaveText('已停止');
		await expect(work).toContainText('已中止（aborted）');

		// Compaction is operable: in-flight label, then the compacted view.
		await context.getByRole('button', { name: '立即压缩' }).click();
		await expect(context.getByRole('button', { name: '压缩中…' })).toBeDisabled();
		await expect(context.locator('.ctxp-badge')).toHaveText('已压缩', { timeout: 2_000 });
		await expect(context.locator('.ctxp-percent')).toHaveText('—');
		await expect(context).toContainText('压缩摘要已生效');
		await page.screenshot({
			path: join(SCREENSHOT_DIR, 'desktop-compacted-dark.png'),
			fullPage: false
		});

		const toolbarScenarios = page.locator('.cp-toolbar').getByRole('group', { name: '预览场景' });

		await toolbarScenarios.getByRole('button', { name: '空态' }).click();
		await expect(context).toContainText('还没有上下文数据');
		await expect(work).toContainText('还没有生成记录');

		await toolbarScenarios.getByRole('button', { name: '加载中' }).click();
		await expect(context).toHaveAttribute('aria-busy', 'true');
		await expect(work).toHaveAttribute('aria-busy', 'true');

		await toolbarScenarios.getByRole('button', { name: '失败' }).click();
		await expect(sidebar.getByRole('alert')).toHaveCount(2);
		await expect(context).toContainText('无法读取上下文用量：本地存储暂时不可用。');
		await expect(work).toContainText('上游模型返回 429：请求过于频繁，请稍后重试。');
		await context.getByRole('button', { name: '重试' }).click();
		await expect(context.locator('.ctxp-badge')).toHaveText('已测量');
		await expect(work.locator('.wsp-badge')).toHaveText('已完成');

		await toolbarScenarios.getByRole('button', { name: '失败' }).click();
		await work.getByRole('button', { name: '重试' }).click();
		await expect(sidebar.getByRole('alert')).toHaveCount(0);

		await toolbarScenarios.getByRole('button', { name: '生成中' }).click();
		await expect(work.locator('.wsp-badge')).toHaveText('生成中');
		await expect(work).toContainText('进行中');

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth
		);
		expect(overflow).toBe(false);
		expect(errors).toEqual([]);
	});
});

test.describe('mobile status sheet preview', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('sheet is readable, operable and can be closed and reopened', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/demo/context-panel');

		const sheet = page.getByRole('dialog', { name: '状态与工作状态' });
		await expect(sheet).toBeVisible();
		const context = sheet.locator('.ctxp');
		const work = sheet.locator('.wsp');

		await expect(context.locator('.ctxp-used-value')).toHaveText('64.0K');
		await expect(context.locator('.ctxp-percent')).toHaveText('6.4%');
		await expect(context.locator('.ctxp-legend-row')).toHaveCount(4);
		await expect(work.locator('.wsp-model-value')).toHaveText('deepseek-v4.1-flash');
		await expect(work.locator('.wsp-metric-value')).toHaveCount(4);
		await expect(work.locator('.wsp-row')).toHaveCount(3);

		await page.screenshot({
			path: join(SCREENSHOT_DIR, 'mobile-loaded-dark.png'),
			fullPage: false
		});

		await sheet.getByRole('button', { name: '切换到浅色主题' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
		await page.screenshot({
			path: join(SCREENSHOT_DIR, 'mobile-loaded-light.png'),
			fullPage: false
		});
		await sheet.getByRole('button', { name: '切换到深色主题' }).click();

		const scenarios = sheet.getByRole('group', { name: '预览场景' });
		await scenarios.getByRole('button', { name: '失败' }).click();
		await expect(sheet.getByRole('alert')).toHaveCount(2);
		await page.screenshot({
			path: join(SCREENSHOT_DIR, 'mobile-error-dark.png'),
			fullPage: false
		});
		await context.getByRole('button', { name: '重试' }).click();
		await expect(sheet.getByRole('alert')).toHaveCount(0);

		await scenarios.getByRole('button', { name: '空态' }).click();
		await expect(context).toContainText('还没有上下文数据');
		await expect(work).toContainText('还没有生成记录');

		await scenarios.getByRole('button', { name: '加载中' }).click();
		await expect(context).toHaveAttribute('aria-busy', 'true');

		await scenarios.getByRole('button', { name: '正常' }).click();
		await sheet.locator('.cp-sheet-actions button').last().click();
		await expect(sheet).toHaveCount(0);
		await page.getByRole('button', { name: '打开状态面板' }).click();
		await expect(sheet).toBeVisible();
		await expect(context.locator('.ctxp-used-value')).toHaveText('64.0K');

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth
		);
		expect(overflow).toBe(false);
		expect(errors).toEqual([]);
	});
});
