import type { ContextBundle } from '../../context/pipeline';
import {
	estimateTextTokenWeight,
	resolveContextBreakdown,
	type ContextBreakdown
} from '../../context/breakdown';
import type { CompactionState } from '../../llm/compaction';
import type { GenerationPhase, GenerationSnapshot } from '../../llm/generation-metrics';
import {
	estimateCost,
	findModelInfo,
	resolveContextWindow
} from '../../llm/model-info';
import {
	effectiveModelContextWindow,
	type LlmConfig,
	type TokenUsage
} from '../../llm/types';
import type {
	ContextInputBreakdown,
	ContextPanelView,
	MonitorPanelView,
	WorkStatusPhase
} from './types';

export interface ContextPanelViewSource {
	bundle: ContextBundle | null;
	usage?: TokenUsage | null;
	config?: LlmConfig | null;
	compaction?: CompactionState | null;
	/** 摘要已生效但尚未重新发送：当前占比未知，直到下一轮回复。 */
	compacted?: boolean;
	keptRecent?: number;
	autoCompact?: boolean;
	compactThreshold?: number;
	compacting?: boolean;
	restored?: { keptRecent: number } | null;
	loading?: boolean;
	error?: string | null;
	updatedAt?: number | null;
}

export interface MonitorPanelViewSource {
	active: GenerationSnapshot | null;
	lastCompleted: GenerationSnapshot | null;
	loaded: boolean;
	error?: string | null;
}

function clampPercent(value: number): number {
	return Math.min(100, Math.max(0, value));
}

function cacheHitPercentFromUsage(usage: TokenUsage | null | undefined): number | null {
	if (usage === null || usage === undefined || usage.promptTokens <= 0) {
		return null;
	}
	return clampPercent((usage.cachedTokens / usage.promptTokens) * 100);
}

/**
 * 把真实分类统计映射为输入构成四桶（用户 / 助手 / 工具调用 / 系统与设定）。
 * conversationHistory 按实际发送消息的文本权重拆给 user / assistant；
 * 其余系统注入、记忆、世界书、开销归入 other；tools 保持真实工具 token。
 * 四桶之和严格等于 breakdown.totalTokens。
 */
export function toInputBreakdown(
	bundle: ContextBundle,
	breakdown: ContextBreakdown
): ContextInputBreakdown {
	const total = breakdown.totalTokens;
	const conversationTokens = breakdown.tokens.conversationHistory;
	const toolTokens = breakdown.tokens.tools;

	let userWeight = 0;
	let assistantWeight = 0;
	for (const message of bundle.messages) {
		if (message.role === 'user') {
			userWeight += estimateTextTokenWeight(message.content);
		} else if (message.role === 'assistant') {
			assistantWeight += estimateTextTokenWeight(message.content);
			if (typeof message.reasoning === 'string') {
				assistantWeight += estimateTextTokenWeight(message.reasoning);
			}
		}
	}

	let userTokens = 0;
	let assistantTokens = 0;
	const weightSum = userWeight + assistantWeight;
	if (conversationTokens > 0 && weightSum > 0) {
		const rawUser = (conversationTokens * userWeight) / weightSum;
		const rawAssistant = (conversationTokens * assistantWeight) / weightSum;
		userTokens = Math.floor(rawUser);
		assistantTokens = Math.floor(rawAssistant);
		let remainder = conversationTokens - userTokens - assistantTokens;
		const fractions = [
			{ kind: 'user' as const, fraction: rawUser - userTokens },
			{ kind: 'assistant' as const, fraction: rawAssistant - assistantTokens }
		].sort((a, b) => b.fraction - a.fraction);
		for (const entry of fractions) {
			if (remainder <= 0) {
				break;
			}
			if (entry.kind === 'user') {
				userTokens += 1;
			} else {
				assistantTokens += 1;
			}
			remainder -= 1;
		}
	}

	const otherTokens = Math.max(0, total - userTokens - assistantTokens - toolTokens);
	return {
		user: userTokens,
		assistant: assistantTokens,
		tool: toolTokens,
		other: otherTokens,
		total
	};
}

function compactionView(
	source: ContextPanelViewSource,
	compacted: boolean
): NonNullable<ContextPanelView['compaction']> {
	const threshold = source.compactThreshold;
	const thresholdPercent =
		threshold !== undefined && Number.isFinite(threshold) && threshold > 0
			? Math.round(clampPercent(threshold * 100))
			: undefined;
	return {
		compacted,
		autoCompact: source.autoCompact,
		...(thresholdPercent !== undefined ? { thresholdPercent } : {}),
		keptRecent: source.keptRecent ?? source.restored?.keptRecent ?? 0,
		compacting: source.compacting === true
	};
}

/** 从真实上下文包、用量与配置生成 ContextPanelView。 */
export function buildContextPanelView(source: ContextPanelViewSource): ContextPanelView {
	const config = source.config ?? null;
	const model = config?.model ?? null;
	const resolvedWindow =
		config === null
			? null
			: (resolveContextWindow(config.modelContextWindow, config.model) ??
				effectiveModelContextWindow(config.modelContextWindow));

	if (source.loading === true && source.bundle === null && source.usage == null) {
		return {
			status: 'loading',
			model,
			loadingLabel: '正在读取上下文用量…'
		};
	}

	if (source.error != null && source.error.trim() !== '') {
		return {
			status: 'error',
			model,
			error: source.error
		};
	}

	if (source.bundle === null) {
		if (source.usage != null) {
			const cost =
				config === null
					? null
					: estimateCost(source.usage, findModelInfo(config.model));
			return {
				status: 'ready',
				model,
				usedTokens: source.usage.promptTokens,
				windowTokens: resolvedWindow,
				percent: null,
				breakdown: null,
				cacheHitPercent: cacheHitPercentFromUsage(source.usage),
				costUsd: cost,
				compaction: compactionView(source, source.compacted ?? source.compaction !== null),
				...(source.updatedAt != null ? { updatedAt: source.updatedAt } : {})
			};
		}
		return {
			status: 'empty',
			model,
			emptyHint: '发送一条消息后，这里会显示上下文占比与输入构成。'
		};
	}

	const breakdown = resolveContextBreakdown(source.bundle, { contextWindow: resolvedWindow });
	const windowTokens = resolvedWindow ?? breakdown.contextWindow;
	const usedTokens = breakdown.totalTokens;
	const percent =
		windowTokens !== null && windowTokens > 0
			? (usedTokens / windowTokens) * 100
			: breakdown.usagePercent;
	const cost =
		source.usage != null && config !== null
			? estimateCost(source.usage, findModelInfo(config.model))
			: null;

	return {
		status: 'ready',
		model,
		usedTokens,
		windowTokens,
		percent,
		breakdown: toInputBreakdown(source.bundle, breakdown),
		cacheHitPercent: cacheHitPercentFromUsage(source.usage),
		costUsd: cost,
		compaction: compactionView(source, source.compacted === true),
		...(source.updatedAt != null ? { updatedAt: source.updatedAt } : {})
	};
}

const PHASE_MAP: Record<GenerationPhase, WorkStatusPhase> = {
	preparing: 'waiting',
	compacting: 'waiting',
	streaming: 'streaming',
	tools: 'tool',
	completed: 'done',
	failed: 'error',
	cancelled: 'stopped'
};

function snapshotFields(snapshot: GenerationSnapshot): MonitorPanelView {
	return {
		status: 'ready',
		model: snapshot.model,
		phase: PHASE_MAP[snapshot.phase],
		inputTokens: snapshot.inputTokens,
		outputTokens: snapshot.outputTokens,
		ttftMs: snapshot.ttftMs,
		tps: snapshot.outputTps,
		elapsedMs: snapshot.durationMs,
		stopReason: snapshot.finishReason,
		error: snapshot.error,
		updatedAt: snapshot.updatedAt
	};
}

/** 从生成指标 store 的活跃/最近完成快照生成 MonitorPanelView。 */
export function buildMonitorPanelView(source: MonitorPanelViewSource): MonitorPanelView {
	if (source.error != null && source.error.trim() !== '') {
		return {
			status: 'error',
			phase: 'error',
			stopReason: 'error',
			error: source.error
		};
	}
	const snapshot = source.active ?? source.lastCompleted;
	if (snapshot === null) {
		return source.loaded
			? {
					status: 'empty',
					emptyHint: '发送一条消息后，这里会显示模型、token、延迟与速度。'
				}
			: {
					status: 'loading',
					loadingLabel: '正在汇总本轮生成指标…'
				};
	}
	const fields = snapshotFields(snapshot);
	if (snapshot.phase === 'failed') {
		return {
			...fields,
			status: 'error',
			phase: 'error',
			stopReason: snapshot.finishReason ?? 'error',
			error: snapshot.error ?? '生成失败'
		};
	}
	if (snapshot.phase === 'cancelled') {
		return {
			...fields,
			status: 'ready',
			phase: 'stopped',
			stopReason: snapshot.finishReason ?? 'aborted'
		};
	}
	return fields;
}
