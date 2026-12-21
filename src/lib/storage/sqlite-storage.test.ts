import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KvRepository } from '../db/kv-repo';
import { MemoryRepository } from '../db/memory-repo';
import { SnapshotRepository } from '../db/snapshot-repo';
import { WorldInfoRepository } from '../db/world-info-repo';
import { CosBoxDatabase } from '../db/schema';
import { WorkspaceScope } from '../db/workspace-scope';
import { NodeSqliteClient } from '../db/sqlite/node-sqlite-client';
import type { SqliteClient } from '../db/sqlite/sqlite-client';
import {
	SqliteKvRepository,
	SqliteMemoryRepository,
	SqliteSnapshotRepository,
	SqliteWorldInfoRepository
} from '../db/sqlite/sqlite-repositories';
import { migrateLegacyDexie } from './sqlite-storage';

describe('SQLite migration', () => {
	let legacy: CosBoxDatabase;
	let client: NodeSqliteClient;

	beforeEach(async () => {
		legacy = new CosBoxDatabase(`test-sqlite-migrate-${Math.random().toString(36).slice(2)}`);
		client = new NodeSqliteClient();
		await legacy.open();
	});

	afterEach(async () => {
		await client.close();
		await legacy.close();
	});

	it('从旧 IndexedDB 完整迁移并保持幂等', async () => {
		const scope = new WorkspaceScope();
		const snapshots = new SnapshotRepository(legacy, scope);
		const worldInfo = new WorldInfoRepository(legacy, scope);
		const memories = new MemoryRepository(legacy, scope);
		const kv = new KvRepository(legacy);
		const root = await snapshots.addSnapshot({
			parentId: null,
			metadata: { type: 'root', desc: '根' },
			delta: null,
			timestamp: 1
		});
		await snapshots.addSnapshot({
			parentId: root.id,
			metadata: { type: 'message', desc: '消息' },
			delta: { kind: 'message', role: 'user', content: '旧对话' },
			timestamp: 2
		});
		await worldInfo.upsert({ id: 'w1', keys: ['旧'], content: '世界', enabled: true, priority: 1 });
		await memories.upsert({
			id: 'm1',
			content: '旧记忆',
			category: '其他',
			keywords: [],
			importance: 3,
			pinned: false,
			source: 'manual',
			createdAt: 1,
			updatedAt: 1,
			lastUsedAt: 0,
			useCount: 0
		});
		await kv.set('workspaces.list', [{ id: 'default', name: '默认工作区' }]);
		await kv.set('ws:default:settings.profile', { name: '旧角色', systemPrompt: null });

		await migrateLegacyDexie(client, legacy);

		expect(await new SqliteSnapshotRepository(client, scope).count()).toBe(2);
		expect(await new SqliteWorldInfoRepository(client, scope).getAll()).toHaveLength(1);
		expect(await new SqliteMemoryRepository(client, scope).getAll()).toHaveLength(1);
		expect(await new SqliteKvRepository(client).get('workspaces.list')).toEqual([
			{ id: 'default', name: '默认工作区' }
		]);
		expect(
			await client.select('SELECT value FROM meta WHERE key = $1', ['migration.dexie.v1'])
		).toEqual([{ value: 'complete' }]);

		await migrateLegacyDexie(client, legacy);
		expect(await new SqliteSnapshotRepository(client, scope).count()).toBe(2);
	});

	it('最终切换失败时 live 表保持为空，旧 IndexedDB 不受影响', async () => {
		const scope = new WorkspaceScope();
		const snapshots = new SnapshotRepository(legacy, scope);
		await snapshots.addSnapshot({
			parentId: null,
			metadata: { type: 'root', desc: '根' },
			delta: null,
			timestamp: 1
		});
		const failing: SqliteClient = {
			execute: client.execute.bind(client),
			select: client.select.bind(client),
			close: client.close.bind(client),
			batch: async (statements) => {
				if (
					statements.some((statement) => statement.sql.startsWith('INSERT INTO snapshots SELECT'))
				) {
					throw new Error('模拟最终切换失败');
				}
				await client.batch(statements);
			}
		};

		await expect(migrateLegacyDexie(failing, legacy)).rejects.toThrow('模拟最终切换失败');
		expect(await new SqliteSnapshotRepository(client, scope).count()).toBe(0);
		expect(
			await client.select('SELECT value FROM meta WHERE key = $1', ['migration.dexie.v1'])
		).toEqual([]);
		expect(await snapshots.count()).toBe(1);
	});
});
