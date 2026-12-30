import { describe, expect, it } from 'vitest';
import type { ToolSample, TurnSample } from '../stores/metrics.svelte';
import {
	buildUsageReport,
	isValidCustomRange,
	localDateKey,
	statsRangeWindow,
	type WorkspaceOption
} from './usage-stats';

const workspaces: WorkspaceOption[] = [
	{ id: 'ws-a', name: '工作区 A' },
	{ id: 'ws-b', name: '工作区 B' }
];

function turn(overrides: Partial<TurnSample> = {}): TurnSample {
	return {
		t: new Date(2026, 11, 31, 10).getTime(),
		latencyMs: 1_000,
		promptTokens: 1_000,
		completionTokens: 200,
		cachedTokens: 200,
		toolCalls: 1,
		retries: 0,
		textFallbacks: 0,
		requestCount: 2,
		workspaceId: 'ws-a',
		workspaceName: '工作区 A',
		providerId: 'openai',
		model: 'gpt-test',
		cost: 0.1,
		status: 'completed',
		...overrides
	};
}

function tool(overrides: Partial<ToolSample> = {}): ToolSample {
	return {
		t: new Date(2026, 11, 31, 10).getTime(),
		name: 'advance_time',
		success: true,
		durationMs: 20,
		workspaceId: 'ws-a',
		workspaceName: '工作区 A',
		...overrides
	};
}

describe('usage statistics', () => {
	it('uses local calendar boundaries and includes the whole custom end day', () => {
		const now = new Date(2026, 11, 31, 12);
		expect(statsRangeWindow('7d', now)).toEqual({
			from: new Date(2026, 11, 25).getTime(),
			to: now.getTime()
		});
		expect(statsRangeWindow({ start: '2026-12-30', end: '2026-12-31' }, now)).toEqual({
			from: new Date(2026, 11, 30).getTime(),
			to: new Date(2027, 0, 1).getTime()
		});
		expect(isValidCustomRange({ start: '2026-12-31', end: '2026-12-30' })).toBe(false);
		expect(localDateKey(now)).toBe('2026-12-31');
	});

	it('aggregates all workspaces into one report and filters by workspace', () => {
		const turns = [
			turn(),
			turn({
				t: new Date(2026, 11, 30, 10).getTime(),
				workspaceId: 'ws-b',
				workspaceName: '工作区 B',
				providerId: 'deepseek',
				model: 'deepseek-test',
				promptTokens: 500,
				completionTokens: 100,
				cachedTokens: 0,
				cost: 0.01
			}),
			turn({
				t: new Date(2026, 11, 24, 10).getTime(),
				promptTokens: 300,
				completionTokens: 50,
				cachedTokens: 0,
				cost: 0.02
			})
		];
		const tools = [tool(), tool({ workspaceId: 'ws-b', success: false, durationMs: 40 })];
		const now = new Date(2026, 11, 31, 12);

		const all = buildUsageReport(turns, tools, 'all', null, workspaces, 'workspace', now);
		expect(all.totals.turns).toBe(3);
		expect(all.totals.requests).toBe(6);
		expect(all.totals.totalTokens).toBe(2_150);
		expect(all.totals.cachedTokens).toBe(200);
		expect(all.totals.activeDays).toBe(3);
		expect(all.groups.map((group) => group.label)).toEqual(['工作区 A', '工作区 B']);
		expect(all.models).toHaveLength(2);
		expect(all.toolTotals).toMatchObject({ calls: 2, succeeded: 1, failed: 1, durationMs: 60 });
		expect(all.activity.bars).toHaveLength(8);
		expect(all.activity.bars[0]?.value).toBe(1);

		const workspaceA = buildUsageReport(turns, tools, 'all', 'ws-a', workspaces, 'workspace', now);
		expect(workspaceA.totals.turns).toBe(2);
		expect(workspaceA.totals.totalTokens).toBe(1_550);
		expect(workspaceA.toolTotals.calls).toBe(1);

		const lastSevenDays = buildUsageReport(turns, tools, '7d', null, workspaces, 'workspace', now);
		expect(lastSevenDays.totals.turns).toBe(2);
		expect(lastSevenDays.totals.totalTokens).toBe(1_800);

		const custom = buildUsageReport(
			turns,
			tools,
			{ start: '2026-12-30', end: '2026-12-31' },
			null,
			workspaces,
			'model',
			now
		);
		expect(custom.totals.turns).toBe(2);
		expect(custom.groups.every((group) => group.label.includes('test'))).toBe(true);
	});

	it('fills inactive days with zero and groups ranges over 92 days into weeks', () => {
		const now = new Date(2026, 11, 31, 12);
		const sparse = buildUsageReport([turn()], [], '7d', null, workspaces, 'workspace', now);
		expect(sparse.activity.bars).toHaveLength(7);
		expect(sparse.activity.bars.filter((bar) => bar.value === 0)).toHaveLength(6);

		const turns = Array.from({ length: 100 }, (_, index) =>
			turn({ t: new Date(2026, 8, 23 + index, 10).getTime() })
		);
		const weekly = buildUsageReport(turns, [], 'all', null, workspaces, 'workspace', now);
		expect(weekly.activity.unit).toBe('week');
		expect(weekly.activity.bars).toHaveLength(15);
		expect(weekly.activity.bars.reduce((sum, bar) => sum + bar.value, 0)).toBe(100);
	});

	it('keeps unpriced tokens distinct from zero-cost usage', () => {
		const report = buildUsageReport(
			[turn({ model: 'unknown-model', cost: null })],
			[],
			'all',
			null,
			workspaces,
			'model',
			new Date(2026, 11, 31, 12)
		);
		expect(report.totals.cost).toBe(0);
		expect(report.unpricedTokens).toBe(1_200);
		expect(report.totals.pricedTokens).toBe(0);
	});
});
