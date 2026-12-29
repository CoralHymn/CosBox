import { expect, type Page } from '@playwright/test';

/**
 * 自动化测试入口：显式关闭首访演示（介绍 + 示例工作区），
 * 启动后自动进入当前/默认工作区。正常访问仍会展示演示。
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
	| 'websearch'
	| 'data-bank'
	| 'behavior'
	| 'memory'
	| 'theme'
	| 'profile'
	| 'data'
	| 'monitor'
	| 'about';

/**
 * 启动流程：不再有工作区选择界面，打开/刷新后自动进入当前工作区或第一个可用工作区。
 * 主界面以系统顶栏状态条（时间 周一 08:00）与聊天输入框为标志
 * （Web 在 header，Tauri 桌面在标题栏，均为 `.chip`）。
 */
export async function enterDefaultWorkspace(page: Page): Promise<void> {
	await expect(page.locator('.chip').first()).toContainText('周一 08:00');
	await expect(page.getByPlaceholder(/输入消息/).first()).toBeVisible();
}

/** 设置浮层覆盖主界面时先关闭它，再点击左侧主导航（等价用户点右上角关闭/ESC）。 */
async function closeDesktopSettingsIfOpen(page: Page): Promise<void> {
	const modal = page.locator('.settings-modal');
	if ((await modal.count()) > 0) {
		await modal.locator('.sm-close-btn').click();
		await expect(modal).toHaveCount(0);
	}
}

/**
 * 五入口导航 helper：按一级入口 → 二级导航 / 右侧检视器 / 设置分组的唯一路径
 * 打开原有 12 个 Tab 中的任意一个。
 */
export async function openTab(page: Page, tab: E2eTab): Promise<void> {
	if (tab === 'versions') {
		// 版本时间线属于聊天页右侧检视器：先关闭设置浮层并回到对话页。
		await closeDesktopSettingsIfOpen(page);
		await page.locator('.app-rail [data-primary="chat"]').click();
		const inspector = page.locator('.inspector');
		const cls = (await inspector.getAttribute('class')) ?? '';
		if (!cls.split(/\s+/).includes('open')) {
			await page.getByRole('button', { name: '切换检视器' }).click();
		}
		await inspector.locator('[data-itab="timeline"]').click();
		return;
	}
	if (tab === 'settings') {
		if ((await page.locator('.settings-modal').count()) === 0) {
			await page.locator('.app-rail [data-primary="settings"]').click();
		}
		return;
	}
	if (tab === 'monitor') {
		if ((await page.locator('.settings-modal').count()) === 0) {
			await page.locator('.app-rail [data-primary="settings"]').click();
		}
		await page.locator('.settings-modal .settings-nav-btn[data-section="monitor"]').click();
		return;
	}
	await closeDesktopSettingsIfOpen(page);
	const primary =
		tab === 'chat'
			? 'chat'
			: tab === 'character' || tab === 'state' || tab === 'prompts' || tab === 'transfer'
				? 'characters'
				: tab === 'memory'
					? 'memory'
					: 'world';
	await page.locator(`.app-rail [data-primary="${primary}"]`).click();
	if (tab !== 'chat' && tab !== 'memory') {
		await page.locator(`.workspace-subnav:not(.mobile-subnav) [data-tab="${tab}"]`).click();
	}
}

/** 在自定义 Select 中选择指定标签。 */
export async function chooseSelect(page: Page, triggerSelector: string, label: string): Promise<void> {
	await page.locator(triggerSelector).click();
	await page.getByRole('option', { name: label, exact: true }).click();
}

/** 展开自定义 Select 并确认指定选项可见。 */
export async function expectSelectOption(
	page: Page,
	triggerSelector: string,
	label: string
): Promise<void> {
	await page.locator(triggerSelector).click();
	await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
}

/** 打开桌面设置浮层并切到指定分组（已打开时直接切分组）。 */export async function openSettings(
	page: Page,
	section: E2eSettingsSection = 'model'
): Promise<void> {
	if ((await page.locator('.settings-modal').count()) === 0) {
		await page.locator('.app-rail [data-primary="settings"]').click();
	}
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	await settings.locator(`.settings-nav-btn[data-section="${section}"]`).click();
}

/** 从设置浮层右上角的工作区入口打开真实工作区管理弹层。 */
export async function openWorkspaceManager(page: Page): Promise<void> {
	if ((await page.locator('.settings-modal').count()) === 0) {
		await page.locator('.app-rail [data-primary="settings"]').click();
	}
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	await settings.locator('.sm-topbar .sm-ws-chip').click();
	await expect(page.getByRole('dialog', { name: '管理工作区' })).toBeVisible();
}

/** 打开右侧检视器的指定分页（状态 / 衣柜日程 / 版本(时间线) / 上下文）。 */
export async function openInspectorTab(
	page: Page,
	tab: 'state' | 'wardrobe' | 'versions' | 'timeline' | 'context'
): Promise<void> {
	// 检视器只在聊天页挂载：先关闭设置浮层并回到对话页。
	await closeDesktopSettingsIfOpen(page);
	await page.locator('.app-rail [data-primary="chat"]').click();
	const inspector = page.locator('.inspector');
	const cls = (await inspector.getAttribute('class')) ?? '';
	if (!cls.split(/\s+/).includes('open')) {
		await page.getByRole('button', { name: '切换检视器' }).click();
	}
	const domTab = tab === 'versions' ? 'timeline' : tab;
	await inspector.locator(`[data-itab="${domTab}"]`).click();
}
