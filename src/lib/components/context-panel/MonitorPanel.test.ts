// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import MonitorPanel from '../MonitorPanel.svelte';
import type { MonitorPanelView } from './types';
import { monitorPanelFixtures } from './fixtures';
import type { MetricEvent, TurnSample } from '../../stores/metrics.svelte';

const mounted: ReturnType<typeof mount>[] = [];

function render(props: Record<string, unknown>) {
	const target = document.createElement('div');
	document.body.append(target);
	const app = mount(MonitorPanel, { target, props });
	mounted.push(app);
	flushSync();
	return target;
}

function renderView(view: MonitorPanelView, extra: Record<string, unknown> = {}) {
	return render({ view, variant: 'sidebar', ...extra });
}

function buttonByText(target: HTMLElement, text: string): HTMLButtonElement {
	const button = Array.from(target.querySelectorAll('button')).find(
		(candidate) => candidate.textContent?.trim() === text
	);
	if (!(button instanceof HTMLButtonElement)) {
		throw new Error(`Button not found: ${text}`);
	}
	return button;
}

afterEach(async () => {
	await Promise.all(mounted.map((app) => unmount(app)));
	mounted.length = 0;
	document.body.innerHTML = '';
});

const turns: TurnSample[] = [
	{
		t: 1_700_000_000_000,
		latencyMs: 2_400,
		promptTokens: 1_200,
		completionTokens: 300,
		toolCalls: 1,
		retries: 0,
		textFallbacks: 0,
		finishReason: 'stop'
	}
];

const events: MetricEvent[] = [
	{ t: 1_700_000_000_000, name: 'tool_call.structured', detail: 'ok' }
];

describe('MonitorPanel work status view', () => {
	test('sidebar variant shows every required work-status field', () => {
		const target = renderView(monitorPanelFixtures.done);
		expect(target.querySelector('.panel')).toBeNull();
		const card = target.querySelector('.wsp');
		expect(card?.getAttribute('data-status')).toBe('ready');
		expect(card?.getAttribute('data-phase')).toBe('done');
		expect(target.querySelector('.wsp-title')?.textContent).toBe('工作状态');
		expect(target.textContent).toContain('deepseek-v4.1-flash');
		expect(target.textContent).toContain('模型');
		expect(target.textContent).toContain('输入 token');
		expect(target.textContent).toContain('输出 token');
		expect(target.textContent).toContain('18,420');
		expect(target.textContent).toContain('2,368');
		expect(target.textContent).toContain('TTFT 首字延迟');
		expect(target.textContent).toContain('842 ms');
		expect(target.textContent).toContain('TPS 生成速度');
		expect(target.textContent).toContain('46.8 tok/s');
		expect(target.textContent).toContain('耗时');
		expect(target.textContent).toContain('4.38 s');
		expect(target.textContent).toContain('阶段');
		expect(target.textContent).toContain('已完成');
		expect(target.textContent).toContain('停止原因');
		expect(target.textContent).toContain('正常结束（stop）');
		expect(target.querySelector('.wsp-badge')?.textContent?.trim()).toBe('已完成');
	});

	test('streaming phase marks the card active and omits a stop reason', () => {
		const target = renderView(monitorPanelFixtures.streaming);
		expect(target.querySelector('.wsp')?.getAttribute('data-phase')).toBe('streaming');
		expect(target.querySelector('.wsp-badge')?.getAttribute('data-active')).toBe('true');
		expect(target.querySelector('.wsp-badge')?.textContent?.trim()).toBe('生成中');
		expect(target.textContent).toContain('进行中');
	});

	test('missing telemetry renders dashes without dropping the row', () => {
		const target = renderView(monitorPanelFixtures.partial);
		expect(target.textContent).toContain('达到输出上限（length）');
		expect(target.querySelectorAll('.wsp-metric-value')).toHaveLength(4);
		expect(
			Array.from(target.querySelectorAll('.wsp-metric-value')).map((node) =>
				node.textContent?.trim()
			)
		).toEqual(['9,200', '640', '—', '—']);
	});

	test('error state exposes an alert and a working retry action', () => {
		const onRetry = vi.fn();
		const target = renderView(monitorPanelFixtures.error, { onRetry });
		const alert = target.querySelector('[role="alert"]');
		expect(alert).not.toBeNull();
		expect(alert?.textContent).toContain('生成失败');
		expect(alert?.textContent).toContain('上游模型返回 429：请求过于频繁，请稍后重试。');
		expect(target.querySelector('.wsp-badge')?.textContent?.trim()).toBe('失败');
		buttonByText(target, '重试').click();
		flushSync();
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	test('ready view with an error keeps metrics and shows a retryable callout', () => {
		const onRetry = vi.fn();
		const target = renderView(
			{
				...monitorPanelFixtures.done,
				error: '工具执行超时，已保留部分结果。'
			},
			{ onRetry }
		);
		expect(target.querySelectorAll('.wsp-metric')).toHaveLength(4);
		const alert = target.querySelector('[role="alert"]');
		expect(alert?.textContent).toContain('生成过程中出现错误');
		expect(alert?.textContent).toContain('工具执行超时，已保留部分结果。');
		buttonByText(target, '重试').click();
		flushSync();
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	test('empty and loading states are complete', () => {
		const empty = renderView(monitorPanelFixtures.empty);
		expect(empty.querySelector('.wsp')?.getAttribute('data-status')).toBe('empty');
		expect(empty.textContent).toContain('还没有生成记录');
		expect(empty.textContent).toContain('发送一条消息后显示 token、延迟与速度。');
		expect(empty.querySelector('.wsp-metric')).toBeNull();

		const loading = renderView(monitorPanelFixtures.loading);
		expect(loading.querySelector('.wsp')?.getAttribute('aria-busy')).toBe('true');
		expect(loading.querySelector('.wsp-skeleton')).not.toBeNull();
		expect(loading.querySelector('.cp-sr-only')?.textContent).toBe('正在汇总本轮生成指标…');
	});

	test('sidebar variant without a view falls back to the empty state', () => {
		const target = render({ variant: 'sidebar' });
		expect(target.querySelector('.wsp')?.getAttribute('data-status')).toBe('empty');
		expect(target.textContent).toContain('还没有生成记录');
	});

	test('page variant places the work status card above legacy statistics', () => {
		const onReset = vi.fn();
		const target = render({
			view: monitorPanelFixtures.done,
			variant: 'page',
			counters: { 'tool_call.structured': 2 },
			turns,
			events,
			onReset
		});
		expect(target.querySelector('.panel')).not.toBeNull();
		expect(target.querySelector('.panel-title')?.textContent).toBe('监控');
		expect(target.querySelector('.wsp--page')).not.toBeNull();
		expect(target.textContent).toContain('工作状态');
		expect(target.textContent).toContain('累计计数');
		expect(target.textContent).toContain('Token 消耗（按轮次）');
		expect(target.textContent).toContain('结构化工具调用（JSON）');
		expect(target.textContent).toContain('1 轮样本');
		buttonByText(target, '清空数据').click();
		flushSync();
		expect(onReset).toHaveBeenCalledTimes(1);
	});

	test('legacy mode without view keeps the old monitor page', () => {
		const onReset = vi.fn();
		const target = render({ counters: {}, turns: [], events: [], onReset });
		expect(target.querySelector('.wsp')).toBeNull();
		expect(target.querySelector('.panel-title')?.textContent).toBe('监控');
		expect(target.textContent).toContain('0 轮样本');
		buttonByText(target, '清空数据').click();
		flushSync();
		expect(onReset).toHaveBeenCalledTimes(1);
	});
});
