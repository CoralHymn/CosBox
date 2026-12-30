import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KvStore } from '../db/repository';
import { createScopeKv } from '../db/scoped-kv';
import { WorkspaceScope } from '../db/workspace-scope';
import { createMetricsStore } from './metrics.svelte';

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

describe('global usage metrics', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('批量计数与注入详情进入本地事件流水', () => {
		const store = createMetricsStore(createKv());
		store.record('memory.extract.candidates', undefined, 3);
		store.record('memory.inject.recalled', 'm1:绫音怕打雷');
		expect(store.counters['memory.extract.candidates']).toBe(3);
		expect(store.counters['memory.inject.recalled']).toBe(1);
		expect(store.events.at(-1)?.detail).toBe('m1:绫音怕打雷');
	});

	it('持久化轮次归属与工具结果，并可从同一全局存储恢复', async () => {
		vi.useFakeTimers();
		const kv = createKv();
		const store = createMetricsStore(kv);
		store.recordTurn({
			t: 1_700_000_000_000,
			latencyMs: 800,
			promptTokens: 100,
			completionTokens: 20,
			cachedTokens: 10,
			toolCalls: 1,
			retries: 0,
			textFallbacks: 0,
			workspaceId: 'ws-a',
			workspaceName: '工作区 A',
			providerId: 'openai',
			model: 'gpt-test',
			cost: 0.01
		});
		store.recordTool({
			t: 1_700_000_000_000,
			name: 'advance_time',
			success: true,
			durationMs: 12,
			workspaceId: 'ws-a'
		});
		await vi.advanceTimersByTimeAsync(650);

		const restored = createMetricsStore(kv);
		await restored.load();
		expect(restored.turns[0]).toMatchObject({ workspaceId: 'ws-a', model: 'gpt-test' });
		expect(restored.tools[0]).toMatchObject({ name: 'advance_time', success: true });
	});

	it('切换工作区作用域不会隔离或清空统计', async () => {
		vi.useFakeTimers();
		const kv = createKv();
		const scope = new WorkspaceScope();
		const scoped = createScopeKv(kv, scope);
		const store = createMetricsStore(kv);
		scope.set('ws-a');
		store.recordTurn({
			t: 1_700_000_000_000,
			latencyMs: 800,
			promptTokens: 100,
			completionTokens: 20,
			toolCalls: 0,
			retries: 0,
			textFallbacks: 0,
			workspaceId: 'ws-a'
		});
		await vi.advanceTimersByTimeAsync(650);
		scope.set('ws-b');

		expect(await scoped.get('metrics.v1')).toBeUndefined();
		const restored = createMetricsStore(kv);
		await restored.load();
		expect(restored.turns).toHaveLength(1);
		expect(restored.turns[0]?.workspaceId).toBe('ws-a');
	});

	it('清空时取消待写任务，避免旧数据在防抖结束后恢复', async () => {
		vi.useFakeTimers();
		const kv = createKv();
		const store = createMetricsStore(kv);
		store.record('reply.empty');
		await store.reset();
		await vi.advanceTimersByTimeAsync(650);

		const restored = createMetricsStore(kv);
		await restored.load();
		expect(restored.counters).toEqual({});
		expect(restored.events).toEqual([]);
	});
});
