// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createInitialState } from '../../core/state';
import type { ChatMessageView } from '../../core/types';
import { buildContext, type ContextPipelineInput } from '../../context/pipeline';
import type { KvStore } from '../../db/repository';
import { ChatService } from '../../llm/chat-service';
import type { GenerationSnapshot } from '../../llm/generation-metrics';
import { STATE_TOOLS, type StateToolContext } from '../../llm/state-tools';
import {
	DEFAULT_LLM_CONFIG,
	type ChatMessage,
	type LlmChatResult,
	type LlmClient,
	type LlmConfig,
	type LlmRequestOptions
} from '../../llm/types';
import { createGenerationMetricsStore } from '../../stores/generation-metrics.svelte';
import ContextPanel from '../ContextPanel.svelte';
import Inspector from '../Inspector.svelte';
import MonitorPanel from '../MonitorPanel.svelte';
import { buildContextPanelView, buildMonitorPanelView } from './view-models';

const mounted: ReturnType<typeof mount>[] = [];

vi.stubGlobal(
	'ResizeObserver',
	class {
		observe(): void {}
		unobserve(): void {}
		disconnect(): void {}
	}
);

function render(component: Parameters<typeof mount>[0], props: Record<string, unknown>) {
	const target = document.createElement('div');
	document.body.append(target);
	const app = mount(component, { target, props });
	mounted.push(app);
	flushSync();
	return target;
}

afterEach(async () => {
	await Promise.all(mounted.map((app) => unmount(app)));
	mounted.length = 0;
	document.body.innerHTML = '';
});

function createKv(): KvStore {
	const values = new Map<string, unknown>();
	return {
		get: async <T>(key: string) => values.get(key) as T | undefined,
		set: async <T>(key: string, value: T) => {
			values.set(key, value);
		},
		remove: async (key: string) => {
			values.delete(key);
		},
		getAll: async () => [],
		getAllWithPrefix: async () => [],
		removeByPrefix: async () => {}
	};
}

function conversation(): ChatMessageView[] {
	return [
		{ id: 'u1', role: 'user', content: '我们去图书馆吧', timestamp: 1 },
		{
			id: 'a1',
			role: 'assistant',
			content: '好呀，图书馆很安静。',
			timestamp: 2,
			thinking: '思考一下'
		}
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

function config(): LlmConfig {
	return {
		...DEFAULT_LLM_CONFIG,
		provider: 'openai-compatible',
		providerId: 'custom',
		protocol: 'openai-chat',
		baseUrl: 'http://localhost:4000/v1',
		apiKey: '',
		model: 'deepseek-v4.1-flash',
		modelContextWindow: 8192,
		maxTokens: 512,
		stream: true
	};
}

function toolContext(): StateToolContext {
	const state = createInitialState();
	return {
		getState: () => state,
		update: async () => undefined,
		advanceTime: async () => undefined
	};
}

function manualClock(initial = 0) {
	let current = initial;
	return {
		now: () => current,
		set(value: number) {
			current = value;
		}
	};
}

describe('真实上下文与生成指标接线', () => {
	test('ContextPanelView 来自真实 buildContext 分类统计并渲染到面板', () => {
		const bundle = buildContext(richInput());
		const breakdown = bundle.breakdown!;
		const view = buildContextPanelView({
			bundle,
			usage: {
				promptTokens: breakdown.totalTokens,
				completionTokens: 42,
				cachedTokens: 128
			},
			config: config(),
			compaction: null,
			autoCompact: true,
			compactThreshold: 0.8
		});

		expect(view.status).toBe('ready');
		expect(view.model).toBe('deepseek-v4.1-flash');
		expect(view.usedTokens).toBe(breakdown.totalTokens);
		expect(view.windowTokens).toBe(8192);
		expect(view.percent).toBeCloseTo((breakdown.totalTokens / 8192) * 100, 10);
		expect(view.breakdown?.total).toBe(breakdown.totalTokens);
		expect(view.breakdown?.tool).toBe(breakdown.tokens.tools);
		expect((view.breakdown?.user ?? 0) + (view.breakdown?.assistant ?? 0)).toBe(
			breakdown.tokens.conversationHistory
		);
		expect(
			(view.breakdown?.user ?? 0) +
				(view.breakdown?.assistant ?? 0) +
				(view.breakdown?.tool ?? 0) +
				(view.breakdown?.other ?? 0)
		).toBe(breakdown.totalTokens);
		expect(view.cacheHitPercent).toBeCloseTo((128 / breakdown.totalTokens) * 100, 10);
		expect(view.compaction?.thresholdPercent).toBe(80);

		const target = render(ContextPanel, { view });
		expect(target.querySelector('.ctxp')?.getAttribute('data-status')).toBe('ready');
		expect(target.querySelector('.ctxp-title')?.textContent).toBe('上下文用量');
		expect(target.querySelector('.ctxp-percent')?.textContent?.trim()).toBe(
			`${view.percent!.toFixed(1)}%`
		);
		expect(target.querySelectorAll('.ctxp-legend-row')).toHaveLength(4);
		expect(target.querySelector('.ctxp-legend-tokens')?.textContent?.trim()).toBeTruthy();
		expect(target.textContent).toContain('输入构成');
	});

	test('ChatService 生成快照经 store 转为 MonitorPanelView 并渲染到面板', async () => {
		const clock = manualClock(0);
		const store = createGenerationMetricsStore(createKv());
		const chat = vi.fn(
			async (
				_messages: ChatMessage[],
				_config: LlmConfig,
				_signal?: AbortSignal,
				onDelta?: (delta: string) => void,
				options?: LlmRequestOptions
			): Promise<LlmChatResult> => {
				clock.set(100);
				options?.onGenerationEvent?.({ type: 'first-token' });
				options?.onGenerationEvent?.({ type: 'chunk', text: '你好' });
				onDelta?.('你好');
				clock.set(1000);
				return {
					content: '你好',
					toolCalls: [],
					usage: { promptTokens: 120, completionTokens: 20, cachedTokens: 10 },
					finishReason: 'stop'
				};
			}
		);
		const client: LlmClient = { chat };
		const service = new ChatService(client);
		const activeViews: string[] = [];
		await service.generateReply(
			richInput(),
			config(),
			{
				clock,
				tools: [...STATE_TOOLS],
				toolContext: toolContext(),
				onGeneration: (snapshot) => {
					store.record(snapshot);
					const view = buildMonitorPanelView({
						active: store.active,
						lastCompleted: store.lastCompleted,
						loaded: true
					});
					activeViews.push(view.status);
				}
			},
			undefined
		);

		expect(store.lastCompleted?.phase).toBe('completed');
		const view = buildMonitorPanelView({
			active: store.active,
			lastCompleted: store.lastCompleted,
			loaded: true
		});
		expect(view.status).toBe('ready');
		expect(view.model).toBe('deepseek-v4.1-flash');
		expect(view.inputTokens).toBe(120);
		expect(view.outputTokens).toBe(20);
		expect(view.ttftMs).toBe(100);
		expect(view.tps).toBeCloseTo(20 / 1, 10);
		expect(view.elapsedMs).toBe(1000);
		expect(view.phase).toBe('done');
		expect(view.stopReason).toBe('stop');
		expect(view.error).toBeNull();

		const target = render(MonitorPanel, { view, variant: 'sidebar' });
		expect(target.querySelector('.wsp')?.getAttribute('data-status')).toBe('ready');
		expect(target.querySelector('.wsp-model-value')?.textContent).toBe('deepseek-v4.1-flash');
		expect(target.querySelectorAll('.wsp-metric-value')).toHaveLength(4);
		expect(target.textContent).toContain('120');
		expect(target.textContent).toContain('20');
		expect(target.textContent).toContain('100 ms');
		expect(target.textContent).toContain('20.0 tok/s');
		expect(target.textContent).toContain('已完成');
		expect(target.textContent).toContain('正常结束（stop）');
	});

	test('生成失败显示真实错误状态，空态与加载态正常', async () => {
		const snapshots: GenerationSnapshot[] = [];
		const client: LlmClient = {
			chat: vi.fn(async () => {
				throw new Error('上游模型返回 429：请求过于频繁，请稍后重试。');
			})
		};
		const service = new ChatService(client);
		await expect(
			service.generateReply(richInput(), config(), {
				onGeneration: (snapshot) => snapshots.push(snapshot)
			})
		).rejects.toThrow('429');

		const failed = snapshots.at(-1)!;
		expect(failed.phase).toBe('failed');
		const view = buildMonitorPanelView({
			active: null,
			lastCompleted: failed,
			loaded: true
		});
		expect(view.status).toBe('error');
		expect(view.phase).toBe('error');
		expect(view.error).toContain('429');

		const target = render(MonitorPanel, { view, variant: 'sidebar' });
		expect(target.querySelector('[role="alert"]')?.textContent).toContain('429');

		const empty = buildMonitorPanelView({ active: null, lastCompleted: null, loaded: true });
		expect(empty.status).toBe('empty');
		const loading = buildMonitorPanelView({ active: null, lastCompleted: null, loaded: false });
		expect(loading.status).toBe('loading');
		const contextEmpty = buildContextPanelView({
			bundle: null,
			usage: null,
			config: config()
		});
		expect(contextEmpty.status).toBe('empty');
		const contextLoading = buildContextPanelView({
			bundle: null,
			usage: null,
			config: config(),
			loading: true
		});
		expect(contextLoading.status).toBe('loading');
		const contextError = buildContextPanelView({
			bundle: null,
			usage: null,
			config: config(),
			error: '读取上下文用量失败'
		});
		expect(contextError.status).toBe('error');
		const retry = vi.fn();
		const errorTarget = render(ContextPanel, { view: contextError, onRetry: retry });
		expect(errorTarget.querySelector('[role="alert"]')?.textContent).toContain('读取上下文用量失败');
		errorTarget.querySelector<HTMLButtonElement>('button')?.click();
		expect(retry).toHaveBeenCalledOnce();
	});

	test('Inspector 上下文页同时渲染真实 ContextPanel 与 MonitorPanel（桌面与移动 Sheet 共用）', () => {
		const bundle = buildContext(richInput());
		const contextView = buildContextPanelView({
			bundle,
			config: config(),
			autoCompact: true,
			compactThreshold: 0.8
		});
		const monitorView = buildMonitorPanelView({
			active: null,
			lastCompleted: {
				id: 'gen_1',
				model: 'deepseek-v4.1-flash',
				protocol: 'openai-chat',
				stream: true,
				phase: 'completed',
				startedAt: 1000,
				updatedAt: 2000,
				completedAt: 2000,
				durationMs: 1000,
				ttftMs: 100,
				inputTokens: 120,
				outputTokens: 20,
				totalTokens: 140,
				cachedTokens: 0,
				outputTps: 20,
				finishReason: 'stop',
				error: null,
				requestCount: 1,
				toolCalls: 0,
				llmDurationMs: 1000,
				toolDurationMs: 0,
				chunks: 2,
				usageEstimated: false
			},
			loaded: true
		});
		const target = render(Inspector as unknown as typeof ContextPanel, {
			active: 'context',
			onSelect: () => undefined,
			characterState: createInitialState(),
			snapshots: [],
			headId: null,
			branches: [],
			onCheckout: () => undefined,
			onAddCheckpoint: () => undefined,
			onDeleteBranch: () => undefined,
			onDeleteBranches: () => undefined,
			config: config(),
			context: bundle,
			usage: null,
			contextView,
			monitorView,
			compaction: null,
			autoCompact: true,
			compactThreshold: 0.8,
			compacting: false,
			onCompactNow: () => undefined
		});
		expect(target.querySelector('.ctxp')).not.toBeNull();
		expect(target.querySelector('.wsp')).not.toBeNull();
		expect(target.querySelector('.ctxp-title')?.textContent).toBe('上下文用量');
		expect(target.querySelector('.wsp-title')?.textContent).toBe('工作状态');
	});
});
