import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
	APP_URL,
	chooseSelect,
	enterDefaultWorkspace,
	expectSelectOption,
	openInspectorTab,
	openSettings,
	openTab,
	openWorkspaceManager
} from './utils';

/** 在当前设置页通过「模型提供商」添加一个 DeepSeek 服务并绑定全部角色。 */
async function addDeepSeekService(page: Page): Promise<void> {
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: 'DeepSeek' }).click();
	await page.locator('#svc-api-key').fill('test-key');
	await page.getByRole('button', { name: '保存', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'DeepSeek', exact: true })).toBeVisible();
}

async function snapshotCount(page: Page): Promise<number> {
	const text = await page.locator('.chip').filter({ hasText: '快照' }).textContent();
	const count = Number.parseInt(text?.match(/(\d+)\s*快照/)?.[1] ?? '', 10);
	expect(Number.isFinite(count)).toBe(true);
	return count;
}

test('首访进入真实示例工作区并展示操作引导', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('dialog', { name: 'CosBox 三分钟导览' })).toBeVisible();
	await page.getByRole('button', { name: '开始三分钟导览' }).click();
	await expect(page.getByRole('region', { name: '当前导览章节' })).toBeVisible();
	await page.locator('.director-card-foot').getByRole('button', { name: '跳过导览' }).click();
	await expect(page.locator('.workspace-sidebar .ws-side-item.active')).toContainText('校庆前夜');

	await openWorkspaceManager(page);
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await manager.locator('.ws-row').filter({ hasText: '默认工作区' }).locator('.ws-enter').click();
	await enterDefaultWorkspace(page);
	await expect(page.locator('.workspace-sidebar .ws-side-item.active')).toContainText('默认工作区');
});

test('@smoke 发送消息：演示模式回复并追加快照', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const before = await snapshotCount(page);

	await page.locator('[data-chat-input]').fill('你好，绫音');
	await page.getByRole('button', { name: '发送' }).click();

	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();
	await expect(page.locator('.message.user')).toHaveCount(1);
	await expect(page.locator('.message.assistant')).toHaveCount(1);
	await expect.poll(() => snapshotCount(page)).toBe(before + 2);
});

test('导出最近消息日志：从最近用户发言开始包含回复', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'profile');
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();
	await openTab(page, 'chat');

	await page.locator('[data-chat-input]').fill('你好，绫音');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	const downloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: /导出最近日志/ }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/^cosbox-log-\d{8}-\d{4}\.txt$/);
	const content = readFileSync((await download.path())!, 'utf8');
	expect(content).toContain('[用户] 你好，绫音');
	expect(content).toContain('[角色] 嗯，我在听');
});

test('@smoke 编辑 assistant 回复正文、渲染 Markdown 并原地落库', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.locator('[data-chat-input]').fill('你好，绫音');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	const bubble = page.locator('.message.assistant').first();
	const assistantRow = page.locator('.message-row.assistant').first();
	await assistantRow.hover();
	await assistantRow.getByRole('button', { name: '编辑消息' }).click();
	const inlineEdit = bubble.locator('textarea.inline-edit');
	await expect(inlineEdit).toBeAttached();
	await inlineEdit.fill('## 收尾\n\n- 固定展板\n\n```ts\nconst done = true;\n```');
	await assistantRow.getByRole('button', { name: '保存' }).click();

	await expect(bubble.locator('.markdown-content h2')).toHaveText('收尾');
	await expect(bubble.locator('.markdown-code pre')).toHaveText('const done = true;');

	await page.reload();
	await enterDefaultWorkspace(page);
	await expect(
		page.locator('.message.assistant').first().locator('.markdown-content h2')
	).toHaveText('收尾');
});

test('状态编辑生成快照并在预览中反映', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'state');
	await chooseSelect(page, '#outfit-top', '自定义…');
	await page.locator('#outfit-top-custom').fill('红色风衣');
	await page.getByRole('button', { name: '使用自定义名称' }).click();

	await openTab(page, 'chat');
	await expect(page.getByText('红色风衣')).toBeVisible();
});

test('消息重试：回溯重新生成并可切换分支', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.locator('[data-chat-input]').fill('你好，绫音');
	await page.getByRole('button', { name: '发送' }).click();
	const reply = page.locator('.message.assistant').first();
	const userRow = page.locator('.message-row.user').first();
	const assistantRow = page.locator('.message-row.assistant').first();
	await expect(reply).toBeVisible();

	await assistantRow.hover();
	await assistantRow.getByRole('button', { name: '编辑消息' }).click();
	await reply.locator('textarea.inline-edit').fill('（编辑后）旧分支回复');
	await assistantRow.getByRole('button', { name: '保存' }).click();
	await expect(reply.getByText('（编辑后）旧分支回复')).toBeVisible();

	await userRow.hover();
	await userRow.getByRole('button', { name: '重新生成' }).click();
	await expect(reply.getByText(/我在听/)).toBeVisible();

	await userRow.hover();
	await userRow.getByRole('button', { name: '切换为更早的分支' }).click();
	await expect(reply.getByText('（编辑后）旧分支回复')).toBeVisible();

	await userRow.hover();
	await userRow.getByRole('button', { name: '切换为更新的分支' }).click();
	await expect(reply.getByText(/我在听/)).toBeVisible();
});

test('AI 状态工具：演示模式切换地点、换装并支持手动补执行', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'behavior');
	await page.locator('#ai-tools-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();
	await openTab(page, 'chat');

	await page.locator('[data-chat-input]').fill('时间推进，过了一段时间');
	await page.getByRole('button', { name: '发送' }).click();
	const assistantBubble = page.locator('.message.assistant').first();
	await expect(assistantBubble).toBeVisible();
	const toolFeedback = assistantBubble.locator('.tool-segment');
	await expect(toolFeedback).toHaveCount(1);

	const assistantRow = page.locator('.message-row.assistant').first();
	await assistantRow.hover();
	await assistantRow.getByRole('button', { name: '决策模型状态补执行' }).click();
	await expect(toolFeedback).toHaveCount(2);
	await expect(page.getByText(/决策模型已同步/)).toBeVisible();

	await page.locator('[data-chat-input]').fill('我们去食堂吧');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('学校 > 食堂', { exact: true })).toBeVisible();

	await page.locator('[data-chat-input]').fill('换上运动服');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('黑色卫衣').first()).toBeVisible();
});

test('版本页切换回退状态与对话', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	await page.locator('[data-chat-input]').fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	await openTab(page, 'state');
	await chooseSelect(page, '#outfit-top', '黑色卫衣');

	await openTab(page, 'versions');
	await page.getByRole('button', { name: '展开' }).first().click();
	const chainRows = page.locator('.branch-chain .version-row');
	await expect(chainRows).not.toHaveCount(0);
	await chainRows.locator('button', { hasText: '切换' }).last().dispatchEvent('click');
	await openTab(page, 'chat');
	await openInspectorTab(page, 'state');
	await expect(page.getByText('白色衬衫').first()).toBeVisible();
	await expect(page.getByText(/早上好/)).not.toBeVisible();
});

test('版本页删除与批量删除分支', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.locator('[data-chat-input]').fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	await openTab(page, 'versions');
	await page.getByRole('button', { name: '展开' }).first().click();
	await page
		.locator('.branch-chain .version-row')
		.locator('button', { hasText: '切换' })
		.last()
		.dispatchEvent('click');
	await openTab(page, 'chat');
	await expect(page.locator('.message-row')).toHaveCount(0);
	await page.locator('[data-chat-input]').fill('中午好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	await openTab(page, 'versions');
	await expect(page.locator('.branch-card')).toHaveCount(2);
	const targetBranch = page.locator('.branch-card').first();
	const expandTarget = targetBranch.getByRole('button', { name: '展开' });
	if ((await expandTarget.count()) > 0) await expandTarget.click();
	await expect(targetBranch.locator('.branch-chain .version-row')).not.toHaveCount(0);
	const targetSnapshotCount = await targetBranch
		.locator('.branch-chain .version-row:not(.shared)')
		.count();
	const snapshotsBefore = await snapshotCount(page);
	await targetBranch.getByRole('button', { name: '删除', exact: true }).click();
	let confirmation = page.getByRole('alertdialog', { name: '删除分支' });
	await expect(confirmation).toBeVisible();
	await confirmation.getByRole('button', { name: '删除', exact: true }).click();
	await expect(page.locator('.branch-card')).toHaveCount(1);
	await expect.poll(() => snapshotCount(page)).toBe(snapshotsBefore - targetSnapshotCount);

	// 删除当前分支后 head 回退到分叉点，再新增一条分支验证批量删除。
	await openTab(page, 'chat');
	await expect(page.locator('.message-row')).toHaveCount(0);
	await page.locator('[data-chat-input]').fill('晚上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();

	await openTab(page, 'versions');
	await expect(page.locator('.branch-card')).toHaveCount(2);
	await page.getByRole('button', { name: '批量删除' }).click();
	await expect(page.locator('.batch-bar')).toBeVisible();
	await page.locator('.branch-card .branch-header input[type="checkbox"]').first().check();
	await page.getByRole('button', { name: /删除所选/ }).click();
	confirmation = page.getByRole('alertdialog', { name: '删除所选分支' });
	await expect(confirmation).toBeVisible();
	await confirmation.getByRole('button', { name: '删除', exact: true }).click();
	await expect(page.locator('.batch-bar')).not.toBeVisible();
	await expect(page.locator('.branch-card')).toHaveCount(1);
});

test('快捷命令补全、斜杠命令执行与 /help 提示词排除', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const input = page.locator('[data-chat-input]');
	const suggest = page.locator('.suggest-popup');

	// 快捷命令按钮输入 / 并弹出真实命令补全。
	await page.getByRole('button', { name: '快捷命令' }).click();
	await expect(input).toHaveValue('/');
	await expect(suggest.getByRole('option', { name: /\/goto 地点/ })).toBeVisible();
	await input.press('Enter');
	await expect(input).toHaveValue('/goto ');
	await expect(suggest.getByRole('option', { name: /学校 > 食堂/ })).toBeVisible();
	await input.press('ArrowDown');
	await input.press('ArrowDown');
	await input.press('Enter');
	await expect(input).toHaveValue('/goto 学校 > 食堂');
	await input.press('Enter');
	await expect(page.getByText('学校 > 食堂', { exact: true })).toBeVisible();

	await input.fill('/wear 上衣=黑色卫衣');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('黑色卫衣').first()).toBeVisible();

	await input.fill('/time +30');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.chip').first()).toContainText('周一 08:30');

	await input.fill('/help');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message.system').last()).toBeVisible();

	// 开启开发者模式后发送普通消息，完整提示词不包含 /help 帮助文本。
	await openSettings(page, 'profile');
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();
	await openTab(page, 'chat');
	await input.fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').last()).toBeVisible();
	await page.getByRole('button', { name: '开发者：查看最近一次完整提示词' }).click();
	const promptBody = page.locator('.prompt-modal-body');
	await expect(promptBody.getByText('【当前状态】').first()).toBeVisible();
	await expect(promptBody.getByText(/可用 RP 快捷命令/)).toHaveCount(0);
	await expect(promptBody.getByText('早上好')).toBeVisible();
});

test('日程：时间推进生成快照，配置编辑与自动排序不生成快照', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'schedule');
	await expect(page.locator('.list-row')).toHaveCount(3);
	const initialSnapshots = await snapshotCount(page);

	await page.getByRole('button', { name: '+15m' }).click();
	await expect(page.locator('.chip').first()).toContainText('周一 08:15');
	await expect.poll(() => snapshotCount(page)).toBe(initialSnapshots + 1);

	// 修改最后一条（午休）的星期：配置编辑不生成快照。
	await chooseSelect(page, '.list-row .schedule-day-select .select-trigger >> nth=-1', '周日');
	await expect(page.locator('.list-row .schedule-day-select .select-trigger').last()).toContainText(
		'周日'
	);
	expect(await snapshotCount(page)).toBe(initialSnapshots + 1);

	// 新增 11:00 的条目自动插入到国文课与午休之间，同样不生成快照。
	await page.locator('#entry-title').fill('午读');
	await page.locator('#entry-start').fill('11:00');
	await page.locator('#entry-end').fill('11:30');
	await page.getByRole('button', { name: '添加日程' }).click();
	await expect(page.locator('.list-row')).toHaveCount(4);
	await expect(page.locator('.list-row').nth(2).locator('input[type="time"]').first()).toHaveValue(
		'11:00'
	);

	await page.locator('#entry-title').fill('晚自习');
	await page.locator('#entry-start').fill('19:00');
	await page.locator('#entry-end').fill('20:30');
	await page.getByRole('button', { name: '添加日程' }).click();
	await expect(page.locator('.list-row')).toHaveCount(5);
	await expect(page.locator('.list-row').nth(3).locator('input[type="time"]').first()).toHaveValue(
		'19:00'
	);
	expect(await snapshotCount(page)).toBe(initialSnapshots + 1);
});

test('地点库与衣柜维护编辑不生成快照，并反映到状态', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const initialSnapshots = await snapshotCount(page);

	await openTab(page, 'locations');
	await page.locator('#new-place-category').fill('校外');
	await page.locator('#new-place-name').fill('海边');
	await page.locator('#new-place-desc').fill('午后涨潮，可以听到海浪声');
	await page.getByRole('button', { name: '添加地点' }).click();
	const offCampusGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '校外' }) });
	await expect(offCampusGroup.locator('input[placeholder="地点名"]').last()).toHaveValue('海边');
	expect(await snapshotCount(page)).toBe(initialSnapshots);
	await expectSelectOption(page, '#current-place', '校外 > 海边');
	await chooseSelect(page, '#current-place', '校外 > 海边');
	await expect.poll(() => snapshotCount(page)).toBe(initialSnapshots + 1);

	await openTab(page, 'wardrobe');
	await page.locator('#new-item-category').fill('常服');
	await page.locator('#new-item-name').fill('白色连衣裙');
	await page.locator('#new-item-desc').fill('白色碎花连衣裙，及膝，裙摆很轻');
	await page.getByRole('button', { name: '添加衣物' }).click();
	const casualGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '常服' }) });
	await expect(casualGroup.locator('input[placeholder="衣物名"]').last()).toHaveValue('白色连衣裙');
	expect(await snapshotCount(page)).toBe(initialSnapshots + 1);
	await expectSelectOption(page, '#wardrobe-top', '白色连衣裙');
	await chooseSelect(page, '#wardrobe-top', '白色连衣裙');
	await expect.poll(() => snapshotCount(page)).toBe(initialSnapshots + 2);

	await openTab(page, 'chat');
	await expect(page.getByText('校外 > 海边')).toBeVisible();
	await expect(page.getByText('白色连衣裙').first()).toBeVisible();
});

test('地点分类在失焦/回车时才提交，输入过程不实时分组', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'locations');
	await page.locator('#new-place-category').fill('市中心');
	await page.locator('#new-place-name').fill('测试地点A');
	await page.getByRole('button', { name: '添加地点' }).click();

	const cityGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '市中心' }) });
	const rowCategory = cityGroup.locator('input[placeholder="分类"]').last();
	await expect(rowCategory).toHaveValue('市中心');

	await rowCategory.click();
	await rowCategory.fill('商业街');
	await expect(page.locator('.group-name', { hasText: '市中心' })).toBeVisible();
	await expect(page.locator('.group-name', { hasText: '商业街' })).toHaveCount(0);

	await rowCategory.press('Enter');
	const businessGroup = page.locator('div.group').filter({
		has: page.locator('.group-name', { hasText: '商业街' })
	});
	await expect(businessGroup.locator('input[placeholder="分类"]').last()).toHaveValue('商业街');
	await expect(businessGroup.locator('input[placeholder="地点名"]').last()).toHaveValue(
		'测试地点A'
	);
});

test('设置页选择服务商预设自动填充地址与模型，行为设置可保存', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: 'DeepSeek' }).click();
	await expect(page.locator('#svc-base-url')).toHaveValue('https://api.deepseek.com/v1');
	await expect(page.locator('.editor-model-row')).toHaveCount(1);
	await expect(page.locator('.editor-model-row input[aria-label="模型 ID"]')).toHaveValue(
		'deepseek-v4-flash'
	);
	await expect(page.locator('#svc-model')).toHaveValue('');

	await page.locator('.provider-back-btn').click();
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: 'Ollama' }).click();
	await expect(page.locator('#svc-base-url')).toHaveValue('http://localhost:11434/v1');

	await openSettings(page, 'memory');
	await expect(page.locator('#auto-compact-enabled')).toBeChecked();
	await page.locator('#auto-compact-enabled').uncheck();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();
});

test('提示词独立编辑保存，角色名保存不回清', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'profile');
	await expect(page.locator('#profile-name')).toHaveValue('绫音');

	await openTab(page, 'prompts');
	await expect(page.locator('#prompt-system')).not.toHaveValue('');
	await expect(page.locator('#prompt-character')).toHaveValue('');
	await expect(page.locator('#prompt-user')).toHaveValue('');
	await expect(page.locator('#prompt-world')).toHaveValue('');
	await expect(page.locator('#prompt-style')).toHaveValue('');

	await page.locator('#prompt-system').fill('回复规则：不得承认自己是 AI');
	await page.locator('#prompt-character').fill('你叫测试角色');
	await page.locator('#prompt-user').fill('用户是你的同学');
	await page.locator('#prompt-world').fill('现代虚拟学园');
	await page.locator('#prompt-style').fill('余华式白描');
	await page.getByRole('button', { name: '保存提示词' }).click();
	await expect(page.getByText('提示词已保存')).toBeVisible();
	await expect(page.locator('#prompt-system')).toHaveValue('回复规则：不得承认自己是 AI');
	await expect(page.locator('#prompt-character')).toHaveValue('你叫测试角色');

	await openSettings(page, 'profile');
	await page.locator('#profile-name').fill('测试角色');
	await page.locator('#profile-name').press('Tab');
	await expect(page.getByText('角色档案已保存').last()).toBeVisible();
	await openTab(page, 'prompts');
	await expect(page.locator('#prompt-character')).toHaveValue('你叫测试角色');

	await page.getByRole('button', { name: '恢复默认提示词' }).click();
	await expect(page.locator('#prompt-system')).not.toHaveValue('');
	await expect(page.locator('#prompt-character')).toHaveValue('');

	await openSettings(page, 'profile');
	await page.locator('#profile-name').fill('绫音');
	await page.locator('#profile-name').press('Tab');
	await expect(page.getByText('角色档案已保存').last()).toBeVisible();
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();
	await openTab(page, 'chat');
	await page.locator('[data-chat-input]').fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await page.getByRole('button', { name: '开发者：查看最近一次完整提示词' }).click();
	const promptModal = page.locator('.prompt-modal');
	await expect(promptModal).toBeVisible();
	await expect(promptModal.getByText('【当前状态】').first()).toBeVisible();
	await promptModal.getByRole('button', { name: '关闭' }).click();
	await expect(promptModal).not.toBeVisible();
});

test('AI 生成：地点、衣物与日程按选项生成并批量导入，不生成快照', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const initialSnapshots = await snapshotCount(page);

	await openTab(page, 'locations');
	await page.getByRole('button', { name: 'AI 生成地点' }).click();
	let modal = page.locator('.ai-modal');
	await expect(modal).toBeVisible();
	await chooseSelect(page, '#ai-worldview', '古代');
	await page.locator('#ai-requirements').fill('书院学园');
	await modal.getByRole('button', { name: '生成地点', exact: true }).click();
	await expect(modal.getByText(/书院 > 讲堂/)).toBeVisible();
	await modal.locator('.ai-item').filter({ hasText: '马厩' }).locator('input').uncheck();
	await page.getByRole('button', { name: /导入所选/ }).click();
	await expect(modal).not.toBeVisible();
	await expectSelectOption(page, '#current-place', '书院 > 讲堂');
	expect(await snapshotCount(page)).toBe(initialSnapshots);

	await openTab(page, 'wardrobe');
	await page.getByRole('button', { name: 'AI 生成衣物' }).click();
	modal = page.locator('.ai-modal');
	await expect(modal).toBeVisible();
	await expect(page.locator('#ai-gender')).toBeVisible();
	await chooseSelect(page, '#ai-gender', '男');
	await page.locator('#ai-requirements').fill('日常便服');
	await modal.getByRole('button', { name: '生成衣物', exact: true }).click();
	await expect(modal.getByText(/白衬衫/)).toBeVisible();
	await expect(modal.getByText(/白色连衣裙/)).toHaveCount(0);
	await page.getByRole('button', { name: /导入所选/ }).click();
	await expect(modal).not.toBeVisible();
	await expectSelectOption(page, '#wardrobe-top', '白衬衫');
	expect(await snapshotCount(page)).toBe(initialSnapshots);

	await openTab(page, 'schedule');
	await page.getByRole('button', { name: 'AI 生成日程' }).click();
	modal = page.locator('.ai-modal');
	await page.locator('#ai-requirements').fill('一周课程安排');
	await modal.getByRole('button', { name: '生成日程', exact: true }).click();
	await expect(modal.getByText(/武术课/)).toBeVisible();
	await page.getByRole('button', { name: /导入所选/ }).click();
	await expect(modal).not.toBeVisible();
	await expect(page.locator('.list-row')).toHaveCount(7);
	expect(await snapshotCount(page)).toBe(initialSnapshots);
});

test('地点库与衣柜支持拖拽排序且不生成快照', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const initialSnapshots = await snapshotCount(page);

	await openTab(page, 'locations');
	const schoolGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '学校' }) });
	let rows = schoolGroup.locator('.list-row');
	await expect(rows.first()).toHaveAttribute('draggable', 'false');
	await page.getByRole('button', { name: '调整顺序' }).click();
	await expect(rows.first()).toHaveAttribute('draggable', 'true');
	await expect(rows.locator('input[placeholder="地点名"]').first()).toHaveValue('学院正门');
	await rows.nth(0).dragTo(rows.nth(2));
	await expect(rows.locator('input[placeholder="地点名"]').first()).toHaveValue('教室 2-B');
	expect(await snapshotCount(page)).toBe(initialSnapshots);

	await openTab(page, 'wardrobe');
	const casualGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '常服' }) });
	rows = casualGroup.locator('.list-row');
	await expect(rows.first()).toHaveAttribute('draggable', 'false');
	await page.getByRole('button', { name: '调整顺序' }).click();
	await expect(rows.first()).toHaveAttribute('draggable', 'true');
	await expect(rows.locator('input[placeholder="衣物名"]').first()).toHaveValue('白色衬衫');
	await rows.nth(0).dragTo(rows.nth(2));
	await expect(rows.locator('input[placeholder="衣物名"]').first()).toHaveValue('深蓝百褶裙');
	expect(await snapshotCount(page)).toBe(initialSnapshots);
});

test('删除地点/衣柜/日程需确认：取消不删除，确认才删除', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	await openTab(page, 'locations');
	const schoolGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '学校' }) });
	await schoolGroup.locator('button[aria-label="删除地点"]').first().click();
	let confirmation = page.getByRole('alertdialog', { name: '删除地点' });
	await expect(confirmation).toBeVisible();
	await confirmation.getByRole('button', { name: '取消' }).click();
	await expect(schoolGroup.locator('input[placeholder="地点名"]').first()).toHaveValue('学院正门');

	await schoolGroup.locator('button[aria-label="删除地点"]').first().click();
	confirmation = page.getByRole('alertdialog', { name: '删除地点' });
	await confirmation.getByRole('button', { name: '删除', exact: true }).click();
	await expect(schoolGroup.locator('input[placeholder="地点名"]').first()).toHaveValue('教室 2-B');

	await openTab(page, 'wardrobe');
	const casualGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '常服' }) });
	await casualGroup.locator('button[aria-label="删除衣物"]').first().click();
	confirmation = page.getByRole('alertdialog', { name: '删除衣物' });
	await confirmation.getByRole('button', { name: '取消' }).click();
	await expect(casualGroup.locator('input[placeholder="衣物名"]').first()).toHaveValue('白色衬衫');

	await openTab(page, 'schedule');
	await page.locator('.list-row button[aria-label="删除条目"]').first().click();
	confirmation = page.getByRole('alertdialog', { name: '删除日程' });
	await confirmation.getByRole('button', { name: '取消' }).click();
	await expect(page.locator('.list-row')).toHaveCount(3);
});

test('地点库、衣柜与日程 JSON 模板导出与导入', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	await openTab(page, 'locations');
	let [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '导出地点', exact: true }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/地点库-\d{8}-\d{4}\.json/);
	const placesTemplate = JSON.stringify({
		kind: 'locations',
		version: 1,
		items: [
			{ category: '测试', name: '测试地点', description: '来自模板' },
			{ category: '学校', name: '食堂', description: '已存在，应去重' }
		]
	});
	await page.locator('input[type="file"]').setInputFiles({
		name: 'places.json',
		mimeType: 'application/json',
		buffer: Buffer.from(placesTemplate, 'utf8')
	});
	await expect(page.getByText(/已导入 1 项到地点库/)).toBeVisible();
	await expectSelectOption(page, '#current-place', '测试 > 测试地点');

	await openTab(page, 'wardrobe');
	[download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '导出衣柜', exact: true }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/衣柜-\d{8}-\d{4}\.json/);
	const wardrobeTemplate = JSON.stringify({
		kind: 'wardrobe',
		version: 1,
		items: [{ category: '测试', kind: 'top', name: '测试衬衫', description: '来自模板' }]
	});
	await page.locator('input[type="file"]').setInputFiles({
		name: 'wardrobe.json',
		mimeType: 'application/json',
		buffer: Buffer.from(wardrobeTemplate, 'utf8')
	});
	await expect(page.getByText(/已导入 1 项到衣柜/)).toBeVisible();
	await expectSelectOption(page, '#wardrobe-top', '测试衬衫');

	await openTab(page, 'schedule');
	[download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '导出日程', exact: true }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/日程表-\d{8}-\d{4}\.json/);
	const scheduleTemplate = JSON.stringify({
		kind: 'schedule',
		version: 1,
		items: [{ day: 3, title: '夜跑', start: '23:00', end: '23:30' }]
	});
	await page.locator('input[type="file"]').setInputFiles({
		name: 'schedule.json',
		mimeType: 'application/json',
		buffer: Buffer.from(scheduleTemplate, 'utf8')
	});
	await expect(page.getByText(/已导入 1 项到日程表/)).toBeVisible();
	await expect(page.locator('.list-row').last().locator('input[type="time"]').first()).toHaveValue(
		'23:00'
	);
});

test('@smoke 工作区导出与导入（.cbox 恢复对话与配置）', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.locator('[data-chat-input]').fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();
	await openTab(page, 'locations');
	await page.locator('#new-place-name').fill('备份地点');
	await page.locator('#new-place-desc').fill('来自备份');
	await page.getByRole('button', { name: '添加地点' }).click();

	await openSettings(page, 'data');
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '导出工作区' }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/^cosbox-\d{8}-\d{4}\.cbox$/);
	const path = await download.path();

	await openTab(page, 'versions');
	await page.getByRole('button', { name: '展开' }).first().click();
	await page
		.locator('.branch-chain .version-row')
		.locator('button', { hasText: '切换' })
		.last()
		.dispatchEvent('click');
	await openTab(page, 'chat');
	await expect(page.locator('.message.assistant')).toHaveCount(0);

	await openSettings(page, 'data');
	await page.locator('input[type="file"][accept=".cbox"]').setInputFiles(path!);
	await expect(page.getByText('工作区已导入')).toBeVisible();
	await openTab(page, 'chat');
	await expect(page.locator('.message-row.assistant .message-controls').first()).toBeVisible();
	await openTab(page, 'locations');
	await expect(page.locator('input[placeholder="地点名"]').last()).toHaveValue('备份地点');
});

test('开发者预览与实际请求提示词一致', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'prompts');
	await page.locator('#prompt-creator-notes').fill('预览作者注释');
	await page.locator('#creator-notes-depth').fill('0');
	await page.locator('#creator-notes-position').selectOption('after');
	await page.locator('#creator-notes-order').fill('20');
	await page.locator('#prompt-post-history').fill('预览历史后指令');
	await page.locator('#post-history-depth').fill('0');
	await page.locator('#post-history-position').selectOption('after');
	await page.locator('#post-history-order').fill('10');
	await page.getByRole('button', { name: '保存提示词' }).click();
	await expect(page.getByText('提示词已保存')).toBeVisible();

	await openSettings(page, 'profile');
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();
	await openTab(page, 'chat');

	// 输入但未发送：预览包含待发送消息与完整提示词，且不产生聊天记录。
	await page.locator('[data-chat-input]').fill('早上好');
	await page.getByRole('button', { name: '预览提示词' }).click();
	let previewModal = page.locator('.prompt-modal');
	await expect(previewModal).toBeVisible();
	const previewParts = await previewModal.locator('.prompt-modal-body pre').allTextContents();
	const previewText = previewParts.join('\n');
	expect(previewText).toContain('【历史后指令】\n预览历史后指令');
	expect(previewText).toContain('【作者注释】\n预览作者注释');
	expect(previewText.indexOf('【历史后指令】')).toBeLessThan(previewText.indexOf('【作者注释】'));
	expect(previewText).toContain('早上好');
	await expect(page.locator('.message.user')).toHaveCount(0);
	await previewModal.getByRole('button', { name: '关闭' }).click();

	// 斜杠命令预览提示不会调用 LLM。
	await page.locator('[data-chat-input]').fill('/help');
	await page.getByRole('button', { name: '预览提示词' }).click();
	previewModal = page.locator('.prompt-modal');
	await expect(previewModal.getByText(/将以斜杠命令执行/)).toBeVisible();
	await previewModal.getByRole('button', { name: '关闭' }).click();

	await page.locator('[data-chat-input]').fill('早上好');
	await page.getByRole('button', { name: '预览提示词' }).click();
	previewModal = page.locator('.prompt-modal');
	const previewDraftParts = await previewModal.locator('.prompt-modal-body pre').allTextContents();
	await previewModal.getByRole('button', { name: '关闭' }).click();
	await page.getByRole('button', { name: '发送', exact: true }).click();
	await expect(page.locator('.message-row.assistant .message-controls').last()).toBeVisible();
	await page.getByRole('button', { name: '开发者：查看最近一次完整提示词' }).click();
	const actualParts = await page.locator('.prompt-modal-body pre').allTextContents();
	expect(actualParts).toEqual(previewDraftParts);
});

test('检视器只在聊天页挂载且各页只读展示真实数据', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const inspector = page.locator('.inspector');
	const toggle = page.getByRole('button', { name: '切换检视器' });
	await expect(inspector).toBeVisible();
	await expect(toggle).toBeVisible();
	for (const label of ['状态', '衣柜日程', '时间线', '上下文']) {
		await expect(inspector.getByRole('radio', { name: label, exact: true })).toBeVisible();
	}

	await openInspectorTab(page, 'state');
	const body = inspector.locator('.inspector-body');
	await expect(body.locator('input, select, textarea, button')).toHaveCount(0);
	const snapshotsState = await snapshotCount(page);

	await openInspectorTab(page, 'wardrobe');
	await expect(inspector.getByRole('heading', { name: '衣柜日程' })).toBeVisible();
	await expect(
		inspector.locator('.inspector-body input, .inspector-body select, .inspector-body button')
	).toHaveCount(0);
	await expect(inspector.locator('.ws-outfit-value').filter({ hasText: '白色衬衫' })).toBeVisible();
	expect(await snapshotCount(page)).toBe(snapshotsState);

	await openInspectorTab(page, 'timeline');
	await expect(inspector.getByRole('heading', { name: '版本与分支' })).toBeVisible();
	await openInspectorTab(page, 'context');
	await expect(inspector.locator('.ctxp')).toBeVisible();
	await expect(inspector.locator('.wsp')).toBeVisible();

	// 世界、角色、记忆与设置页面不挂载检视器。
	for (const target of ['wardrobe', 'schedule', 'prompts', 'memory'] as const) {
		await openTab(page, target);
		await expect(inspector).toHaveCount(0);
		await expect(toggle).toHaveCount(0);
	}
	await openSettings(page, 'model');
	await expect(inspector).toHaveCount(0);
	await expect(toggle).toHaveCount(0);

	await openTab(page, 'chat');
	await expect(toggle).toBeVisible();
	await expect(inspector).toHaveCount(1);
	const cls = (await inspector.getAttribute('class')) ?? '';
	if (!cls.split(/\s+/).includes('open')) await toggle.click();
	for (const label of ['状态', '衣柜日程', '时间线', '上下文']) {
		await expect(inspector.getByRole('radio', { name: label, exact: true })).toBeVisible();
	}
});

test('角色入口：单角色档案直达状态与衣柜', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'character');
	await expect(page.getByRole('heading', { name: '角色档案' })).toBeVisible();
	await expect(page.getByText('绫音').first()).toBeVisible();
	await expect(page.getByText('角色库')).toHaveCount(0);
	await expect(page.locator('.inspector')).toHaveCount(0);
	await expect(page.locator('#outfit-top')).toHaveCount(0);
	const subnav = page.locator('.workspace-subnav:not(.mobile-subnav)');
	for (const label of ['角色档案', '状态', '提示词', '导入导出']) {
		await expect(subnav.getByRole('button', { name: label, exact: true })).toBeVisible();
	}
	await subnav.getByRole('button', { name: '状态', exact: true }).click();
	await expect(page.getByRole('heading', { name: '角色状态编辑器' })).toBeVisible();
	await expect(page.locator('.inspector')).toHaveCount(0);
	await expect(page.locator('#outfit-top')).toBeVisible();
	const before = await snapshotCount(page);
	await chooseSelect(page, '#outfit-top', '黑色卫衣');
	await expect.poll(() => snapshotCount(page)).toBe(before + 1);

	await openTab(page, 'character');
	await page
		.locator('.character-capabilities')
		.getByRole('button', { name: '衣柜', exact: true })
		.click();
	await expect(page.getByRole('heading', { name: '衣柜', exact: true })).toBeVisible();
	await expect(page.locator('.inspector')).toHaveCount(0);
});

test('命令面板与设置浮层：键盘操作、互斥与焦点层级', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	await page.keyboard.press('Control+k');
	const palette = page.getByRole('dialog', { name: '命令面板' });
	await expect(palette).toBeVisible();
	const paletteInput = palette.getByPlaceholder(/搜索命令/);
	await expect(paletteInput).toBeFocused();
	await paletteInput.fill('打开设置');
	const options = palette.getByRole('option');
	await expect(options.first()).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowDown');
	await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowUp');
	await expect(options.first()).toHaveAttribute('aria-selected', 'true');
	await paletteInput.fill('绝对不存在的命令xyz');
	await expect(palette.getByText('没有匹配的命令')).toBeVisible();

	await paletteInput.fill('主题');
	await page.keyboard.press('Enter');
	await expect(palette).toHaveCount(0);
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	await expect(settings.locator('.settings-nav-btn[data-section="theme"]')).toHaveClass(/active/);
	await expect(settings.getByRole('radiogroup', { name: '颜色模式' })).toBeVisible();

	await page.keyboard.press('Control+k');
	await expect(palette).toBeVisible();
	await expect(settings).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(palette).toHaveCount(0);

	await page.keyboard.press('Control+k');
	await paletteInput.fill('世界 · 衣柜');
	await expect(palette.getByRole('option', { name: /世界 · 衣柜/ })).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(palette).toHaveCount(0);
	await expect(page.getByRole('heading', { name: '衣柜', exact: true })).toBeVisible();
	await expect(page.locator('.inspector')).toHaveCount(0);

	await page.keyboard.press('Control+k');
	await paletteInput.fill('新建');
	await expect(palette.getByRole('option', { name: /新建 \/ 导入工作区/ })).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(palette).toHaveCount(0);
	let manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await expect(manager.getByPlaceholder('新工作区名称')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(manager).toHaveCount(0);

	// 设置浮层搜索、ESC 清理、焦点循环与嵌套层级。
	await openTab(page, 'settings');
	await expect(settings).toBeVisible();
	const search = settings.getByPlaceholder('搜索设置');
	await expect(search).toBeFocused();
	await search.fill('主题');
	await expect(settings.getByRole('option', { name: /主题目录/ })).toBeVisible();
	await search.press('Enter');
	await expect(settings.locator('.settings-nav-btn[data-section="theme"]')).toHaveClass(/active/);
	await search.fill('不存在xyz');
	await expect(settings.getByText('没有匹配的设置项')).toBeVisible();
	await search.press('Escape');
	await expect(search).toHaveValue('');
	await expect(settings).toBeVisible();
	await expect(search).toBeFocused();
	for (let i = 0; i < 4; i += 1) {
		await page.keyboard.press('Tab');
	}
	expect(
		await page.evaluate(() => Boolean(document.activeElement?.closest('.settings-modal')))
	).toBe(true);

	const wsChip = settings.locator('.sm-topbar .sm-ws-chip');
	await expect(wsChip).toContainText('默认工作区');
	await wsChip.click();
	manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await expect(settings).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(manager).toHaveCount(0);
	await expect(settings).toBeVisible();

	await search.focus();
	await page.keyboard.press('Escape');
	await expect(settings).toHaveCount(0);
	await expect(page.locator('.app-rail [data-primary="settings"]')).toBeFocused();
});

test('网页搜索：提供商启用与 API Key 表单', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'websearch');
	await page
		.locator('.web-search-card')
		.filter({ hasText: 'Exa' })
		.getByRole('button', { name: '使用' })
		.click();
	await expect(page.locator('.web-search-card.selected')).toContainText('Exa');
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: '网络搜索' })).toBeVisible();

	await openSettings(page, 'websearch');
	const card = page.locator('.web-search-card').filter({ hasText: 'Serper' });
	await card.getByRole('button', { name: /需要 API Key/ }).click();
	await expect(card.getByLabel('Serper API Key')).toBeVisible();
	await expect(card.getByRole('button', { name: '保存', exact: true })).toBeVisible();
	await expect(card.getByRole('button', { name: '使用', exact: true })).toBeVisible();
});

test('@smoke AI 一次回复可包含多段：工具轮次叙事文本与最终回复都保留', async ({ page }) => {
	let call = 0;
	await page.route('**/llm-proxy/**', async (route) => {
		call += 1;
		if (call === 1) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					choices: [
						{
							message: {
								content: '（愣了一下，低头看看自己，脸颊一下子红了）啊！？我……',
								tool_calls: [
									{
										id: 'c1',
										type: 'function',
										function: {
											name: 'set_outfit',
											arguments: JSON.stringify({ slot: '上衣', item: '黑色卫衣' })
										}
									}
								]
							}
						}
					]
				})
			});
		} else {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					choices: [
						{
							message: {
								content: '（手忙脚乱地把衬衫扣子扣好）呼——这下不会着凉了。'
							}
						}
					]
				})
			});
		}
	});

	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await addDeepSeekService(page);
	await openSettings(page, 'behavior');
	await page.locator('#ai-tools-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();

	await openTab(page, 'chat');
	const before = await snapshotCount(page);
	await page.locator('[data-chat-input]').fill('好了快穿上吧，别着凉了');
	await page.getByRole('button', { name: '发送' }).click();

	await page.locator('.message.assistant .work-process summary').click();
	await expect(
		page.locator('.messages').getByText('（愣了一下，低头看看自己，脸颊一下子红了）啊！？我……')
	).toBeVisible();
	await expect(
		page.locator('.messages').getByText('（手忙脚乱地把衬衫扣子扣好）呼——这下不会着凉了。')
	).toBeVisible();
	await expect(page.locator('.message.assistant')).toHaveCount(1);
	await expect(page.locator('.message.assistant .tool-segment')).toHaveCount(1);
	await expect(page.getByText('黑色卫衣').first()).toBeVisible();
	await expect(page.getByText(/【工具调用】set_outfit/).first()).toBeVisible();
	await expect.poll(() => snapshotCount(page)).toBe(before + 3);
});

test('@smoke 流式输出：按 SSE 渲染内容与思考，请求携带 stream 参数', async ({ page }) => {
	let requestBody: Record<string, unknown> | null = null;
	await page.route('**/llm-proxy/**', async (route) => {
		requestBody = route.request().postDataJSON();
		const chunks = [
			'data: {"choices":[{"delta":{"reasoning_content":"让我想想"}}]}\n\n',
			'data: {"choices":[{"delta":{"reasoning_content":"现在回答"}}]}\n\n',
			'data: {"choices":[{"delta":{"role":"assistant","content":"你"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"好呀"}}]}\n\n',
			'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":3}}\n\n',
			'data: [DONE]\n\n'
		];
		await route.fulfill({
			status: 200,
			contentType: 'text/event-stream',
			body: chunks.join('')
		});
	});

	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await addDeepSeekService(page);
	await openSettings(page, 'behavior');
	await page.locator('#stream-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();

	await openTab(page, 'chat');
	await page.locator('[data-chat-input]').fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	const bubble = page.locator('.message.assistant').last();
	await expect(bubble).toContainText('你好呀');
	await expect(bubble.locator('.thinking')).toContainText('让我想想现在回答');
	expect(requestBody).toMatchObject({ stream: true, stream_options: { include_usage: true } });
});

test('打断生成：busy 时发送按钮变「停止」，点击中止请求', async ({ page }) => {
	await page.route('**/llm-proxy/**', async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 30_000));
		await route.fulfill({
			status: 200,
			contentType: 'text/event-stream',
			body: 'data: [DONE]\n\n'
		});
	});

	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await addDeepSeekService(page);
	await openSettings(page, 'behavior');
	await page.locator('#stream-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await openTab(page, 'chat');
	await page.locator('[data-chat-input]').fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();

	const stopBtn = page.getByRole('button', { name: '停止生成' });
	await expect(stopBtn).toBeVisible();
	await stopBtn.click();
	await expect(page.getByRole('button', { name: '发送' })).toBeVisible();
	await expect(page.locator('.message.assistant')).toHaveCount(0);
});
