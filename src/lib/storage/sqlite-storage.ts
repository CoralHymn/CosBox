import { getDb, type CosBoxDatabase } from '../db/schema';
import { DATA_BANK_DOCUMENTS_KEY } from '../db/data-bank-repo';
import { WorkspaceScope } from '../db/workspace-scope';
import type { WorkspaceData } from '../import-export/workspace';
import { WORKSPACE_BACKGROUND_KEY } from '../stores/settings.svelte';
import { DEFAULT_WORKSPACE_BACKGROUND, normalizeWorkspaceBackground } from '../theme/theme';
import {
	SqliteKvRepository,
	SqliteMemoryRepository,
	SqliteSnapshotRepository,
	SqliteWorldInfoRepository
} from '../db/sqlite/sqlite-repositories';
import type { SqliteClient, SqlStatement } from '../db/sqlite/sqlite-client';
import { openTauriSqliteClient } from '../db/sqlite/tauri-sqlite-client';
import type { AppStorage } from './storage-provider';
import { getStorageMarkerVersion } from '../platform/storage';

const MIGRATION_KEY = 'migration.dexie.v1';
const BATCH_SIZE = 200;

function json(value: unknown): string {
	const text = JSON.stringify(value);
	if (text === undefined) throw new Error('值无法序列化为 JSON');
	return text;
}

function placeholders(start: number, count: number): string[] {
	return Array.from({ length: count }, (_, index) => `$${start + index}`);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
	const result: T[][] = [];
	for (let index = 0; index < items.length; index += size) {
		result.push(items.slice(index, index + size));
	}
	return result;
}

async function tableCount(client: SqliteClient, table: string): Promise<number> {
	const rows = await client.select<{ count: number }>(`SELECT count(*) as count FROM ${table}`);
	return Number(rows[0]?.count ?? 0);
}

export async function migrateLegacyDexie(
	client: SqliteClient,
	legacy: CosBoxDatabase = getDb()
): Promise<void> {
	const marker = await client.select<{ value: string }>('SELECT value FROM meta WHERE key = $1', [
		MIGRATION_KEY
	]);
	if (marker[0]?.value === 'complete') return;

	const liveCounts = await Promise.all([
		tableCount(client, 'snapshots'),
		tableCount(client, 'world_info'),
		tableCount(client, 'memories'),
		tableCount(client, 'kv')
	]);
	if (liveCounts.some((count) => count > 0)) {
		throw new Error('SQLite 已有数据但迁移标记缺失，已停止自动迁移以避免覆盖');
	}

	await legacy.open();
	const [snapshotCount, worldInfoCount, memoryCount, kvCount] = await Promise.all([
		legacy.snapshots.count(),
		legacy.worldInfo.count(),
		legacy.memories.count(),
		legacy.kv.count()
	]);

	await client.batch([
		{
			sql: 'CREATE TABLE IF NOT EXISTS stage_snapshots (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, parent_id TEXT, timestamp INTEGER NOT NULL, metadata_json TEXT NOT NULL, delta_json TEXT NOT NULL)'
		},
		{
			sql: 'CREATE TABLE IF NOT EXISTS stage_world_info (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, priority INTEGER NOT NULL, data_json TEXT NOT NULL)'
		},
		{
			sql: 'CREATE TABLE IF NOT EXISTS stage_memories (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, pinned INTEGER NOT NULL, category TEXT NOT NULL, data_json TEXT NOT NULL)'
		},
		{ sql: 'CREATE TABLE IF NOT EXISTS stage_kv (key TEXT PRIMARY KEY, value_json TEXT)' },
		{ sql: 'DELETE FROM stage_snapshots' },
		{ sql: 'DELETE FROM stage_world_info' },
		{ sql: 'DELETE FROM stage_memories' },
		{ sql: 'DELETE FROM stage_kv' }
	]);

	let copiedSnapshots = 0;
	for (let offset = 0; offset < snapshotCount; offset += BATCH_SIZE) {
		const rows = await legacy.snapshots.orderBy(':id').offset(offset).limit(BATCH_SIZE).toArray();
		const statements: SqlStatement[] = [];
		for (const group of chunks(rows, 100)) {
			const values: unknown[] = [];
			const tuples: string[] = [];
			for (const node of group) {
				const start = values.length;
				tuples.push(`(${placeholders(start + 1, 6).join(',')})`);
				values.push(
					node.id,
					node.workspaceId ?? 'default',
					node.parentId,
					node.timestamp,
					json(node.metadata),
					json(node.delta)
				);
			}
			statements.push({
				sql: `INSERT INTO stage_snapshots (id, workspace_id, parent_id, timestamp, metadata_json, delta_json) VALUES ${tuples.join(',')}`,
				values
			});
		}
		await client.batch(statements);
		copiedSnapshots += rows.length;
	}

	let copiedWorldInfo = 0;
	for (let offset = 0; offset < worldInfoCount; offset += BATCH_SIZE) {
		const rows = await legacy.worldInfo.orderBy(':id').offset(offset).limit(BATCH_SIZE).toArray();
		const statements: SqlStatement[] = [];
		for (const group of chunks(rows, 100)) {
			const values: unknown[] = [];
			const tuples: string[] = [];
			for (const entry of group) {
				const start = values.length;
				tuples.push(`(${placeholders(start + 1, 4).join(',')})`);
				values.push(entry.id, entry.workspaceId ?? 'default', entry.priority, json(entry));
			}
			statements.push({
				sql: `INSERT INTO stage_world_info (id, workspace_id, priority, data_json) VALUES ${tuples.join(',')}`,
				values
			});
		}
		await client.batch(statements);
		copiedWorldInfo += rows.length;
	}

	let copiedMemories = 0;
	for (let offset = 0; offset < memoryCount; offset += BATCH_SIZE) {
		const rows = await legacy.memories.orderBy(':id').offset(offset).limit(BATCH_SIZE).toArray();
		const statements: SqlStatement[] = [];
		for (const group of chunks(rows, 100)) {
			const values: unknown[] = [];
			const tuples: string[] = [];
			for (const entry of group) {
				const start = values.length;
				tuples.push(`(${placeholders(start + 1, 5).join(',')})`);
				values.push(
					entry.id,
					entry.workspaceId ?? 'default',
					entry.pinned ? 1 : 0,
					entry.category,
					json(entry)
				);
			}
			statements.push({
				sql: `INSERT INTO stage_memories (id, workspace_id, pinned, category, data_json) VALUES ${tuples.join(',')}`,
				values
			});
		}
		await client.batch(statements);
		copiedMemories += rows.length;
	}

	let copiedKv = 0;
	for (let offset = 0; offset < kvCount; offset += BATCH_SIZE) {
		const rows = await legacy.kv.orderBy('key').offset(offset).limit(BATCH_SIZE).toArray();
		const statements: SqlStatement[] = [];
		for (const group of chunks(rows, 100)) {
			const values: unknown[] = [];
			const tuples: string[] = [];
			for (const record of group) {
				const start = values.length;
				tuples.push(`(${placeholders(start + 1, 2).join(',')})`);
				values.push(record.key, record.value === undefined ? null : json(record.value));
			}
			statements.push({
				sql: `INSERT INTO stage_kv (key, value_json) VALUES ${tuples.join(',')}`,
				values
			});
		}
		await client.batch(statements);
		copiedKv += rows.length;
	}

	const stagedCounts = await Promise.all([
		tableCount(client, 'stage_snapshots'),
		tableCount(client, 'stage_world_info'),
		tableCount(client, 'stage_memories'),
		tableCount(client, 'stage_kv')
	]);
	if (
		copiedSnapshots !== snapshotCount ||
		copiedWorldInfo !== worldInfoCount ||
		copiedMemories !== memoryCount ||
		copiedKv !== kvCount ||
		stagedCounts[0] !== snapshotCount ||
		stagedCounts[1] !== worldInfoCount ||
		stagedCounts[2] !== memoryCount ||
		stagedCounts[3] !== kvCount
	) {
		throw new Error('旧数据迁移数量校验失败，已保留原 IndexedDB 数据');
	}

	await client.batch([
		{
			sql: 'INSERT INTO snapshots SELECT id, workspace_id, parent_id, timestamp, metadata_json, delta_json FROM stage_snapshots'
		},
		{
			sql: 'INSERT INTO world_info SELECT id, workspace_id, priority, data_json FROM stage_world_info'
		},
		{
			sql: 'INSERT INTO memories SELECT id, workspace_id, pinned, category, data_json FROM stage_memories'
		},
		{ sql: 'INSERT INTO kv SELECT key, value_json FROM stage_kv' },
		{
			sql: 'INSERT INTO meta (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
			values: [MIGRATION_KEY, 'complete']
		},
		{ sql: 'DROP TABLE stage_snapshots' },
		{ sql: 'DROP TABLE stage_world_info' },
		{ sql: 'DROP TABLE stage_memories' },
		{ sql: 'DROP TABLE stage_kv' }
	]);
}

export function restoreStatements(data: WorkspaceData, workspaceId: string): SqlStatement[] {
	const statements: SqlStatement[] = [
		{ sql: 'DELETE FROM snapshots WHERE workspace_id = $1', values: [workspaceId] },
		{ sql: 'DELETE FROM world_info WHERE workspace_id = $1', values: [workspaceId] },
		{ sql: 'DELETE FROM memories WHERE workspace_id = $1', values: [workspaceId] }
	];
	for (const group of chunks(data.snapshots, 100)) {
		const values: unknown[] = [];
		const tuples: string[] = [];
		for (const node of group) {
			const start = values.length;
			tuples.push(`(${placeholders(start + 1, 6).join(',')})`);
			values.push(
				node.id,
				workspaceId,
				node.parentId,
				node.timestamp,
				json(node.metadata),
				json(node.delta)
			);
		}
		statements.push({
			sql: `INSERT INTO snapshots (id, workspace_id, parent_id, timestamp, metadata_json, delta_json) VALUES ${tuples.join(',')}`,
			values
		});
	}
	for (const group of chunks(data.worldInfo, 100)) {
		const values: unknown[] = [];
		const tuples: string[] = [];
		for (const entry of group) {
			const start = values.length;
			tuples.push(`(${placeholders(start + 1, 4).join(',')})`);
			values.push(entry.id, workspaceId, entry.priority, json({ ...entry, workspaceId }));
		}
		statements.push({
			sql: `INSERT INTO world_info (id, workspace_id, priority, data_json) VALUES ${tuples.join(',')}`,
			values
		});
	}
	for (const group of chunks(data.memories ?? [], 100)) {
		const values: unknown[] = [];
		const tuples: string[] = [];
		for (const entry of group) {
			const start = values.length;
			tuples.push(`(${placeholders(start + 1, 5).join(',')})`);
			values.push(
				entry.id,
				workspaceId,
				entry.pinned ? 1 : 0,
				entry.category,
				json({ ...entry, workspaceId })
			);
		}
		statements.push({
			sql: `INSERT INTO memories (id, workspace_id, pinned, category, data_json) VALUES ${tuples.join(',')}`,
			values
		});
	}
	const prefix = `ws:${workspaceId}:`;
	const kvValues: Array<[string, unknown]> = [
		[`${prefix}settings.profile`, data.profile],
		[`${prefix}settings.developer`, data.developerMode],
		[`${prefix}config.overrides`, data.config],
		[
			`${prefix}${WORKSPACE_BACKGROUND_KEY}`,
			normalizeWorkspaceBackground(data.background ?? DEFAULT_WORKSPACE_BACKGROUND)
		]
	];
	if (data.dataBank !== undefined) {
		kvValues.push([`${prefix}${DATA_BANK_DOCUMENTS_KEY}`, data.dataBank]);
	}
	for (const [key, value] of kvValues) {
		statements.push({
			sql: 'INSERT INTO kv (key, value_json) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
			values: [key, json(value)]
		});
	}
	statements.push({ sql: 'DELETE FROM kv WHERE key = $1', values: [`${prefix}context.usage`] });
	if (data.dataBank === undefined) {
		statements.push({
			sql: 'DELETE FROM kv WHERE key = $1',
			values: [`${prefix}${DATA_BANK_DOCUMENTS_KEY}`]
		});
	}
	if (data.headId === null) {
		statements.push({ sql: 'DELETE FROM kv WHERE key = $1', values: [`${prefix}lastHeadId`] });
	} else {
		statements.push({
			sql: 'INSERT INTO kv (key, value_json) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
			values: [`${prefix}lastHeadId`, json(data.headId)]
		});
	}
	return statements;
}

/** Tauri 后端：SQLite + 旧 IndexedDB 分段迁移，迁移期间不删除旧库。 */
export async function openSqliteStorage(scope: WorkspaceScope): Promise<AppStorage> {
	const client = await openTauriSqliteClient();
	if ((await getStorageMarkerVersion()) === 'cosbox-storage-v2') {
		const migrated = await client.select<{ value: string }>(
			'SELECT value FROM meta WHERE key = $1',
			[MIGRATION_KEY]
		);
		if (migrated[0]?.value !== 'complete') {
			throw new Error('检测到 SQLite 存档标记存在但迁移记录缺失，已停止用旧 IndexedDB 自动复活');
		}
	}
	await migrateLegacyDexie(client);
	const kv = new SqliteKvRepository(client);
	const snapshots = new SqliteSnapshotRepository(client, scope);
	const worldInfo = new SqliteWorldInfoRepository(client, scope);
	const memories = new SqliteMemoryRepository(client, scope);
	return {
		kind: 'sqlite',
		kv,
		snapshots,
		worldInfo,
		memories,
		async init() {},
		async restoreWorkspaceData(data: WorkspaceData, workspaceId: string) {
			await client.batch(restoreStatements(data, workspaceId));
		}
	};
}
