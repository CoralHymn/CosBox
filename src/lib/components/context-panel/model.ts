import type {
	ContextInputBreakdown,
	ContextInputKind,
	ContextPanelView,
	MonitorPanelView,
	WorkStatusPhase,
	WorkStatusPhaseKey
} from './types';

export type UsageTone = 'safe' | 'warn' | 'critical' | 'neutral';
export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'error' | 'info';

export interface ContextInputMeta {
	label: string;
	kind: ContextInputKind;
}

export const CONTEXT_INPUT_ORDER: readonly ContextInputKind[] = [
	'user',
	'assistant',
	'tool',
	'other'
];

export const CONTEXT_INPUT_META: Record<ContextInputKind, ContextInputMeta> = {
	user: { kind: 'user', label: '用户' },
	assistant: { kind: 'assistant', label: '助手' },
	tool: { kind: 'tool', label: '工具调用' },
	other: { kind: 'other', label: '系统与工具' }
};

export interface ContextBreakdownSegment {
	kind: ContextInputKind;
	label: string;
	value: number;
	percent: number;
}

export interface NormalizedContextBreakdown {
	user: number;
	assistant: number;
	tool: number;
	other: number;
	total: number;
	segments: ContextBreakdownSegment[];
}

function nonNegative(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

/** Compact token labels: 999 -> 999, 64_000 -> 64.0K, 1_000_000 -> 1.0M. */
export function formatCompactTokens(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
		return '0';
	}
	if (value >= 999_500) {
		return `${(value / 1_000_000).toFixed(1)}M`;
	}
	if (value >= 1_000) {
		return `${(value / 1_000).toFixed(1)}K`;
	}
	return Math.round(value).toLocaleString('en-US');
}

/** Exact token count with locale grouping. */
export function formatExactCount(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value)) {
		return '—';
	}
	return Math.round(value).toLocaleString('en-US');
}

/** Percentage capped at 999.0% for display, like OpenChamber. */
export function formatPercent(percent: number | null | undefined): string {
	if (percent === null || percent === undefined || !Number.isFinite(percent)) {
		return '—';
	}
	return `${clamp(percent, 0, 999).toFixed(1)}%`;
}

/** Segment share rounded half-up so exact quarters like 28.75% read as 28.8%. */
export function formatSharePercent(percent: number): string {
	if (!Number.isFinite(percent)) {
		return '—';
	}
	const clamped = clamp(percent, 0, 100);
	return `${(Math.round(clamped * 10 + 1e-8) / 10).toFixed(1)}%`;
}

export function computePercent(
	usedTokens: number | null | undefined,
	windowTokens: number | null | undefined
): number | null {
	if (
		usedTokens === null ||
		usedTokens === undefined ||
		windowTokens === null ||
		windowTokens === undefined ||
		!Number.isFinite(usedTokens) ||
		!Number.isFinite(windowTokens) ||
		windowTokens <= 0
	) {
		return null;
	}
	return Math.max(0, usedTokens / windowTokens) * 100;
}

export function getUsageTone(percent: number | null | undefined): UsageTone {
	if (percent === null || percent === undefined || !Number.isFinite(percent)) {
		return 'neutral';
	}
	if (percent >= 90) {
		return 'critical';
	}
	if (percent >= 70) {
		return 'warn';
	}
	return 'safe';
}

/**
 * Turns raw input buckets into four segments that add up to the measured fill.
 * Any unaccounted tokens (system prompt, tool schemas, estimation drift) are
 * reported as `other`; the denominator grows when estimates exceed the fill.
 */
export function normalizeContextBreakdown(
	breakdown: ContextInputBreakdown | null | undefined,
	fillTokens?: number | null
): NormalizedContextBreakdown | null {
	if (breakdown === null || breakdown === undefined) {
		return null;
	}
	const user = nonNegative(breakdown.user);
	const assistant = nonNegative(breakdown.assistant);
	const tool = nonNegative(breakdown.tool);
	const otherBase = nonNegative(breakdown.other);
	const estimated = user + assistant + tool + otherBase;
	const explicitTotal = nonNegative(breakdown.total);
	const fill = nonNegative(fillTokens);
	const target = Math.max(estimated, explicitTotal, fill);
	const other = otherBase + (target - estimated);
	const total = user + assistant + tool + other;
	const valueOf: Record<ContextInputKind, number> = { user, assistant, tool, other };
	const segments = CONTEXT_INPUT_ORDER.map((kind) => ({
		kind,
		label: CONTEXT_INPUT_META[kind].label,
		value: valueOf[kind],
		percent: total > 0 ? (valueOf[kind] / total) * 100 : 0
	}));
	return { user, assistant, tool, other, total, segments };
}

export interface PhaseMeta {
	key: string;
	label: string;
	tone: BadgeTone;
	active: boolean;
}

const PHASE_META: Record<WorkStatusPhaseKey, Omit<PhaseMeta, 'key'>> = {
	idle: { label: '空闲', tone: 'neutral', active: false },
	waiting: { label: '等待中', tone: 'info', active: true },
	thinking: { label: '思考中', tone: 'info', active: true },
	streaming: { label: '生成中', tone: 'accent', active: true },
	tool: { label: '工具调用', tone: 'warning', active: true },
	done: { label: '已完成', tone: 'success', active: false },
	stopped: { label: '已停止', tone: 'warning', active: false },
	error: { label: '失败', tone: 'error', active: false }
};

export function resolvePhase(phase: WorkStatusPhase | null | undefined): PhaseMeta {
	if (phase === null || phase === undefined || phase.trim() === '') {
		return { key: 'idle', ...PHASE_META.idle, label: '未开始' };
	}
	const key = phase.trim();
	if (key in PHASE_META) {
		return { key, ...PHASE_META[key as WorkStatusPhaseKey] };
	}
	return { key, label: key, tone: 'neutral', active: false };
}

const STOP_REASON_LABELS: Record<string, string> = {
	stop: '正常结束',
	end_turn: '正常结束',
	length: '达到输出上限',
	max_tokens: '达到输出上限',
	tool_calls: '调用工具',
	tool_use: '调用工具',
	aborted: '已中止',
	cancelled: '已中止',
	canceled: '已中止',
	error: '生成出错',
	content_filter: '内容被过滤',
	pause_turn: '已暂停'
};

/** Human-readable stop reason; unknown reasons stay verbatim. */
export function formatStopReason(reason: string | null | undefined): string {
	if (reason === null || reason === undefined) {
		return '—';
	}
	const key = reason.trim();
	if (key === '') {
		return '—';
	}
	const label = STOP_REASON_LABELS[key.toLowerCase()];
	return label ? `${label}（${key}）` : key;
}

/** Duration labels: 842 ms, 4.38 s, 32.4 s, 1m 05s. */
export function formatDuration(ms: number | null | undefined): string {
	if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
		return '—';
	}
	if (ms < 1_000) {
		return `${Math.round(ms)} ms`;
	}
	if (ms < 60_000) {
		const seconds = ms / 1_000;
		return `${seconds < 10 ? seconds.toFixed(2) : seconds.toFixed(1)} s`;
	}
	const minutes = Math.floor(ms / 60_000);
	const seconds = Math.floor((ms % 60_000) / 1_000);
	return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export function formatTps(tps: number | null | undefined): string {
	if (tps === null || tps === undefined || !Number.isFinite(tps) || tps <= 0) {
		return '—';
	}
	return `${tps >= 100 ? Math.round(tps) : tps.toFixed(1)} tok/s`;
}

export function formatCostUsd(cost: number | null | undefined): string | null {
	if (cost === null || cost === undefined || !Number.isFinite(cost) || cost < 0) {
		return null;
	}
	return `$${cost.toFixed(4)}`;
}

/** Display helpers shared by the two cards and their tests. */
export interface ContextDisplay {
	compacted: boolean;
	usedTokens: number | null;
	windowTokens: number | null;
	percent: number | null;
	percentText: string;
	usedText: string;
	windowText: string;
	tone: UsageTone;
	barWidth: number;
	remainingTokens: number | null;
	thresholdPercent: number | null;
	breakdown: NormalizedContextBreakdown | null;
	cacheHitPercent: number | null;
	costText: string | null;
	compacting: boolean;
	badgeLabel: string;
	badgeTone: BadgeTone;
}

export function resolveContextDisplay(view: ContextPanelView): ContextDisplay {
	const compacted = view.compaction?.compacted === true;
	const validUsed =
		view.usedTokens !== null &&
		view.usedTokens !== undefined &&
		Number.isFinite(view.usedTokens) &&
		view.usedTokens >= 0
			? view.usedTokens
			: null;
	const validWindow =
		view.windowTokens !== null &&
		view.windowTokens !== undefined &&
		Number.isFinite(view.windowTokens) &&
		view.windowTokens > 0
			? view.windowTokens
			: null;
	const rawPercent = compacted
		? null
		: view.percent !== undefined && view.percent !== null && Number.isFinite(view.percent)
			? Math.max(0, view.percent)
			: computePercent(validUsed, validWindow);
	const tone = getUsageTone(rawPercent);
	const fillTokens = compacted
		? (view.breakdown?.total ?? null)
		: (validUsed ?? view.breakdown?.total ?? null);
	const threshold = view.compaction?.thresholdPercent;
	const thresholdPercent =
		threshold !== undefined && Number.isFinite(threshold) && threshold > 0
			? clamp(threshold, 1, 100)
			: null;
	const cacheHit = view.cacheHitPercent;
	const cacheHitPercent =
		cacheHit !== undefined && cacheHit !== null && Number.isFinite(cacheHit)
			? clamp(cacheHit, 0, 100)
			: null;
	const badgeLabel =
		view.status === 'loading'
			? '读取中'
			: view.status === 'error'
				? '读取失败'
				: view.status === 'empty'
					? '暂无数据'
					: compacted
						? '已压缩'
						: tone === 'critical'
							? '接近上限'
							: tone === 'warn'
								? '占用偏高'
								: '已测量';
	const badgeTone: BadgeTone =
		view.status === 'loading'
			? 'info'
			: view.status === 'error'
				? 'error'
				: view.status === 'empty'
					? 'neutral'
					: compacted
						? 'info'
						: tone === 'critical'
							? 'error'
							: tone === 'warn'
								? 'warning'
								: 'success';
	return {
		compacted,
		usedTokens: validUsed,
		windowTokens: validWindow,
		percent: rawPercent,
		percentText: rawPercent === null ? '—' : formatPercent(rawPercent),
		usedText: validUsed === null ? '—' : formatCompactTokens(validUsed),
		windowText: validWindow === null ? '未知' : formatCompactTokens(validWindow),
		tone,
		barWidth: rawPercent === null ? 0 : clamp(rawPercent, 0, 100),
		remainingTokens:
			validUsed !== null && validWindow !== null ? Math.max(0, validWindow - validUsed) : null,
		thresholdPercent,
		breakdown: normalizeContextBreakdown(view.breakdown, fillTokens),
		cacheHitPercent,
		costText: formatCostUsd(view.costUsd),
		compacting: view.compaction?.compacting === true,
		badgeLabel,
		badgeTone
	};
}

export interface WorkStatusDisplay {
	phase: PhaseMeta;
	modelText: string;
	inputText: string;
	outputText: string;
	ttftText: string;
	tpsText: string;
	elapsedText: string;
	stopReasonText: string;
	active: boolean;
	badgeLabel: string;
	badgeTone: BadgeTone;
}

export function resolveWorkStatusDisplay(view: MonitorPanelView): WorkStatusDisplay {
	const fallbackPhase: WorkStatusPhase | null =
		view.status === 'error' ? 'error' : view.status === 'loading' ? 'waiting' : null;
	const phase = resolvePhase(view.phase ?? fallbackPhase);
	const active = view.status === 'ready' && phase.active;
	const badgeLabel =
		view.status === 'loading' ? '读取中' : view.status === 'empty' ? '暂无记录' : phase.label;
	const badgeTone: BadgeTone =
		view.status === 'loading'
			? 'info'
			: view.status === 'error'
				? 'error'
				: view.status === 'empty'
					? 'neutral'
					: phase.tone;
	const stopReasonText =
		view.stopReason !== null && view.stopReason !== undefined && view.stopReason.trim() !== ''
			? formatStopReason(view.stopReason)
			: active
				? '进行中'
				: view.status === 'error'
					? '生成出错'
					: '—';
	return {
		phase,
		modelText: view.model?.trim() || '未记录模型',
		inputText: formatExactCount(view.inputTokens),
		outputText: formatExactCount(view.outputTokens),
		ttftText: formatDuration(view.ttftMs),
		tpsText: formatTps(view.tps),
		elapsedText: formatDuration(view.elapsedMs),
		stopReasonText,
		active,
		badgeLabel,
		badgeTone
	};
}
