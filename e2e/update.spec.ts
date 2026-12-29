import { expect, test, type Page } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings } from './utils';

type Scenario =
	'available' | 'latest' | 'check-error' | 'download-error-once' | 'install-error-once';

async function mockTauriUpdate(page: Page, scenario: Scenario = 'available'): Promise<void> {
	await page.addInitScript((initialScenario: Scenario) => {
		const callbacks = new Map<number, (message: unknown) => void>();
		const requestUrls = new Map<number, string>();
		let callbackId = 1;
		let requestId = 1;
		let downloadAttempts = 0;
		let installAttempts = 0;
		const snapshots = new Map<string, Record<string, unknown>>();
		const finishedBodies = new Set<number>();
		const encode = (value: unknown): number[] => [
			...new TextEncoder().encode(JSON.stringify(value))
		];
		const bodyFor = (url: string): number[] => {
			if (url.includes('latest-mobile.json')) {
				return encode({
					version: '0.2.0',
					notes: '## New\n- Data Bank\n- 记忆诊断\n## Fixes\n- 修复更新进度',
					platforms: { 'android-arm64': { url: 'https://example.com/cosbox-0.2.0.apk' } }
				});
			}
			if (url.includes('ipinfo.io') || url.includes('api.ip.sb')) return encode({ country: 'US' });
			if (url.endsWith('.apk')) return encode('mock-apk');
			return encode({});
		};
		const internals = {
			transformCallback(callback: (message: unknown) => void): number {
				const id = callbackId++;
				callbacks.set(id, callback);
				return id;
			},
			unregisterCallback(id: number): void {
				callbacks.delete(id);
			},
			async invoke(command: string, args?: Record<string, unknown>): Promise<unknown> {
				if (command === 'storage_marker_exists') return true;
				if (command === 'storage_marker_version') return 'cosbox-storage-v2';
				if (command === 'mark_storage_initialized') return undefined;
				if (command === 'plugin:sql|load') return 'sqlite:cosbox.db';
				if (command === 'plugin:sql|select') {
					const query = String(args?.query ?? '');
					if (query.includes('FROM meta')) return [{ value: 'complete' }];
					if (query.includes('count(*)')) return [{ count: 0 }];
					if (query.includes('FROM kv')) {
						const values = (args?.values ?? []) as unknown[];
						const workspaces = {
							key: 'workspaces.list',
							value_json: JSON.stringify([
								{
									id: 'default',
									name: '默认工作区',
									createdAt: 1,
									updatedAt: 1
								}
							])
						};
						if (values[0] === 'workspaces.list') return [{ value_json: workspaces.value_json }];
						if (values[0] === 'workspaces.current') return [{ value_json: '"default"' }];
						if (query.includes('substr(key')) return [workspaces];
						return [];
					}
					if (query.includes('FROM snapshots')) {
						if (query.includes('ORDER BY rowid')) return [...snapshots.values()];
						const id = (args?.values ?? [])[0];
						return typeof id === 'string' && snapshots.has(id) ? [snapshots.get(id)] : [];
					}
					if (query.includes('FROM world_info')) return [];
					if (query.includes('FROM memories')) return [];
					return [];
				}
				if (command === 'plugin:sql|execute') {
					const query = String(args?.query ?? '');
					if (query.includes('INSERT INTO snapshots')) {
						const values = (args?.values ?? []) as unknown[];
						snapshots.set(String(values[0]), {
							id: values[0],
							workspace_id: values[1],
							parent_id: values[2],
							timestamp: values[3],
							metadata_json: values[4],
							delta_json: values[5]
						});
					}
					return [1, 1];
				}
				if (command === 'sqlite_batch') return undefined;
				if (command === 'plugin:http|fetch') {
					const id = requestId++;
					const config = args?.clientConfig as { url?: string } | undefined;
					requestUrls.set(id, config?.url ?? '');
					return id;
				}
				if (command === 'plugin:http|fetch_send') {
					const url = requestUrls.get(Number(args?.rid)) ?? '';
					const body = bodyFor(url);
					const latestRelease = url.endsWith('/-/releases/latest');
					return {
						status: 200,
						statusText: 'OK',
						url: latestRelease ? 'https://cnb.cool/dynia/CosBox/-/releases/tag/v0.2.0' : url,
						headers: [
							['content-type', 'application/json'],
							['content-length', String(body.length)],
							...(latestRelease
								? [['location', 'https://cnb.cool/dynia/CosBox/-/releases/tag/v0.2.0']]
								: [])
						],
						rid: Number(args?.rid) + 1000
					};
				}
				if (command === 'plugin:http|fetch_read_body') {
					if (initialScenario === 'available')
						await new Promise((resolve) => setTimeout(resolve, 350));
					const rid = Number(args?.rid);
					if (finishedBodies.has(rid)) return [1];
					finishedBodies.add(rid);
					const url = requestUrls.get(rid - 1000) ?? '';
					return [...bodyFor(url), 0];
				}
				if (command === 'check_update_from') {
					if (initialScenario === 'check-error') throw new Error('无法连接更新服务器');
					if (initialScenario === 'latest') return null;
					return {
						rid: 1,
						currentVersion: '0.1.4',
						version: '0.2.0',
						body: '## New\n- **Data Bank** 与记忆诊断\n- 作者注释与历史后指令\n## Improvements\n- 世界书常用语义\n- 更准确的下载进度\n## Fixes\n- 修复移动端安装状态',
						rawJson: {}
					};
				}
				if (command === 'plugin:updater|download') {
					downloadAttempts += 1;
					if (initialScenario === 'download-error-once' && downloadAttempts === 1) {
						throw new Error('更新包下载中断');
					}
					const channel = args?.onEvent as { id?: number } | undefined;
					const id = channel?.id;
					if (id !== undefined) {
						const send = (index: number, message: unknown): void =>
							callbacks.get(id)?.({ index, message });
						const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
						send(0, { event: 'Started', data: { contentLength: 100 } });
						await wait(800);
						send(1, { event: 'Progress', data: { chunkLength: 40 } });
						await wait(800);
						send(2, { event: 'Progress', data: { chunkLength: 60 } });
						await wait(800);
						send(3, { event: 'Finished' });
					}
					return 2;
				}
				if (command === 'plugin:updater|install') {
					installAttempts += 1;
					if (initialScenario === 'install-error-once' && installAttempts === 1) {
						throw new Error('安装被系统拒绝');
					}
					return undefined;
				}
				if (command === 'install_android_update') return 'permission_required';
				if (command === 'plugin:process|restart') {
					await new Promise((resolve) => setTimeout(resolve, 1200));
					return undefined;
				}
				return undefined;
			}
		};
		(window as unknown as { __TAURI_INTERNALS__: typeof internals }).__TAURI_INTERNALS__ =
			internals;
	}, scenario);
}

test('桌面更新：检查、下载进度、后台下载、就绪与重启', async ({ page }) => {
	await mockTauriUpdate(page);
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const dialog = page.getByRole('dialog', { name: '更新 CosBox' });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole('heading', { name: 'CosBox v0.2.0' })).toBeVisible();
	await expect(dialog.getByText('Data Bank 与记忆诊断')).toBeVisible();
	await page.screenshot({ path: 'test-results/update-dialog-desktop-available.png' });

	await dialog.getByRole('button', { name: '下载更新' }).click();
	await expect(dialog.getByRole('progressbar', { name: '更新下载进度' })).toHaveAttribute(
		'value',
		'40'
	);
	await page.screenshot({ path: 'test-results/update-dialog-desktop-downloading.png' });
	await dialog.getByRole('button', { name: '后台下载' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByPlaceholder(/输入消息/).first()).toBeVisible();

	await openSettings(page, 'about');
	await expect(page.getByText('更新包已下载，重启后完成安装')).toBeVisible();
	await page.getByRole('button', { name: '完成更新' }).click();
	await expect(dialog.getByText('更新包已下载')).toBeVisible();
	await page.screenshot({ path: 'test-results/update-dialog-desktop-ready.png' });
	await dialog.getByRole('button', { name: '立即重启' }).click();
	await expect(dialog.getByRole('button', { name: '正在安装…' })).toBeDisabled();
});

test('桌面更新：错误就地显示并可重试', async ({ page }) => {
	await mockTauriUpdate(page, 'download-error-once');
	await page.goto(APP_URL);
	const dialog = page.getByRole('dialog', { name: '更新 CosBox' });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: '下载更新' }).click();
	await expect(dialog.getByRole('alert')).toContainText('更新包下载中断');
	await page.screenshot({ path: 'test-results/update-dialog-desktop-error.png' });
	await dialog.getByRole('button', { name: '重试' }).click();
	await expect(dialog.getByText('更新包已下载')).toBeVisible();
});

test('桌面更新：安装失败后重试不重复下载', async ({ page }) => {
	await mockTauriUpdate(page, 'install-error-once');
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const dialog = page.getByRole('dialog', { name: '更新 CosBox' });
	await dialog.getByRole('button', { name: '下载更新' }).click();
	await expect(dialog.getByRole('button', { name: '立即重启' })).toBeVisible();
	await dialog.getByRole('button', { name: '立即重启' }).click();
	await expect(dialog.getByRole('alert')).toContainText('安装被系统拒绝');
	await page.screenshot({ path: 'test-results/update-dialog-desktop-install-error.png' });
	await dialog.getByRole('button', { name: '重试' }).click();
	await expect(dialog.getByRole('button', { name: '正在安装…' })).toBeDisabled();
});

test('Web 更新入口明确提供刷新页面', async ({ page }) => {
	await page.goto(APP_URL);
	await openSettings(page, 'about');
	await page.getByRole('button', { name: '检查更新' }).click();
	const dialog = page.getByRole('dialog', { name: '更新 CosBox' });
	await expect(dialog.getByRole('heading', { name: 'Web 版更新' })).toBeVisible();
	await expect(dialog.getByRole('button', { name: '刷新页面' })).toBeVisible();
	await page.screenshot({ path: 'test-results/update-dialog-web-desktop.png' });
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(page.getByRole('dialog', { name: '设置' })).toBeVisible();
	await expect(page.getByRole('button', { name: '检查更新' })).toBeFocused();

	await page.getByRole('button', { name: '检查更新' }).click();
	await expect(dialog.getByRole('button', { name: '关闭更新' })).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(dialog.getByRole('button', { name: '刷新页面' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(dialog.getByRole('button', { name: '关闭更新' })).toBeFocused();
});

test('桌面更新：检查失败就地显示并可重试', async ({ page }) => {
	await mockTauriUpdate(page, 'check-error');
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'about');
	await expect(page.getByRole('button', { name: '查看问题' })).toBeVisible();
	await page.getByRole('button', { name: '查看问题' }).click();
	const dialog = page.getByRole('dialog', { name: '更新 CosBox' });
	await expect(dialog.getByRole('alert')).toContainText('无法连接更新服务器');
	await expect(dialog.getByRole('button', { name: '重试' })).toBeVisible();
	await page.screenshot({ path: 'test-results/update-dialog-desktop-check-error.png' });
});

test('更新弹窗遵循减少动态效果设置', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto(APP_URL);
	await openSettings(page, 'about');
	await page.getByRole('button', { name: '检查更新' }).click();
	const dialog = page.getByRole('dialog', { name: '更新 CosBox' });
	await expect(dialog).toBeVisible();
	await expect(dialog).toHaveCSS('animation-name', 'none');
	await expect(page.locator('.update-overlay')).toHaveCSS('animation-name', 'none');
	await page.screenshot({ path: 'test-results/update-dialog-web-reduced-motion.png' });
});

test.describe('Android 更新', () => {
	test.use({
		viewport: { width: 390, height: 844 },
		userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile'
	});

	test('移动端更新：底部弹层、下载进度与安装权限', async ({ page }) => {
		await mockTauriUpdate(page);
		await page.goto(APP_URL);
		await page.locator('.mp-tabbar .mp-tab[data-primary="settings"]').click();
		await page.locator('.mp-set-row[data-section="about"]').click();
		await page.getByRole('button', { name: '检查更新' }).click();
		const dialog = page.getByRole('dialog', { name: '更新 CosBox' });
		await expect(dialog.getByRole('heading', { name: 'CosBox v0.2.0' })).toBeVisible();
		await page.screenshot({ path: 'test-results/update-dialog-mobile-available.png' });

		await dialog.getByRole('button', { name: '下载并安装' }).click();
		await expect(dialog.getByRole('progressbar', { name: '更新下载进度' })).toBeVisible();
		await page.screenshot({ path: 'test-results/update-dialog-mobile-downloading.png' });
		await expect(dialog.getByRole('heading', { name: '需要安装权限' })).toBeVisible();
		await page.screenshot({ path: 'test-results/update-dialog-mobile-permission.png' });
		await expect(dialog.getByRole('button', { name: '重新下载并安装' })).toBeVisible();
		await dialog.getByRole('button', { name: '重新下载并安装' }).click();
		await expect(dialog.getByRole('heading', { name: '需要安装权限' })).toBeVisible();
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth
		);
		expect(overflow).toBe(false);
	});
});
