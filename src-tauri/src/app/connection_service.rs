use crate::core::error::Result;
use crate::core::types::ConnectionConfig;
use crate::infra::storage::database::Database;
use crate::infra::storage::connection_repo::ConnectionRepo;
use crate::infra::storage::resource_repo::ResourceKind;
use crate::app::resource_service::ResourceService;
use serde_json::Value;

pub struct ConnectionService;

impl ConnectionService {
    pub fn list_connections(db: &Database) -> Result<Vec<ConnectionConfig>> {
        ConnectionRepo::list(db)
    }

    pub fn save_connection(db: &Database, config: &ConnectionConfig) -> Result<()> {
        ConnectionRepo::save(db, config)?;
        // 最佳努力登记为统一资源（失败不影响主流程）
        let meta: Value = serde_json::from_str(&config.config_json).unwrap_or(Value::Object(Default::default()));
        if let Err(e) = ResourceService::register(
            db,
            ResourceKind::Connection,
            &config.id,
            &config.name,
            serde_json::json!({
                "type": config.connection_type,
                "host": meta.get("host"),
                "username": meta.get("username"),
                "port": meta.get("port"),
            }),
        ) {
            tracing::warn!("[connection] 登记资源失败（不影响保存）: {}", e);
        }
        Ok(())
    }

    pub fn delete_connection(db: &Database, id: &str) -> Result<()> {
        ConnectionRepo::delete(db, id)
    }

    pub fn get_connection(db: &Database, id: &str) -> Result<Option<ConnectionConfig>> {
        ConnectionRepo::get_by_id(db, id)
    }
}
