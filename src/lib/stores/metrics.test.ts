import { describe, expect, it } from 'vitest';
import type { KvStore } from '../db/repository';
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

describe('memory diagnostics metrics', () => {
	it('批量计数与注入详情进入本地事件流水', () => {
		const store = createMetricsStore(createKv());
		store.record('memory.extract.candidates', undefined, 3);
		store.record('memory.inject.recalled', 'm1:绫音怕打雷');
		expect(store.counters['memory.extract.candidates']).toBe(3);
		expect(store.counters['memory.inject.recalled']).toBe(1);
		expect(store.events.at(-1)?.detail).toBe('m1:绫音怕打雷');
	});
});
