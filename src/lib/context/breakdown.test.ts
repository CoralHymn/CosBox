import { describe, expect, it } from 'vitest';
import { createInitialState } from '../core/state';
import type { ChatMessageView, WorldInfoEntry } from '../core/types';
import { ChatService } from '../llm/chat-service';
import { estimateMessagesTokens } from '../llm/model-info';
import { STATE_TOOLS, type StateToolContext } from '../llm/state-tools';
import { DEFAULT_LLM_CONFIG, type LlmClient, type LlmConfig } from '../llm/types';
import {
	composeContextBreakdown,
	computeContextBreakdown,
	CONTEXT_BREAKDOWN_CATEGORIES,
	CONTEXT_TOKEN_ESTIMATION,
	emptyContextBreakdown,
	extendContextBreakdown,
	normalizeContextBreakdown,
	resolveContextBreakdown,
	withContextWindow,
	type ContextBreakdown
} from './breakdown';
import { buildContext, type ContextPipelineInput } from './pipeline';

function sumTokens(breakdown: ContextBreakdown): number {
	return CONTEXT_BREAKDOWN_CATEGORIES.reduce((sum, category) => sum + breakdown.tokens[category], 0);
}

function conversation(): ChatMessageView[] {
	return [
		{ id: 'u1', role: 'user', content: '我们去图书馆吧', timestamp: 1 },
		{ id: 'a1', role: 'assistant', content: '好呀，图书馆很安静。', timestamp: 2, thinking: '思考一下' }
	];
}

function richInput(): ContextPipelineInput {
	return {
		state: createInitialState(),
		conversation: conversation(),
		worldInfo: [
			{
				id: 'w1',
				keys: ['图书馆'],
				content: '图书馆是校园传说发生地。',
				enabled: true,
				priority: 100
			}
		],
		systemPrompt: '你是一个角色扮演助手。',
		characterPrompt: '你叫绫音，性格温柔。',
		worldPrompt: '现代虚拟学园。',
		stylePrompt: '白描。',
		creatorNotes: '保持语气克制。',
		postHistoryInstructions: '结尾保持悬念。',
		mesExample: '<START>\n{{user}}：你好\n{{char}}：你好呀',
		memories: [
			{
				id: 'm1',
				content: '绫音喜欢草莓蛋糕',
				category: '角色偏好',
				keywords: ['图书馆'],
				importance: 4,
				pinned: false,
				source: 'manual',
				createdAt: 1,
				updatedAt: 1,
				lastUsedAt: 0,
				useCount: 0
			}
		],
		dataBankHits: [
			{
				documentId: 'doc-1',
				sourceName: '设定.md',
				chunkIndex: 0,
				score: 0.9,
				excerpt: '图书馆禁止携带食物。',
				tokens: 12
			}
		],
		enableStateTools: true,
		toolDefinitions: STATE_TOOLS,
		contextWindow: 4096
	};
}

describe('context breakdown 纯函数', () => {
	it('分类求和严格等于总量，占比和为 1', () => {
		const breakdown = composeContextBreakdown(
			{
				systemPrompt: 100,
				characterWorldbook: 50,
				authorNotesExamples: 25,
				longTermMemory: 10,
				dataBank: 15,
				conversationHistory: 200,
				tools: 80,
				other: 20
			},
			{ contextWindow: 1000 }
		);
		expect(breakdown.totalTokens).toBe(500);
		expect(sumTokens(breakdown)).toBe(breakdown.totalTokens);
		expect(breakdown.items.map((item) => item.category)).toEqual([...CONTEXT_BREAKDOWN_CATEGORIES]);
		const shareSum = CONTEXT_BREAKDOWN_CATEGORIES.reduce(
			(sum, category) => sum + breakdown.shares[category],
			0
		);
		expect(shareSum).toBeCloseTo(1, 10);
		expect(breakdown.usagePercent).toBeCloseTo(50, 10);
		expect(breakdown.estimation).toEqual(CONTEXT_TOKEN_ESTIMATION);
		expect(breakdown.estimation.description).toContain('CJK');
	});

	it('非法计数与窗口安全规整', () => {
		const breakdown = composeContextBreakdown(
			{ systemPrompt: -5, tools: Number.NaN, other: 3 },
			{ contextWindow: 0 }
		);
		expect(breakdown.tokens.systemPrompt).toBe(0);
		expect(breakdown.tokens.tools).toBe(0);
		expect(breakdown.totalTokens).toBe(3);
		expect(breakdown.contextWindow).toBeNull();
		expect(breakdown.usagePercent).toBeNull();
	});

	it('空上下文返回全 0 且不产生除零', () => {
		const empty = computeContextBreakdown({});
		expect(empty.totalTokens).toBe(0);
		expect(sumTokens(empty)).toBe(0);
		for (const category of CONTEXT_BREAKDOWN_CATEGORIES) {
			expect(empty.tokens[category]).toBe(0);
			expect(empty.shares[category]).toBe(0);
		}
		expect(empty.usagePercent).toBeNull();
		expect(emptyContextBreakdown(1000).usagePercent).toBe(0);
	});

	it('窗口占用率支持未知、正常与超限', () => {
		const base = composeContextBreakdown({ conversationHistory: 250 });
		expect(base.contextWindow).toBeNull();
		expect(base.usagePercent).toBeNull();
		const withWindow = withContextWindow(base, 1000);
		expect(withWindow.totalTokens).toBe(250);
		expect(withWindow.usagePercent).toBeCloseTo(25, 10);
		const overflow = composeContextBreakdown({ conversationHistory: 1500 }, { contextWindow: 1000 });
		expect(overflow.usagePercent).toBeCloseTo(150, 10);
	});
});

describe('pipeline 分类统计', () => {
	it('真实组装路径覆盖全部类别且不重复计数', () => {
		const input = richInput();
		const bundle = buildContext(input);
		const breakdown = bundle.breakdown!;
		expect(breakdown).toBeDefined();
		expect(breakdown.totalTokens).toBe(sumTokens(breakdown));
		expect(breakdown.contextWindow).toBe(4096);
		expect(breakdown.usagePercent).toBeCloseTo((breakdown.totalTokens / 4096) * 100, 10);
		// 每类都有实际内容，确认注入块确实被归入对应类别。
		expect(breakdown.tokens.systemPrompt).toBeGreaterThan(0);
		expect(breakdown.tokens.characterWorldbook).toBeGreaterThan(0);
		expect(breakdown.tokens.authorNotesExamples).toBeGreaterThan(0);
		expect(breakdown.tokens.longTermMemory).toBeGreaterThan(0);
		expect(breakdown.tokens.dataBank).toBeGreaterThan(0);
		expect(breakdown.tokens.conversationHistory).toBeGreaterThan(0);
		expect(breakdown.tokens.tools).toBeGreaterThan(0);
		expect(breakdown.tokens.other).toBeGreaterThan(0);
		// 所有类别占比与 token 对应。
		for (const item of breakdown.items) {
			expect(item.tokens).toBe(breakdown.tokens[item.category]);
			expect(item.share).toBeCloseTo(item.tokens / breakdown.totalTokens, 10);
		}
	});

	it('系统消息分段拼接与原文一致，且不重复计入消息内容', () => {
		const bundle = buildContext(richInput());
		expect(bundle.systemMessage).toContain('【人物提示词】');
		expect(bundle.systemMessage).toContain('【长期记忆】');
		expect(bundle.systemMessage).toContain('【Data Bank 资料】');
		expect(bundle.systemMessage).toContain('【工具使用】');
		// 工具定义只计入 tools 一次：把工具声明换成空数组后 tools 减少、其他类别不变。
		const withoutTools = buildContext({ ...richInput(), toolDefinitions: [] });
		const withTools = bundle.breakdown!;
		const without = withoutTools.breakdown!;
		expect(withTools.tokens.tools).toBeGreaterThan(without.tokens.tools);
		expect(withTools.tokens.conversationHistory).toBe(without.tokens.conversationHistory);
		expect(withTools.tokens.systemPrompt).toBe(without.tokens.systemPrompt);
		expect(withTools.tokens.dataBank).toBe(without.tokens.dataBank);
		expect(withTools.tokens.longTermMemory).toBe(without.tokens.longTermMemory);
		// 总量与消息级估算同口径：系统消息 + 消息数组 + 工具定义（不含 reasoning 的差异）。
		const sent = [{ role: 'system' as const, content: bundle.systemMessage }, ...bundle.messages];
		const messageEstimate = estimateMessagesTokens(sent);
		expect(withTools.totalTokens).toBeGreaterThanOrEqual(messageEstimate);
		// 去掉工具声明后的总量应等于消息级估算 + reasoning（本 fixture assistant 带 thinking）。
		expect(without.totalTokens).toBe(messageEstimate + estimateReasoningTokens(bundle));
	});

	it('世界书预算截断只统计实际注入内容', () => {
		const entry: WorldInfoEntry = {
			id: 'long',
			keys: ['图书馆'],
			content: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
			enabled: true,
			priority: 50
		};
		const base = {
			state: createInitialState(),
			conversation: [{ id: '1', role: 'user' as const, content: '图书馆', timestamp: 1 }],
			worldInfo: [entry]
		};
		const none = buildContext({ ...base, worldInfoOptions: { tokenBudget: 0 } });
		const small = buildContext({ ...base, worldInfoOptions: { tokenBudget: 1 } });
		const full = buildContext({ ...base, worldInfoOptions: { tokenBudget: 2048 } });
		expect(none.breakdown!.tokens.characterWorldbook).toBeLessThan(
			small.breakdown!.tokens.characterWorldbook
		);
		expect(small.breakdown!.tokens.characterWorldbook).toBeLessThan(
			full.breakdown!.tokens.characterWorldbook
		);
		for (const bundle of [none, small, full]) {
			const breakdown = bundle.breakdown!;
			expect(breakdown.totalTokens).toBe(sumTokens(breakdown));
		}
	});

	it('历史预算截断只统计实际保留的历史消息', () => {
		const longConversation: ChatMessageView[] = Array.from({ length: 6 }, (_, index) => ({
			id: String(index),
			role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
			content: `这是第 ${index} 条很长的历史消息，用于验证截断。`,
			timestamp: index
		}));
		const base = { state: createInitialState(), conversation: longConversation, worldInfo: [] };
		const keptOne = buildContext({ ...base, historyOptions: { maxMessages: 1 } });
		const keptAll = buildContext({ ...base, historyOptions: { maxMessages: 10 } });
		expect(keptOne.breakdown!.tokens.conversationHistory).toBeLessThan(
			keptAll.breakdown!.tokens.conversationHistory
		);
		expect(keptOne.breakdown!.totalTokens).toBe(sumTokens(keptOne.breakdown!));
	});

	it('空对话上下文仍有系统提示统计，且总量自洽', () => {
		const bundle = buildContext({
			state: createInitialState(),
			conversation: [],
			worldInfo: [],
			contextWindow: 2000
		});
		const breakdown = bundle.breakdown!;
		expect(breakdown.totalTokens).toBe(sumTokens(breakdown));
		expect(breakdown.tokens.systemPrompt).toBeGreaterThan(0);
		expect(breakdown.tokens.characterWorldbook).toBeGreaterThan(0);
		expect(breakdown.tokens.conversationHistory).toBe(0);
		expect(breakdown.tokens.tools).toBe(0);
		expect(breakdown.usagePercent).toBeGreaterThan(0);
		expect(breakdown.usagePercent!).toBeLessThan(100);
	});

	it('用户消息尾部的工具提醒单独归入 tools，不与历史重复', () => {
		const bundle = buildContext({
			state: createInitialState(),
			conversation: [{ id: 'u1', role: 'user', content: '我们回宿舍吧', timestamp: 1 }],
			worldInfo: [],
			enableStateTools: true
		});
		const breakdown = bundle.breakdown!;
		expect(bundle.messages.at(-1)?.content).toContain('<system-reminder>');
		expect(breakdown.tokens.tools).toBeGreaterThan(0);
		expect(breakdown.tokens.conversationHistory).toBeGreaterThan(0);
		expect(breakdown.totalTokens).toBe(sumTokens(breakdown));
	});
});

function estimateReasoningTokens(bundle: ReturnType<typeof buildContext>): number {
	// 测试 fixture 中 assistant 的历史思考会随请求回传并计入 conversationHistory。
	return bundle.messages.reduce((sum, message) => {
		if (message.reasoning === undefined || message.reasoning === '') return sum;
		return sum + Math.max(1, Math.ceil([...message.reasoning].reduce((s, ch) => s + (/[\u4e00-\u9fff]/.test(ch) ? 1 : 0.25), 0)));
	}, 0);
}

describe('预览与发送统计一致', () => {
	it('同一输入下 buildContext 预览与 ChatService 实际发送得到相同 breakdown', async () => {
		const config: LlmConfig = {
			...DEFAULT_LLM_CONFIG,
			provider: 'demo',
			model: 'demo-model',
			modelContextWindow: 8192
		};
		const input: ContextPipelineInput = {
			state: createInitialState(),
			conversation: conversation(),
			worldInfo: [
				{
					id: 'w1',
					keys: ['图书馆'],
					content: '图书馆是校园传说发生地。',
					enabled: true,
					priority: 100
				}
			],
			enableStateTools: true,
			characterPrompt: '你叫绫音。',
			creatorNotes: '保持语气克制。',
			dataBankHits: [
				{
					documentId: 'doc-1',
					sourceName: '设定.md',
					chunkIndex: 0,
					score: 0.9,
					excerpt: '图书馆禁止携带食物。',
					tokens: 12
				}
			]
		};
		const preview = buildContext({
			...input,
			toolDefinitions: STATE_TOOLS,
			contextWindow: 8192
		});
		const state = createInitialState();
		const toolContext: StateToolContext = {
			getState: () => state,
			update: async () => undefined,
			advanceTime: async () => undefined
		};
		const client: LlmClient = {
			chat: async () => ({ content: '好', toolCalls: [] }),
			chatWithTools: async () => ({ content: '好', toolCalls: [] })
		};
		const service = new ChatService(client);
		const result = await service.generateReply(input, config, {
			tools: [...STATE_TOOLS],
			toolContext
		});
		expect(result.bundle.breakdown).toEqual(preview.breakdown);
		expect(result.debug.breakdown).toEqual(preview.breakdown);
		expect(result.bundle.systemMessage).toBe(preview.systemMessage);
		expect(result.bundle.messages).toEqual(preview.messages);
	});
});

describe('旧上下文安全回退与扩展', () => {
	it('旧上下文无 breakdown 时按 systemMessage/messages 回退重算', () => {
		const legacy = {
			systemMessage: '你是角色。',
			messages: [
				{ role: 'user' as const, content: '你好' },
				{ role: 'tool' as const, content: '工具结果', toolCallId: 'c1', name: 'advance_time' }
			]
		};
		const breakdown = resolveContextBreakdown(legacy, { contextWindow: 1000 });
		expect(breakdown.totalTokens).toBe(sumTokens(breakdown));
		expect(breakdown.tokens.systemPrompt).toBeGreaterThan(0);
		expect(breakdown.tokens.conversationHistory).toBeGreaterThan(0);
		expect(breakdown.tokens.tools).toBeGreaterThan(0);
		expect(breakdown.contextWindow).toBe(1000);
		expect(breakdown.usagePercent).toBeCloseTo((breakdown.totalTokens / 1000) * 100, 10);
	});

	it('损坏或缺失的统计安全回退，不抛异常', () => {
		expect(normalizeContextBreakdown(null)).toBeNull();
		expect(normalizeContextBreakdown({ tokens: { systemPrompt: 'x' } })).toBeNull();
		const empty = resolveContextBreakdown(null, { contextWindow: 500 });
		expect(empty.totalTokens).toBe(0);
		expect(empty.usagePercent).toBe(0);
		const broken = resolveContextBreakdown(
			{ breakdown: { tokens: null }, systemMessage: '系统', messages: [] },
			{ contextWindow: 500 }
		);
		expect(broken.totalTokens).toBe(sumTokens(broken));
		expect(broken.tokens.systemPrompt).toBeGreaterThan(0);
	});

	it('extendContextBreakdown 追加工具轮次且不重复基础统计', () => {
		const base = composeContextBreakdown(
			{ systemPrompt: 10, conversationHistory: 20, other: 4 },
			{ contextWindow: 1000 }
		);
		const extended = extendContextBreakdown(base, {
			messages: [
				{
					role: 'assistant',
					content: '我来调用工具',
					toolCalls: [{ id: 'c1', name: 'advance_time', arguments: { minutes: 10 } }]
				},
				{ role: 'tool', content: '时间推进了', toolCallId: 'c1', name: 'advance_time' }
			]
		});
		expect(extended.tokens.systemPrompt).toBe(base.tokens.systemPrompt);
		expect(extended.tokens.conversationHistory).toBeGreaterThan(base.tokens.conversationHistory);
		expect(extended.tokens.tools).toBeGreaterThan(0);
		expect(extended.totalTokens).toBe(sumTokens(extended));
		expect(extended.totalTokens).toBeGreaterThan(base.totalTokens);
	});
});
