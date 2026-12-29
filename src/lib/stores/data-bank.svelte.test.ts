import { describe, expect, it } from 'vitest';
import type { KvRecord } from '../db/schema';
import type { KvStore } from '../db/repository';
import type { ScopedKv } from '../db/scoped-kv';
import { createDataBankStore } from './data-bank.svelte';

function memoryKv(): KvStore {
	const values = new Map<string, unknown>();
	return {
		async get<T>(key: string): Promise<T | undefined> {
			return values.get(key) as T | undefined;
		},
		async set<T>(key: string, value: T): Promise<void> {
			values.set(key, structuredClone(value));
		},
		async remove(key: string): Promise<void> {
			values.delete(key);
		},
		async getAll(): Promise<KvRecord[]> {
			return [];
		},
		async getAllWithPrefix(): Promise<KvRecord[]> {
			return [];
		},
		async removeByPrefix(prefix: string): Promise<void> {
			for (const key of values.keys()) {
				if (key.startsWith(prefix)) values.delete(key);
			}
		}
	};
}

function emptyScopedKv(): ScopedKv {
	return {
		get<T>(): Promise<T | undefined> {
			return Promise.resolve(undefined);
		},
		set(): Promise<void> {
			return Promise.resolve();
		},
		remove(): Promise<void> {
			return Promise.resolve();
		}
	};
}

describe('data bank store settings', () => {
	it('无存档时初始配置和 load 后的配置都可直接编辑', async () => {
		const store = createDataBankStore(memoryKv(), emptyScopedKv());

		store.settings.model.baseUrl = 'https://example.test/v1';
		store.settings.model.model = 'before-load';
		expect(store.settings.model.baseUrl).toBe('https://example.test/v1');
		expect(store.settings.model.model).toBe('before-load');

		await store.load();
		store.settings.model.baseUrl = 'https://example.test/v1';
		store.settings.model.model = 'after-load';
		expect(store.settings.model.baseUrl).toBe('https://example.test/v1');
		expect(store.settings.model.model).toBe('after-load');
	});
});
