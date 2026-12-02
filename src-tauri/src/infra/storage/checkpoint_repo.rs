//! 场景检查点仓储（第四十四轮 · 刀 46）。
//!
//! 存在的理由见迁移注释（v22）：AI 直控画布 + 编辑器自动保存，而 undo 覆盖不到
//! 主题/视图/数据源/事件绑定 —— 这张表是"AI 搞砸了一键还原"的唯一落点。
//!
//! 三条读写纪律：
//! 1. **只追加**：没有 UPDATE 通路，历史版本不可被改写（审计与信任的地基）；
//! 2. **列表不带 payload**：检查点是整份场景切片，一屏列表拉全量 JSON 会拖死编辑器；
//! 3. **分池滚动裁剪**：agent / user / anchor 三池各自保留上限、互不挤占——
//!    事故复盘的主教训：旧实现全来源共享 20 条环形池，AI 长会话会把「破坏前的
//!    原始状态」挤出库，checkpoint_restore 从此 WC_CP_NOT_FOUND，只能靠
//!    `sqlite3 .recover` 从空闲页捞尸。分池后 agent 快照再多也动不了锚点分毫。

use serde::{Deserialize, Serialize};

use crate::core::automation::now_ms;
use crate::core::error::Result;
use crate::infra::storage::database::Database;

/// 分池保留上限（超出删最旧）。三池互不挤占，见文件头第 3 条纪律。
pub const KEEP_AGENT: i64 = 50;
pub const KEEP_USER: i64 = 20;
pub const KEEP_ANCHOR: i64 = 30;

/// agent 自动池覆盖的来源值，与 `src/canvasops/source.ts` 的 checkpointSourceOf()
/// 及 `scene_checkpoint_save` 的 Rust 白名单保持同族（改一边必须同步另一边，
/// vocabParity.test.ts 会锁）。
const AGENT_POOL_SOURCES: &[&str] = &["agent", "agent-api", "in-app-ai", "probe"];

/// 场景检查点。`payload` 是可回放的场景切片 JSON（见 migrations v22 注释）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneCheckpoint {
    pub id: String,
    pub scene_id: String,
    /// 人话标签（如「AI 动手前 · canvas_set」），UI 直接展示
    pub label: String,
    /// `agent` = AI 写动作前自动拍；`user` = 用户手动存版；
    /// `anchor` = 锚点（发布成功 / 用户显式保存 / `pin:true`），已知良好状态，
    /// 不被其他池裁剪。未知值在命令面白名单回落 `user`。
    pub source: String,
    pub payload: String,
    pub created_at: i64,
}

/// 列表视图（不含 payload）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointMeta {
    pub id: String,
    pub scene_id: String,
    pub label: String,
    pub source: String,
    pub created_at: i64,
    /// 字节数（不传内容也能让用户判断这版是否为空快照）
    pub size_bytes: i64,
}

const META_COLUMNS: &str = "id, scene_id, label, source, created_at, LENGTH(payload)";
const FULL_COLUMNS: &str = "id, scene_id, label, source, payload, created_at";

fn row_to_meta(row: &rusqlite::Row) -> rusqlite::Result<CheckpointMeta> {
    Ok(CheckpointMeta {
        id: row.get(0)?,
        scene_id: row.get(1)?,
        label: row.get(2)?,
        source: row.get(3)?,
        created_at: row.get(4)?,
        size_bytes: row.get(5)?,
    })
}

fn row_to_full(row: &rusqlite::Row) -> rusqlite::Result<SceneCheckpoint> {
    Ok(SceneCheckpoint {
        id: row.get(0)?,
        scene_id: row.get(1)?,
        label: row.get(2)?,
        source: row.get(3)?,
        payload: row.get(4)?,
        created_at: row.get(5)?,
    })
}

pub struct CheckpointRepo;

impl CheckpointRepo {
    pub fn insert(db: &Database, cp: &SceneCheckpoint) -> Result<()> {
        let conn = db.conn();
        conn.execute(
            "INSERT INTO scene_checkpoints (id, scene_id, label, source, payload, created_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            rusqlite::params![cp.id, cp.scene_id, cp.label, cp.source, cp.payload, cp.created_at],
        )?;
        Ok(())
    }

    /// 最近 N 版（新→旧），不含 payload。`source` 非空时只列该池
    /// （如 `Some("anchor")` 只看锚点）。
    pub fn list(
        db: &Database,
        scene_id: &str,
        limit: i64,
        source: Option<&str>,
    ) -> Result<Vec<CheckpointMeta>> {
        let conn = db.conn();
        // prepare/query/collect 在同一臂内完成：rusqlite params! 的临时绑定
        // 不逃逸臂作用域，天然满足借用检查（此前把参数 vec 抛出臂外 = E0597）。
        let rows = match source {
            Some(s) => {
                let mut stmt = conn.prepare(&format!(
                    "SELECT {META_COLUMNS} FROM scene_checkpoints WHERE scene_id = ?1 \
                     AND source = ?2 ORDER BY created_at DESC LIMIT ?3"
                ))?;
                let mapped = stmt.query_map(rusqlite::params![scene_id, s, limit], row_to_meta)?;
                let collected = mapped.collect::<std::result::Result<Vec<_>, _>>()?;
                collected
            }
            None => {
                let mut stmt = conn.prepare(&format!(
                    "SELECT {META_COLUMNS} FROM scene_checkpoints WHERE scene_id = ?1 \
                     ORDER BY created_at DESC LIMIT ?2"
                ))?;
                let mapped = stmt.query_map(rusqlite::params![scene_id, limit], row_to_meta)?;
                let collected = mapped.collect::<std::result::Result<Vec<_>, _>>()?;
                collected
            }
        };
        Ok(rows)
    }

    pub fn get(db: &Database, id: &str) -> Result<Option<SceneCheckpoint>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!(
            "SELECT {} FROM scene_checkpoints WHERE id = ?1",
            FULL_COLUMNS
        ))?;
        let mut rows = stmt.query_map([id], row_to_full)?;
        Ok(rows.next().transpose()?)
    }

    pub fn delete(db: &Database, id: &str) -> Result<usize> {
        let conn = db.conn();
        Ok(conn.execute("DELETE FROM scene_checkpoints WHERE id = ?1", [id])?)
    }

    /// 分池滚动裁剪：只动 `sources` 池内的行，保留最新 keep 版，返回被删数。
    /// 池隔离就是 anchor 保护的实现机制 —— agent/user 池的 WHERE 不含
    /// `'anchor'`，锚点永远不会被自动快照挤掉。
    pub fn prune_pool(db: &Database, scene_id: &str, sources: &[&str], keep: i64) -> Result<usize> {
        if sources.is_empty() {
            return Ok(0);
        }
        let n = sources.len();
        let in_list: Vec<String> = (2..=n + 1).map(|i| format!("?{i}")).collect();
        let keep_idx = n + 2;
        let sql = format!(
            "DELETE FROM scene_checkpoints WHERE scene_id = ?1 AND source IN ({}) \
             AND id NOT IN (SELECT id FROM scene_checkpoints WHERE scene_id = ?1 \
             AND source IN ({}) ORDER BY created_at DESC LIMIT ?{})",
            in_list.join(","),
            in_list.join(","),
            keep_idx
        );
        // rusqlite 没有数组绑定，动态拼占位符后手动组参数
        let owned: Vec<&str> = sources.to_vec();
        let mut params: Vec<&dyn rusqlite::ToSql> = Vec::with_capacity(n + 2);
        params.push(&scene_id);
        for s in &owned {
            params.push(s);
        }
        params.push(&keep);
        let conn = db.conn();
        Ok(conn.execute(&sql, params.as_slice())?)
    }

    /// 滚动裁剪（旧入口，兼容既有调用点）：依次裁 agent / user / anchor 三池。
    /// `keep` 只作用于 user 池；agent / anchor 池走各自固定上限。
    pub fn prune(db: &Database, scene_id: &str, keep: i64) -> Result<usize> {
        let mut removed = Self::prune_pool(db, scene_id, AGENT_POOL_SOURCES, KEEP_AGENT)?;
        removed += Self::prune_pool(db, scene_id, &["user"], keep)?;
        removed += Self::prune_pool(db, scene_id, &["anchor"], KEEP_ANCHOR)?;
        Ok(removed)
    }

    /// 存一版并顺手裁剪（业务侧主入口）。
    pub fn save(
        db: &Database,
        scene_id: &str,
        label: &str,
        source: &str,
        payload: &str,
    ) -> Result<SceneCheckpoint> {
        let cp = SceneCheckpoint {
            id: format!("cp-{}-{}", now_ms(), short_suffix()),
            scene_id: scene_id.to_string(),
            label: label.to_string(),
            source: source.to_string(),
            payload: payload.to_string(),
            created_at: now_ms(),
        };
        Self::insert(db, &cp)?;
        Self::prune(db, scene_id, KEEP_USER)?;
        Ok(cp)
    }
}

/// 无 uuid 依赖的短随机后缀（同毫秒连发防撞主键）
fn short_suffix() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);
    format!("{:08x}", nanos ^ (std::process::id() << 8))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infra::storage::{database::Database, migrations};

    fn test_db() -> Database {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        migrations::run_migrations(&mut conn).unwrap();
        Database::from_connection(conn)
    }

    #[test]
    fn save_then_get_roundtrip_keeps_payload() {
        let db = test_db();
        let cp = CheckpointRepo::save(&db, "s1", "AI 动手前 · canvas_set", "agent", r#"{"width":1920}"#).unwrap();
        let back = CheckpointRepo::get(&db, &cp.id).unwrap().expect("刚存的版本必须可读");
        assert_eq!(back.scene_id, "s1");
        assert_eq!(back.source, "agent");
        assert_eq!(back.payload, r#"{"width":1920}"#);
    }

    fn row(id: &str, scene: &str, ts: i64) -> SceneCheckpoint {
        SceneCheckpoint {
            id: id.to_string(),
            scene_id: scene.to_string(),
            label: format!("v{}", ts),
            source: "agent".to_string(),
            payload: "{}".to_string(),
            created_at: ts,
        }
    }

    #[test]
    fn list_is_newest_first_and_carries_no_payload() {
        let db = test_db();
        // 用显式时间戳插入，排序断言不依赖毫秒抖动
        CheckpointRepo::insert(&db, &row("a", "s1", 1_000)).unwrap();
        CheckpointRepo::insert(&db, &row("b", "s1", 1_002)).unwrap();
        CheckpointRepo::insert(&db, &row("c", "s1", 1_001)).unwrap();
        let rows = CheckpointRepo::list(&db, "s1", 10, None).unwrap();
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0].id, "b");
        assert_eq!(rows[2].id, "a");
        // 列表结构里根本没有 payload 字段；size_bytes 是唯一能带出的体积信息
        assert_eq!(rows[0].size_bytes, 2);
    }

    #[test]
    fn list_source_filter_only_returns_that_pool() {
        let db = test_db();
        CheckpointRepo::insert(&db, &row("a1", "s1", 1_000)).unwrap();
        let mut anchor = row("a2", "s1", 1_001);
        anchor.source = "anchor".to_string();
        CheckpointRepo::insert(&db, &anchor).unwrap();
        CheckpointRepo::insert(&db, &row("a3", "s1", 1_002)).unwrap();

        assert_eq!(CheckpointRepo::list(&db, "s1", 100, None).unwrap().len(), 3);
        let anchors = CheckpointRepo::list(&db, "s1", 100, Some("anchor")).unwrap();
        assert_eq!(anchors.len(), 1);
        assert_eq!(anchors[0].id, "a2");
        assert_eq!(CheckpointRepo::list(&db, "s1", 100, Some("agent")).unwrap().len(), 2);
    }

    #[test]
    fn prune_pools_are_independent() {
        let db = test_db();
        // agent 池 60 行 → 留 50；user 池 25 行 → 留 20；anchor 池 35 行 → 留 30
        for i in 0..60 {
            CheckpointRepo::insert(&db, &row(&format!("a{}", i), "s1", 10_000 + i)).unwrap();
        }
        for i in 0..25 {
            let mut r = row(&format!("u{}", i), "s1", 20_000 + i);
            r.source = "user".to_string();
            CheckpointRepo::insert(&db, &r).unwrap();
        }
        for i in 0..35 {
            let mut r = row(&format!("n{}", i), "s1", 30_000 + i);
            r.source = "anchor".to_string();
            CheckpointRepo::insert(&db, &r).unwrap();
        }
        CheckpointRepo::insert(&db, &row("z1", "s2", 999_999)).unwrap();

        let removed = CheckpointRepo::prune(&db, "s1", KEEP_USER).unwrap();
        assert_eq!(removed, 10 + 5 + 5);

        let left = CheckpointRepo::list(&db, "s1", 200, None).unwrap();
        assert_eq!(left.len() as i64, KEEP_AGENT + KEEP_USER + KEEP_ANCHOR);
        // 各池留下的是自己最新一批（agent: a59..a10）
        let agent_rows = CheckpointRepo::list(&db, "s1", 1, Some("agent")).unwrap();
        assert_eq!(agent_rows[0].id, "a59");
        // 跨场景隔离不受分池影响
        assert_eq!(CheckpointRepo::list(&db, "s2", 100, None).unwrap().len(), 1);
    }

    /// 事故回归锁：agent 池打满后继续 save，锚点一条都不能被挤掉。
    /// 旧实现（全来源共享 20 条环形池）下此用例必红 —— 那正是
    /// checkpoint_restore 报 WC_CP_NOT_FOUND、只能 .recover 捞尸的元凶。
    #[test]
    fn anchor_survives_agent_pool_churn() {
        let db = test_db();
        for i in 0..5 {
            let mut r = row(&format!("n{}", i), "s1", 1_000 + i);
            r.source = "anchor".to_string();
            CheckpointRepo::insert(&db, &r).unwrap();
        }
        for i in 0..60 {
            CheckpointRepo::save(&db, "s1", &format!("v{i}"), "agent", "{}").unwrap();
        }
        assert_eq!(CheckpointRepo::list(&db, "s1", 200, Some("anchor")).unwrap().len(), 5);
        assert_eq!(
            CheckpointRepo::list(&db, "s1", 200, Some("agent")).unwrap().len() as i64,
            KEEP_AGENT
        );
    }

    #[test]
    fn missing_id_reads_none_instead_of_erroring() {
        let db = test_db();
        assert!(CheckpointRepo::get(&db, "nope").unwrap().is_none());
    }
}
