import type { KvStore } from '../db/repository';

/** 每次 AI 回复完成后记录一条的轮次样本（时间序列图表数据源）。 */
export interface TurnSample {
	/** 完成时间戳（ms）。 */
	t: number;
	/** 从发送到完成的耗时（ms，含补调/状态确认等后处理）。 */
	latencyMs: number;
	promptTokens: number;
	completionTokens: number;
	/** 本轮实际执行的工具调用数。 */
	toolCalls: number;
	/** 本轮触发的补调/重试次数。 */
	retries: number;
	/** 本轮文本兜底通道采纳的调用次数。 */
	textFallbacks: number;
	/** 端点 finish_reason（length 表示被 Max Tokens 截断）。 */
	finishReason?: string;
	/** 生成归属；旧数据缺失时统一进入“未归属”分组。 */
	workspaceId?: string;
	workspaceName?: string;
	providerId?: string;
	model?: string;
	/** 完整生成快照补充的维度。 */
	cachedTokens?: number;
	requestCount?: number;
	ttftMs?: number;
	outputTps?: number;
	cost?: number | null;
	status?: 'completed' | 'failed' | 'cancelled';
}

/** 一次已结束的工具调用，用于统计成功率与耗时。 */
export interface ToolSample {
	t: number;
	name: string;
	success: boolean;
	durationMs: number;
	workspaceId?: string;
	workspaceName?: string;
}

/** 最近事件流水（调试用，按时间倒序展示）。 */
export interface MetricEvent {
	t: number;
	name: string;
	/** 本地诊断详情，如本次注入的记忆内容；不参与计数。 */
	detail?: string;
}

/** 应用级统计数据；所有工作区共享，不随工作区切换或删除而清空。 */
export interface MetricsData {
	counters: Record<string, number>;
	turns: TurnSample[];
	events: MetricEvent[];
	tools: ToolSample[];
}

const KEY = 'metrics.v1';
/** 轮次样本滚动窗口：保留较长的本地历史，供“全部时间”统计使用。 */
const MAX_TURNS = 10_000;
/** 工具样本滚动窗口。 */
const MAX_TOOLS = 5_000;
/** 事件流水滚动窗口。 */
const MAX_EVENTS = 500;

/** 校验轮次样本形状，忽略损坏数据。 */
function isTurnSample(value: unknown): value is TurnSample {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const record = value as Record<string, unknown>;
	const optionalNumber = (key: string): boolean =>
		record[key] === undefined || (typeof record[key] === 'number' && Number.isFinite(record[key]));
	const optionalString = (key: string): boolean =>
		record[key] === undefined || typeof record[key] === 'string';
	const optionalNullableNumber = (key: string): boolean =>
		record[key] === undefined || record[key] === null || optionalNumber(key);
	return (
		typeof record.t === 'number' &&
		Number.isFinite(record.t) &&
		typeof record.latencyMs === 'number' &&
		Number.isFinite(record.latencyMs) &&
		typeof record.promptTokens === 'number' &&
		Number.isFinite(record.promptTokens) &&
		typeof record.completionTokens === 'number' &&
		Number.isFinite(record.completionTokens) &&
		typeof record.toolCalls === 'number' &&
		Number.isFinite(record.toolCalls) &&
		optionalNumber('cachedTokens') &&
		optionalNumber('requestCount') &&
		optionalNumber('ttftMs') &&
		optionalNumber('outputTps') &&
		optionalNullableNumber('cost') &&
		optionalString('workspaceId') &&
		optionalString('workspaceName') &&
		optionalString('providerId') &&
		optionalString('model') &&
		optionalString('finishReason') &&
		(record.status === undefined ||
			record.status === 'completed' ||
			record.status === 'failed' ||
			record.status === 'cancelled')
	);
}

function isToolSample(value: unknown): value is ToolSample {
	if (typeof value !== 'object' || value === null) return false;
	const record = value as Record<string, unknown>;
	return (
		typeof record.t === 'number' &&
		Number.isFinite(record.t) &&
		typeof record.name === 'string' &&
		typeof record.success === 'boolean' &&
		typeof record.durationMs === 'number' &&
		Number.isFinite(record.durationMs) &&
		(record.workspaceId === undefined || typeof record.workspaceId === 'string') &&
		(record.workspaceName === undefined || typeof record.workspaceName === 'string')
	);
}

/**
 * 全局指标 store：计数器、轮次时间序列、事件流水与工具结果，写入应用级持久化存储。
 * 设置页的「统计」按工作区筛选，但底层数据始终由所有工作区共用。
 */
export function createMetricsStore(kv: KvStore) {
	let counters = $state<Record<string, number>>({});
	let turns = $state<TurnSample[]>([]);
	let events = $state<MetricEvent[]>([]);
	let tools = $state<ToolSample[]>([]);
	/** 防抖持久化：高频事件合并为一次写入。 */
	let persistTimer: ReturnType<typeof setTimeout> | null = null;

	function schedulePersist(): void {
		if (persistTimer !== null) {
			return;
		}
		persistTimer = setTimeout(() => {
			persistTimer = null;
			const data: MetricsData = { counters, turns, events, tools };
			void kv.set(KEY, data).catch(() => undefined);
		}, 600);
	}

	/** 从本地库恢复；缺失或损坏时保持空态。 */
	async function load(): Promise<void> {
		try {
			const saved = await kv.get<MetricsData>(KEY);
			if (saved === undefined || typeof saved !== 'object' || saved === null) {
				return;
			}
			if (typeof saved.counters === 'object' && saved.counters !== null) {
				counters = { ...saved.counters };
			}
			if (Array.isArray(saved.turns)) {
				turns = saved.turns.filter(isTurnSample).slice(-MAX_TURNS);
			}
			if (Array.isArray(saved.events)) {
				events = saved.events.filter(
					(event): event is MetricEvent =>
						typeof event === 'object' &&
						event !== null &&
						typeof (event as MetricEvent).t === 'number' &&
						typeof (event as MetricEvent).name === 'string' &&
						((event as MetricEvent).detail === undefined ||
							typeof (event as MetricEvent).detail === 'string')
				);
			}
			if (Array.isArray(saved.tools)) {
				tools = saved.tools.filter(isToolSample).slice(-MAX_TOOLS);
			}
		} catch {
			// 读取失败不阻断启动。
		}
	}

	/** 计数器累加，并追加一条事件流水；amount 用于记录候选条数等批量指标。 */
	function record(name: string, detail?: string, amount = 1): void {
		const increment = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
		counters = { ...counters, [name]: (counters[name] ?? 0) + increment };
		events = [
			...events.slice(-(MAX_EVENTS - 1)),
			{ t: Date.now(), name, ...(detail !== undefined ? { detail } : {}) }
		];
		schedulePersist();
	}

	/** 记录一轮完整回复的样本（图表数据）。 */
	function recordTurn(sample: TurnSample): void {
		turns = [...turns.slice(-(MAX_TURNS - 1)), sample];
		schedulePersist();
	}

	/** 记录一次工具调用结果。 */
	function recordTool(sample: ToolSample): void {
		tools = [...tools.slice(-(MAX_TOOLS - 1)), sample];
		schedulePersist();
	}

	/** 清空全部工作区的统计数据。 */
	async function reset(): Promise<void> {
		if (persistTimer !== null) {
			clearTimeout(persistTimer);
			persistTimer = null;
		}
		counters = {};
		turns = [];
		events = [];
		tools = [];
		try {
			await kv.remove(KEY);
		} catch {
			// 删除失败不影响内存态清空。
		}
	}

	return {
		get counters() {
			return counters;
		},
		get turns() {
			return turns;
		},
		get events() {
			return events;
		},
		get tools() {
			return tools;
		},
		load,
		record,
		recordTurn,
		recordTool,
		reset
	};
}
