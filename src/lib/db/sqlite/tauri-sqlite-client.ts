import type { SqliteClient, SqlStatement } from './sqlite-client';

export const SQLITE_DATABASE = 'sqlite:cosbox.db';

/** Tauri SQLite 客户端：普通 CRUD 走官方插件，批量事务走本仓库的 Rust 命令。 */
export async function openTauriSqliteClient(): Promise<SqliteClient> {
	const [{ default: Database }, { invoke }] = await Promise.all([
		import('@tauri-apps/plugin-sql'),
		import('@tauri-apps/api/core')
	]);
	const database = await Database.load(SQLITE_DATABASE);
	return {
		async execute(sql, values = []) {
			const result = await database.execute(sql, values);
			return { rowsAffected: result.rowsAffected };
		},
		async select<T>(sql: string, values: unknown[] = []): Promise<T[]> {
			return database.select<T[]>(sql, values);
		},
		async batch(statements: readonly SqlStatement[]) {
			if (statements.length === 0) return;
			await invoke<void>('sqlite_batch', {
				db: SQLITE_DATABASE,
				statements: statements.map((statement) => ({
					sql: statement.sql,
					values: statement.values ?? []
				}))
			});
		},
		async close() {
			await database.close(SQLITE_DATABASE);
		}
	};
}
