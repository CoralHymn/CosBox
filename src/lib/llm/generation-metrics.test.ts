import { describe, expect, it } from 'vitest';
import {
	GenerationTracker,
	emitGenerationChunk,
	emitGenerationFinish,
	emitGenerationResult,
	emitGenerationUsage,
	isCancellationError,
	type GenerationSnapshot
} from './generation-metrics';

function manualClock(initial = 0) {
	let current = initial;
	return {
		now: () => current,
		set(value: number) {
			current = value;
		},
		advance(ms: number) {
			current += ms;
		}
	};
}

function snapshotsOn(clock: ReturnType<typeof manualClock>) {
	const snapshots: GenerationSnapshot[] = [];
	const tracker = new GenerationTracker({
		model: 'test-model',
		protocol: 'openai-chat',
		providerId: 'custom',
		stream: true,
		clock,
		onChange: (snapshot) => snapshots.push(snapshot)
	});
	return { tracker, snapshots };
}

describe('GenerationTracker', () => {
	it('流式逐块更新并在完成时给出确定性的 TTFT / TPS / 用量', () => {
		const clock = manualClock(1000);
		const { tracker, snapshots } = snapshotsOn(clock);
		expect(snapshots[0]).toMatchObject({
			phase: 'preparing',
			model: 'test-model',
			protocol: 'openai-chat',
			providerId: 'custom',
			stream: true,
			startedAt: 1000
		});

		tracker.setPhase('streaming');
		const binding = tracker.beginRequest({ role: 'main', inputTokensEstimate: 100 });
		expect(tracker.snapshot().requestCount).toBe(1);

		clock.set(1200);
		binding.sink({ type: 'chunk', text: '你' });
		const firstChunk = snapshots.at(-1)!;
		expect(firstChunk.phase).toBe('streaming');
		expect(firstChunk.ttftMs).toBe(200);
		expect(firstChunk.outputTokens).toBe(1);
		expect(firstChunk.chunks).toBe(1);

		clock.set(1400);
		binding.sink({ type: 'chunk', text: '好' });
		expect(snapshots.at(-1)!.outputTokens).toBe(2);
		expect(snapshots.at(-1)!.chunks).toBe(2);

		clock.set(1500);
		binding.sink({
			type: 'usage',
			usage: { promptTokens: 100, completionTokens: 20, cachedTokens: 5 }
		});
		expect(snapshots.at(-1)!.outputTokens).toBe(20);

		clock.set(2200);
		binding.complete({
			content: '你好',
			toolCalls: [],
			usage: { promptTokens: 100, completionTokens: 20, cachedTokens: 5 },
			finishReason: 'stop'
		});
		expect(tracker.snapshot()).toMatchObject({
			phase: 'streaming',
			inputTokens: 100,
			outputTokens: 20,
			totalTokens: 120,
			cachedTokens: 5,
			chunks: 2,
			usageEstimated: false
		});

		tracker.complete({ finishReason: 'stop' });
		expect(tracker.snapshot()).toMatchObject({
			phase: 'completed',
			startedAt: 1000,
			completedAt: 2200,
			durationMs: 1200,
			ttftMs: 200,
			inputTokens: 100,
			outputTokens: 20,
			totalTokens: 120,
			cachedTokens: 5,
			outputTps: 20 / 1.2,
			finishReason: 'stop',
			error: null,
			requestCount: 1,
			chunks: 2,
			usageEstimated: false
		});
		expect(snapshots.at(-1)!.phase).toBe('completed');
	});

	it('非流式响应也能统计 TTFT / 输出 TPS / token 与停止原因', () => {
		const clock = manualClock(0);
		const { tracker } = snapshotsOn(clock);
		const binding = tracker.beginRequest({ role: 'main' });
		clock.set(500);
		binding.complete({
			content: 'hello',
			toolCalls: [],
			usage: { promptTokens: 30, completionTokens: 10, cachedTokens: 2 },
			finishReason: 'length'
		});
		tracker.complete({ finishReason: 'length' });
		expect(tracker.snapshot()).toMatchObject({
			phase: 'completed',
			stream: true,
			durationMs: 500,
			ttftMs: 500,
			inputTokens: 30,
			outputTokens: 10,
			totalTokens: 40,
			cachedTokens: 2,
			outputTps: 20,
			finishReason: 'length',
			chunks: 0,
			usageEstimated: false
		});
	});

	it('端点未返回 usage 时用估算补齐 token 并标记 usageEstimated', () => {
		const clock = manualClock(0);
		const { tracker } = snapshotsOn(clock);
		const binding = tracker.beginRequest({ role: 'main', inputTokensEstimate: 80 });
		clock.set(100);
		binding.sink({ type: 'chunk', text: 'hello world' });
		clock.set(500);
		binding.complete({ content: 'hello world', toolCalls: [] });
		tracker.complete();
		expect(tracker.snapshot()).toMatchObject({
			phase: 'completed',
			durationMs: 500,
			ttftMs: 100,
			inputTokens: 80,
			outputTokens: 3,
			totalTokens: 83,
			outputTps: 6,
			usageEstimated: true,
			chunks: 1
		});
	});

	it('工具回合与多请求用量逐次累加且不重复计数', () => {
		const clock = manualClock(0);
		const { tracker, snapshots } = snapshotsOn(clock);
		tracker.setPhase('streaming');
		const first = tracker.beginRequest({ role: 'main' });
		clock.set(100);
		first.sink({ type: 'chunk', text: 'a' });
		clock.set(300);
		first.complete({
			content: 'a',
			toolCalls: [],
			usage: { promptTokens: 100, completionTokens: 10, cachedTokens: 0 }
		});
		tracker.setPhase('tools');
		clock.set(350);
		tracker.recordToolExecution(50);
		tracker.setPhase('streaming');
		const second = tracker.beginRequest({ role: 'main' });
		clock.set(500);
		second.sink({ type: 'chunk', text: 'b' });
		clock.set(800);
		second.complete({
			content: 'b',
			toolCalls: [],
			usage: { promptTokens: 120, completionTokens: 20, cachedTokens: 3 },
			finishReason: 'stop'
		});
		tracker.complete({ finishReason: 'stop' });

		expect(snapshots.some((snapshot) => snapshot.phase === 'tools')).toBe(true);
		expect(tracker.snapshot()).toMatchObject({
			phase: 'completed',
			inputTokens: 220,
			outputTokens: 30,
			totalTokens: 250,
			cachedTokens: 3,
			requestCount: 2,
			toolCalls: 1,
			toolDurationMs: 50,
			llmDurationMs: 750,
			durationMs: 800,
			ttftMs: 100,
			outputTps: 30 / 0.8,
			finishReason: 'stop',
			usageEstimated: false
		});
	});

	it('取消与失败有明确终态和错误信息', () => {
		const clock = manualClock(0);
		const failed = snapshotsOn(clock).tracker;
		clock.set(100);
		failed.fail(new Error('模型挂了'));
		expect(failed.snapshot()).toMatchObject({
			phase: 'failed',
			error: '模型挂了',
			completedAt: 100,
			durationMs: 100
		});
		expect(failed.isTerminal()).toBe(true);

		const cancelled = snapshotsOn(clock).tracker;
		clock.set(200);
		cancelled.fail(new Error('请求已取消'));
		expect(cancelled.snapshot()).toMatchObject({
			phase: 'cancelled',
			error: '请求已取消',
			completedAt: 200
		});

		const aborted = snapshotsOn(clock).tracker;
		clock.set(250);
		aborted.fail(Object.assign(new Error('aborted'), { name: 'AbortError' }), {
			cancelled: true
		});
		expect(aborted.snapshot().phase).toBe('cancelled');
		expect(isCancellationError(new Error('请求已取消'))).toBe(true);
		expect(isCancellationError(new Error('其他错误'))).toBe(false);

		// 终态幂等：完成后再次失败不覆盖终态。
		const completed = snapshotsOn(clock).tracker;
		clock.set(300);
		completed.complete();
		completed.fail(new Error('迟到错误'));
		expect(completed.snapshot().phase).toBe('completed');
		expect(completed.snapshot().error).toBeNull();
	});

	it('压缩阶段与工具计数同步进入快照', () => {
		const clock = manualClock(0);
		const { tracker, snapshots } = snapshotsOn(clock);
		tracker.setPhase('compacting');
		expect(tracker.snapshot().phase).toBe('compacting');
		tracker.syncToolCalls(3);
		expect(tracker.snapshot().toolCalls).toBe(3);
		tracker.syncToolCalls(1);
		expect(tracker.snapshot().toolCalls).toBe(3);
		expect(snapshots.some((snapshot) => snapshot.phase === 'compacting')).toBe(true);
	});

	it('客户端事件辅助函数统一发出首 token / 输出 / 用量 / 结束', () => {
		const events: unknown[] = [];
		emitGenerationChunk((event) => events.push(event), 'hi');
		emitGenerationUsage((event) => events.push(event), {
			promptTokens: 1,
			completionTokens: 2,
			cachedTokens: 0
		});
		emitGenerationFinish((event) => events.push(event), 'stop');
		expect(events).toEqual([
			{ type: 'first-token' },
			{ type: 'chunk', text: 'hi' },
			{ type: 'usage', usage: { promptTokens: 1, completionTokens: 2, cachedTokens: 0 } },
			{ type: 'finish', finishReason: 'stop' }
		]);

		const resultEvents: unknown[] = [];
		emitGenerationResult((event) => resultEvents.push(event), {
			content: 'done',
			thinking: 'think',
			toolCalls: [],
			usage: { promptTokens: 3, completionTokens: 4, cachedTokens: 1 },
			finishReason: 'stop'
		});
		expect(resultEvents).toEqual([
			{ type: 'first-token' },
			{ type: 'chunk', text: 'thinkdone' },
			{ type: 'usage', usage: { promptTokens: 3, completionTokens: 4, cachedTokens: 1 } },
			{ type: 'finish', finishReason: 'stop' }
		]);
	});
});
