import type { KvStore } from '../db/repository';
import type { GenerationPhase, GenerationSnapshot } from '../llm/generation-metrics';

/** 生成指标 store 只依赖 kv 的读写删三个方法（全局 KvStore 与 ScopedKv 都可用）。 */
export type GenerationMetricsKv = Pick<KvStore, 'get' | 'set' | 'remove'>;

/** 持久化数据：最近一次完成快照 + 最近若干条终态历史。 */
export interface PersistedGenerationMetrics {
	lastCompleted: GenerationSnapshot | null;
	history: GenerationSnapshot[];
	savedAt: number;
}

const KEY = 'generation.metrics.v1';
/** 终态历史滚动窗口，防止无限膨胀。 */
const MAX_HISTORY = 50;

const PHASES: readonly GenerationPhase[] = [
	'preparing',
	'compacting',
	'streaming',
	'tools',
	'completed',
	'failed',
	'cancelled'
];

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function isNullableNumber(value: unknown): value is number | null {
	return value === null || isFiniteNumber(value);
}

function isTerminalPhase(phase: GenerationPhase): boolean {
	return phase === 'completed' || phase === 'failed' || phase === 'cancelled';
}

/** 校验快照形状，损坏或旧版本数据直接忽略。 */
export function isGenerationSnapshot(value: unknown): value is GenerationSnapshot {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const record = value as Record<string, unknown>;
	return (
		typeof record.id === 'string' &&
		typeof record.model === 'string' &&
		typeof record.protocol === 'string' &&
		typeof record.phase === 'string' &&
		(PHASES as readonly string[]).includes(record.phase) &&
		typeof record.stream === 'boolean' &&
		isFiniteNumber(record.startedAt) &&
		isFiniteNumber(record.updatedAt) &&
		isNullableNumber(record.completedAt) &&
		isFiniteNumber(record.durationMs) &&
		isNullableNumber(record.ttftMs) &&
		isFiniteNumber(record.inputTokens) &&
		isFiniteNumber(record.outputTokens) &&
		isFiniteNumber(record.totalTokens) &&
		isFiniteNumber(record.cachedTokens) &&
		isNullableNumber(record.outputTps) &&
		(record.finishReason === null || typeof record.finishReason === 'string') &&
		(record.error === null || typeof record.error === 'string') &&
		isFiniteNumber(record.requestCount) &&
		isFiniteNumber(record.toolCalls) &&
		isFiniteNumber(record.llmDurationMs) &&
		isFiniteNumber(record.toolDurationMs) &&
		isFiniteNumber(record.chunks) &&
		typeof record.usageEstimated === 'boolean'
	);
}

function isPersistedGenerationMetrics(value: unknown): value is PersistedGenerationMetrics {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const record = value as Record<string, unknown>;
	return (
		(record.lastCompleted === null || isGenerationSnapshot(record.lastCompleted)) &&
		Array.isArray(record.history) &&
		record.history.every(isGenerationSnapshot) &&
		isFiniteNumber(record.savedAt)
	);
}

/**
 * 生成指标独立 store：
 * - active：当前正在进行的生成快照（流式逐块更新）；
 * - lastCompleted：最近一次终态（完成/失败/取消）快照，完成后保留供面板展示；
 * - history：最近若干条终态快照；
 * 终态数据持久化到 kv，应用重启后可恢复最近快照。
 */
export function createGenerationMetricsStore(kv: GenerationMetricsKv) {
	let active = $state<GenerationSnapshot | null>(null);
	let lastCompleted = $state<GenerationSnapshot | null>(null);
	let history = $state<GenerationSnapshot[]>([]);
	let loaded = $state(false);
	let error = $state<string | null>(null);
	let persistTimer: ReturnType<typeof setTimeout> | null = null;

	function persistedData(): PersistedGenerationMetrics {
		return {
			lastCompleted,
			history,
			savedAt: Date.now()
		};
	}

	async function flush(): Promise<void> {
		if (persistTimer !== null) {
			clearTimeout(persistTimer);
			persistTimer = null;
		}
		try {
			await kv.set(KEY, persistedData());
		} catch {
			// 持久化失败不阻断生成流程与内存态展示。
		}
	}

	function schedulePersist(): void {
		if (persistTimer !== null) {
			return;
		}
		persistTimer = setTimeout(() => {
			persistTimer = null;
			void flush();
		}, 250);
	}

	/** 记录一份快照（活跃中或终态）；终态时归档为最近一次完成快照。 */
	function record(snapshot: GenerationSnapshot): void {
		error = null;
		if (isTerminalPhase(snapshot.phase)) {
			if (active?.id === snapshot.id) {
				active = null;
			}
			lastCompleted = snapshot;
			history = [...history.slice(-(MAX_HISTORY - 1)), snapshot];
			void flush();
			return;
		}
		active = snapshot;
		schedulePersist();
	}

	/** 从本地库恢复最近一次完成快照与历史；缺失或损坏时保持空态。 */
	async function load(): Promise<void> {
		error = null;
		try {
			const saved = await kv.get<unknown>(KEY);
			if (isPersistedGenerationMetrics(saved)) {
				lastCompleted = saved.lastCompleted;
				history = saved.history.slice(-MAX_HISTORY);
			} else {
				lastCompleted = null;
				history = [];
			}
		} catch (err) {
			lastCompleted = null;
			history = [];
			error = err instanceof Error ? err.message : '读取生成指标失败';
		} finally {
			active = null;
			loaded = true;
		}
	}

	/** 清空活跃快照、最近完成快照、历史与持久化数据。 */
	async function reset(): Promise<void> {
		if (persistTimer !== null) {
			clearTimeout(persistTimer);
			persistTimer = null;
		}
		active = null;
		lastCompleted = null;
		history = [];
		error = null;
		try {
			await kv.remove(KEY);
		} catch {
			// 删除失败不影响内存态清空。
		}
	}

	return {
		get active() {
			return active;
		},
		get lastCompleted() {
			return lastCompleted;
		},
		get history() {
			return history;
		},
		get loaded() {
			return loaded;
		},
		get error() {
			return error;
		},
		load,
		record,
		flush,
		reset
	};
}
