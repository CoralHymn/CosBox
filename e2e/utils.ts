import { expect, type Page } from '@playwright/test';

/**
 * 自动化测试入口：显式关闭首访演示（介绍 + 示例工作区），
 * 直接落到工作区选择首屏。正常访问仍会展示演示。
 */
export const APP_URL = '/?demo=off';

export type E2eTab =
	| 'chat'
	| 'character'
	| 'state'
	| 'locations'
	| 'wardrobe'
	| 'schedule'
	| 'versions'
	| 'world'
	| 'prompts'
	| 'memory'
	| 'monitor'
	| 'transfer'
	| 'settings';

export type E2eSettingsSection =
	| 'model'
	| 'behavior'
	| 'memory'
	| 'theme'
	| 'profile'
	| 'data'
	| 'monitor'
	| 'about';

/**
 * 多工作区后的启动流程：每次打开/刷新都会先进入工作区选择初始界面，
 * 需要点选「默认工作区」进入主界面（主界面以顶栏状态条（时间 周一 08:00）为标志，
 * Web 在 header、Tauri 桌面在标题栏，均为 `.chip`）。
 */
export async function enterDefaultWorkspace(page: Page): Promise<void> {
	const entry = page.locator('.ws-enter').filter({ hasText: '默认工作区' });
	await expect(entry).toBeVisible();
	await entry.click();
	await expect(page.locator('.chip').first()).toContainText('周一 08:00');
}

/**
 * 五入口导航 helper：按一级入口 → 二级导航 / 右侧检视器 / 设置分组的唯一路径
 * 打开原有 12 个 Tab 中的任意一个。
 */
export async function openTab(page: Page, tab: E2eTab): Promise<void> {
	if (tab === 'state' || tab === 'versions') {
		// 检视器仅属于聊天工作台：先回到对话页（同时关闭设置浮层）。
		await page.locator('.app-rail [data-primary="chat"]').click();
		const inspector = page.locator('.inspector');
		const cls = (await inspector.getAttribute('class')) ?? '';
		if (!cls.split(/\s+/).includes('open')) {
			await page.getByRole('button', { name: '切换检视器' }).click();
		}
		const domTab = tab === 'versions' ? 'timeline' : 'state';
		await inspector.locator(`[data-itab="${domTab}"]`).click();
		return;
	}
	if (tab === 'settings') {
		await page.locator('.app-rail [data-primary="settings"]').click();
		return;
	}
	if (tab === 'monitor') {
		await page.locator('.app-rail [data-primary="settings"]').click();
		await page.locator('.settings-modal .settings-nav-btn[data-section="monitor"]').click();
		return;
	}
	const primary =
		tab === 'chat'
			? 'chat'
			: tab === 'character' || tab === 'prompts' || tab === 'transfer'
				? 'characters'
				: tab === 'memory'
					? 'memory'
					: 'world';
	await page.locator(`.app-rail [data-primary="${primary}"]`).click();
	if (tab !== 'chat' && tab !== 'memory') {
		await page.locator(`.workspace-subnav:not(.mobile-subnav) [data-tab="${tab}"]`).click();
	}
}

/** 打开桌面设置浮层并切到指定分组。 */
export async function openSettings(
	page: Page,
	section: E2eSettingsSection = 'model'
): Promise<void> {
	await openTab(page, 'settings');
	await page.locator(`.settings-modal .settings-nav-btn[data-section="${section}"]`).click();
}

/** 打开右侧检视器的指定分页（状态 / 衣柜日程 / 版本(时间线) / 上下文）。 */
export async function openInspectorTab(
	page: Page,
	tab: 'state' | 'wardrobe' | 'versions' | 'timeline' | 'context'
): Promise<void> {
	// 检视器只在聊天页挂载：先回到对话页。
	await page.locator('.app-rail [data-primary="chat"]').click();
	const inspector = page.locator('.inspector');
	const cls = (await inspector.getAttribute('class')) ?? '';
	if (!cls.split(/\s+/).includes('open')) {
		await page.getByRole('button', { name: '切换检视器' }).click();
	}
	const domTab = tab === 'versions' ? 'timeline' : tab;
	await inspector.locator(`[data-itab="${domTab}"]`).click();
}
