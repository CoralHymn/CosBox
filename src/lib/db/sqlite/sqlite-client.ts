export interface SqlStatement {
	sql: string;
	values?: unknown[];
}

export interface SqliteClient {
	execute(sql: string, values?: unknown[]): Promise<{ rowsAffected: number }>;
	select<T>(sql: string, values?: unknown[]): Promise<T[]>;
	batch(statements: readonly SqlStatement[]): Promise<void>;
	close(): Promise<void>;
}
