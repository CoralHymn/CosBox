import { devices, expect, test, type Page } from '@playwright/test';
import { APP_URL, enterDefaultWorkspace, openSettings } from './utils';

const MINI_URL = '/?window=mini&demo=off';

async function enterNativeDesktop(page: Page): Promise<void> {
	await page.addInitScript('window.__TAURI_INTERNALS__ = {};');
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await expect(page.locator('.titlebar')).toBeVisible();
}

async function addStreamingService(page: Page): Promise<void> {
	await openSettings(page, 'model');
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: 'DeepSeek' }).click();
	await page.locator('#svc-api-key').fill('test-key');
	await page.getByRole('button', { name: '保存', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'DeepSeek', exact: true })).toBeVisible();
	await openSettings(page, 'behavior');
	await page.locator('#stream-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();
}

function stream(text: string): string {
	return [
		`data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant', content: text.slice(0, 1) } }] })}\n\n`,
		`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(1) } }] })}\n\n`,
		'data: {"choices":[],"usage":{"prompt_tokens":8,"completion_tokens":2}}\n\n',
		'data: [DONE]\n\n'
	].join('');
}

async function installNativeHttpMock(
	page: Page,
	successBody: string
): Promise<(mode: 'stream' | 'error' | 'pending') => Promise<void>> {
	await page.evaluate((body) => {
		const target = window as unknown as {
			__TAURI_INTERNALS__: { invoke?: (command: string, args?: unknown) => Promise<unknown> };
			__miniChatMode?: 'stream' | 'error' | 'pending';
		};
		target.__miniChatMode = 'stream';
		let nextRid = 0;
		const pending = new Map<number, (error: Error) => void>();
		const bodies = new Map<number, { bytes: number[]; read: boolean }>();
		target.__TAURI_INTERNALS__.invoke = async (command: string) => {
			if (command === 'plugin:http|fetch') return ++nextRid;
			if (command === 'plugin:http|fetch_send') {
				const rid = nextRid;
				if (target.__miniChatMode === 'pending') {
					await new Promise((_, reject) => pending.set(rid, reject as (error: Error) => void));
				}
				const failed = target.__miniChatMode === 'error';
				const text = failed ? '{"error":"mock failure"}' : body;
				bodies.set(rid, { bytes: [...new TextEncoder().encode(text)], read: false });
				return {
					status: failed ? 500 : 200,
					statusText: failed ? 'Error' : 'OK',
					url: 'https://api.deepseek.com/chat/completions',
					headers: [['content-type', failed ? 'application/json' : 'text/event-stream']],
					rid
				};
			}
			if (command === 'plugin:http|fetch_read_body') {
				const body = bodies.get(nextRid);
				if (body === undefined) return [1];
				if (body.read) {
					bodies.delete(nextRid);
					return [1];
				}
				body.read = true;
				return [...body.bytes, 0];
			}
			if (command === 'plugin:http|fetch_cancel') {
				pending.get(nextRid)?.(new Error('cancelled'));
				pending.delete(nextRid);
			}
			return null;
		};
	}, successBody);
	return (mode) =>
		page.evaluate((value) => {
			(window as unknown as { __miniChatMode: typeof value }).__miniChatMode = value;
		}, mode);
}

test('桌面主窗口：顶栏入口与快捷键调用原生单例窗口命令', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await enterNativeDesktop(page);
	await page.evaluate(() => {
		const target = window as unknown as {
			__TAURI_INTERNALS__: { invoke?: (command: string) => Promise<null> };
			__miniChatCommands?: string[];
		};
		target.__miniChatCommands = [];
		target.__TAURI_INTERNALS__.invoke = async (command: string) => {
			target.__miniChatCommands?.push(command);
			return null;
		};
	});
	const entry = page.getByRole('button', { name: '打开 Mini chat 小窗口' });
	await expect(entry).toBeVisible();
	await entry.click();
	await expect
		.poll(() =>
			page.evaluate(
				() => (window as unknown as { __miniChatCommands?: string[] }).__miniChatCommands
			)
		)
		.toEqual(['open_mini_chat_window']);
	await page.keyboard.press('Control+Alt+m');
	await expect
		.poll(() =>
			page.evaluate(
				() => (window as unknown as { __miniChatCommands?: string[] }).__miniChatCommands?.length
			)
		)
		.toBe(2);
	await expect(page.locator('.mini-chat-launcher, .mini-chat-panel')).toHaveCount(0);
	await page.screenshot({ path: 'test-results/mini-chat-main-entry.png' });
});

test('桌面小窗口：独立路由复用真实聊天且没有应用内浮层', async ({ page }) => {
	await page.setViewportSize({ width: 440, height: 640 });
	await page.addInitScript('window.__TAURI_INTERNALS__ = {};');
	await page.goto(MINI_URL);
	await expect(page.locator('.mini-window-app')).toBeVisible();
	await expect(page.locator('.titlebar, .mini-chat-launcher, .mini-chat-panel')).toHaveCount(0);
	const input = page.getByRole('textbox', { name: '输入消息' });
	await expect(input).toBeFocused();
	await input.fill('小窗口真实消息');
	await input.press('Enter');
	await expect(page.locator('.mini-window-content .message-row.user')).toContainText(
		'小窗口真实消息'
	);
	await expect(page.locator('.mini-window-content .message-row.assistant')).toContainText('我在听');
	await expect(page.getByRole('button', { name: '发送', exact: true })).toBeVisible();
	await page.screenshot({ path: 'test-results/mini-chat-native-window.png' });
});

test('两个 WebView：消息与工作区切换双向同步', async ({ context }) => {
	await context.addInitScript('window.__TAURI_INTERNALS__ = {};');
	const main = await context.newPage();
	const mini = await context.newPage();
	await main.goto(APP_URL);
	await enterDefaultWorkspace(main);
	await mini.goto(MINI_URL);
	await expect(mini.locator('.mini-window-app')).toBeVisible();

	await mini.getByRole('textbox', { name: '输入消息' }).fill('从 Mini chat 同步');
	await mini.getByRole('textbox', { name: '输入消息' }).press('Enter');
	await expect(main.locator('.stage .message-row.user')).toContainText('从 Mini chat 同步');
	await expect(main.locator('.stage .message-row.assistant')).toContainText('我在听');

	await mini.getByRole('button', { name: '新建对话' }).click();
	const manager = mini.getByRole('dialog', { name: '管理工作区' });
	await manager.getByPlaceholder('新工作区名称').fill('窗口同步工作区');
	await manager.getByRole('button', { name: '新建工作区' }).click();
	await expect(manager).toHaveCount(0);
	await expect(mini.locator('.mini-window-title')).toContainText('窗口同步工作区');
	await expect(main.locator('.topbar-title')).toContainText('窗口同步工作区');
});

test('桌面小窗口：真实 SSE 流、错误重试与跨窗口停止', async ({ context }) => {
	await context.addInitScript('window.__TAURI_INTERNALS__ = {};');
	const setup = await context.newPage();
	await setup.goto(APP_URL);
	await enterDefaultWorkspace(setup);
	await addStreamingService(setup);
	await setup.close();

	const mini = await context.newPage();
	await mini.goto(MINI_URL);
	const main = await context.newPage();
	await main.goto(APP_URL);
	await enterDefaultWorkspace(main);
	const setMode = await installNativeHttpMock(mini, stream('你好呀'));
	const input = mini.getByRole('textbox', { name: '输入消息' });
	await input.fill('流式消息');
	await mini.getByRole('button', { name: '发送', exact: true }).click();
	await expect(mini.locator('.message-row.assistant')).toContainText('你好呀');

	await setMode('error');
	await input.fill('失败消息');
	await input.press('Enter');
	await expect(mini.getByRole('alert')).toContainText('回复失败');
	await setMode('stream');
	await mini.getByRole('alert').getByRole('button', { name: '重新生成' }).click();
	await expect(mini.locator('.message-row.assistant').last()).toContainText('你好呀');

	const assistantCount = await mini.locator('.message-row.assistant').count();
	await setMode('pending');
	await input.fill('停止消息');
	await input.press('Enter');
	await expect(main.getByRole('button', { name: '停止生成' })).toBeVisible();
	await main.getByRole('button', { name: '停止生成' }).click();
	await expect(mini.getByRole('button', { name: '发送', exact: true })).toBeVisible();
	await expect(mini.locator('.message-row.assistant')).toHaveCount(assistantCount);
});

test('浏览器 Web：不显示 Mini chat 入口或独立窗口界面', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await expect(page.getByRole('button', { name: '打开 Mini chat 小窗口' })).toHaveCount(0);
	await expect(page.locator('.mini-window-app, .mini-chat-launcher, .mini-chat-panel')).toHaveCount(
		0
	);
	await page.keyboard.press('Control+Alt+m');
	await expect(page.locator('.mini-window-app, .mini-chat-launcher, .mini-chat-panel')).toHaveCount(
		0
	);
	await page.goto(MINI_URL);
	await expect(page.locator('.mini-window-app')).toHaveCount(0);
});

test('Android 原生：不显示 Mini chat 入口或独立窗口界面', async ({ browser }) => {
	const baseURL = test.info().project.use.baseURL;
	const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
	await context.addInitScript('window.__TAURI_INTERNALS__ = {};');
	const page = await context.newPage();
	await page.goto(APP_URL);
	await expect(page.locator('.mp-root-page[data-mobile-page="sessions"]')).toBeVisible();
	await expect(page.getByRole('button', { name: '打开 Mini chat 小窗口' })).toHaveCount(0);
	await expect(page.locator('.mini-window-app, .mini-chat-launcher, .mini-chat-panel')).toHaveCount(
		0
	);
	await page.keyboard.press('Control+Alt+m');
	await expect(page.locator('.mini-window-app, .mini-chat-launcher, .mini-chat-panel')).toHaveCount(
		0
	);
	await context.close();
});
