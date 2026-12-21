use serde::Deserialize;
use serde_json::Value as JsonValue;
use sqlx::Sqlite;
use sqlx::{Acquire, Executor};
use tauri::{AppHandle, Manager};
use tauri_plugin_sql::{DbInstances, DbPool};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlStatement {
    pub sql: String,
    #[serde(default)]
    pub values: Vec<JsonValue>,
}

/// 在单个 SQLite 连接上执行一批写入，任一步失败都会回滚。
#[tauri::command]
pub async fn sqlite_batch(
    app: AppHandle,
    db: String,
    statements: Vec<SqlStatement>,
) -> Result<(), String> {
    let instances = app.state::<DbInstances>();
    let guard = instances.0.read().await;
    let pool = match guard.get(&db) {
        Some(DbPool::Sqlite(pool)) => pool,
        None => return Err(format!("数据库尚未加载：{db}")),
    };
    let mut connection = pool.acquire().await.map_err(|err| err.to_string())?;
    let mut transaction = connection.begin().await.map_err(|err| err.to_string())?;
    for statement in statements {
        let mut query = sqlx::query::<Sqlite>(&statement.sql);
        for value in statement.values {
            query = match value {
                JsonValue::Null => query.bind(None::<String>),
                JsonValue::Bool(value) => query.bind(value),
                JsonValue::Number(value) => query.bind(value.as_f64().unwrap_or_default()),
                JsonValue::String(value) => query.bind(value),
                other => query.bind(other.to_string()),
            };
        }
        transaction.execute(query).await.map_err(|err| err.to_string())?;
    }
    transaction.commit().await.map_err(|err| err.to_string())?;
    Ok(())
}

pub fn plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R, Option<tauri_plugin_sql::PluginConfig>> {
    tauri_plugin_sql::Builder::default()
        .add_migrations(
            "sqlite:cosbox.db",
            vec![tauri_plugin_sql::Migration {
                version: 1,
                description: "create_cosbox_storage",
                sql: r#"
CREATE TABLE IF NOT EXISTS snapshots (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  parent_id TEXT,
  timestamp INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  delta_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_snapshots_workspace ON snapshots(workspace_id);
CREATE INDEX IF NOT EXISTS idx_snapshots_parent ON snapshots(workspace_id, parent_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_snapshots_timestamp ON snapshots(timestamp);

CREATE TABLE IF NOT EXISTS world_info (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  priority INTEGER NOT NULL,
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_world_info_workspace ON world_info(workspace_id);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  pinned INTEGER NOT NULL,
  category TEXT NOT NULL,
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memories_workspace ON memories(workspace_id);
CREATE INDEX IF NOT EXISTS idx_memories_pinned ON memories(workspace_id, pinned);
CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(workspace_id, category);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value_json TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
"#,
                kind: tauri_plugin_sql::MigrationKind::Up,
            }],
        )
        .build()
}
