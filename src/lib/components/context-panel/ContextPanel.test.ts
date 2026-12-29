// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ContextPanel from '../ContextPanel.svelte';
import type { ContextPanelView } from './types';
import { contextPanelFixtures } from './fixtures';

const mounted: ReturnType<typeof mount>[] = [];

function render(view: ContextPanelView, extra: Record<string, unknown> = {}) {
	const target = document.createElement('div');
	document.body.append(target);
	const app = mount(ContextPanel, { target, props: { view, ...extra } });
	mounted.push(app);
	flushSync();
	return target;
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

describe('ContextPanel view', () => {
	test('renders used/window tokens, percent, progress bar, legend and token counts', () => {
		const target = render(contextPanelFixtures.loaded);

		expect(target.querySelector('.ctxp')?.getAttribute('data-status')).toBe('ready');
		expect(target.querySelector('.ctxp-title')?.textContent).toBe('上下文用量');
		expect(target.textContent).toContain('64.0K');
		expect(target.textContent).toContain('/ 窗口 1.0M');
		expect(target.querySelector('.ctxp-percent')?.textContent?.trim()).toBe('6.4%');
		expect(target.textContent).toContain('已用 6.4%');
		expect(target.textContent).toContain('剩余 936.0K');

		const bar = target.querySelector('[role="progressbar"]');
		expect(bar?.getAttribute('aria-valuenow')).toBe('6');
		expect(bar?.getAttribute('aria-valuetext')).toBe('6.4%');
		expect(target.querySelector<HTMLElement>('.ctxp-bar-fill')?.style.width).toBe('6.4%');
		expect(target.querySelector<HTMLElement>('.ctxp-threshold')?.style.left).toBe('80%');

		const rows = Array.from(target.querySelectorAll('.ctxp-legend-row'));
		expect(rows).toHaveLength(4);
		expect(rows.map((row) => row.querySelector('.ctxp-legend-label')?.textContent)).toEqual([
			'用户',
			'助手',
			'工具调用',
			'系统与工具'
		]);
		expect(rows.map((row) => row.querySelector('.ctxp-legend-pct')?.textContent)).toEqual([
			'17.5%',
			'15.0%',
			'28.8%',
			'38.8%'
		]);
		expect(
			rows.map((row) => row.querySelector('.ctxp-legend-tokens')?.textContent?.trim())
		).toEqual(['11.2K', '9.6K', '18.4K', '24.8K']);
		expect(target.textContent).toContain('缓存命中 42.5%');
		expect(target.textContent).toContain('$0.0123');
		expect(target.textContent).toContain('自动压缩阈值 80%');
	});

	test('high usage shows critical styling and warning badge', () => {
		const target = render(contextPanelFixtures.highUsage);
		expect(target.querySelector('.ctxp')?.getAttribute('data-tone')).toBe('critical');
		expect(target.querySelector('.ctxp-badge')?.textContent?.trim()).toBe('接近上限');
		expect(target.querySelector('.ctxp-badge')?.getAttribute('data-tone')).toBe('error');
		expect(target.querySelector('.ctxp-percent')?.textContent?.trim()).toBe('93.2%');
	});

	test('compaction action fires and reflects in-flight state', () => {
		const onCompactNow = vi.fn();
		const target = render(contextPanelFixtures.loaded, { onCompactNow });
		const button = buttonByText(target, '立即压缩');
		expect(button.disabled).toBe(false);
		button.click();
		flushSync();
		expect(onCompactNow).toHaveBeenCalledTimes(1);

		const busyView: ContextPanelView = {
			...contextPanelFixtures.loaded,
			compaction: { ...contextPanelFixtures.loaded.compaction, compacting: true }
		};
		const busyTarget = render(busyView, { onCompactNow });
		const busyButton = buttonByText(busyTarget, '压缩中…');
		expect(busyButton.disabled).toBe(true);
		expect(busyButton.getAttribute('aria-busy')).toBe('true');
	});

	test('compacted view hides percent, explains the state and keeps composition', () => {
		const target = render(contextPanelFixtures.compacted);
		expect(target.querySelector('.ctxp')?.getAttribute('data-compacted')).toBe('true');
		expect(target.querySelector('.ctxp-badge')?.textContent?.trim()).toBe('已压缩');
		expect(target.querySelector('.ctxp-percent')?.textContent?.trim()).toBe('—');
		expect(target.textContent).toContain('已压缩，占比待下一轮回复后重新测量');
		expect(target.textContent).toContain('压缩摘要已生效，下一轮回复后重新测量占比。');
		expect(target.textContent).toContain('已压缩 · 保留最近 12 条');
		expect(target.textContent).toContain('输入构成');
		expect(target.querySelector('.ctxp-legend-row')).not.toBeNull();
		expect(target.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBeNull();
	});

	test('empty state explains how to get a reading', () => {
		const target = render(contextPanelFixtures.empty);
		expect(target.querySelector('.ctxp')?.getAttribute('data-status')).toBe('empty');
		expect(target.textContent).toContain('还没有上下文数据');
		expect(target.textContent).toContain('发送一条消息后，这里会显示上下文占比与输入构成。');
		expect(target.querySelector('[role="progressbar"]')).toBeNull();
		expect(target.querySelector('.ctxp-legend')).toBeNull();
	});

	test('loading state is busy and announces its label', () => {
		const target = render(contextPanelFixtures.loading);
		expect(target.querySelector('.ctxp')?.getAttribute('aria-busy')).toBe('true');
		expect(target.querySelector('.ctxp-skeleton')).not.toBeNull();
		expect(target.querySelector('.cp-sr-only')?.textContent).toBe('正在读取上下文用量…');
	});

	test('error state exposes an alert and a working retry action', () => {
		const onRetry = vi.fn();
		const target = render(contextPanelFixtures.error, { onRetry });
		const alert = target.querySelector('[role="alert"]');
		expect(alert).not.toBeNull();
		expect(alert?.textContent).toContain('无法读取上下文用量');
		expect(alert?.textContent).toContain('无法读取上下文用量：本地存储暂时不可用。');
		buttonByText(target, '重试').click();
		flushSync();
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	test('error without a retry callback omits the button', () => {
		const target = render(contextPanelFixtures.error);
		expect(target.querySelector('[role="alert"]')).not.toBeNull();
		expect(Array.from(target.querySelectorAll('button'))).toHaveLength(0);
	});

	test('missing breakdown is stated instead of drawing an empty legend', () => {
		const target = render({
			status: 'ready',
			usedTokens: 12_000,
			windowTokens: 100_000,
			breakdown: null
		});
		expect(target.textContent).toContain('输入构成暂不可用');
		expect(target.querySelector('.ctxp-legend')).toBeNull();
		expect(target.querySelector('.ctxp-percent')?.textContent?.trim()).toBe('12.0%');
	});

	test('legacy mode without view keeps the existing estimate panel', () => {
		const target = document.createElement('div');
		document.body.append(target);
		const app = mount(ContextPanel, { target, props: {} });
		mounted.push(app);
		flushSync();
		expect(target.querySelector('.context-panel')).not.toBeNull();
		expect(target.textContent).toContain('上下文用量（估算）');
		expect(target.textContent).toContain('暂无用量');
	});
});
