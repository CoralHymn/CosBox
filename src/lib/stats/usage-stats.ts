import type { ToolSample, TurnSample } from '../stores/metrics.svelte';
import { estimateCost, findModelInfo } from '../llm/model-info';

export type StatsPresetRange = '1d' | '7d' | '30d' | '90d' | 'all';
export type StatsCustomRange = { start: string; end: string };
export type StatsRange = StatsPresetRange | StatsCustomRange;
export type StatsDimension = 'workspace' | 'provider' | 'model';
export type StatsMetric = 'turns' | 'tokens' | 'cost';

export const STATS_RANGES: readonly StatsPresetRange[] = ['1d', '7d', '30d', '90d', 'all'];

const RANGE_DAYS: Record<Exclude<StatsPresetRange, 'all'>, number> = {
	'1d': 1,
	'7d': 7,
	'30d': 30,
	'90d': 90
};

export function isPresetRange(range: StatsRange): range is StatsPresetRange {
	return typeof range === 'string';
}

export function localDateKey(value: number | Date): string {
	const date = value instanceof Date ? value : new Date(value);
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${date.getFullYear()}-${month}-${day}`;
}

export function parseLocalDate(value: string): Date {
	const [year = 0, month = 1, day = 1] = value.split('-').map(Number);
	return new Date(year, month - 1, day);
}

export function isValidCustomRange(range: StatsCustomRange): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(range.start) || !/^\d{4}-\d{2}-\d{2}$/.test(range.end)) {
		return false;
	}
	return range.start <= range.end;
}

export function statsRangeWindow(
	range: StatsRange,
	now: Date
): { from: number | undefined; to: number } {
	if (isPresetRange(range)) {
		if (range === 'all') return { from: undefined, to: now.getTime() };
		const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
		from.setDate(from.getDate() - (RANGE_DAYS[range] - 1));
		return { from: from.getTime(), to: now.getTime() };
	}
	return {
		from: parseLocalDate(range.start).getTime(),
		to: new Date(
			parseLocalDate(range.end).getFullYear(),
			parseLocalDate(range.end).getMonth(),
			parseLocalDate(range.end).getDate() + 1
		).getTime()
	};
}

export interface WorkspaceOption {
	id: string;
	name: string;
}

export interface UsageTotals {
	turns: number;
	requests: number;
	promptTokens: number;
	completionTokens: number;
	cachedTokens: number;
	totalTokens: number;
	cost: number;
	pricedTokens: number;
	toolCalls: number;
	retries: number;
	textFallbacks: number;
	latencyMs: number;
	activeDays: number;
	streak: number;
}

export interface ModelUsage {
	key: string;
	providerId: string;
	model: string;
	turns: number;
	requests: number;
	promptTokens: number;
	completionTokens: number;
	cachedTokens: number;
	totalTokens: number;
	cost: number;
	pricedTokens: number;
}

export interface UsageGroup {
	key: string;
	label: string;
	turns: number;
	tokens: number;
	cost: number;
}

export interface ActivityBar {
	start: string;
	end: string;
	value: number;
}

export interface HistoryBar {
	start: string;
	end: string;
	total: number;
	segments: { key: string; value: number }[];
}

export interface ToolUsage {
	name: string;
	calls: number;
	succeeded: number;
	failed: number;
	durationMs: number;
}

export interface UsageReport {
	turns: TurnSample[];
	totals: UsageTotals;
	models: ModelUsage[];
	groups: UsageGroup[];
	activity: { unit: 'day' | 'week'; bars: ActivityBar[]; max: number };
	tokenActivity: { unit: 'day' | 'week'; bars: ActivityBar[]; max: number };
	history: { unit: 'day' | 'week'; bars: HistoryBar[]; keys: string[]; max: number };
	tools: ToolUsage[];
	toolTotals: { calls: number; succeeded: number; failed: number; durationMs: number };
	unpricedTokens: number;
}

function nonNegative(value: number | undefined): number {
	return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function turnTokens(turn: TurnSample): number {
	return nonNegative(turn.promptTokens) + nonNegative(turn.completionTokens);
}

function turnCost(turn: TurnSample): number | null {
	if (typeof turn.cost === 'number' && Number.isFinite(turn.cost)) return Math.max(0, turn.cost);
	if (!turn.model) return null;
	return estimateCost(
		{
			promptTokens: nonNegative(turn.promptTokens),
			completionTokens: nonNegative(turn.completionTokens),
			cachedTokens: nonNegative(turn.cachedTokens)
		},
		findModelInfo(turn.model)
	);
}

function dayKeys(start: string, end: string): string[] {
	const startDate = parseLocalDate(start);
	const endDate = parseLocalDate(end);
	const keys: string[] = [];
	for (let date = startDate; date <= endDate; date.setDate(date.getDate() + 1)) {
		keys.push(localDateKey(date));
	}
	return keys;
}

function streakOf(days: readonly string[]): number {
	const active = new Set(days);
	let best = 0;
	for (const day of active) {
		const cursor = parseLocalDate(day);
		let length = 0;
		while (active.has(localDateKey(cursor))) {
			length += 1;
			cursor.setDate(cursor.getDate() + 1);
		}
		best = Math.max(best, length);
	}
	return best;
}

function scale(max: number, integer: boolean): { top: number; ticks: number[] } {
	if (!(max > 0)) return { top: 1, ticks: integer ? [1, 0] : [1, 0] };
	const rough = max / 5;
	const power = 10 ** Math.floor(Math.log10(rough));
	const norm = rough / power;
	const nice = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * power;
	const step = integer ? Math.max(1, Math.ceil(nice)) : nice;
	const top = Math.ceil(max / step) * step;
	const ticks: number[] = [];
	for (let value = top; value >= 0; value -= step) ticks.push(integer ? Math.round(value) : value);
	return { top, ticks };
}

export function activityAxisScale(max: number, integer = false) {
	return scale(max, integer);
}

function bucketDays(start: string, end: string): { start: string; end: string; days: string[] }[] {
	const keys = dayKeys(start, end);
	const weekly = keys.length > 92;
	const buckets: { start: string; end: string; days: string[] }[] = [];
	for (let index = 0; index < keys.length; index += weekly ? 7 : 1) {
		const chunk = keys.slice(index, index + (weekly ? 7 : 1));
		buckets.push({ start: chunk[0]!, end: chunk[chunk.length - 1]!, days: chunk });
	}
	return buckets;
}

function groupKey(turn: TurnSample, dimension: StatsDimension): string {
	if (dimension === 'workspace') return turn.workspaceId ?? '__unknown_workspace__';
	if (dimension === 'provider') return turn.providerId ?? '__unknown_provider__';
	return `${turn.providerId ?? '__unknown_provider__'}/${turn.model ?? '__unknown_model__'}`;
}

function groupLabel(
	turn: TurnSample,
	dimension: StatsDimension,
	workspaces: readonly WorkspaceOption[]
): string {
	const key = groupKey(turn, dimension);
	if (dimension === 'workspace') {
		if (key === '__unknown_workspace__') return '未归属工作区';
		return workspaces.find((workspace) => workspace.id === key)?.name ?? turn.workspaceName ?? key;
	}
	if (dimension === 'provider') return turn.providerId ?? '未知服务商';
	return turn.model ?? '未知模型';
}

export function buildUsageReport(
	allTurns: readonly TurnSample[],
	allTools: readonly ToolSample[],
	range: StatsRange,
	workspaceId: string | null,
	workspaces: readonly WorkspaceOption[],
	dimension: StatsDimension,
	now = new Date()
): UsageReport {
	const window = statsRangeWindow(range, now);
	const turns = allTurns
		.filter((turn) => {
			if (workspaceId !== null && (turn.workspaceId ?? '__unknown_workspace__') !== workspaceId)
				return false;
			return turn.t >= (window.from ?? Number.NEGATIVE_INFINITY) && turn.t < window.to;
		})
		.sort((a, b) => a.t - b.t);
	const tools = allTools.filter((tool) => {
		if (workspaceId !== null && (tool.workspaceId ?? '__unknown_workspace__') !== workspaceId)
			return false;
		return tool.t >= (window.from ?? Number.NEGATIVE_INFINITY) && tool.t < window.to;
	});
	const totals: UsageTotals = {
		turns: turns.length,
		requests: 0,
		promptTokens: 0,
		completionTokens: 0,
		cachedTokens: 0,
		totalTokens: 0,
		cost: 0,
		pricedTokens: 0,
		toolCalls: 0,
		retries: 0,
		textFallbacks: 0,
		latencyMs: 0,
		activeDays: 0,
		streak: 0
	};
	const models = new Map<string, ModelUsage>();
	const groups = new Map<string, UsageGroup>();
	const activeDays = new Set<string>();
	let unpricedTokens = 0;
	for (const turn of turns) {
		const tokens = turnTokens(turn);
		const cost = turnCost(turn);
		const requests = Math.max(1, Math.floor(nonNegative(turn.requestCount)));
		totals.requests += requests;
		totals.promptTokens += nonNegative(turn.promptTokens);
		totals.completionTokens += nonNegative(turn.completionTokens);
		totals.cachedTokens += Math.min(nonNegative(turn.cachedTokens), nonNegative(turn.promptTokens));
		totals.totalTokens += tokens;
		totals.toolCalls += nonNegative(turn.toolCalls);
		totals.retries += nonNegative(turn.retries);
		totals.textFallbacks += nonNegative(turn.textFallbacks);
		totals.latencyMs += nonNegative(turn.latencyMs);
		activeDays.add(localDateKey(turn.t));
		if (cost !== null) {
			totals.cost += cost;
			totals.pricedTokens += tokens;
		} else {
			unpricedTokens += tokens;
		}
		const modelKey = `${turn.providerId ?? '__unknown_provider__'}/${turn.model ?? '__unknown_model__'}`;
		const model = models.get(modelKey) ?? {
			key: modelKey,
			providerId: turn.providerId ?? '未知服务商',
			model: turn.model ?? '未知模型',
			turns: 0,
			requests: 0,
			promptTokens: 0,
			completionTokens: 0,
			cachedTokens: 0,
			totalTokens: 0,
			cost: 0,
			pricedTokens: 0
		};
		model.turns += 1;
		model.requests += requests;
		model.promptTokens += nonNegative(turn.promptTokens);
		model.completionTokens += nonNegative(turn.completionTokens);
		model.cachedTokens += Math.min(nonNegative(turn.cachedTokens), nonNegative(turn.promptTokens));
		model.totalTokens += tokens;
		if (cost !== null) {
			model.cost += cost;
			model.pricedTokens += tokens;
		}
		models.set(modelKey, model);
		const key = groupKey(turn, dimension);
		const group = groups.get(key) ?? {
			key,
			label: groupLabel(turn, dimension, workspaces),
			turns: 0,
			tokens: 0,
			cost: 0
		};
		group.turns += 1;
		group.tokens += tokens;
		group.cost += cost ?? 0;
		groups.set(key, group);
	}
	totals.activeDays = activeDays.size;
	totals.streak = streakOf([...activeDays]);

	const firstDay = turns.length > 0 ? localDateKey(turns[0]!.t) : localDateKey(now);
	const rangeStart = window.from === undefined ? firstDay : localDateKey(window.from);
	const rangeEnd = localDateKey(window.to - 1);
	const buckets = bucketDays(rangeStart <= rangeEnd ? rangeStart : rangeEnd, rangeEnd);
	const turnsByDay = new Map<string, number>();
	const tokensByDay = new Map<string, number>();
	for (const turn of turns) {
		const day = localDateKey(turn.t);
		turnsByDay.set(day, (turnsByDay.get(day) ?? 0) + 1);
		tokensByDay.set(day, (tokensByDay.get(day) ?? 0) + turnTokens(turn));
	}
	const activityBars = buckets.map((bucket) => ({
		start: bucket.start,
		end: bucket.end,
		value: bucket.days.reduce((sum, day) => sum + (turnsByDay.get(day) ?? 0), 0)
	}));
	const tokenActivityBars = buckets.map((bucket) => ({
		start: bucket.start,
		end: bucket.end,
		value: bucket.days.reduce((sum, day) => sum + (tokensByDay.get(day) ?? 0), 0)
	}));

	const rankedGroups = [...groups.values()].sort((a, b) => b.tokens - a.tokens || b.cost - a.cost);
	const historyKeys = rankedGroups.slice(0, 5).map((group) => group.key);
	const historyBars: HistoryBar[] = buckets.map((bucket) => {
		const segments = historyKeys.map((key) => ({ key, value: 0 }));
		const other = { key: '__other__', value: 0 };
		const bucketDays = new Set(bucket.days);
		for (const turn of turns) {
			const day = localDateKey(turn.t);
			if (!bucketDays.has(day)) continue;
			const key = groupKey(turn, dimension);
			const segment = segments.find((entry) => entry.key === key);
			const value = turnTokens(turn);
			if (segment) segment.value += value;
			else other.value += value;
		}
		segments.push(other);
		return {
			start: bucket.start,
			end: bucket.end,
			total: segments.reduce((sum, segment) => sum + segment.value, 0),
			segments
		};
	});

	const toolMap = new Map<string, ToolUsage>();
	for (const tool of tools) {
		const entry = toolMap.get(tool.name) ?? {
			name: tool.name,
			calls: 0,
			succeeded: 0,
			failed: 0,
			durationMs: 0
		};
		entry.calls += 1;
		if (tool.success) entry.succeeded += 1;
		else entry.failed += 1;
		entry.durationMs += nonNegative(tool.durationMs);
		toolMap.set(tool.name, entry);
	}
	const toolList = [...toolMap.values()].sort(
		(a, b) => b.calls - a.calls || a.name.localeCompare(b.name)
	);
	const toolTotals = toolList.reduce(
		(sum, tool) => ({
			calls: sum.calls + tool.calls,
			succeeded: sum.succeeded + tool.succeeded,
			failed: sum.failed + tool.failed,
			durationMs: sum.durationMs + tool.durationMs
		}),
		{ calls: 0, succeeded: 0, failed: 0, durationMs: 0 }
	);
	const unit = buckets.length > 0 && buckets[0]!.days.length > 1 ? 'week' : 'day';

	return {
		turns,
		totals,
		models: [...models.values()].sort((a, b) => b.totalTokens - a.totalTokens || b.cost - a.cost),
		groups: rankedGroups,
		activity: {
			unit,
			bars: activityBars,
			max: Math.max(0, ...activityBars.map((bar) => bar.value))
		},
		tokenActivity: {
			unit,
			bars: tokenActivityBars,
			max: Math.max(0, ...tokenActivityBars.map((bar) => bar.value))
		},
		history: {
			unit,
			bars: historyBars,
			keys: historyKeys,
			max: Math.max(0, ...historyBars.map((bar) => bar.total))
		},
		tools: toolList.slice(0, 8),
		toolTotals,
		unpricedTokens
	};
}
