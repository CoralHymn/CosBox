import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRepository } from '../db/memory-repo';
import { CosBoxDatabase } from '../db/schema';
import { KvRepository } from '../db/kv-repo';
import { SnapshotRepository } from '../db/snapshot-repo';
import { createScopeKv } from '../db/scoped-kv';
import { WorkspaceScope } from '../db/workspace-scope';
import { CharacterManager } from '../manager/character-manager';
import type { ExtractedMemory } from '../memory/types';
import { createMemoryStore } from './memory.svelte';

describe('createMemoryStore', () => {
	let db: CosBoxDatabase;
	let repo: MemoryRepository;

	beforeEach(() => {
		db = new CosBoxDatabase(`test-mem-store-${Math.random().toString(36).slice(2)}`);
		repo = new MemoryRepository(db);
	});

	afterEach(async () => {
		await db.close();
	});

	it('load 读取已保存条目，sorted 按置顶/重要度/更新时间排序', async () => {
		const store = createMemoryStore(repo);
		await store.load();
		expect(store.entries).toEqual([]);

		await store.add({
			content: '普通记忆',
			category: '其他',
			keywords: ['a'],
			importance: 2,
			pinned: false
		});
		await store.add({
			content: '置顶记忆',
			category: '重要事件',
			keywords: ['b'],
			importance: 1,
			pinned: true
		});
		expect(store.sorted.map((entry) => entry.content)).toEqual(['置顶记忆', '普通记忆']);

		const reloaded = createMemoryStore(repo);
		await reloaded.load();
		expect(reloaded.entries).toHaveLength(2);
	});

	it('update 与 remove 生效', async () => {
		const store = createMemoryStore(repo);
		const added = await store.add({
			content: '原始',
			category: '其他',
			keywords: [],
			importance: 3,
			pinned: false
		});
		await store.update(added.id, { importance: 5, pinned: true });
		const updated = store.entries[0]!;
		expect(updated.importance).toBe(5);
		expect(updated.pinned).toBe(true);

		await store.remove(added.id);
		expect(store.entries).toHaveLength(0);
	});

	it('togglePinned 切换置顶', async () => {
		const store = createMemoryStore(repo);
		const added = await store.add({
			content: 'x',
			category: '其他',
			keywords: [],
			importance: 3,
			pinned: false
		});
		await store.togglePinned(added.id);
		expect(store.entries[0]!.pinned).toBe(true);
	});

	it('markUsed 累加使用次数并持久化', async () => {
		const store = createMemoryStore(repo);
		const added = await store.add({
			content: 'x',
			category: '其他',
			keywords: [],
			importance: 3,
			pinned: false
		});
		await store.markUsed([added.id]);
		expect(store.entries[0]!.useCount).toBe(1);

		const reloaded = createMemoryStore(repo);
		await reloaded.load();
		expect(reloaded.entries[0]!.useCount).toBe(1);
	});

	it('importExtracted 导入新条目并跳过重复', async () => {
		const store = createMemoryStore(repo);
		await store.add({
			content: '绫音怕打雷',
			category: '角色偏好',
			keywords: ['打雷'],
			importance: 3,
			pinned: false
		});
		const items: ExtractedMemory[] = [
			{ content: '绫音怕打雷', category: '角色偏好', keywords: ['打雷'], importance: 4 },
			{ content: '绫音喜欢咖喱饭', category: '角色偏好', keywords: ['咖喱'], importance: 3 },
			{ content: '', category: '其他', keywords: [], importance: 1 }
		];
		const result = await store.importExtracted(items);
		expect(result).toEqual({ imported: 1, skipped: 1, conflicts: [] });
		expect(store.entries).toHaveLength(2);
		expect(store.entries[1]!.source).toBe('extract');
	});

	it('提取条目保留来源，冲突不会被静默丢弃', async () => {
		const store = createMemoryStore(repo);
		await store.add({
			content: '绫音喜欢咖啡',
			category: '角色偏好',
			keywords: ['咖啡'],
			importance: 3,
			pinned: false
		});
		const result = await store.importExtracted(
			[{ content: '绫音讨厌咖啡', category: '角色偏好', keywords: ['咖啡'], importance: 4 }],
			{
				extractionId: 'batch-1',
				automatic: true,
				sourceMessageIds: ['u1', 'a1'],
				sourceMessageAt: 123,
				sourceExcerpt: '我开始讨厌咖啡了'
			}
		);
		expect(result.imported).toBe(1);
		expect(result.conflicts).toHaveLength(1);
		const imported = store.entries.find((entry) => entry.source === 'extract')!;
		expect(imported.sourceMessageIds).toEqual(['u1', 'a1']);
		expect(imported.sourceMessageAt).toBe(123);
		expect(imported.sourceExcerpt).toContain('讨厌咖啡');
		expect(imported.extractionId).toBe('batch-1');
	});

	it('撤销只删除最近一次自动提取批次', async () => {
		const store = createMemoryStore(repo);
		await store.add({
			content: '手动事实',
			category: '其他',
			keywords: [],
			importance: 3,
			pinned: false
		});
		await store.importExtracted(
			[{ content: '第一次自动事实', category: '其他', keywords: [], importance: 3 }],
			{ extractionId: 'batch-1', automatic: true }
		);
		await store.importExtracted(
			[{ content: '第二次自动事实', category: '其他', keywords: [], importance: 3 }],
			{ extractionId: 'batch-2', automatic: true }
		);
		const undone = await store.undoLastAutoExtraction();
		expect(undone).toEqual({ extractionId: 'batch-2', count: 1 });
		expect(store.entries.map((entry) => entry.content)).toEqual(['手动事实', '第一次自动事实']);
		const reloaded = createMemoryStore(repo);
		await reloaded.load();
		expect(reloaded.entries).toHaveLength(2);
	});

	it('切换对话分支不会回滚工作区记忆', async () => {
		const scope = new WorkspaceScope();
		const memoryRepo = new MemoryRepository(db, scope);
		const store = createMemoryStore(memoryRepo);
		const manager = new CharacterManager({
			snapshots: new SnapshotRepository(db, scope),
			kv: createScopeKv(new KvRepository(db), scope)
		});
		await manager.init();
		const root = manager.getHeadId()!;
		await manager.addMessage('user', '分支 A');
		await manager.checkout(root);
		await manager.addMessage('user', '分支 B');
		await store.add({
			content: '跨分支保留的事实',
			category: '其他',
			keywords: ['事实'],
			importance: 3,
			pinned: false
		});
		await manager.checkout(root);
		const reloaded = createMemoryStore(memoryRepo);
		await reloaded.load();
		expect(reloaded.entries.map((entry) => entry.content)).toEqual(['跨分支保留的事实']);
	});
});
