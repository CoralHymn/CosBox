import { SnapshotError, StorageError } from '../../core/errors';
import { clonePlain } from '../../core/clone';
import {
	chainToRoot,
	getBranchTips,
	rebuildFromNodes,
	type RebuildResult
} from '../../core/snapshot';
import { createInitialState } from '../../core/state';
import type {
	BranchSummary,
	SnapshotDelta,
	SnapshotMetadata,
	SnapshotNode,
	WorldInfoEntry
} from '../../core/types';
import type { MemoryEntry } from '../../memory/types';
import { newId } from '../../utils/id';
import type { KvStore, MemoryStore, SnapshotStore, WorldInfoStore } from '../repository';
import type { KvRecord } from '../schema';
import { WorkspaceScope } from '../workspace-scope';
import type { SqliteClient, SqlStatement } from './sqlite-client';

function storageError(message: string, cause: unknown): StorageError {
	return new StorageError(message, { cause });
}

function parseJson<T>(text: string, message: string): T {
	try {
		return JSON.parse(text) as T;
	} catch (err) {
		throw storageError(message, err);
	}
}

function stringify(value: unknown, message: string): string {
	try {
		const text = JSON.stringify(clonePlain(value));
		if (text === undefined) throw new Error('值无法序列化为 JSON');
		return text;
	} catch (err) {
		throw storageError(message, err);
	}
}

function placeholders(start: number, count: number): string[] {
	return Array.from({ length: count }, (_, index) => `$${start + index}`);
}

function chunk<T>(items: readonly T[], size: number): T[][] {
	const result: T[][] = [];
	for (let index = 0; index < items.length; index += size) {
		result.push(items.slice(index, index + size));
	}
	return result;
}

interface SnapshotRow {
	id: string;
	workspace_id: string;
	parent_id: string | null;
	timestamp: number;
	metadata_json: string;
	delta_json: string;
}

interface WorldInfoRow {
	id: string;
	workspace_id: string;
	data_json: string;
}

interface MemoryRow {
	id: string;
	workspace_id: string;
	data_json: string;
}

interface KvRow {
	key: string;
	value_json: string | null;
}

function snapshotFromRow(row: SnapshotRow): SnapshotNode {
	return {
		id: row.id,
		workspaceId: row.workspace_id,
		timestamp: row.timestamp,
		parentId: row.parent_id,
		metadata: parseJson<SnapshotMetadata>(row.metadata_json, '快照元信息解析失败'),
		delta: parseJson<SnapshotDelta>(row.delta_json, '快照增量解析失败')
	};
}

export class SqliteKvRepository implements KvStore {
	constructor(private readonly client: SqliteClient) {}

	async get<T>(key: string): Promise<T | undefined> {
		try {
			const rows = await this.client.select<KvRow>('SELECT value_json FROM kv WHERE key = $1', [
				key
			]);
			const row = rows[0];
			if (row === undefined || row.value_json === null) return undefined;
			return parseJson<T>(row.value_json, `设置解析失败：${key}`);
		} catch (err) {
			if (err instanceof StorageError) throw err;
			throw storageError(`读取设置失败：${key}`, err);
		}
	}

	async set<T>(key: string, value: T): Promise<void> {
		const text = value === undefined ? null : stringify(value, `设置序列化失败：${key}`);
		try {
			await this.client.execute(
				'INSERT INTO kv (key, value_json) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
				[key, text]
			);
		} catch (err) {
			throw storageError(`保存设置失败：${key}`, err);
		}
	}

	async remove(key: string): Promise<void> {
		try {
			await this.client.execute('DELETE FROM kv WHERE key = $1', [key]);
		} catch (err) {
			throw storageError(`删除设置失败：${key}`, err);
		}
	}

	async getAll(): Promise<KvRecord[]> {
		try {
			const rows = await this.client.select<KvRow>('SELECT key, value_json FROM kv ORDER BY rowid');
			return rows.map((row) => ({
				key: row.key,
				value: row.value_json === null ? undefined : parseJson(row.value_json, '设置解析失败')
			}));
		} catch (err) {
			throw storageError('读取全部设置失败', err);
		}
	}

	async getAllWithPrefix(prefix: string): Promise<KvRecord[]> {
		try {
			const rows = await this.client.select<KvRow>(
				'SELECT key, value_json FROM kv WHERE substr(key, 1, length($1)) = $2 ORDER BY rowid',
				[prefix, prefix]
			);
			return rows.map((row) => ({
				key: row.key,
				value: row.value_json === null ? undefined : parseJson(row.value_json, '设置解析失败')
			}));
		} catch (err) {
			throw storageError('按前缀读取设置失败', err);
		}
	}

	async removeByPrefix(prefix: string): Promise<void> {
		try {
			await this.client.execute('DELETE FROM kv WHERE substr(key, 1, length($1)) = $2', [
				prefix,
				prefix
			]);
		} catch (err) {
			throw storageError('按前缀删除设置失败', err);
		}
	}
}

export class SqliteSnapshotRepository implements SnapshotStore {
	constructor(
		private readonly client: SqliteClient,
		private readonly scope: WorkspaceScope = new WorkspaceScope()
	) {}

	async addSnapshot(input: {
		parentId: string | null;
		metadata: SnapshotMetadata;
		delta: SnapshotDelta;
		timestamp?: number;
	}): Promise<SnapshotNode> {
		const node: SnapshotNode = {
			id: newId(),
			workspaceId: this.scope.get(),
			timestamp: input.timestamp ?? Date.now(),
			parentId: input.parentId,
			metadata: { ...input.metadata },
			delta: input.delta
		};
		try {
			const metadata = stringify(node.metadata, '快照元信息序列化失败');
			const delta = stringify(node.delta, '快照增量序列化失败');
			const result =
				node.parentId === null
					? await this.client.execute(
							'INSERT INTO snapshots (id, workspace_id, parent_id, timestamp, metadata_json, delta_json) VALUES ($1, $2, $3, $4, $5, $6)',
							[node.id, node.workspaceId, null, node.timestamp, metadata, delta]
						)
					: await this.client.execute(
							`INSERT INTO snapshots (id, workspace_id, parent_id, timestamp, metadata_json, delta_json)
							 SELECT $1, $2, $3, $4, $5, $6
							 WHERE EXISTS (SELECT 1 FROM snapshots WHERE id = $7 AND workspace_id = $8)`,
							[
								node.id,
								node.workspaceId,
								node.parentId,
								node.timestamp,
								metadata,
								delta,
								node.parentId,
								node.workspaceId
							]
						);
			if (result.rowsAffected === 0) {
				throw new SnapshotError(`父快照不存在：${node.parentId}`);
			}
			return node;
		} catch (err) {
			if (err instanceof SnapshotError) throw err;
			throw storageError('写入快照失败', err);
		}
	}

	async getNode(id: string): Promise<SnapshotNode | undefined> {
		try {
			const rows = await this.client.select<SnapshotRow>(
				'SELECT * FROM snapshots WHERE id = $1 AND workspace_id = $2',
				[id, this.scope.get()]
			);
			const row = rows[0];
			return row === undefined ? undefined : snapshotFromRow(row);
		} catch (err) {
			throw storageError('读取快照失败', err);
		}
	}

	async getAll(workspaceId = this.scope.get()): Promise<SnapshotNode[]> {
		try {
			const rows = await this.client.select<SnapshotRow>(
				'SELECT * FROM snapshots WHERE workspace_id = $1 ORDER BY rowid',
				[workspaceId]
			);
			return rows.map(snapshotFromRow);
		} catch (err) {
			throw storageError('读取快照列表失败', err);
		}
	}

	async getChildren(parentId: string): Promise<SnapshotNode[]> {
		try {
			const rows = await this.client.select<SnapshotRow>(
				'SELECT * FROM snapshots WHERE workspace_id = $1 AND parent_id = $2',
				[this.scope.get(), parentId]
			);
			return rows
				.map(snapshotFromRow)
				.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
		} catch (err) {
			throw storageError('读取子快照失败', err);
		}
	}

	async updateNode(node: SnapshotNode): Promise<void> {
		try {
			await this.client.execute(
				`INSERT INTO snapshots (id, workspace_id, parent_id, timestamp, metadata_json, delta_json)
				 VALUES ($1, $2, $3, $4, $5, $6)
				 ON CONFLICT(id) DO UPDATE SET workspace_id = excluded.workspace_id, parent_id = excluded.parent_id,
				 timestamp = excluded.timestamp, metadata_json = excluded.metadata_json, delta_json = excluded.delta_json`,
				[
					node.id,
					node.workspaceId ?? this.scope.get(),
					node.parentId,
					node.timestamp,
					stringify(node.metadata, '快照元信息序列化失败'),
					stringify(node.delta, '快照增量序列化失败')
				]
			);
		} catch (err) {
			throw storageError('更新快照失败', err);
		}
	}

	async removeMany(ids: readonly string[]): Promise<void> {
		if (ids.length === 0) return;
		try {
			await this.client.batch(
				chunk([...ids], 500).map((group) => ({
					sql: `DELETE FROM snapshots WHERE id IN (${placeholders(1, group.length).join(',')})`,
					values: group
				}))
			);
		} catch (err) {
			throw storageError('删除快照失败', err);
		}
	}

	async count(workspaceId = this.scope.get()): Promise<number> {
		try {
			const rows = await this.client.select<{ count: number }>(
				'SELECT count(*) as count FROM snapshots WHERE workspace_id = $1',
				[workspaceId]
			);
			return Number(rows[0]?.count ?? 0);
		} catch (err) {
			throw storageError('统计快照失败', err);
		}
	}

	async clearAll(workspaceId = this.scope.get()): Promise<void> {
		try {
			await this.client.execute('DELETE FROM snapshots WHERE workspace_id = $1', [workspaceId]);
		} catch (err) {
			throw storageError('清空快照失败', err);
		}
	}

	async bulkAdd(nodes: readonly SnapshotNode[], workspaceId = this.scope.get()): Promise<void> {
		if (nodes.length === 0) return;
		try {
			const statements: SqlStatement[] = [];
			for (const group of chunk(nodes, 100)) {
				const values: unknown[] = [];
				const tuples: string[] = [];
				for (const node of group) {
					const offset = values.length;
					tuples.push(`(${placeholders(offset + 1, 6).join(',')})`);
					values.push(
						node.id,
						workspaceId,
						node.parentId,
						node.timestamp,
						stringify(node.metadata, '快照元信息序列化失败'),
						stringify(node.delta, '快照增量序列化失败')
					);
				}
				statements.push({
					sql: `INSERT INTO snapshots (id, workspace_id, parent_id, timestamp, metadata_json, delta_json) VALUES ${tuples.join(',')}`,
					values
				});
			}
			await this.client.batch(statements);
		} catch (err) {
			throw storageError('导入快照失败', err);
		}
	}

	async getBranches(workspaceId = this.scope.get()): Promise<BranchSummary[]> {
		return getBranchTips(await this.getAll(workspaceId));
	}

	async rebuildState(targetId: string): Promise<RebuildResult> {
		const nodes = await this.getAll();
		const map = new Map(nodes.map((node) => [node.id, node]));
		if (!map.has(targetId)) throw new SnapshotError(`快照不存在：${targetId}`);
		return rebuildFromNodes(map, targetId, createInitialState());
	}

	async checkout(targetId: string): Promise<RebuildResult> {
		return this.rebuildState(targetId);
	}

	async chainOf(targetId: string): Promise<SnapshotNode[]> {
		return chainToRoot(new Map((await this.getAll()).map((node) => [node.id, node])), targetId);
	}
}

export class SqliteWorldInfoRepository implements WorldInfoStore {
	constructor(
		private readonly client: SqliteClient,
		private readonly scope: WorkspaceScope = new WorkspaceScope()
	) {}

	async getAll(workspaceId = this.scope.get()): Promise<WorldInfoEntry[]> {
		try {
			const rows = await this.client.select<WorldInfoRow>(
				'SELECT * FROM world_info WHERE workspace_id = $1 ORDER BY rowid',
				[workspaceId]
			);
			return rows.map((row) => ({
				...parseJson<WorldInfoEntry>(row.data_json, '世界信息解析失败'),
				workspaceId: row.workspace_id
			}));
		} catch (err) {
			throw storageError('读取世界信息失败', err);
		}
	}

	async upsert(entry: WorldInfoEntry): Promise<void> {
		await this.bulkPut([entry]);
	}

	async bulkPut(entries: readonly WorldInfoEntry[], workspaceId = this.scope.get()): Promise<void> {
		if (entries.length === 0) return;
		try {
			const statements: SqlStatement[] = [];
			for (const group of chunk(entries, 100)) {
				const values: unknown[] = [];
				const tuples: string[] = [];
				for (const entry of group) {
					const offset = values.length;
					tuples.push(`(${placeholders(offset + 1, 4).join(',')})`);
					values.push(
						entry.id,
						workspaceId,
						entry.priority,
						stringify({ ...entry, workspaceId }, '世界信息序列化失败')
					);
				}
				statements.push({
					sql: `INSERT INTO world_info (id, workspace_id, priority, data_json) VALUES ${tuples.join(',')}
						ON CONFLICT(id) DO UPDATE SET workspace_id = excluded.workspace_id, priority = excluded.priority, data_json = excluded.data_json`,
					values
				});
			}
			await this.client.batch(statements);
		} catch (err) {
			throw storageError('批量保存世界信息失败', err);
		}
	}

	async remove(id: string): Promise<void> {
		try {
			await this.client.execute('DELETE FROM world_info WHERE id = $1', [id]);
		} catch (err) {
			throw storageError('删除世界信息失败', err);
		}
	}

	async clear(workspaceId = this.scope.get()): Promise<void> {
		try {
			await this.client.execute('DELETE FROM world_info WHERE workspace_id = $1', [workspaceId]);
		} catch (err) {
			throw storageError('清空世界信息失败', err);
		}
	}
}

export class SqliteMemoryRepository implements MemoryStore {
	constructor(
		private readonly client: SqliteClient,
		private readonly scope: WorkspaceScope = new WorkspaceScope()
	) {}

	async getAll(workspaceId = this.scope.get()): Promise<MemoryEntry[]> {
		try {
			const rows = await this.client.select<MemoryRow>(
				'SELECT * FROM memories WHERE workspace_id = $1 ORDER BY rowid',
				[workspaceId]
			);
			return rows.map((row) => ({
				...parseJson<MemoryEntry>(row.data_json, '记忆解析失败'),
				workspaceId: row.workspace_id
			}));
		} catch (err) {
			throw storageError('读取记忆失败', err);
		}
	}

	async upsert(entry: MemoryEntry): Promise<void> {
		await this.bulkPut([entry]);
	}

	async bulkPut(
		entries: ReadonlyArray<MemoryEntry>,
		workspaceId = this.scope.get()
	): Promise<void> {
		if (entries.length === 0) return;
		try {
			const statements: SqlStatement[] = [];
			for (const group of chunk(entries, 100)) {
				const values: unknown[] = [];
				const tuples: string[] = [];
				for (const entry of group) {
					const offset = values.length;
					tuples.push(`(${placeholders(offset + 1, 5).join(',')})`);
					values.push(
						entry.id,
						workspaceId,
						entry.pinned ? 1 : 0,
						entry.category,
						stringify({ ...entry, workspaceId }, '记忆序列化失败')
					);
				}
				statements.push({
					sql: `INSERT INTO memories (id, workspace_id, pinned, category, data_json) VALUES ${tuples.join(',')}
						ON CONFLICT(id) DO UPDATE SET workspace_id = excluded.workspace_id, pinned = excluded.pinned,
						category = excluded.category, data_json = excluded.data_json`,
					values
				});
			}
			await this.client.batch(statements);
		} catch (err) {
			throw storageError('批量保存记忆失败', err);
		}
	}

	async remove(id: string): Promise<void> {
		try {
			await this.client.execute('DELETE FROM memories WHERE id = $1', [id]);
		} catch (err) {
			throw storageError('删除记忆失败', err);
		}
	}

	async clear(workspaceId = this.scope.get()): Promise<void> {
		try {
			await this.client.execute('DELETE FROM memories WHERE workspace_id = $1', [workspaceId]);
		} catch (err) {
			throw storageError('清空记忆失败', err);
		}
	}
}
