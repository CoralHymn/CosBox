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

/** 示例角色卡 JSON（chara_card_v3 规范）。 */
const SAMPLE_CARD = JSON.stringify({
	spec: 'chara_card_v3',
	spec_version: '3.0',
	data: {
		name: '测试角色',
		description: '来自测试卡的角色背景',
		first_mes: '你好，我是测试角色。'
	}
});

/** 在当前设置页通过「模型提供商」添加一个 DeepSeek 服务并绑定全部角色。 */
async function addDeepSeekService(page: Page): Promise<void> {
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: 'DeepSeek' }).click();
	await page.locator('#svc-api-key').fill('test-key');
	await page.getByRole('button', { name: '保存', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'DeepSeek', exact: true })).toBeVisible();
}

test('首访进入真实示例工作区并展示操作引导', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('dialog', { name: 'CosBox 三分钟导览' })).toBeVisible();
	await page.getByRole('button', { name: '开始三分钟导览' }).click();
	await expect(page.getByRole('region', { name: '当前导览章节' })).toBeVisible();
	await page.locator('.director-card-foot').getByRole('button', { name: '跳过导览' }).click();
	await expect(page.getByText('校庆前夜').first()).toBeVisible();

	// 不再有工作区选择界面与退出入口；从设置浮层右上角工作区入口切到默认工作区。
	await expect(page.getByText('选择一个工作区开始')).toHaveCount(0);
	await expect(page.getByRole('button', { name: '退出到工作区选择' })).toHaveCount(0);
	await openWorkspaceManager(page);
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await manager
		.locator('.ws-row')
		.filter({ hasText: '默认工作区' })
		.locator('.ws-enter')
		.click();
	await enterDefaultWorkspace(page);
	await expect(page.getByText('CosBox')).toBeVisible();
	await expect(page.getByRole('banner').getByText('周一 08:00')).toBeVisible();
	await expect(page.getByRole('banner').getByText('演示模式')).toBeVisible();
	await expect(page.getByText('开始一段新的故事吧')).toBeVisible();
});

test('发送消息：演示模式回复并追加快照', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const snapshotsBefore = await page.locator('.chip').filter({ hasText: '快照' }).textContent();

	await page.getByPlaceholder(/输入消息/).fill('你好，绫音');
	await page.getByRole('button', { name: '发送' }).click();

	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();
	await expect(page.locator('.message.user')).toHaveCount(1);
	await expect(page.locator('.message.assistant')).toHaveCount(1);

	await expect
		.poll(async () => page.locator('.chip').filter({ hasText: '快照' }).textContent())
		.toContain(String((snapshotsBefore ? parseInt(snapshotsBefore, 10) : 1) + 2));
});

test('导出最近消息日志：从最近用户发言开始包含回复', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	// 导出日志属于开发者功能：先开启开发者模式
	await openSettings(page, 'profile');
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();
	await openTab(page, 'chat');

	await page.getByPlaceholder(/输入消息/).fill('你好，绫音');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	const downloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: /导出最近日志/ }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/^cosbox-log-\d{8}-\d{4}\.txt$/);
	const path = await download.path();
	const content = readFileSync(path!, 'utf8');
	expect(content).toContain('[用户] 你好，绫音');
	expect(content).toContain('[角色] 嗯，我在听');
});

test('编辑 assistant 回复正文并原地落库', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.getByPlaceholder(/输入消息/).fill('你好，绫音');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	const bubble = page.locator('.message.assistant').first();
	const assistantRow = page.locator('.message-row.assistant').first();
	// 操作条位于气泡下方，悬浮才显示：先 hover 整行再点编辑
	await assistantRow.hover();
	await assistantRow.getByRole('button', { name: '编辑消息' }).click();
	const inlineEdit = bubble.locator('textarea.inline-edit');
	// 等待编辑区进入可编辑状态（原文由 effect 填充）
	await expect(inlineEdit).toBeAttached();
	await inlineEdit.fill('（编辑后）新的回应文本');
	await expect(inlineEdit).toHaveValue('（编辑后）新的回应文本');
	await assistantRow.getByRole('button', { name: '保存' }).click();

	await expect(bubble.getByText('（编辑后）新的回应文本')).toBeVisible();
	await expect(bubble.getByText(/我在听/)).not.toBeVisible();

	// 刷新后编辑内容仍保留（快照原地改写）
	await page.reload();
	await enterDefaultWorkspace(page);
	await expect(
		page.locator('.message.assistant').first().getByText('（编辑后）新的回应文本')
	).toBeVisible();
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
	await page.getByPlaceholder(/输入消息/).fill('你好，绫音');
	await page.getByRole('button', { name: '发送' }).click();
	const reply = page.locator('.message.assistant').first();
	const userRow = page.locator('.message-row.user').first();
	const assistantRow = page.locator('.message-row.assistant').first();
	await expect(reply.getByText(/我在听/)).toBeVisible();

	// 先把旧回复改成可区分的文本，便于验证分支切换
	await assistantRow.hover();
	await assistantRow.getByRole('button', { name: '编辑消息' }).click();
	await reply.locator('textarea.inline-edit').fill('（编辑后）旧分支回复');
	await expect(reply.locator('textarea.inline-edit')).toHaveValue('（编辑后）旧分支回复');
	await assistantRow.getByRole('button', { name: '保存' }).click();
	await expect(reply.getByText('（编辑后）旧分支回复')).toBeVisible();

	// 重试挂在用户气泡：回溯到该条用户消息并重新生成（演示模式恢复确定性原文）
	await userRow.hover();
	await userRow.getByRole('button', { name: '重新生成' }).click();
	await expect(reply.getByText(/我在听/)).toBeVisible();

	// 分支切换：< > 悬浮出现在用户气泡下方，可在旧分支与新分支之间往返
	await userRow.hover();
	await userRow.getByRole('button', { name: '切换为更早的分支' }).click();
	await expect(reply.getByText('（编辑后）旧分支回复')).toBeVisible();

	await userRow.hover();
	await userRow.getByRole('button', { name: '切换为更新的分支' }).click();
	await expect(reply.getByText(/我在听/)).toBeVisible();
});

test('手动 LLM 状态确认：灯泡按钮补执行状态工具', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	// 灯泡按钮依赖「允许 AI 自主修改状态」开关
	await openSettings(page, 'behavior');
	await page.locator('#ai-tools-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await openTab(page, 'chat');

	await page.getByPlaceholder(/输入消息/).fill('时间推进，过了一段时间');
	await page.getByRole('button', { name: '发送' }).click();
	const bubble = page.locator('.message.assistant').first();
	await expect(bubble.getByText(/时间过得真快/)).toBeVisible();

	const assistantBubble = page.locator('.message.assistant').first();
	const toolFeedback = assistantBubble.locator('.tool-segment');
	// 原生 demo 已按关键词调用一次 advance_time
	await expect(toolFeedback).toHaveCount(1);

	// 点击灯泡（AI 气泡下方）：LLM 判断需要变更并补执行 advance_time
	const assistantRow = page.locator('.message-row.assistant').first();
	await assistantRow.hover();
	await assistantRow.getByRole('button', { name: '决策模型状态补执行' }).click();

	await expect(toolFeedback).toHaveCount(2);
	await expect(page.getByText('决策模型已同步 1 项变更')).toBeVisible();
});

test('版本页切换回退状态与对话', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	// 先产生一条消息与一次状态变更
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	await openTab(page, 'state');
	await chooseSelect(page, '#outfit-top', '黑色卫衣');

	await openTab(page, 'versions');
	await expect(page.getByText('更新穿着').first()).toBeVisible();
	await expect(page.getByText('分支列表').first()).toBeVisible();

	// 分支默认收起：先展开，验证链内「新的在上、旧的在下」，再切换回根快照
	await page.getByRole('button', { name: '展开' }).first().click();
	const chainRows = page.locator('.branch-chain .version-row');
	await expect(chainRows.first()).toContainText('更新穿着');
	await expect(chainRows.last()).toContainText('初始状态');
	await chainRows.locator('button', { hasText: '切换' }).last().click();
	await openTab(page, 'chat');
	await openInspectorTab(page, 'state');
	await expect(page.getByText('白色衬衫').first()).toBeVisible();
	await expect(page.getByText(/早上好/)).not.toBeVisible();
});

test('版本页删除分支后快照数减少且分支消失', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	// 分支 A：早上好
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	// 切回根，再开分支 B：中午好
	await openTab(page, 'versions');
	await page.getByRole('button', { name: '展开' }).first().click();
	await page
		.locator('.branch-chain .version-row')
		.locator('button', { hasText: '切换' })
		.last()
		.click();
	await openTab(page, 'chat');
	await page.getByPlaceholder(/输入消息/).fill('中午好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	await openTab(page, 'versions');
	await expect(page.locator('.branch-card')).toHaveCount(2);

	const snapshotCount = async (): Promise<number> => {
		const text = await page.locator('.chip').filter({ hasText: '快照' }).textContent();
		const count = Number.parseInt(text?.match(/(\d+)\s*快照/)?.[1] ?? '', 10);
		expect(Number.isFinite(count)).toBe(true);
		return count;
	};
	const targetBranch = page.locator('.branch-card').first();
	const remainingBranch = page.locator('.branch-card').last();
	const targetHandle = await targetBranch.elementHandle();
	const remainingHandle = await remainingBranch.elementHandle();
	const remainingDescription = await remainingBranch
		.locator('.branch-header > .version-desc')
		.innerText();
	const expandTarget = targetBranch.getByRole('button', { name: '展开' });
	if ((await expandTarget.count()) > 0) await expandTarget.click();
	await expect(targetBranch.locator('.branch-chain .version-row')).not.toHaveCount(0);
	const targetSnapshotCount = await targetBranch
		.locator('.branch-chain .version-row:not(.shared)')
		.count();
	expect(targetSnapshotCount).toBeGreaterThan(0);
	const snapshotsBefore = await snapshotCount();

	await targetBranch.getByRole('button', { name: '删除', exact: true }).click();
	const confirmation = page.getByRole('alertdialog', { name: '删除分支' });
	await expect(confirmation).toBeVisible();
	await confirmation.getByRole('button', { name: '删除', exact: true }).click();

	await expect(page.locator('.branch-card')).toHaveCount(1);
	await expect(page.locator('.branch-card .branch-header > .version-desc')).toHaveText([
		remainingDescription
	]);
	await expect
		.poll(() => targetHandle?.evaluate((element) => document.contains(element)))
		.toBe(false);
	expect(await remainingHandle?.evaluate((element) => document.contains(element))).toBe(true);
	await expect.poll(snapshotCount).toBe(snapshotsBefore - targetSnapshotCount);
});

test('版本页批量删除：勾选分支后删除所选分支', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	// 分支 A
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	// 切回根，再开分支 B
	await openTab(page, 'versions');
	await page.getByRole('button', { name: '展开' }).first().click();
	await page
		.locator('.branch-chain .version-row')
		.locator('button', { hasText: '切换' })
		.last()
		.click();
	await openTab(page, 'chat');
	await page.getByPlaceholder(/输入消息/).fill('中午好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	await openTab(page, 'versions');
	await expect(page.locator('.branch-card')).toHaveCount(2);
	await page.getByRole('button', { name: '批量删除' }).click();
	await expect(page.locator('.batch-bar')).toBeVisible();

	// 勾选一条分支并接受应用内确认框
	await page.locator('.branch-card .branch-header input[type="checkbox"]').first().check();
	await page.getByRole('button', { name: /删除所选/ }).click();
	const confirmation = page.getByRole('alertdialog', { name: '删除所选分支' });
	await expect(confirmation).toBeVisible();
	await confirmation.getByRole('button', { name: '删除', exact: true }).click();

	await expect(page.locator('.batch-bar')).not.toBeVisible();
	await expect(page.locator('.branch-card')).toHaveCount(1);
});

test('输入 / 触发快捷命令补全：/goto 补地点、/wear 先补槽位再补衣物', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const input = page.getByPlaceholder(/输入消息/);

	// / 显示命令候选，选择 /goto
	const suggest = page.locator('.suggest-popup');
	await input.fill('/');
	await expect(suggest.getByRole('option', { name: /\/goto 地点/ })).toBeVisible();
	await input.press('Enter');
	await expect(input).toHaveValue('/goto ');

	// /goto 补地点：选「学校 > 食堂」
	await expect(suggest.getByRole('option', { name: /学校 > 食堂/ })).toBeVisible();
	await input.press('ArrowDown');
	await input.press('ArrowDown');
	await input.press('Enter');
	await expect(input).toHaveValue('/goto 学校 > 食堂');
	await input.press('Enter');
	await expect(page.getByText('（命令）切换地点：学校 > 食堂')).toBeVisible();
	await expect(page.getByText('学校 > 食堂', { exact: true })).toBeVisible();

	// /wear 先补槽位，再补该槽位的衣物
	await input.fill('/wear ');
	await expect(suggest.getByRole('option', { name: /上衣=/ })).toBeVisible();
	await input.press('ArrowDown');
	await input.press('Enter');
	await expect(input).toHaveValue('/wear 上衣=');
	await expect(suggest.getByRole('option', { name: /黑色卫衣/ })).toBeVisible();
	await input.press('ArrowDown');
	await input.press('ArrowDown');
	await input.press('Enter');
	await expect(input).toHaveValue('/wear 上衣=黑色卫衣');
	await input.press('Enter');
	await expect(page.getByText('黑色卫衣').first()).toBeVisible();
});

test('日程：时间推进自动生成快照', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'schedule');
	await page.getByRole('button', { name: '+15m' }).click();
	await expect(page.getByRole('banner').getByText('周一 08:15')).toBeVisible();
});

test('日程：条目编辑属于配置，不生成版本快照', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'schedule');

	// 修改最后一条（午休）的星期：自动排序后仍在末尾，状态更新但不生成快照
	await chooseSelect(page, '.list-row .schedule-day-select .select-trigger >> nth=-1', '周日');
	await expect(page.locator('.list-row .schedule-day-select .select-trigger').last()).toContainText('周日');
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/1 快照/);

	// 新增条目：行出现但快照数不变
	await page.locator('#entry-title').fill('晚自习');
	await page.locator('#entry-start').fill('19:00');
	await page.locator('#entry-end').fill('20:30');
	await page.getByRole('button', { name: '添加日程' }).click();
	await expect(page.locator('.list-row')).toHaveCount(4);
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/1 快照/);
});

test('地点库与衣柜的维护编辑不生成版本快照', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	// 地点：添加地点是配置编辑，不生成快照；设为当前所在地才是剧情状态
	await openTab(page, 'locations');
	await page.locator('#new-place-category').fill('校外');
	await page.locator('#new-place-name').fill('海边');
	await page.locator('#new-place-desc').fill('涨潮');
	await page.getByRole('button', { name: '添加地点' }).click();
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/1 快照/);
	await chooseSelect(page, '#current-place', '校外 > 海边');
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/2 快照/);

	// 衣柜：添加衣物是配置编辑，不生成快照；更换当前穿着才是剧情状态
	await openTab(page, 'wardrobe');
	await page.locator('#new-item-category').fill('常服');
	await page.locator('#new-item-name').fill('红色风衣');
	await page.locator('#new-item-desc').fill('修身款');
	await page.getByRole('button', { name: '添加衣物' }).click();
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/2 快照/);
	await chooseSelect(page, '#wardrobe-top', '红色风衣');
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/3 快照/);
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

	// 输入新分类时仍是原分组：旧实现每敲一个字就换分组，打断中文输入
	await rowCategory.click();
	await rowCategory.fill('商业街');
	await expect(page.locator('.group-name', { hasText: '市中心' })).toBeVisible();
	await expect(page.locator('.group-name', { hasText: '商业街' })).toHaveCount(0);

	// 回车提交后才移动到新分类并保存
	await rowCategory.press('Enter');
	const businessGroup = page.locator('div.group').filter({
		has: page.locator('.group-name', { hasText: '商业街' })
	});
	await expect(businessGroup.locator('input[placeholder="分类"]').last()).toHaveValue('商业街');
	await expect(businessGroup.locator('input[placeholder="地点名"]').last()).toHaveValue(
		'测试地点A'
	);
});

test('导入 SillyTavern V3 角色卡并写入世界书', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'transfer');
	await page.locator('#import-text').fill(SAMPLE_CARD);
	await page.getByRole('button', { name: '导入角色卡' }).click();

	await expect(page.getByText(/导入成功/)).toBeVisible();
	await openTab(page, 'world');
	await expect(page.locator('.card textarea').first()).toHaveValue('来自测试卡的角色背景');
});

test('设置页选择主流服务商预设自动填充地址与模型', async ({ page }) => {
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
	await expect(page.locator('select')).toHaveCount(0);
	const autoMode = page.getByRole('radio', { name: '自动', exact: true });
	const manualMode = page.getByRole('radio', { name: '手动', exact: true });
	await expect(autoMode).toHaveClass(/btn/);
	await expect(manualMode).toHaveClass(/btn/);
	await expect(autoMode).not.toHaveClass(/seg-btn/);
	await manualMode.click();
	await expect(manualMode).toHaveClass(/btn-primary/);
	await autoMode.click();
	await chooseSelect(page, '#svc-icon', '地球');
	await expect(page.locator('#svc-icon')).toContainText('地球');

	// 点击模型输入框弹出预设候选下拉
	await page.locator('#svc-model').click();
	await expect(
		page.locator('.combobox-item').filter({ hasText: 'deepseek-v4-flash' })
	).toBeVisible();
	await expect(page.locator('.combobox-item').filter({ hasText: 'deepseek-v4-pro' })).toBeVisible();
	await page.keyboard.press('Escape');

	await page.locator('.provider-back-btn').click();
	await expect(page.getByRole('button', { name: '连接提供商' })).toBeVisible();
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: 'Ollama' }).click();
	await expect(page.locator('#svc-base-url')).toHaveValue('http://localhost:11434/v1');
	await openSettings(page, 'memory');

	// 上下文压缩默认开启，可关闭并随配置保存
	await expect(page.locator('#auto-compact-enabled')).toBeChecked();
	await page.locator('#auto-compact-enabled').uncheck();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();
});

test('模型服务：可用模型不提供使用操作，隐藏显示为图标', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await addDeepSeekService(page);
	const row = page.locator('.provider-model-row').filter({ hasText: 'deepseek-v4-flash' });
	await expect(row.getByRole('button', { name: '使用', exact: true })).toHaveCount(0);
	const hide = row.getByRole('button', { name: '隐藏模型' });
	await expect(hide.locator('svg')).toBeVisible();
	await hide.click();
	await expect(row.getByRole('button', { name: '显示模型' }).locator('svg')).toBeVisible();
});

test('提示词与设置：五段提示词独立编辑，角色名保存不回清', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	// 未启用网络搜索时，对话页不显示搜索按钮
	await expect(page.getByRole('button', { name: '网络搜索' })).toHaveCount(0);

	await openSettings(page, 'profile');
	// 设置页只剩角色名，默认角色与提示词字段已经迁走
	await expect(page.locator('#profile-name')).toHaveValue('绫音');
	await expect(page.locator('#profile-prompt')).toHaveCount(0);

	// 提示词标签页：默认系统提示存在，四段扩展提示留空
	await openTab(page, 'prompts');
	await expect(page.locator('#prompt-system')).not.toHaveValue('');
	await expect(page.locator('#prompt-character')).toHaveValue('');
	await expect(page.locator('#prompt-user')).toHaveValue('');
	await expect(page.locator('#prompt-world')).toHaveValue('');
	await expect(page.locator('#prompt-style')).toHaveValue('');

	// 输入并保存后文本框不回清
	await page.locator('#prompt-system').fill('回复规则：不得承认自己是 AI');
	await page.locator('#prompt-character').fill('你叫测试角色');
	await page.locator('#prompt-user').fill('用户是你的同学');
	await page.locator('#prompt-world').fill('现代虚拟学园');
	await page.locator('#prompt-style').fill('余华式白描');
	await page.getByRole('button', { name: '保存提示词' }).click();
	await expect(page.getByText('提示词已保存')).toBeVisible();
	await expect(page.locator('#prompt-system')).toHaveValue('回复规则：不得承认自己是 AI');
	await expect(page.locator('#prompt-character')).toHaveValue('你叫测试角色');

	// 设置页修改角色名不会覆盖提示词
	await openSettings(page, 'profile');
	await page.locator('#profile-name').fill('测试角色');
	await page.locator('#profile-name').press('Tab');
	await expect(page.getByText('角色档案已保存').last()).toBeVisible();
	await expect(page.locator('#profile-name')).toHaveValue('测试角色');
	await openTab(page, 'prompts');
	await expect(page.locator('#prompt-character')).toHaveValue('你叫测试角色');

	// 恢复默认提示词：系统提示回退模板，扩展提示清空；角色名保持「测试角色」
	await page.getByRole('button', { name: '恢复默认提示词' }).click();
	await expect(page.locator('#prompt-system')).not.toHaveValue('');
	await expect(page.locator('#prompt-character')).toHaveValue('');

	// 设置页单独恢复默认角色名
	await openSettings(page, 'profile');
	await page.locator('#profile-name').fill('绫音');
	await page.locator('#profile-name').press('Tab');
	await expect(page.getByText('角色档案已保存').last()).toBeVisible();
	await expect(page.locator('#profile-name')).toHaveValue('绫音');

	// 开发者模式：开启后对话页可展开查看完整提示词
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();
	await openTab(page, 'chat');
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	// 开发者模式：打开大尺寸弹窗查看完整提示词，可滚动、可关闭
	await page.getByRole('button', { name: '开发者：查看最近一次完整提示词' }).click();
	const promptModal = page.locator('.prompt-modal');
	await expect(promptModal).toBeVisible();
	await expect(promptModal.getByText('【当前状态】').first()).toBeVisible();
	await expect(promptModal.locator('.prompt-modal-body')).toHaveCSS('overflow-y', 'auto');
	await expect(promptModal.locator('pre').first()).toHaveCSS('white-space', 'pre-wrap');
	await expect(page.getByRole('button', { name: '复制全部' })).toBeVisible();
	await promptModal.getByRole('button', { name: '关闭' }).click();
	await expect(promptModal).not.toBeVisible();
});

test('设置：OpenChamber 主题即时生效并持久化，背景图透明度可调', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');

	const settings = page.getByRole('dialog', { name: '设置' });
	const bgVar = () =>
		page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
	const accentVar = () =>
		page.evaluate(() =>
			getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
		);

	// 默认跟随系统，当前系统为深色时使用 OpenChamber Dark。
	await expect(settings.getByRole('radio', { name: '跟随系统' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await expect(settings.getByRole('option', { name: 'OpenChamber', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect.poll(bgVar).toBe('#120f0e');
	await expect.poll(accentVar).toBe('#da7c47');

	// 浅色模式即时应用 OpenChamber Light 的 surface / primary token。
	await settings.getByRole('radiogroup', { name: '颜色模式' }).getByRole('radio', { name: '浅色' }).click();
	await expect.poll(bgVar).toBe('#fdfcfa');
	await expect.poll(accentVar).toBe('#b35017');
	await expect
		.poll(() => page.evaluate(() => document.documentElement.dataset.theme))
		.toBe('light');
	await expect
		.poll(() =>
			page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--text').trim())
		)
		.toBe('#262521');

	// 主题目录支持实时切换：选择 Catppuccin Light 后立即更新 token。
	await settings.getByRole('textbox', { name: '搜索主题' }).fill('Catppuccin');
	await expect(settings.getByRole('option')).toHaveCount(1);
	await settings.getByRole('option', { name: 'Catppuccin' }).click();
	await expect.poll(bgVar).toBe('#eff1f5');
	await expect.poll(accentVar).toBe('#7130c7');

	// 刷新后颜色模式与主题选择均持久化。
	await page.reload();
	await enterDefaultWorkspace(page);
	await openSettings(page, 'theme');
	await expect(settings.getByRole('radiogroup', { name: '颜色模式' }).getByRole('radio', { name: '浅色' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await expect(settings.getByRole('option', { name: 'Catppuccin' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect.poll(bgVar).toBe('#eff1f5');

	// 恢复默认主题：回到跟随系统与 OpenChamber 浅色/深色主题。
	await settings.getByRole('button', { name: '恢复默认主题' }).click();
	await expect(settings.getByRole('radio', { name: '跟随系统' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await expect.poll(bgVar).toBe('#120f0e');

	// 背景图：上传后由 theme-backdrop 图层承载（JS 直接设置，不走 CSS 变量）
	const svg =
		"<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8'><rect width='8' height='8' fill='#ff0000'/></svg>";
	await settings
		.locator('input[type="file"]')
		.setInputFiles({ name: 'bg.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg, 'utf8') });
	await expect
		.poll(() =>
			page.evaluate(
				() => getComputedStyle(document.querySelector('.theme-backdrop')!).backgroundImage
			)
		)
		.toContain('data:image/svg+xml');
	await expect
		.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
		.toBe('rgba(0, 0, 0, 0)');
	// 画布透明让背景从面板间隙透出；顶栏/侧栏/主区使用高不透明度表面，
	// 既透出背景图又保留主题底色，避免浅色主题文字压在深色背景图上不可读。
	await expect
		.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.body')!).backgroundColor))
		.toBe('rgba(0, 0, 0, 0)');
	await expect
		.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.header')!).backgroundColor))
		.toBe('rgba(0, 0, 0, 0)');
	for (const selector of ['.stage', '.workspace-sidebar', '.app-rail']) {
		await expect
			.poll(() =>
				page.evaluate((sel) => {
					const color = getComputedStyle(document.querySelector(sel)!).backgroundColor;
					const match = color.match(/rgba\([^)]*,\s*([\d.]+)\)/);
					const alpha = match ? Number(match[1]) : color === 'transparent' ? 0 : 1;
					return alpha > 0.8 && alpha < 1;
				}, selector)
			)
			.toBe(true);
	}
	// 内容面使用更实的半透明 surface，背景不会干扰卡片正文可读性。
	await expect
		.poll(() =>
			page.evaluate(() => {
				const color = getComputedStyle(document.querySelector('.mode-grid .segmented-indicator')!).backgroundColor;
				const match = color.match(/rgba\([^)]*,\s*([\d.]+)\)/);
				const alpha = match ? Number(match[1]) : color === 'transparent' ? 0 : 1;
				return alpha >= 0.9;
			})
		)
		.toBe(true);
	// 透明度滑杆存在且可调
	const opacity = settings.getByRole('slider', { name: /背景图透明度/ });
	await expect(opacity).toBeVisible();
	await opacity.fill('50');
	await expect
		.poll(() =>
			page.evaluate(() => getComputedStyle(document.querySelector('.theme-backdrop')!).opacity)
		)
		.toBe('0.5');
	// 磨砂程度滑杆存在且可调（默认 0 = 清晰）
	const blur = settings.getByRole('slider', { name: /磨砂程度/ });
	await expect(blur).toBeVisible();
	await expect(blur).toHaveValue('0');
	await blur.fill('20');
	await expect
		.poll(() =>
			page.evaluate(() => document.querySelector<HTMLElement>('.theme-backdrop')!.style.filter)
		)
		.toBe('blur(20px)');
});

test('开启 AI 状态工具后，演示模式按剧情自主切换地点', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'behavior');
	await page.locator('#ai-tools-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();

	await openTab(page, 'chat');
	await page.getByPlaceholder(/输入消息/).fill('我们去食堂吧');
	await page.getByRole('button', { name: '发送' }).click();

	await expect(page.locator('.messages').getByText(/好，那我们过去吧/)).toBeVisible();
	await expect(page.getByText('学校 > 食堂', { exact: true })).toBeVisible();
});

test('开启 AI 状态工具后，演示模式 set_outfit 换装生成快照并反映到状态', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'behavior');
	await page.locator('#ai-tools-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();
	await openSettings(page, 'profile');
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();

	await openTab(page, 'chat');
	const snapshotsBefore = await page.locator('.chip').filter({ hasText: '快照' }).textContent();

	await page.getByPlaceholder(/输入消息/).fill('换上运动服');
	await page.getByRole('button', { name: '发送' }).click();

	// 工具调用 → 状态快照 → 最终回复
	await expect(page.locator('.messages').getByText(/这套很适合现在/)).toBeVisible();
	// 工具段在可折叠的「工作过程」区：落库后默认收起，展开再断言。
	await page.locator('.message.assistant .work-process summary').click();
	await expect(page.getByText('黑色卫衣').first()).toBeVisible();
	await expect
		.poll(async () => page.locator('.chip').filter({ hasText: '快照' }).textContent())
		.toContain(String((snapshotsBefore ? parseInt(snapshotsBefore, 10) : 1) + 3));

	// 工具调用反馈持久化为气泡内的工具分段
	await expect(page.getByText(/【工具调用】set_outfit/).first()).toBeVisible();
	await expect(page.getByText(/已把上衣更换为「黑色卫衣」/).first()).toBeVisible();

	// 下一轮请求的系统提示带工具执行反馈，让模型确认工具已调用并生效
	await page.getByRole('button', { name: '开发者：查看最近一次完整提示词' }).click();
	await expect(page.locator('.prompt-modal-body').getByText('【工具执行反馈】')).toBeVisible();
	await expect(
		page.locator('.prompt-modal-body').getByText(/set_outfit\(slot=top, item=黑色卫衣\)/)
	).toBeVisible();
});

test('AI 一次回复可包含多段：工具轮次叙事文本与最终回复都保留', async ({ page }) => {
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
	const snapshotsBefore = await page.locator('.chip').filter({ hasText: '快照' }).textContent();
	await page.getByPlaceholder(/输入消息/).fill('好了快穿上吧，别着凉了');
	await page.getByRole('button', { name: '发送' }).click();

	// AI 一轮回复合并为单条气泡：中间叙事与工具段在可折叠「工作过程」区，最终回复在下方。
	// 展开工作过程区后，叙事文本与工具分段都保留。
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
	await expect
		.poll(async () => page.locator('.chip').filter({ hasText: '快照' }).textContent())
		.toContain(String((snapshotsBefore ? parseInt(snapshotsBefore, 10) : 1) + 3));
});

test('流式输出：开启后按 SSE 逐块渲染，请求携带 stream: true', async ({ page }) => {
	let requestBody: Record<string, unknown> | null = null;
	await page.route('**/llm-proxy/**', async (route) => {
		requestBody = route.request().postDataJSON();
		const chunks = [
			'data: {"choices":[{"delta":{"role":"assistant","content":"你"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"呀"}}]}\n\n',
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
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.message.assistant').last()).toContainText('你好呀');
	expect(requestBody).toMatchObject({ stream: true, stream_options: { include_usage: true } });
});

test('流式输出：思考内容实时渲染并保留在气泡思考区', async ({ page }) => {
	await page.route('**/llm-proxy/**', async (route) => {
		const chunks = [
			'data: {"choices":[{"delta":{"reasoning_content":"让我想想"}}]}\n\n',
			'data: {"choices":[{"delta":{"reasoning_content":"现在回答"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"好的，我明白了。"}}]}\n\n',
			'data: {"choices":[],"usage":{"prompt_tokens":8,"completion_tokens":4}}\n\n',
			'data: [DONE]\n\n'
		];
		await route.fulfill({ status: 200, contentType: 'text/event-stream', body: chunks.join('') });
	});

	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await addDeepSeekService(page);
	await openSettings(page, 'behavior');
	await page.locator('#stream-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await openTab(page, 'chat');
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();

	const bubble = page.locator('.message.assistant').last();
	await expect(bubble.getByText('好的，我明白了。')).toBeVisible();
	// 思考增量在流式阶段实时显示，并随消息落库保留
	await expect(bubble.locator('.thinking')).toContainText('让我想想现在回答');
});

test('打断生成：busy 时发送按钮变「停止」，点击中止请求', async ({ page }) => {
	await page.route('**/llm-proxy/**', async (route) => {
		// 挂起响应，保持请求进行中，直到用户点击停止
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
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();

	// busy：发送按钮变为「停止生成」
	const stopBtn = page.getByRole('button', { name: '停止生成' });
	await expect(stopBtn).toBeVisible();
	await stopBtn.click();

	// 停止后恢复发送按钮并提示
	await expect(page.getByRole('button', { name: '发送' })).toBeVisible();
	await expect(page.getByText('已停止生成')).toBeVisible();
	// 请求被中止，没有追加 assistant 消息
	await expect(page.locator('.message.assistant')).toHaveCount(0);
});

test('启用状态工具后，系统提示注入工具使用说明', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'behavior');
	await page.locator('#ai-tools-enabled').check();
	await page.getByRole('button', { name: '保存设置' }).click();
	await expect(page.getByText('模型设置已保存')).toBeVisible();
	await openSettings(page, 'profile');
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();

	await openTab(page, 'chat');
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	await page.getByRole('button', { name: '开发者：查看最近一次完整提示词' }).click();
	const promptBody = page.locator('.prompt-modal-body');
	await expect(promptBody.getByText('【工具使用】')).toBeVisible();
	await expect(promptBody.getByText(/set_outfit/)).toBeVisible();
	await expect(promptBody.getByText(/goto_location/)).toBeVisible();
});

test('RP 斜杠命令：/goto /wear /time /help 直接修改状态', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	await page.getByPlaceholder(/输入消息/).fill('/goto 食堂');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('（命令）切换地点：学校 > 食堂')).toBeVisible();
	await expect(page.getByText('学校 > 食堂', { exact: true })).toBeVisible();

	await page.getByPlaceholder(/输入消息/).fill('/wear 上衣=黑色卫衣');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('黑色卫衣').first()).toBeVisible();

	await page.getByPlaceholder(/输入消息/).fill('/time +30');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByRole('banner').getByText('周一 08:30')).toBeVisible();

	await page.getByPlaceholder(/输入消息/).fill('/help');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText(/可用 RP 快捷命令/)).toBeVisible();
});

test('/help 帮助文本只在聊天里展示，不进入发送给 AI 的提示词', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	// 开启开发者模式以便查看完整提示词
	await openSettings(page, 'profile');
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();
	await openTab(page, 'chat');

	// /help 生成一条 system 帮助消息，聊天里可见
	await page.getByPlaceholder(/输入消息/).fill('/help');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText(/可用 RP 快捷命令/).first()).toBeVisible();

	// 再发一条普通消息触发 LLM 请求
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	// 完整提示词中不应出现帮助文本
	await page.getByRole('button', { name: '开发者：查看最近一次完整提示词' }).click();
	const promptBody = page.locator('.prompt-modal-body');
	await expect(promptBody.getByText('【当前状态】').first()).toBeVisible();
	await expect(promptBody.getByText(/可用 RP 快捷命令/)).toHaveCount(0);
	await expect(promptBody.getByText('早上好')).toBeVisible();
});

test('AI 思考内容可在对话中展开查看', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.getByPlaceholder(/输入消息/).fill('你现在在想什么？');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	// 演示思考默认收起，点击「思考过程」展开
	const thinking = page.locator('.thinking').last();
	await expect(thinking.getByText('思考过程')).toBeVisible();
	await expect(thinking.locator('pre')).not.toBeVisible();
	await thinking.getByText('思考过程').click();
	await expect(thinking.locator('pre')).toContainText('让我先想想');
});

test('开发者预览：展示输入框内容点击发送将发送给 AI 的完整提示词', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'profile');
	await page.locator('#dev-mode-enabled').check();
	await expect(page.getByText('开发者功能已开启')).toBeVisible();
	await openTab(page, 'chat');

	// 输入但未发送：预览应包含待发送的用户消息与完整系统提示，且不产生聊天记录
	await page.getByPlaceholder(/输入消息/).fill('早上好，我们什么时候去食堂？');
	await page.getByRole('button', { name: '预览提示词' }).click();
	const previewModal = page.locator('.prompt-modal');
	await expect(previewModal).toBeVisible();
	await expect(previewModal.getByText('【当前状态】').first()).toBeVisible();
	await expect(previewModal.getByText('[user]')).toBeVisible();
	// 待发送消息带当前世界时间标注（贴在角色标签同行），正文保持纯净不掺入时间
	await expect(previewModal.getByText('[user]（周一 08:00）')).toBeVisible();
	await expect(previewModal.getByText('早上好，我们什么时候去食堂？')).toBeVisible();
	await expect(page.locator('.message.user')).toHaveCount(0);
	await previewModal.getByRole('button', { name: '关闭' }).click();

	// 斜杠命令预览：提示不会调用 LLM
	await page.getByPlaceholder(/输入消息/).fill('/help');
	await page.getByRole('button', { name: '预览提示词' }).click();
	await expect(page.locator('.prompt-modal').getByText(/将以斜杠命令执行/)).toBeVisible();
});

test('作者注释预览与实际请求按相同深度和顺序发送', async ({ page }) => {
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
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '预览提示词' }).click();
	const previewModal = page.locator('.prompt-modal');
	const previewParts = await previewModal.locator('.prompt-modal-body pre').allTextContents();
	const previewText = previewParts.join('\n');
	expect(previewText).toContain('【历史后指令】\n预览历史后指令');
	expect(previewText).toContain('【作者注释】\n预览作者注释');
	expect(previewText.indexOf('【历史后指令】')).toBeLessThan(previewText.indexOf('【作者注释】'));
	await previewModal.getByRole('button', { name: '关闭' }).click();

	await page.getByRole('button', { name: '发送', exact: true }).click();
	await expect(page.locator('.message.assistant').last()).toBeVisible();
	await page.getByRole('button', { name: '开发者：查看最近一次完整提示词' }).click();
	const actualParts = await page.locator('.prompt-modal-body pre').allTextContents();
	expect(actualParts).toEqual(previewParts);
});

test('地点库与衣柜可维护并反映到状态', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	// 地点 tab：新增地点并设为当前所在地
	await openTab(page, 'locations');
	await page.locator('#new-place-category').fill('校外');
	await page.locator('#new-place-name').fill('海边');
	await page.locator('#new-place-desc').fill('午后涨潮，可以听到海浪声');
	await page.getByRole('button', { name: '添加地点' }).click();
	const offCampusGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '校外' }) });
	await expect(offCampusGroup.locator('input[placeholder="地点名"]').last()).toHaveValue('海边');
	await expect(offCampusGroup.locator('input[placeholder="分类"]').last()).toHaveValue('校外');
	await expectSelectOption(page, '#current-place', '校外 > 海边');
	await chooseSelect(page, '#current-place', '校外 > 海边');

	// 衣柜 tab：新增衣物并作为当前上衣
	await openTab(page, 'wardrobe');
	await page.locator('#new-item-category').fill('常服');
	await page.locator('#new-item-name').fill('白色连衣裙');
	await page.locator('#new-item-desc').fill('白色碎花连衣裙，及膝，裙摆很轻');
	await page.getByRole('button', { name: '添加衣物' }).click();
	await expectSelectOption(page, '#wardrobe-top', '白色连衣裙');
	await page.locator('#wardrobe-top').click();
	await expect(page.getByRole('option', { name: '白色棉质内裤', exact: true })).toHaveCount(0);
	await page.keyboard.press('Escape');
	const changfuGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '常服' }) });
	await expect(changfuGroup.locator('input[placeholder="衣物名"]').last()).toHaveValue(
		'白色连衣裙'
	);
	await expect(changfuGroup.locator('input[placeholder="分类"]').last()).toHaveValue('常服');
	await chooseSelect(page, '#wardrobe-top', '白色连衣裙');
	await expect(page.getByText('白色连衣裙：白色碎花连衣裙，及膝，裙摆很轻')).toBeVisible();

	// 对话 tab 的实时预览反映新地点与衣柜
	await openTab(page, 'chat');
	await expect(page.getByText('校外 > 海边')).toBeVisible();
	await expect(page.getByText('白色连衣裙').first()).toBeVisible();
});

test('AI 地点：按古代世界观生成、勾选后导入所选', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'locations');
	await page.getByRole('button', { name: 'AI 生成地点' }).click();
	const modal = page.locator('.ai-modal');
	await expect(modal).toBeVisible();

	await chooseSelect(page, '#ai-worldview', '古代');
	await page.locator('#ai-requirements').fill('书院学园');
	await modal.getByRole('button', { name: '生成地点', exact: true }).click();

	// 审查通过后展示生成的条目
	await expect(modal.getByText(/书院 > 讲堂/)).toBeVisible();
	await expect(modal.getByText(/集市 > 药铺/)).toBeVisible();

	// 取消一项后导入其余
	await modal.locator('.ai-item').filter({ hasText: '马厩' }).locator('input').uncheck();
	await page.getByRole('button', { name: /导入所选/ }).click();
	await expect(modal).not.toBeVisible();
	await expectSelectOption(page, '#current-place', '书院 > 讲堂');
	// 地点库属于世界配置：导入不生成快照
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/1 快照/);
});

test('AI 衣物：性别选项影响生成并批量导入', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'wardrobe');
	await page.getByRole('button', { name: 'AI 生成衣物' }).click();
	const modal = page.locator('.ai-modal');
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
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/1 快照/);
});

test('AI 条目：生成日程并批量导入', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'schedule');
	await page.getByRole('button', { name: 'AI 生成日程' }).click();
	const modal = page.locator('.ai-modal');
	await page.locator('#ai-requirements').fill('一周课程安排');
	await modal.getByRole('button', { name: '生成日程', exact: true }).click();

	await expect(modal.getByText(/武术课/)).toBeVisible();
	await page.getByRole('button', { name: /导入所选/ }).click();
	await expect(modal).not.toBeVisible();
	// 原 3 条 + 导入 4 条
	await expect(page.locator('.list-row')).toHaveCount(7);
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/1 快照/);
});

test('地点库支持拖拽排序', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'locations');
	const schoolGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '学校' }) });
	const rows = schoolGroup.locator('.list-row');
	// 默认不可拖拽，开启「编辑排序」后可拖
	await expect(rows.first()).toHaveAttribute('draggable', 'false');
	await page.getByRole('button', { name: '调整顺序' }).click();
	await expect(rows.first()).toHaveAttribute('draggable', 'true');
	await expect(rows.locator('input[placeholder="地点名"]').first()).toHaveValue('学院正门');

	// 把第一项拖到第三项 → 教室 2-B 移到最前
	await rows.nth(0).dragTo(rows.nth(2));
	await expect(rows.locator('input[placeholder="地点名"]').first()).toHaveValue('教室 2-B');
	// 排序属于配置编辑：不生成快照
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/1 快照/);
});

test('衣柜支持拖拽排序', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'wardrobe');
	const casualGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '常服' }) });
	const rows = casualGroup.locator('.list-row');
	await expect(rows.first()).toHaveAttribute('draggable', 'false');
	await page.getByRole('button', { name: '调整顺序' }).click();
	await expect(rows.first()).toHaveAttribute('draggable', 'true');
	await expect(rows.locator('input[placeholder="衣物名"]').first()).toHaveValue('白色衬衫');

	// 把第一件拖到第三件 → 深蓝百褶裙移到最前
	await rows.nth(0).dragTo(rows.nth(2));
	await expect(rows.locator('input[placeholder="衣物名"]').first()).toHaveValue('深蓝百褶裙');
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(/1 快照/);
});

test('日程表按时间自动排序', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'schedule');

	// 初始顺序：晨会 08:00、国文课 09:00、午休 12:00
	await expect(page.locator('.list-row').nth(0).locator('input[type="time"]').first()).toHaveValue(
		'08:00'
	);
	await expect(page.locator('.list-row').nth(2).locator('input[type="time"]').first()).toHaveValue(
		'12:00'
	);

	// 新增 11:00 的条目 → 自动插入到国文课与午休之间
	await page.locator('#entry-title').fill('午读');
	await page.locator('#entry-start').fill('11:00');
	await page.locator('#entry-end').fill('11:30');
	await page.getByRole('button', { name: '添加日程' }).click();
	await expect(page.locator('.list-row')).toHaveCount(4);
	await expect(page.locator('.list-row').nth(2).locator('input[type="time"]').first()).toHaveValue(
		'11:00'
	);

	// 修改午读时间到 13:00-13:30 → 自动移到午休之后
	const readingRow = page.locator('.list-row').nth(2);
	await readingRow
		.locator('input[type="time"]')
		.nth(1)
		.evaluate((el) => {
			(el as HTMLInputElement).value = '13:30';
			el.dispatchEvent(new Event('change', { bubbles: true }));
		});
	await readingRow
		.locator('input[type="time"]')
		.first()
		.evaluate((el) => {
			(el as HTMLInputElement).value = '13:00';
			el.dispatchEvent(new Event('change', { bubbles: true }));
		});
	await expect(page.locator('.list-row').nth(3).locator('input[type="time"]').first()).toHaveValue(
		'13:00'
	);
});

test('删除地点/衣柜/日程需确认：取消不删除，确认才删除', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	// 地点：取消确认 → 条目保留
	await openTab(page, 'locations');
	const schoolGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '学校' }) });
	await schoolGroup.locator('button[aria-label="删除地点"]').first().click();
	let confirmation = page.getByRole('alertdialog', { name: '删除地点' });
	await expect(confirmation).toBeVisible();
	await confirmation.getByRole('button', { name: '取消' }).click();
	await expect(schoolGroup.locator('input[placeholder="地点名"]').first()).toHaveValue('学院正门');

	// 地点：确认 → 条目删除
	await schoolGroup.locator('button[aria-label="删除地点"]').first().click();
	confirmation = page.getByRole('alertdialog', { name: '删除地点' });
	await confirmation.getByRole('button', { name: '删除', exact: true }).click();
	await expect(schoolGroup.locator('input[placeholder="地点名"]').first()).toHaveValue('教室 2-B');

	// 衣柜：取消确认 → 条目保留
	await openTab(page, 'wardrobe');
	const casualGroup = page
		.locator('div.group')
		.filter({ has: page.locator('.group-name', { hasText: '常服' }) });
	await casualGroup.locator('button[aria-label="删除衣物"]').first().click();
	confirmation = page.getByRole('alertdialog', { name: '删除衣物' });
	await confirmation.getByRole('button', { name: '取消' }).click();
	await expect(casualGroup.locator('input[placeholder="衣物名"]').first()).toHaveValue('白色衬衫');

	// 日程：取消确认 → 条目保留
	await openTab(page, 'schedule');
	await page.locator('.list-row button[aria-label="删除条目"]').first().click();
	confirmation = page.getByRole('alertdialog', { name: '删除日程' });
	await confirmation.getByRole('button', { name: '取消' }).click();
	await expect(page.locator('.list-row')).toHaveCount(3);
});

test('地点库导出与导入（JSON 模板）', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'locations');

	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '导出地点', exact: true }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/地点库-\d{8}-\d{4}\.json/);

	// 导入模板：新增地点并去重合并
	const template = JSON.stringify({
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
		buffer: Buffer.from(template, 'utf8')
	});
	await expect(page.getByText(/已导入 1 项到地点库/)).toBeVisible();
	await expectSelectOption(page, '#current-place', '测试 > 测试地点');
});

test('衣柜导出与导入（JSON 模板）', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'wardrobe');

	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '导出衣柜', exact: true }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/衣柜-\d{8}-\d{4}\.json/);

	const template = JSON.stringify({
		kind: 'wardrobe',
		version: 1,
		items: [{ category: '测试', kind: 'top', name: '测试衬衫', description: '来自模板' }]
	});
	await page.locator('input[type="file"]').setInputFiles({
		name: 'wardrobe.json',
		mimeType: 'application/json',
		buffer: Buffer.from(template, 'utf8')
	});
	await expect(page.getByText(/已导入 1 项到衣柜/)).toBeVisible();
	await expectSelectOption(page, '#wardrobe-top', '测试衬衫');
});

test('日程表导出与导入（JSON 模板）', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'schedule');

	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '导出日程', exact: true }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/日程表-\d{8}-\d{4}\.json/);

	const template = JSON.stringify({
		kind: 'schedule',
		version: 1,
		items: [{ day: 3, title: '夜跑', start: '23:00', end: '23:30' }]
	});
	await page.locator('input[type="file"]').setInputFiles({
		name: 'schedule.json',
		mimeType: 'application/json',
		buffer: Buffer.from(template, 'utf8')
	});
	await expect(page.getByText(/已导入 1 项到日程表/)).toBeVisible();
	await expect(page.locator('.list-row').last().locator('input[type="time"]').first()).toHaveValue(
		'23:00'
	);
});

test('工作区导出与导入（.cbox 恢复对话与配置）', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	// 造数据：一条消息 + 一个新地点
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();
	await openTab(page, 'locations');
	await page.locator('#new-place-name').fill('备份地点');
	await page.locator('#new-place-desc').fill('来自备份');
	await page.getByRole('button', { name: '添加地点' }).click();

	// 导出 .cbox
	await openSettings(page, 'data');
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: '导出工作区' }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/^cosbox-\d{8}-\d{4}\.cbox$/);
	const path = await download.path();

	// 切回根清空会话，再导入工作区恢复
	await openTab(page, 'versions');
	await page.getByRole('button', { name: '展开' }).first().click();
	await page
		.locator('.branch-chain .version-row')
		.locator('button', { hasText: '切换' })
		.last()
		.click();
	await openTab(page, 'chat');
	await expect(page.locator('.messages').getByText(/我在听/)).not.toBeVisible();

	await openSettings(page, 'data');
	await page.locator('input[type="file"][accept=".cbox"]').setInputFiles(path!);
	await expect(page.getByText('工作区已导入')).toBeVisible();
	await openTab(page, 'chat');
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();
});

test('对话后侧栏显示上下文用量、费用估算与压缩状态', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await page.getByPlaceholder(/输入消息/).fill('早上好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	await openInspectorTab(page, 'context');
	const context = page.locator('.inspector .ctxp');
	await expect(context).toBeVisible();
	await expect(context.locator('.ctxp-title')).toHaveText('上下文用量');
	await expect(context.locator('.ctxp-used-value')).not.toHaveText('—');
	await expect(context.locator('.ctxp-used-total')).toContainText('/ 窗口');
	await expect(context.locator('.ctxp-used-total')).not.toContainText('未知');
	await expect(context.locator('.ctxp-percent')).not.toHaveText('—');
	await expect(context.locator('.ctxp-legend-row')).toHaveCount(4);
	// 演示模式默认模型不在本地定价表 → 不显示费用芯片
	await expect(context).not.toContainText('费用');
	await expect(page.locator('.inspector .wsp')).toBeVisible();
	await expect(page.locator('.inspector .wsp-title')).toHaveText('工作状态');

	// 默认未压缩（对话很短），侧栏显示完整发送；手动压缩给出提示且不动聊天记录
	await expect(context).toContainText('自动压缩阈值 80%');
	await page.getByRole('button', { name: '立即压缩' }).click();
	await expect(page.getByText('对话较短，暂无需压缩')).toBeVisible();
	await expect(page.locator('.message.user')).toHaveCount(1);
	await expect(page.locator('.message.assistant')).toHaveCount(1);
});

test('设置：获取模型列表自动填充上下文窗口，连接测试验证 API', async ({ page }) => {
	await page.route('**/llm-proxy/**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				data: [{ id: 'mock-model-a', context_window: 64000 }, { id: 'mock-model-b' }]
			})
		})
	);
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'model');
	await page.getByRole('button', { name: '连接提供商' }).click();
	await page.locator('.model-provider-card').filter({ hasText: 'DeepSeek' }).click();
	await page.locator('#svc-api-key').fill('test-key');
	await page.getByRole('radio', { name: '自动', exact: true }).click();

	await page.getByRole('button', { name: '获取模型列表' }).click();
	await expect(page.getByText(/已获取 2 个模型/)).toBeVisible();
	// 点击模型输入框弹出服务端模型下拉，点选后自动填充上下文窗口
	await page.locator('#svc-model').click();
	const modelItem = page.locator('.combobox-item').filter({ hasText: 'mock-model-a' });
	await expect(modelItem).toBeVisible();
	await expect(page.locator('.combobox-item').filter({ hasText: 'deepseek-v4-flash' })).toHaveCount(
		0
	);
	await modelItem.click();
	await expect(page.locator('#svc-model')).toHaveValue('mock-model-a');
	await expect(page.getByRole('button', { name: '上下文', exact: true }).last()).toContainText('64000（自定义）');

	await page.getByRole('button', { name: '连接测试' }).first().click();
	await expect(page.getByText('连接成功，API 可用')).toBeVisible();
});

test('检视器四标签只读：状态对齐原型不可编辑，衣柜日程只读复用真实数据', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const inspector = page.locator('.inspector');
	for (const label of ['状态', '衣柜日程', '时间线', '上下文']) {
		await expect(inspector.getByRole('radio', { name: label, exact: true })).toBeVisible();
	}

	// 状态：原型式只读卡片（场景与时间 / 当前穿着 / 关系与属性），无任何编辑控件。
	await openInspectorTab(page, 'state');
	const body = inspector.locator('.inspector-body');
	await expect(body.getByText('场景与时间')).toBeVisible();
	await expect(body.getByText('当前穿着', { exact: true })).toBeVisible();
	await expect(body.getByText('关系与属性')).toBeVisible();
	await expect(body.getByText('当前时间')).toBeVisible();
	await expect(body.getByText('只读检视', { exact: true })).toBeVisible();
	await expect(body.locator('input, select, textarea, button')).toHaveCount(0);
	const snapshotsState = await page.locator('.chip').filter({ hasText: '快照' }).textContent();

	// 衣柜日程：只读查看真实衣柜与日程；无快捷换装按钮、无时间推进入口。
	await openInspectorTab(page, 'wardrobe');
	await expect(inspector.getByRole('heading', { name: '衣柜日程' })).toBeVisible();
	await expect(inspector.getByText('晨会').first()).toBeVisible();
	await expect(inspector.getByRole('heading', { name: '衣柜预设' })).toBeVisible();
	await expect(inspector.getByText('只读', { exact: true })).toHaveCount(0);
	await expect(inspector.getByText(/换装与维护请前往|只读查看当前穿着/)).toHaveCount(0);
	await expect(page.getByRole('button', { name: '+15m' })).toHaveCount(0);
	await expect(
		inspector.locator('.inspector-body input, .inspector-body select, .inspector-body button')
	).toHaveCount(0);
	await expect(
		inspector.locator('.quick-wear-chip').filter({ hasText: '黑色卫衣' })
	).toHaveJSProperty('tagName', 'SPAN');
	await expect(inspector.locator('.ws-outfit-value').filter({ hasText: '白色衬衫' })).toBeVisible();
	await expect(page.locator('.chip').filter({ hasText: '快照' })).toHaveText(snapshotsState ?? '');

	// 时间线：真实版本面板；上下文：真实用量面板。
	await openInspectorTab(page, 'timeline');
	await expect(inspector.getByRole('heading', { name: '版本与分支' })).toBeVisible();
	await expect(inspector.getByText(/增量快照存储|只剩一个分支时不可删除/)).toHaveCount(0);
	await openInspectorTab(page, 'context');
	await expect(inspector.locator('.ctxp-title')).toHaveText('上下文用量');
	await expect(inspector.locator('.wsp-title')).toHaveText('工作状态');
});

test('检视器为聊天页专用：非聊天页面不挂载 Inspector 与切换按钮', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	const inspector = page.locator('.inspector');
	const toggle = page.getByRole('button', { name: '切换检视器' });
	await expect(inspector).toBeVisible();
	await expect(toggle).toBeVisible();
	// 侧栏/检视器开关位于系统顶栏（Web .header），主工作区 topbar 不重复放置。
	await expect(page.locator('.header [aria-label="切换检视器"]')).toHaveCount(1);
	await expect(page.locator('.header [aria-label="切换工作区侧栏"]')).toHaveCount(1);
	await expect(page.locator('.topbar [aria-label="切换检视器"]')).toHaveCount(0);
	await expect(page.locator('.topbar [aria-label="切换工作区侧栏"]')).toHaveCount(0);
	await page.locator('.header [aria-label="切换工作区侧栏"]').click();
	await expect(page.locator('.workspace-sidebar')).toHaveClass(/collapsed/);
	await page.locator('.header [aria-label="切换工作区侧栏"]').click();
	await expect(page.locator('.workspace-sidebar')).not.toHaveClass(/collapsed/);

	// 世界 → 衣柜：主页面独占换装能力，右侧不再挂载状态/衣柜日程检视器。
	await openTab(page, 'wardrobe');
	await expect(inspector).toHaveCount(0);
	await expect(toggle).toHaveCount(0);
	await expect(page.locator('#outfit-top')).toHaveCount(0);
	await expect(page.locator('#wardrobe-top')).toHaveCount(1);

	// 世界 → 日程：无重复状态编辑与检视器入口。
	await openTab(page, 'schedule');
	await expect(inspector).toHaveCount(0);
	await expect(toggle).toHaveCount(0);
	await expect(page.locator('#outfit-top')).toHaveCount(0);

	// 角色、记忆、设置同样不挂载检视器。
	for (const target of ['prompts', 'memory'] as const) {
		await openTab(page, target);
		await expect(inspector).toHaveCount(0);
		await expect(toggle).toHaveCount(0);
	}
	await openSettings(page, 'model');
	await expect(inspector).toHaveCount(0);
	await expect(toggle).toHaveCount(0);

	// 回到聊天页：检视器切回可用，4 标签完整。
	await openTab(page, 'chat');
	await expect(toggle).toBeVisible();
	await expect(inspector).toHaveCount(1);
	const cls = (await inspector.getAttribute('class')) ?? '';
	if (!cls.split(/\s+/).includes('open')) {
		await toggle.click();
	}
	for (const label of ['状态', '衣柜日程', '时间线', '上下文']) {
		await expect(inspector.getByRole('radio', { name: label, exact: true })).toBeVisible();
	}
});

test('角色入口：单角色档案展示真实档案与状态摘要，并直达既有能力', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'character');
	await expect(page.getByRole('heading', { name: '角色档案' })).toBeVisible();
	await expect(page.getByText('绫音').first()).toBeVisible();
	await expect(page.locator('.character-avatar')).toHaveCount(0);
	// 不虚构多角色库 / 会话数量。
	await expect(page.getByText('角色库')).toHaveCount(0);
	await expect(page.getByText(/个会话/)).toHaveCount(0);
	await expect(page.locator('.inspector')).toHaveCount(0);
	await expect(page.locator('#outfit-top')).toHaveCount(0);
	const subnav = page.locator('.workspace-subnav:not(.mobile-subnav)');
	for (const label of ['角色档案', '状态', '提示词', '导入导出']) {
		await expect(subnav.getByRole('button', { name: label, exact: true })).toBeVisible();
	}
	await expect(page.getByText('当前状态摘要')).toBeVisible();

	// 完整状态编辑位于角色二级页面（主界面），不在检视器侧栏；档案页不重复放同功能入口。
	const capabilities = page.locator('.character-capabilities');
	await expect(capabilities.getByRole('button', { name: '状态', exact: true })).toHaveCount(0);
	await subnav.getByRole('button', { name: '状态', exact: true }).click();
	await expect(page.getByRole('heading', { name: '角色状态编辑器' })).toBeVisible();
	await expect(page.locator('.inspector')).toHaveCount(0);
	await expect(subnav.locator('[data-tab="state"]')).toHaveClass(/active/);
	await expect(page.locator('#outfit-top')).toBeVisible();
	// 在角色状态页完成一次真实换装并生成快照。
	const snapshotsBefore = await page.locator('.chip').filter({ hasText: '快照' }).textContent();
	await chooseSelect(page, '#outfit-top', '黑色卫衣');
	await expect
		.poll(async () => page.locator('.chip').filter({ hasText: '快照' }).textContent())
		.toContain(String((snapshotsBefore ? parseInt(snapshotsBefore, 10) : 1) + 1));

	await openTab(page, 'character');
	await capabilities.getByRole('button', { name: '衣柜', exact: true }).click();
	await expect(page.getByRole('heading', { name: '衣柜', exact: true })).toBeVisible();
	await expect(page.locator('.inspector')).toHaveCount(0);
});

test('对话工作台：无头像，保留发送者/时间与快捷命令按钮', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await expect(page.locator('.empty-chat-title')).toHaveText('开始一段新的故事吧');
	// 快捷命令按钮输入 / 并弹出真实命令补全。
	const input = page.getByPlaceholder(/输入消息/);
	await page.getByRole('button', { name: '快捷命令' }).click();
	await expect(input).toHaveValue('/');
	await expect(page.locator('.suggest-popup').getByRole('option', { name: /\/goto 地点/ })).toBeVisible();
	await input.fill('你好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.locator('.messages').getByText(/我在听/)).toBeVisible();

	const userRow = page.locator('.message-row.user').first();
	const assistantRow = page.locator('.message-row.assistant').first();
	await expect(userRow.locator('.msg-avatar')).toHaveCount(0);
	await expect(userRow.locator('.msg-sender')).toHaveText('你');
	await expect(assistantRow.locator('.msg-avatar')).toHaveCount(0);
	await expect(assistantRow.locator('.msg-sender')).toHaveText('绫音');
	await expect(assistantRow.locator('.msg-time')).toBeVisible();
});

test('命令面板：Ctrl+K 打开、键盘选择执行真实动作，与设置互斥', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	// 顶栏仅一个可见命令按钮，左侧主导航不重复放命令入口。
	await expect(page.locator('.topbar-cmd-btn')).toHaveCount(1);
	await expect(page.locator('.app-rail').getByRole('button', { name: '命令面板' })).toHaveCount(0);

	await page.keyboard.press('Control+k');
	const palette = page.getByRole('dialog', { name: '命令面板' });
	await expect(palette).toBeVisible();
	const input = palette.getByPlaceholder(/搜索命令/);
	await expect(input).toBeFocused();

	// 上下键切换当前高亮项。
	await input.fill('打开设置');
	const options = palette.getByRole('option');
	await expect(options.first()).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowDown');
	await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowUp');
	await expect(options.first()).toHaveAttribute('aria-selected', 'true');

	// 空态。
	await input.fill('绝对不存在的命令xyz');
	await expect(palette.getByText('没有匹配的命令')).toBeVisible();

	// 搜索主题分区 → Enter 打开设置并关闭命令面板。
	await input.fill('主题');
	await page.keyboard.press('Enter');
	await expect(palette).toHaveCount(0);
	const settings = page.getByRole('dialog', { name: '设置' });
	await expect(settings).toBeVisible();
	await expect(settings.locator('.settings-nav-btn[data-section="theme"]')).toHaveClass(/active/);
	await expect(settings.locator('.appearance-page')).toBeVisible();
	await expect(settings.getByRole('radiogroup', { name: '颜色模式' })).toBeVisible();

	// 设置打开时 Ctrl+K 打开命令面板并关闭设置；ESC 关闭命令面板。
	await page.keyboard.press('Control+k');
	await expect(palette).toBeVisible();
	await expect(settings).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(palette).toHaveCount(0);

	// 真实页面切换：世界 · 衣柜。
	await page.keyboard.press('Control+k');
	await input.fill('世界 · 衣柜');
	await expect(palette.getByRole('option', { name: /世界 · 衣柜/ })).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(palette).toHaveCount(0);
	await expect(page.getByRole('heading', { name: '衣柜', exact: true })).toBeVisible();
	await expect(page.locator('.inspector')).toHaveCount(0);

	// 真实工作区新建入口 → 打开管理弹层并聚焦新工作区输入框。
	await page.keyboard.press('Control+k');
	await input.fill('新建');
	await expect(palette.getByRole('option', { name: /新建 \/ 导入工作区/ })).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(palette).toHaveCount(0);
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await expect(manager.getByPlaceholder('新工作区名称')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(manager).toHaveCount(0);
});

test('设置浮层：分组搜索、空态、焦点循环与 ESC 层级', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openTab(page, 'settings');
	const settings = page.getByRole('dialog', { name: '设置' });
	const search = settings.getByPlaceholder('搜索设置');
	await expect(settings).toBeVisible();
	await expect(search).toBeFocused();

	await search.fill('主题');
	await expect(settings.getByRole('option', { name: /主题目录/ })).toBeVisible();
	await expect(settings.locator('.settings-nav-btn[data-section="model"]')).toBeVisible();
	await search.press('Enter');
	await expect(settings.locator('.settings-nav-btn[data-section="theme"]')).toHaveClass(/active/);

	await search.fill('不存在xyz');
	await expect(settings.getByText('没有匹配的设置项')).toBeVisible();
	await search.press('Escape');
	await expect(search).toHaveValue('');
	await expect(settings).toBeVisible();
	await expect(search).toBeFocused();
	await expect(settings.locator('.settings-nav-btn[data-section="model"]')).toBeVisible();

	// Tab 焦点循环留在设置弹窗内。
	for (let i = 0; i < 4; i += 1) {
		await page.keyboard.press('Tab');
	}
	expect(
		await page.evaluate(() => Boolean(document.activeElement?.closest('.settings-modal')))
	).toBe(true);

	// 设置悬浮窗右上角是工作区入口；左侧搜索框上方不再有工作区切换器。
	const wsChip = settings.locator('.sm-topbar .sm-ws-chip');
	await expect(wsChip).toBeVisible();
	await expect(wsChip).toContainText('默认工作区');
	await expect(settings.locator('.sm-sidebar .sm-ws-chip')).toHaveCount(0);
	// 设置是覆盖在主界面上的悬浮窗：底层主界面仍保留挂载。
	await expect(page.locator('.workspace-sidebar')).toBeAttached();
	await expect(page.locator('.stage-content')).toBeAttached();
	// 左侧图标栏去掉了重复 logo，主导航保持原型顺序且设置位于左下角。
	await expect(page.locator('.app-rail .rail-brand')).toHaveCount(0);
	const railButtons = page.locator('.app-rail .rail-btn');
	await expect(railButtons).toHaveCount(5);
	expect(await railButtons.evaluateAll((els) => els.map((el) => el.getAttribute('data-primary')))).toEqual(
		['chat', 'characters', 'world', 'memory', 'settings']
	);
	const memoryBox = await page.locator('.app-rail [data-primary="memory"]').boundingBox();
	const settingsBox = await page.locator('.app-rail [data-primary="settings"]').boundingBox();
	expect(settingsBox!.y).toBeGreaterThan(memoryBox!.y + 40);

	// 设置打开时从右上角工作区入口打开真实管理弹层：ESC 只关闭最上层的工作区弹层。
	await wsChip.click();
	const manager = page.getByRole('dialog', { name: '管理工作区' });
	await expect(manager).toBeVisible();
	await expect(settings).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(manager).toHaveCount(0);
	await expect(settings).toBeVisible();

	// 再按 ESC 关闭设置浮层并恢复焦点到触发按钮。
	await search.focus();
	await page.keyboard.press('Escape');
	await expect(settings).toHaveCount(0);
	await expect(page.locator('.app-rail [data-primary="settings"]')).toBeFocused();
});

test('桌面面板：两侧可拖动调整宽度，检视器无横向滚动条', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);

	const sidebarBefore = await page.locator('.workspace-sidebar').evaluate((el) => el.getBoundingClientRect().width);
	const leftHandle = await page.locator('.sidebar-resize-handle').boundingBox();
	expect(leftHandle).not.toBeNull();
	await page.mouse.move(leftHandle!.x + leftHandle!.width / 2, leftHandle!.y + 120);
	await page.mouse.down();
	await page.mouse.move(leftHandle!.x + leftHandle!.width / 2 + 48, leftHandle!.y + 120, { steps: 4 });
	await page.mouse.up();
	const sidebarAfter = await page.locator('.workspace-sidebar').evaluate((el) => el.getBoundingClientRect().width);
	expect(sidebarAfter).toBeGreaterThan(sidebarBefore + 30);

	const inspectorBefore = await page.locator('.inspector').evaluate((el) => el.getBoundingClientRect().width);
	const rightHandle = await page.locator('.inspector-resize-handle').boundingBox();
	expect(rightHandle).not.toBeNull();
	await page.mouse.move(rightHandle!.x + rightHandle!.width / 2, rightHandle!.y + 120);
	await page.mouse.down();
	await page.mouse.move(rightHandle!.x + rightHandle!.width / 2 - 42, rightHandle!.y + 120, { steps: 4 });
	await page.mouse.up();
	const inspectorAfter = await page.locator('.inspector').evaluate((el) => el.getBoundingClientRect().width);
	expect(inspectorAfter).toBeGreaterThan(inspectorBefore + 25);

	const overflow = await page.locator('.inspector-body').evaluate((el) => el.scrollWidth > el.clientWidth);
	expect(overflow).toBe(false);
});

test('设置：关于使用真实 Logo，搜索框只有一层焦点描边', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'about');
	const logo = page.locator('.about-brand-mark');
	await expect(logo).toHaveAttribute('src', '/cosbox-mark.svg');
	await expect(logo).toHaveJSProperty('tagName', 'IMG');

	await openSettings(page, 'model');
	const search = page.getByPlaceholder('搜索设置');
	await search.focus();
	const styles = await search.evaluate((el) => {
		const input = getComputedStyle(el);
		const box = getComputedStyle(el.parentElement!);
		return { outline: input.outlineStyle, shadow: input.boxShadow, boxShadow: box.boxShadow };
	});
	expect(styles.outline).toBe('none');
	expect(styles.shadow).toBe('none');
	expect(styles.boxShadow).not.toBe('none');
});

test('设置：开源协议声明使用主题色', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'about');
	await page.getByRole('button', { name: '查看声明' }).click();
	const dialog = page.getByRole('dialog', { name: '开源协议声明' });
	await expect(dialog).toBeVisible();
	const colors = await page.evaluate(() => {
		const probe = document.createElement('span');
		document.body.append(probe);
		probe.style.color = 'var(--accent)';
		const accent = getComputedStyle(probe).color;
		probe.style.color = 'var(--text-1)';
		const text = getComputedStyle(probe).color;
		probe.remove();
		return { accent, text };
	});
	await expect(dialog.locator('.credits-title')).toHaveCSS('color', colors.text);
	await expect(dialog.locator('.credit-name').first()).toHaveCSS('color', colors.accent);
	const svgSpinners = dialog.getByRole('link', { name: 'svg-spinners（n3r4zzurr0）' });
	await expect(svgSpinners).toHaveAttribute('href', 'https://github.com/n3r4zzurr0/svg-spinners');
	await expect(svgSpinners.locator('..')).toContainText('MIT');
	await expect(svgSpinners.locator('..')).toContainText('blocks-wave');
});

test('输入框：模型选择器展示当前模型并可用键盘关闭', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	for (let i = 0; i < 10; i += 1) {
		await page.getByPlaceholder(/输入消息/).fill(`滚动测试 ${i + 1}`);
		await page.getByRole('button', { name: '发送' }).click();
		await expect(page.locator('.message.assistant')).toHaveCount(i + 1);
	}
	await page.waitForTimeout(700);
	const trigger = page.getByRole('button', { name: '切换模型' });
	await expect(trigger).toBeVisible();
	const modelBox = await page.locator('.composer-actions .model-picker').boundingBox();
	const sendBox = await page.locator('.composer-actions [aria-label="发送"]').boundingBox();
	expect(modelBox).not.toBeNull();
	expect(sendBox).not.toBeNull();
	const gap = sendBox!.x - (modelBox!.x + modelBox!.width);
	expect(gap).toBeGreaterThanOrEqual(0);
	expect(gap).toBeLessThanOrEqual(12);
	const style = await trigger.evaluate((el) => {
		const computed = getComputedStyle(el);
		return { borderWidth: computed.borderTopWidth, boxShadow: computed.boxShadow };
	});
	expect(style.borderWidth).toBe('0px');
	expect(style.boxShadow).toBe('none');
	const scrollMetrics = await page.locator('.messages').evaluate((el) => ({ height: el.clientHeight, content: el.scrollHeight }));
	expect(scrollMetrics.content).toBeGreaterThan(scrollMetrics.height);
	await page.locator('.messages').evaluate((el) => {
		el.scrollTop = 120;
	});
	const scrollBefore = await page.locator('.messages').evaluate((el) => el.scrollTop);
	expect(scrollBefore).toBe(120);
	await trigger.click();
	const picker = page.getByRole('dialog', { name: '切换模型' });
	await expect(picker).toBeVisible();
	await expect(picker.getByRole('option').first()).toBeVisible();
	const pickerBox = await picker.boundingBox();
	const chatBox = await page.locator('.chat-panel').boundingBox();
	expect(pickerBox).not.toBeNull();
	expect(chatBox).not.toBeNull();
	expect(pickerBox!.x).toBeGreaterThanOrEqual(chatBox!.x);
	expect(pickerBox!.x + pickerBox!.width).toBeLessThanOrEqual(chatBox!.x + chatBox!.width + 1);
	const scrollAfter = await page.locator('.messages').evaluate((el) => el.scrollTop);
	expect(scrollAfter).toBe(scrollBefore);
	await page.keyboard.press('Escape');
	await expect(picker).toHaveCount(0);
});

test('网页搜索：免密钥提供商卡片可直接启用', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'websearch');
	for (const label of ['Tavily', 'Firecrawl', 'Exa', 'Parallel', 'TinyFish']) {
		await expect(page.locator('.web-search-card').filter({ hasText: label })).toContainText('免 Key');
	}
	await page.locator('.web-search-card').filter({ hasText: 'Exa' }).getByRole('button', { name: '使用' }).click();
	await expect(page.locator('.web-search-card.selected')).toContainText('Exa');
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: '网络搜索' })).toBeVisible();
});

test('网页搜索：API Key 在提供商卡片内展开', async ({ page }) => {
	await page.goto(APP_URL);
	await enterDefaultWorkspace(page);
	await openSettings(page, 'websearch');
	const card = page.locator('.web-search-card').filter({ hasText: 'Serper' });
	await card.getByRole('button', { name: /需要 API Key/ }).click();
	await expect(card.getByLabel('Serper API Key')).toBeVisible();
	await expect(card.getByRole('button', { name: '保存', exact: true })).toBeVisible();
	await expect(card.getByRole('button', { name: '使用', exact: true })).toBeVisible();
	const layout = await card.locator('.web-search-card-foot').evaluate((el) => {
		const inline = el.querySelector<HTMLElement>('.web-search-key-inline');
		const use = Array.from(el.querySelectorAll<HTMLElement>('button')).find((button) => button.textContent?.trim() === '使用');
		return { inlineInsideCard: inline?.parentElement === el, useInsideCard: use?.parentElement === el };
	});
	expect(layout.inlineInsideCard).toBe(true);
	expect(layout.useInsideCard).toBe(true);
});
