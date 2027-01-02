import { expect, test, type Page } from '@playwright/test';
import { APP_URL, chooseSelect, enterDefaultWorkspace, openSettings, openTab } from './utils';

type Protocol = 'anthropic-messages' | 'openai-responses' | 'gemini-native';

const fixtures: Record<
	Protocol,
	{
		label: string;
		model: string;
		endpoint: string;
		first: unknown;
		second: unknown;
		signature: string;
		toolResult: string;
	}
> = {
	'anthropic-messages': {
		label: 'Anthropic Messages',
		model: 'claude-test',
		endpoint: '/v1/messages',
		first: {
			content: [
				{ type: 'thinking', thinking: '先推进时间', signature: 'anthropic-sig' },
				{ type: 'tool_use', id: 'toolu-1', name: 'advance_time', input: { minutes: 10 } }
			]
		},
		second: { content: [{ type: 'text', text: '已经到学校了' }] },
		signature: 'anthropic-sig',
		toolResult: '时间推进到 周一 08:10'
	},
	'openai-responses': {
		label: 'OpenAI Responses',
		model: 'gpt-test',
		endpoint: '/v1/responses',
		first: {
			output: [
				{ type: 'reasoning', id: 'rs-1', summary: [], encrypted_content: 'responses-cipher' },
				{
					type: 'function_call',
					call_id: 'call-1',
					name: 'advance_time',
					arguments: '{"minutes":10}'
				}
			]
		},
		second: {
			output: [{ type: 'message', content: [{ type: 'output_text', text: '已经到学校了' }] }]
		},
		signature: 'responses-cipher',
		toolResult: '时间推进到 周一 08:10'
	},
	'gemini-native': {
		label: 'Gemini Native',
		model: 'gemini-test',
		endpoint: '/v1/models/gemini-test:generateContent',
		first: {
			candidates: [
				{
					content: {
						role: 'model',
						parts: [
							{ thought: true, text: '先推进时间', thoughtSignature: 'gemini-sig' },
							{
								functionCall: { id: 'call-1', name: 'advance_time', args: { minutes: 10 } },
								thoughtSignature: 'tool-sig'
							}
						]
					}
				}
			]
		},
		second: {
			candidates: [{ content: { role: 'model', parts: [{ text: '已经到学校了' }] } }]
		},
		signature: 'gemini-sig',
		toolResult: '时间推进到 周一 08:10'
	}
};

async function configureProtocol(page: Page, protocol: Protocol): Promise<void> {
	const fixture = fixtures[protocol];
	await openSettings(page, 'model');
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: '自定义提供商' }).click();
	await chooseSelect(page, '#svc-protocol', fixture.label);
	await page.locator('#svc-provider-id').fill('native-test');
	await page.locator('#svc-label').fill('原生协议测试');
	await page.locator('#svc-base-url').fill('https://native.test/v1');
	await page.locator('#svc-api-key').fill('test-key');
	await page.locator('#svc-model').fill(fixture.model);
	await page.getByRole('button', { name: '添加模型', exact: true }).click();
	await page.getByRole('button', { name: '保存', exact: true }).click();
	await expect(page.getByRole('heading', { name: '原生协议测试', exact: true })).toBeVisible();
	await openSettings(page, 'behavior');
	await page.locator('#stream-enabled').uncheck();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();
}

for (const protocol of Object.keys(fixtures) as Protocol[]) {
	test(`@smoke ${protocol} 原生请求、工具循环与跨会话签名回放`, async ({ page }) => {
		const fixture = fixtures[protocol];
		const expectErrorFirst = protocol === 'gemini-native';
		const bodies: Record<string, unknown>[] = [];
		await page.route('**/llm-proxy/**', async (route) => {
			const url = decodeURIComponent(route.request().url());
			expect(url).toContain(fixture.endpoint);
			bodies.push(route.request().postDataJSON());
			if (expectErrorFirst && bodies.length === 1) {
				await route.fulfill({
					status: 401,
					contentType: 'application/json',
					body: JSON.stringify({ error: { message: 'invalid key' } })
				});
				return;
			}
			const successCount = expectErrorFirst ? bodies.length - 1 : bodies.length;
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(successCount === 1 ? fixture.first : fixture.second)
			});
		});

		await page.goto(APP_URL);
		await enterDefaultWorkspace(page);
		await configureProtocol(page, protocol);
		await openTab(page, 'chat');

		if (expectErrorFirst) {
			await page.locator('[data-chat-input]').fill('你好');
			await page.getByRole('button', { name: '发送' }).click();
			await expect(page.getByText(/模型服务返回 401/).first()).toBeVisible();
			await expect(page.locator('.message.assistant')).toHaveCount(0);
		}

		await page.locator('[data-chat-input]').fill('去学校');
		await page.getByRole('button', { name: '发送' }).click();
		await expect(page.locator('.message.assistant').last()).toContainText('已经到学校了');
		expect(bodies).toHaveLength(expectErrorFirst ? 3 : 2);

		await page.locator('[data-chat-input]').fill('继续');
		await expect(page.getByRole('button', { name: '发送' })).toBeEnabled();
		await page.getByRole('button', { name: '发送' }).click();
		await expect(page.locator('.message.assistant').last()).toContainText('已经到学校了');
		await expect.poll(() => bodies.length).toBe(expectErrorFirst ? 4 : 3);
		const replay = JSON.stringify(bodies.at(-1));
		expect(replay).toContain(fixture.signature);
		expect(replay).toContain(fixture.toolResult);
	});
}
