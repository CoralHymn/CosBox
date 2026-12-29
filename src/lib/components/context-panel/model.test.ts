import { describe, expect, test } from 'vitest';
import {
	computePercent,
	formatCompactTokens,
	formatCostUsd,
	formatDuration,
	formatExactCount,
	formatPercent,
	formatSharePercent,
	formatStopReason,
	formatTps,
	getUsageTone,
	normalizeContextBreakdown,
	resolveContextDisplay,
	resolvePhase,
	resolveWorkStatusDisplay
} from './model';
import {
	PREVIEW_SCENARIOS,
	contextPanelFixtures,
	monitorPanelFixtures,
	previewScenarioViews
} from './fixtures';

describe('token, percent and duration formatting', () => {
	test('compact tokens keep one decimal for K and M', () => {
		expect(formatCompactTokens(0)).toBe('0');
		expect(formatCompactTokens(null)).toBe('0');
		expect(formatCompactTokens(999)).toBe('999');
		expect(formatCompactTokens(1_000)).toBe('1.0K');
		expect(formatCompactTokens(64_000)).toBe('64.0K');
		expect(formatCompactTokens(999_499)).toBe('999.5K');
		expect(formatCompactTokens(999_500)).toBe('1.0M');
		expect(formatCompactTokens(1_000_000)).toBe('1.0M');
		expect(formatCompactTokens(1_250_000)).toBe('1.3M');
	});

	test('exact counts and percentages handle missing values', () => {
		expect(formatExactCount(18_420)).toBe('18,420');
		expect(formatExactCount(null)).toBe('—');
		expect(formatPercent(6.4)).toBe('6.4%');
		expect(formatPercent(null)).toBe('—');
		expect(formatPercent(-5)).toBe('0.0%');
		expect(formatPercent(1_200)).toBe('999.0%');
	});

	test('segment shares round half-up instead of dropping exact quarters', () => {
		expect(formatSharePercent(28.75)).toBe('28.8%');
		expect(formatSharePercent(38.75)).toBe('38.8%');
		expect(formatSharePercent(17.5)).toBe('17.5%');
		expect(formatSharePercent(0)).toBe('0.0%');
		expect(formatSharePercent(120)).toBe('100.0%');
		expect(formatSharePercent(Number.NaN)).toBe('—');
	});

	test('percent is derived only from a positive window', () => {
		expect(computePercent(64_000, 1_000_000)).toBeCloseTo(6.4);
		expect(computePercent(0, 1_000_000)).toBe(0);
		expect(computePercent(10, 0)).toBeNull();
		expect(computePercent(null, 1_000)).toBeNull();
		expect(computePercent(Number.NaN, 1_000)).toBeNull();
	});

	test('usage tone follows the 70% and 90% thresholds', () => {
		expect(getUsageTone(6.4)).toBe('safe');
		expect(getUsageTone(69.9)).toBe('safe');
		expect(getUsageTone(70)).toBe('warn');
		expect(getUsageTone(89.9)).toBe('warn');
		expect(getUsageTone(90)).toBe('critical');
		expect(getUsageTone(null)).toBe('neutral');
	});

	test('durations and throughput carry readable units', () => {
		expect(formatDuration(0)).toBe('0 ms');
		expect(formatDuration(842)).toBe('842 ms');
		expect(formatDuration(1_000)).toBe('1.00 s');
		expect(formatDuration(4_380)).toBe('4.38 s');
		expect(formatDuration(32_400)).toBe('32.4 s');
		expect(formatDuration(65_000)).toBe('1m 05s');
		expect(formatDuration(-1)).toBe('—');
		expect(formatDuration(null)).toBe('—');
		expect(formatTps(46.8)).toBe('46.8 tok/s');
		expect(formatTps(123.6)).toBe('124 tok/s');
		expect(formatTps(0)).toBe('—');
		expect(formatTps(null)).toBe('—');
	});

	test('cost and stop reasons keep their raw meaning', () => {
		expect(formatCostUsd(0.0123)).toBe('$0.0123');
		expect(formatCostUsd(null)).toBeNull();
		expect(formatStopReason('stop')).toBe('正常结束（stop）');
		expect(formatStopReason('length')).toBe('达到输出上限（length）');
		expect(formatStopReason('aborted')).toBe('已中止（aborted）');
		expect(formatStopReason('vendor_reason')).toBe('vendor_reason');
		expect(formatStopReason(null)).toBe('—');
	});
});

describe('input breakdown normalization', () => {
	test('returns null without buckets', () => {
		expect(normalizeContextBreakdown(null, 100)).toBeNull();
		expect(normalizeContextBreakdown(undefined, 100)).toBeNull();
	});

	test('keeps exact buckets and computes segment shares', () => {
		const result = normalizeContextBreakdown(
			{ user: 11_200, assistant: 9_600, tool: 18_400, other: 24_800 },
			64_000
		);
		expect(result?.total).toBe(64_000);
		expect(result?.segments.map((segment) => segment.kind)).toEqual([
			'user',
			'assistant',
			'tool',
			'other'
		]);
		expect(result?.segments.map((segment) => segment.value)).toEqual([
			11_200, 9_600, 18_400, 24_800
		]);
		expect(result?.segments[0]?.percent).toBeCloseTo(17.5);
		expect(result?.segments[1]?.percent).toBeCloseTo(15);
		expect(result?.segments[2]?.percent).toBeCloseTo(28.75);
		expect(result?.segments[3]?.percent).toBeCloseTo(38.75);
	});

	test('attributes unaccounted fill tokens to other', () => {
		const result = normalizeContextBreakdown(
			{ user: 100, assistant: 200, tool: 300, other: 0 },
			1_000
		);
		expect(result?.total).toBe(1_000);
		expect(result?.other).toBe(400);
		expect(result?.segments[3]?.percent).toBeCloseTo(40);
	});

	test('grows the denominator when estimates exceed the measured fill', () => {
		const result = normalizeContextBreakdown(
			{ user: 400, assistant: 400, tool: 400, other: 0 },
			500
		);
		expect(result?.total).toBe(1_200);
		expect(result?.other).toBe(0);
	});

	test('uses an explicit total when no fill is known, and sanitizes negatives', () => {
		const withTotal = normalizeContextBreakdown(
			{ user: 10, assistant: 20, tool: 30, other: 0, total: 200 },
			null
		);
		expect(withTotal?.total).toBe(200);
		expect(withTotal?.other).toBe(140);

		const zero = normalizeContextBreakdown(
			{ user: -5, assistant: 0, tool: Number.NaN, other: 0 },
			0
		);
		expect(zero?.total).toBe(0);
		expect(zero?.segments.every((segment) => segment.percent === 0)).toBe(true);
	});

	test('fill tokens become other when every bucket is empty', () => {
		const result = normalizeContextBreakdown({ user: 0, assistant: 0, tool: 0, other: 0 }, 4_096);
		expect(result?.other).toBe(4_096);
		expect(result?.segments[3]?.percent).toBe(100);
	});
});

describe('context display resolution', () => {
	test('loaded fixture renders used tokens, window, percent and breakdown', () => {
		const display = resolveContextDisplay(contextPanelFixtures.loaded);
		expect(display.usedText).toBe('64.0K');
		expect(display.windowText).toBe('1.0M');
		expect(display.percent).toBeCloseTo(6.4);
		expect(display.percentText).toBe('6.4%');
		expect(display.tone).toBe('safe');
		expect(display.barWidth).toBeCloseTo(6.4);
		expect(display.remainingTokens).toBe(936_000);
		expect(display.thresholdPercent).toBe(80);
		expect(display.breakdown?.total).toBe(64_000);
		expect(display.cacheHitPercent).toBe(42.5);
		expect(display.costText).toBe('$0.0123');
		expect(display.badgeLabel).toBe('已测量');
		expect(display.badgeTone).toBe('success');
	});

	test('high usage crosses into critical tone and label', () => {
		const display = resolveContextDisplay(contextPanelFixtures.highUsage);
		expect(display.percentText).toBe('93.2%');
		expect(display.tone).toBe('critical');
		expect(display.badgeLabel).toBe('接近上限');
		expect(display.badgeTone).toBe('error');
	});

	test('compacted fixture hides the percentage while keeping composition', () => {
		const display = resolveContextDisplay(contextPanelFixtures.compacted);
		expect(display.compacted).toBe(true);
		expect(display.percent).toBeNull();
		expect(display.percentText).toBe('—');
		expect(display.barWidth).toBe(0);
		expect(display.usedText).toBe('48.0K');
		expect(display.breakdown?.total).toBe(48_000);
		expect(display.badgeLabel).toBe('已压缩');
		expect(display.badgeTone).toBe('info');
	});

	test('a precomputed percent overrides used/window derivation', () => {
		const display = resolveContextDisplay({
			status: 'ready',
			usedTokens: 10,
			windowTokens: 100,
			percent: 42.25
		});
		expect(display.percentText).toBe('42.3%');
		expect(display.barWidth).toBeCloseTo(42.25);
	});

	test('window edge cases stay unknown instead of showing NaN', () => {
		const display = resolveContextDisplay({
			status: 'ready',
			usedTokens: 1_000,
			windowTokens: 0
		});
		expect(display.percent).toBeNull();
		expect(display.percentText).toBe('—');
		expect(display.windowText).toBe('未知');
		expect(display.remainingTokens).toBeNull();
	});

	test('state badges cover loading, empty and error', () => {
		expect(resolveContextDisplay(contextPanelFixtures.loading).badgeLabel).toBe('读取中');
		expect(resolveContextDisplay(contextPanelFixtures.loading).badgeTone).toBe('info');
		expect(resolveContextDisplay(contextPanelFixtures.empty).badgeLabel).toBe('暂无数据');
		expect(resolveContextDisplay(contextPanelFixtures.empty).badgeTone).toBe('neutral');
		expect(resolveContextDisplay(contextPanelFixtures.error).badgeLabel).toBe('读取失败');
		expect(resolveContextDisplay(contextPanelFixtures.error).badgeTone).toBe('error');
	});
});

describe('work status display resolution', () => {
	test('done fixture exposes model, token, latency, speed, duration and stop reason', () => {
		const display = resolveWorkStatusDisplay(monitorPanelFixtures.done);
		expect(display.modelText).toBe('deepseek-v4.1-flash');
		expect(display.inputText).toBe('18,420');
		expect(display.outputText).toBe('2,368');
		expect(display.ttftText).toBe('842 ms');
		expect(display.tpsText).toBe('46.8 tok/s');
		expect(display.elapsedText).toBe('4.38 s');
		expect(display.stopReasonText).toBe('正常结束（stop）');
		expect(display.phase.label).toBe('已完成');
		expect(display.active).toBe(false);
		expect(display.badgeLabel).toBe('已完成');
		expect(display.badgeTone).toBe('success');
	});

	test('streaming fixture is active and has no stop reason yet', () => {
		const display = resolveWorkStatusDisplay(monitorPanelFixtures.streaming);
		expect(display.phase.label).toBe('生成中');
		expect(display.active).toBe(true);
		expect(display.stopReasonText).toBe('进行中');
		expect(display.badgeTone).toBe('accent');
	});

	test('missing telemetry renders dashes and keeps the stop reason', () => {
		const display = resolveWorkStatusDisplay(monitorPanelFixtures.partial);
		expect(display.ttftText).toBe('—');
		expect(display.tpsText).toBe('—');
		expect(display.stopReasonText).toBe('达到输出上限（length）');
	});

	test('error, empty and loading fixtures resolve their own badges', () => {
		const error = resolveWorkStatusDisplay(monitorPanelFixtures.error);
		expect(error.phase.label).toBe('失败');
		expect(error.badgeLabel).toBe('失败');
		expect(error.badgeTone).toBe('error');
		expect(error.stopReasonText).toBe('生成出错（error）');

		const empty = resolveWorkStatusDisplay(monitorPanelFixtures.empty);
		expect(empty.badgeLabel).toBe('暂无记录');
		expect(empty.badgeTone).toBe('neutral');
		expect(empty.phase.label).toBe('未开始');
		expect(empty.stopReasonText).toBe('—');

		const loading = resolveWorkStatusDisplay(monitorPanelFixtures.loading);
		expect(loading.badgeLabel).toBe('读取中');
		expect(loading.badgeTone).toBe('info');
		expect(loading.phase.label).toBe('等待中');
	});

	test('unknown phase labels pass through and missing model gets a fallback', () => {
		const phase = resolvePhase('排队中');
		expect(phase).toEqual({ key: '排队中', label: '排队中', tone: 'neutral', active: false });
		expect(resolvePhase('  ').label).toBe('未开始');
		expect(resolvePhase('tool').label).toBe('工具调用');
		const display = resolveWorkStatusDisplay({ status: 'ready', model: '   ' });
		expect(display.modelText).toBe('未记录模型');
	});
});

describe('preview fixtures', () => {
	test('every preview scenario resolves both views', () => {
		expect(PREVIEW_SCENARIOS).toHaveLength(8);
		for (const scenario of PREVIEW_SCENARIOS) {
			const views = previewScenarioViews(scenario.id);
			expect(views.context.status).toBeTruthy();
			expect(views.monitor.status).toBeTruthy();
		}
		expect(previewScenarioViews('loaded').context).toBe(contextPanelFixtures.loaded);
		expect(previewScenarioViews('high').monitor).toBe(monitorPanelFixtures.stopped);
		expect(previewScenarioViews('error').monitor.status).toBe('error');
	});
});
