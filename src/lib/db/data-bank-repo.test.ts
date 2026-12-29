import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KvRepository } from './kv-repo';
import { KvDataBankRepository } from './data-bank-repo';
import { CosBoxDatabase } from './schema';
import { createWorkspaceKv } from './scoped-kv';
import type { DataBankDocument } from '../data-bank/types';

function document(id: string): DataBankDocument {
	return {
		id,
		sourceName: `${id}.md`,
		content: '本地资料',
		enabled: true,
		status: 'ready',
		modelIdentity: 'model:test:2',
		dimensions: 2,
		chunkCount: 1,
		lastIndexedAt: '2026-01-01T00:00:00.000Z',
		error: null,
		chunks: [{ index: 0, text: '本地资料', vector: [1, 0] }]
	};
}

describe('KvDataBankRepository', () => {
	let db: CosBoxDatabase;
	beforeEach(async () => {
		db = new CosBoxDatabase(`data-bank-${crypto.randomUUID()}`);
		await db.open();
	});
	afterEach(async () => {
		await db.delete();
	});

	it('按工作区持久化内容与向量并支持更新、删除、清空', async () => {
		const repo = new KvDataBankRepository(createWorkspaceKv(new KvRepository(db), 'one'));
		const other = new KvDataBankRepository(createWorkspaceKv(new KvRepository(db), 'two'));
		await repo.upsert(document('a'));
		await repo.upsert({ ...document('a'), sourceName: '更新.md' });
		expect(await repo.getAll()).toEqual([{ ...document('a'), sourceName: '更新.md' }]);
		expect(await other.getAll()).toEqual([]);
		await repo.remove('a');
		expect(await repo.getAll()).toEqual([]);
		await repo.upsert(document('b'));
		await repo.clear();
		expect(await repo.getAll()).toEqual([]);
	});
});
