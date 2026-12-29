import type { ContextPanelView, MonitorPanelView } from './types';

/**
 * Deterministic fixture views for component tests, the preview route and
 * screenshots. Integration replaces these with live view models.
 */

export const contextPanelFixtures = {
	loaded: {
		status: 'ready',
		model: 'deepseek-v4.1-flash',
		usedTokens: 64_000,
		windowTokens: 1_000_000,
		breakdown: { user: 11_200, assistant: 9_600, tool: 18_400, other: 24_800 },
		cacheHitPercent: 42.5,
		costUsd: 0.0123,
		compaction: { autoCompact: true, thresholdPercent: 80, compacted: false, keptRecent: 0 }
	},
	highUsage: {
		status: 'ready',
		model: 'deepseek-v4.1-flash',
		usedTokens: 186_400,
		windowTokens: 200_000,
		breakdown: { user: 36_800, assistant: 42_600, tool: 58_200, other: 48_800 },
		cacheHitPercent: 61.8,
		costUsd: 0.1842,
		compaction: { autoCompact: true, thresholdPercent: 80, compacted: false, keptRecent: 0 }
	},
	compacted: {
		status: 'ready',
		model: 'deepseek-v4.1-flash',
		usedTokens: 48_000,
		windowTokens: 200_000,
		breakdown: { user: 10_200, assistant: 12_400, tool: 8_600, other: 16_800 },
		cacheHitPercent: 35.4,
		costUsd: 0.0418,
		compaction: { autoCompact: true, thresholdPercent: 80, compacted: true, keptRecent: 12 }
	},
	empty: {
		status: 'empty',
		model: 'deepseek-v4.1-flash',
		emptyHint: '发送一条消息后，这里会显示上下文占比与输入构成。'
	},
	loading: {
		status: 'loading',
		model: 'deepseek-v4.1-flash',
		loadingLabel: '正在读取上下文用量…'
	},
	error: {
		status: 'error',
		model: 'deepseek-v4.1-flash',
		error: '无法读取上下文用量：本地存储暂时不可用。'
	}
} satisfies Record<string, ContextPanelView>;

export const monitorPanelFixtures = {
	done: {
		status: 'ready',
		model: 'deepseek-v4.1-flash',
		phase: 'done',
		inputTokens: 18_420,
		outputTokens: 2_368,
		ttftMs: 842,
		tps: 46.8,
		elapsedMs: 4_380,
		stopReason: 'stop'
	},
	streaming: {
		status: 'ready',
		model: 'deepseek-v4.1-flash',
		phase: 'streaming',
		inputTokens: 18_420,
		outputTokens: 912,
		ttftMs: 842,
		tps: 52.4,
		elapsedMs: 1_260,
		stopReason: null
	},
	tool: {
		status: 'ready',
		model: 'deepseek-v4.1-flash',
		phase: 'tool',
		inputTokens: 12_840,
		outputTokens: 1_680,
		ttftMs: 760,
		tps: 44.1,
		elapsedMs: 3_180,
		stopReason: null
	},
	stopped: {
		status: 'ready',
		model: 'deepseek-v4.1-flash',
		phase: 'stopped',
		inputTokens: 16_240,
		outputTokens: 1_024,
		ttftMs: 910,
		tps: 38.2,
		elapsedMs: 2_760,
		stopReason: 'aborted'
	},
	partial: {
		status: 'ready',
		model: 'deepseek-v4.1-flash',
		phase: 'done',
		inputTokens: 9_200,
		outputTokens: 640,
		ttftMs: null,
		tps: null,
		elapsedMs: 2_800,
		stopReason: 'length'
	},
	empty: {
		status: 'empty',
		model: 'deepseek-v4.1-flash',
		emptyHint: '还没有生成记录。发送一条消息后显示 token、延迟与速度。'
	},
	loading: {
		status: 'loading',
		model: 'deepseek-v4.1-flash',
		loadingLabel: '正在汇总本轮生成指标…'
	},
	error: {
		status: 'error',
		model: 'deepseek-v4.1-flash',
		phase: 'error',
		stopReason: 'error',
		error: '上游模型返回 429：请求过于频繁，请稍后重试。'
	}
} satisfies Record<string, MonitorPanelView>;

export type PreviewScenario =
	'loaded' | 'streaming' | 'tool' | 'high' | 'compacted' | 'empty' | 'loading' | 'error';

export interface PreviewScenarioView {
	context: ContextPanelView;
	monitor: MonitorPanelView;
}

export const PREVIEW_SCENARIOS: readonly { id: PreviewScenario; label: string }[] = [
	{ id: 'loaded', label: '正常' },
	{ id: 'streaming', label: '生成中' },
	{ id: 'tool', label: '工具调用' },
	{ id: 'high', label: '高占用' },
	{ id: 'compacted', label: '已压缩' },
	{ id: 'empty', label: '空态' },
	{ id: 'loading', label: '加载中' },
	{ id: 'error', label: '失败' }
];

export function previewScenarioViews(scenario: PreviewScenario): PreviewScenarioView {
	switch (scenario) {
		case 'streaming':
			return { context: contextPanelFixtures.loaded, monitor: monitorPanelFixtures.streaming };
		case 'tool':
			return { context: contextPanelFixtures.loaded, monitor: monitorPanelFixtures.tool };
		case 'high':
			return { context: contextPanelFixtures.highUsage, monitor: monitorPanelFixtures.stopped };
		case 'compacted':
			return { context: contextPanelFixtures.compacted, monitor: monitorPanelFixtures.done };
		case 'empty':
			return { context: contextPanelFixtures.empty, monitor: monitorPanelFixtures.empty };
		case 'loading':
			return { context: contextPanelFixtures.loading, monitor: monitorPanelFixtures.loading };
		case 'error':
			return { context: contextPanelFixtures.error, monitor: monitorPanelFixtures.error };
		case 'loaded':
		default:
			return { context: contextPanelFixtures.loaded, monitor: monitorPanelFixtures.done };
	}
}
