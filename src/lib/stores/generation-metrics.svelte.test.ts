import { describe, expect, it, vi } from 'vitest';
import type { KvStore } from '../db/repository';
import type { GenerationSnapshot } from '../llm/generation-metrics';
import { createGenerationMetricsStore, isGenerationSnapshot } from './generation-metrics.svelte';

function createKv(): KvStore {
	const values = new Map<string, unknown>();
	return {
		get: async <T>(key: string) => values.get(key) as T | undefined,
		set: async <T>(key: string, value: T) => {
			values.set(key, value);
		},
		remove: async (key: string) => {
			values.delete(key);
		},
		getAll: async () => [],
		getAllWithPrefix: async () => [],
		removeByPrefix: async () => {}
	};
}

function snapshot(overrides: Partial<GenerationSnapshot> = {}): GenerationSnapshot {
	return {
		id: 'gen_1',
		model: 'test-model',
		protocol: 'openai-chat',
		stream: true,
		phase: 'streaming',
		startedAt: 1000,
		updatedAt: 1200,
		completedAt: null,
		durationMs: 200,
		ttftMs: 100,
		inputTokens: 10,
		outputTokens: 2,
		totalTokens: 12,
		cachedTokens: 0,
		outputTps: 10,
		finishReason: null,
		error: null,
		requestCount: 1,
		toolCalls: 0,
		llmDurationMs: 200,
		toolDurationMs: 0,
		chunks: 2,
		usageEstimated: true,
		...overrides
	};
}

describe('createGenerationMetricsStore', () => {
	it('活跃快照逐块更新，终态后归档并保留最近完成快照', async () => {
		const store = createGenerationMetricsStore(createKv());
		store.record(snapshot());
		expect(store.active?.outputTokens).toBe(2);
		expect(store.lastCompleted).toBeNull();

		store.record(snapshot({ updatedAt: 1400, outputTokens: 5, totalTokens: 15, chunks: 4 }));
		expect(store.active?.outputTokens).toBe(5);
		expect(store.lastCompleted).toBeNull();

		const completed = snapshot({
			phase: 'completed',
			completedAt: 2000,
			updatedAt: 2000,
			durationMs: 1000,
			outputTokens: 20,
			totalTokens: 30,
			outputTps: 20,
			finishReason: 'stop',
			usageEstimated: false
		});
		store.record(completed);
		expect(store.active).toBeNull();
		expect(store.lastCompleted).toEqual(completed);
		expect(store.history).toEqual([completed]);
	});

	it('失败与取消也作为终态快照保留并可展示', () => {
		const store = createGenerationMetricsStore(createKv());
		store.record(snapshot());
		const failed = snapshot({
			phase: 'failed',
			completedAt: 1500,
			error: '模型服务返回 500',
			finishReason: null
		});
		store.record(failed);
		expect(store.active).toBeNull();
		expect(store.lastCompleted).toEqual(failed);
		expect(store.lastCompleted?.error).toBe('模型服务返回 500');

		const cancelled = snapshot({
			id: 'gen_2',
			phase: 'cancelled',
			completedAt: 1800,
			error: '请求已取消'
		});
		store.record(cancelled);
		expect(store.lastCompleted).toEqual(cancelled);
		expect(store.history).toEqual([failed, cancelled]);
	});

	it('终态快照持久化后可由新 store 恢复', async () => {
		const kv = createKv();
		const first = createGenerationMetricsStore(kv);
		const completed = snapshot({
			phase: 'completed',
			completedAt: 2000,
			updatedAt: 2000,
			finishReason: 'stop'
		});
		first.record(completed);
		await first.flush();

		const second = createGenerationMetricsStore(kv);
		await second.load();
		expect(second.loaded).toBe(true);
		expect(second.active).toBeNull();
		expect(second.lastCompleted).toEqual(completed);
		expect(second.history).toEqual([completed]);
	});

	it('损坏的持久化数据 load 时忽略并保持为空', async () => {
		const kv = createKv();
		await kv.set('generation.metrics.v1', {
			lastCompleted: { ...snapshot(), protocol: 'bad', totalTokens: 'many' },
			history: [],
			savedAt: 1
		});
		const store = createGenerationMetricsStore(kv);
		await store.load();
		expect(store.lastCompleted).toBeNull();
		expect(store.history).toEqual([]);
		expect(isGenerationSnapshot({ id: 'x' })).toBe(false);
	});

	it('读取失败时暴露错误并在重试成功后清除', async () => {
		const kv = createKv();
		const get = kv.get.bind(kv);
		let fail = true;
		vi.spyOn(kv, 'get').mockImplementation(async (key) => {
			if (fail) throw new Error('读取生成指标失败');
			return get(key);
		});
		const store = createGenerationMetricsStore(kv);
		await store.load();
		expect(store.loaded).toBe(true);
		expect(store.error).toBe('读取生成指标失败');

		fail = false;
		await store.load();
		expect(store.error).toBeNull();
	});

	it('reset 清空内存态与持久化数据', async () => {
		const kv = createKv();
		const store = createGenerationMetricsStore(kv);
		store.record(snapshot());
		store.record(snapshot({ phase: 'completed', completedAt: 2000 }));
		await store.flush();
		await store.reset();
		expect(store.active).toBeNull();
		expect(store.lastCompleted).toBeNull();
		expect(store.history).toEqual([]);

		const reloaded = createGenerationMetricsStore(kv);
		await reloaded.load();
		expect(reloaded.lastCompleted).toBeNull();
	});
});
