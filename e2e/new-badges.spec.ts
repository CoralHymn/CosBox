import { expect, test, type Page } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings, openTab } from './utils';

const STORAGE_KEY = 'cosbox.new-badges.v1';
const ALL_ANCHORS = [
	'settings.data-bank',
	'prompts.author-notes',
	'prompts.post-history',
	'world-info.semantics',
	'world-info.match-debug',
	'memory.diagnostics',
	'character-card.v3-file-import'
];

async function seedExistingUser(page: Page): Promise<void> {
	await page.addInitScript(() => {
		if (localStorage.getItem('settings.llm') === null) {
			localStorage.setItem('settings.llm', '{}');
		}
	});
}

async function readSeenAnchors(page: Page): Promise<string[]> {
	return page.evaluate((key) => {
		const value = JSON.parse(localStorage.getItem(key) ?? '{}') as { seen?: string[] };
		return value.seen ?? [];
	}, STORAGE_KEY);
}

test('老用户升级显示 Data Bank 徽标，打开设置页后刷新不再恢复', async ({ page }) => {
	await seedExistingUser(page);
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	await openSettings(page, 'model');
	const navButton = page.locator('.settings-nav-btn[data-section="data-bank"]');
	await expect(navButton.locator('[data-new-badge-anchor="settings.data-bank"]')).toBeVisible();
	await page.screenshot({ path: 'test-results/new-badge-settings-desktop.png' });
	await navButton.click();
	await expect(page.locator('[data-new-badge-anchor="settings.data-bank"]')).toHaveCount(0);
	await expect.poll(() => readSeenAnchors(page)).toContain('settings.data-bank');

	await page.reload();
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await expect(navButton.locator('[data-new-badge-anchor="settings.data-bank"]')).toHaveCount(0);
});

test('新装用户建立完整基线且不显示新增徽标', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	await expect.poll(() => readSeenAnchors(page)).toEqual(expect.arrayContaining(ALL_ANCHORS));
	await openSettings(page, 'model');
	await expect(page.locator('[data-new-badge-anchor]')).toHaveCount(0);
	await page.locator('.sm-close-btn').click();
	await openTab(page, 'prompts');
	await expect(page.locator('[data-new-badge-anchor]')).toHaveCount(0);
});

test('行内徽标本次加载保留，确认后刷新消失', async ({ page }) => {
	await seedExistingUser(page);
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'prompts');

	const authorNotes = page.locator('[data-new-badge-anchor="prompts.author-notes"]');
	const postHistory = page.locator('[data-new-badge-anchor="prompts.post-history"]');
	await expect(authorNotes).toBeVisible();
	await expect(postHistory).toBeVisible();
	await authorNotes.scrollIntoViewIfNeeded();
	await page.screenshot({ path: 'test-results/new-badge-prompts-desktop.png' });
	await expect
		.poll(() => readSeenAnchors(page))
		.toEqual(expect.arrayContaining(['prompts.author-notes', 'prompts.post-history']));

	await openTab(page, 'memory');
	await openTab(page, 'prompts');
	await expect(authorNotes).toBeVisible();
	await expect(postHistory).toBeVisible();

	await page.reload();
	await enterDefaultWorkspace(page);
	await openTab(page, 'prompts');
	await expect(authorNotes).toHaveCount(0);
	await expect(postHistory).toHaveCount(0);
});

test.describe('移动端 New 徽标', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('仅设置列表显示页级徽标，打开详情后返回列表不再显示', async ({ page }) => {
		await seedExistingUser(page);
		await page.goto(APP_URL);
		await expect(page.locator('.mp-root-page[data-mobile-page="sessions"]')).toBeVisible();
		await page.locator('.mp-tabbar .mp-tab[data-primary="settings"]').click();

		const settingsPage = page.locator('.mp-root-page[data-mobile-page="settings"]');
		const navButton = settingsPage.locator('.mp-set-row[data-section="data-bank"]');
		await expect(navButton.locator('[data-new-badge-anchor="settings.data-bank"]')).toBeVisible();
		await page.screenshot({ path: 'test-results/new-badge-settings-mobile.png' });
		await navButton.click();

		const detail = page.locator('.mp-push-page[data-mobile-page="settings-detail"]');
		await expect(detail).toBeVisible();
		await expect(detail.locator('[data-new-badge-anchor]')).toHaveCount(0);
		await expect.poll(() => readSeenAnchors(page)).toContain('settings.data-bank');

		await detail.getByRole('button', { name: '返回设置' }).click();
		await expect(settingsPage).toBeVisible();
		await expect(navButton.locator('[data-new-badge-anchor]')).toHaveCount(0);
	});
});
