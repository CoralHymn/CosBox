import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SnapshotError } from '../../core/errors';
import { createRootSnapshot } from '../../core/snapshot';
import { createInitialState } from '../../core/state';
import { WorkspaceScope } from '../workspace-scope';
import { NodeSqliteClient } from './node-sqlite-client';
import {
	SqliteKvRepository,
	SqliteMemoryRepository,
	SqliteSnapshotRepository,
	SqliteWorldInfoRepository
} from './sqlite-repositories';
import { restoreStatements } from '../../storage/sqlite-storage';
import type { WorkspaceData } from '../../import-export/workspace';

describe('SQLite repositories', () => {
	let client: NodeSqliteClient;
	let scope: WorkspaceScope;

	beforeEach(() => {
		client = new NodeSqliteClient();
		scope = new WorkspaceScope();
		scope.set('ws-a');
	});

	afterEach(async () => {
		await client.close();
	});

	it('快照：工作区隔离、父节点校验、批量写入与重复 id 回滚', async () => {
		const repo = new SqliteSnapshotRepository(client, scope);
		const root = await repo.addSnapshot({
			parentId: null,
			metadata: { type: 'root', desc: '根' },
			delta: null,
			timestamp: 1
		});
		const message = await repo.addSnapshot({
			parentId: root.id,
			metadata: { type: 'message', desc: '消息' },
			delta: { kind: 'message', role: 'user', content: '你好' },
			timestamp: 2
		});
		expect(await repo.getAll()).toHaveLength(2);
		expect((await repo.rebuildState(message.id)).messages[0]?.content).toBe('你好');

		scope.set('ws-b');
		expect(await repo.getAll()).toHaveLength(0);
		await expect(
			repo.addSnapshot({
				parentId: root.id,
				metadata: { type: 'message', desc: '跨区' },
				delta: { kind: 'message', role: 'user', content: '非法' }
			})
		).rejects.toThrow(SnapshotError);

		scope.set('ws-a');
		const duplicate = { ...message, id: 'duplicate' };
		await expect(repo.bulkAdd([duplicate, duplicate])).rejects.toThrow();
		expect(await repo.getAll()).toHaveLength(2);
	});

	it('世界书与记忆：批量 upsert、分区读取与清空', async () => {
		const worldInfo = new SqliteWorldInfoRepository(client, scope);
		const memories = new SqliteMemoryRepository(client, scope);
		await worldInfo.bulkPut([
			{ id: 'w1', keys: ['a'], content: 'A', enabled: true, priority: 1 },
			{ id: 'w2', keys: ['b'], content: 'B', enabled: true, priority: 2 }
		]);
		await worldInfo.upsert({ id: 'w1', keys: ['a'], content: 'A2', enabled: true, priority: 3 });
		expect((await worldInfo.getAll()).find((entry) => entry.id === 'w1')?.content).toBe('A2');

		await memories.bulkPut([
			{
				id: 'm1',
				content: '事实',
				category: '其他',
				keywords: [],
				importance: 3,
				pinned: true,
				source: 'manual',
				createdAt: 1,
				updatedAt: 1,
				lastUsedAt: 0,
				useCount: 0
			}
		]);
		scope.set('ws-b');
		expect(await worldInfo.getAll()).toHaveLength(0);
		expect(await memories.getAll()).toHaveLength(0);
		scope.set('ws-a');
		await worldInfo.clear();
		await memories.clear();
		expect(await worldInfo.getAll()).toHaveLength(0);
		expect(await memories.getAll()).toHaveLength(0);
	});

	it('KV：前缀查询不受 %/_ 影响，并区分 undefined 与 null', async () => {
		const kv = new SqliteKvRepository(client);
		await kv.set('ws:a:%_', { value: 1 });
		await kv.set('ws:a:other', null);
		await kv.set('ws:a:undefined', undefined);
		expect(await kv.get('ws:a:%_')).toEqual({ value: 1 });
		expect(await kv.get('ws:a:other')).toBeNull();
		expect(await kv.get('ws:a:undefined')).toBeUndefined();
		expect((await kv.getAllWithPrefix('ws:a:%_')).map((record) => record.key)).toEqual(['ws:a:%_']);
		await kv.removeByPrefix('ws:a:%_');
		expect(await kv.get('ws:a:%_')).toBeUndefined();
		expect(await kv.get('ws:a:other')).toBeNull();
	});

	it('工作区恢复：批量语句在单事务内写入，失败整体回滚', async () => {
		const root = createRootSnapshot(createInitialState(), 1, 'root');
		const data: WorkspaceData = {
			profile: { name: '角色', systemPrompt: null },
			developerMode: true,
			worldInfo: [{ id: 'w1', keys: ['x'], content: 'c', enabled: true, priority: 1 }],
			memories: [],
			config: {},
			background: {
				backgroundImage: '',
				officialBackgroundId: 'hourglass',
				backgroundOpacity: 0.5,
				backgroundBlur: 2
			},
			headId: 'root',
			snapshots: [root]
		};
		const kv = new SqliteKvRepository(client);
		await kv.set('ws:ws-a:settings.profile', { name: '旧角色', systemPrompt: null });
		await client.batch(restoreStatements(data, 'ws-a'));
		expect(await kv.get('ws:ws-a:settings.profile')).toEqual(data.profile);
		expect(await kv.get('ws:ws-a:settings.background')).toEqual(data.background);
		expect(await new SqliteSnapshotRepository(client, scope).count()).toBe(1);

		await expect(
			client.batch([
				...restoreStatements(data, 'ws-a'),
				{ sql: 'INSERT INTO missing_table VALUES (1)' }
			])
		).rejects.toThrow();
		expect(await kv.get('ws:ws-a:settings.profile')).toEqual(data.profile);
		expect(await new SqliteSnapshotRepository(client, scope).count()).toBe(1);
	});
});
