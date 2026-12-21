import { DatabaseSync } from 'node:sqlite';
import type { SqliteClient, SqlStatement } from './sqlite-client';

function bindValue(value: unknown): string | number | bigint | null | Uint8Array {
	if (value === null || value === undefined) return null;
	if (typeof value === 'boolean') return value ? 1 : 0;
	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') {
		return value;
	}
	if (value instanceof Uint8Array) return value;
	throw new Error(`不支持的 SQLite 参数类型：${typeof value}`);
}

/** Vitest 用真实 SQLite 客户端，与 Tauri 客户端共享同一套 SQL。 */
export class NodeSqliteClient implements SqliteClient {
	private readonly database: DatabaseSync;

	constructor() {
		this.database = new DatabaseSync(':memory:');
		this.database.exec(`
CREATE TABLE snapshots (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  parent_id TEXT,
  timestamp INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  delta_json TEXT NOT NULL
);
CREATE INDEX idx_snapshots_workspace ON snapshots(workspace_id);
CREATE INDEX idx_snapshots_parent ON snapshots(workspace_id, parent_id, timestamp);
CREATE INDEX idx_snapshots_timestamp ON snapshots(timestamp);
CREATE TABLE world_info (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  priority INTEGER NOT NULL,
  data_json TEXT NOT NULL
);
CREATE INDEX idx_world_info_workspace ON world_info(workspace_id);
CREATE TABLE memories (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  pinned INTEGER NOT NULL,
  category TEXT NOT NULL,
  data_json TEXT NOT NULL
);
CREATE INDEX idx_memories_workspace ON memories(workspace_id);
CREATE INDEX idx_memories_pinned ON memories(workspace_id, pinned);
CREATE INDEX idx_memories_category ON memories(workspace_id, category);
CREATE TABLE kv (key TEXT PRIMARY KEY, value_json TEXT);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
	}

	async execute(sql: string, values: unknown[] = []): Promise<{ rowsAffected: number }> {
		const result = this.database
			.prepare(sql.replace(/\$(\d+)/g, '?'))
			.run(...values.map(bindValue));
		return { rowsAffected: Number(result.changes) };
	}

	async select<T>(sql: string, values: unknown[] = []): Promise<T[]> {
		return this.database.prepare(sql.replace(/\$(\d+)/g, '?')).all(...values.map(bindValue)) as T[];
	}

	async batch(statements: readonly SqlStatement[]): Promise<void> {
		this.database.exec('BEGIN');
		try {
			for (const statement of statements) {
				this.database
					.prepare(statement.sql.replace(/\$(\d+)/g, '?'))
					.run(...(statement.values ?? []).map(bindValue));
			}
			this.database.exec('COMMIT');
		} catch (error) {
			this.database.exec('ROLLBACK');
			throw error;
		}
	}

	async close(): Promise<void> {
		this.database.close();
	}
}
