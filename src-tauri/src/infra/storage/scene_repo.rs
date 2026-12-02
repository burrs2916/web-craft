use crate::core::error::{Error, Result};
use crate::core::types::{PersistedScene, SceneCategoryRust};
use crate::infra::storage::database::Database;

// ---------- scenes 表 ----------
//
// 场景身份口径（2026-11-20 · 统一收口，替代此前各路径散落的补丁）：
// 1. `scene.id` 的唯一真源是本表。同一份场景数据存在于三处（DB 行 / 磁盘快照
//    `{workdir}/.webcraft/scene.json` / 编辑器 UI 列表），任何跨边界搬运都必须验身份。
// 2. 写入二分，不存在第三种"或插或换"：`insert_new`（新身份，撞 id 即错）与
//    `update_row`（既有身份，0 行即错）。`INSERT OR REPLACE` 从本表永久退役 ——
//    它曾让任何持旧快照的调用方把已删场景原样插回（删除复活事故的根源）。
// 3. `metadata.localWorkDir` 与活场景一一对应：外部写入入口（Tauri 命令层 +
//    站点同步层）落 dir 前必须过 `ensure_workdir_free`（排除自身），被占即拒。
//    磁盘快照按目录存、不按身份存，异主快照只读不采纳（见 scene_workdir.rs）。

const SCENE_COLUMNS: &str = "id, name, description, coordinate_system, camera, bounds, \
     layers, bindings, variables, layout, editor_components, editor_layers, canvas_config, \
     global_components, views, active_view_id, viewport_sync_rules, category_id, tags, \
     thumbnail, status, published_at, metadata, theme, api_config, data_sources, \
     event_definitions, created_at, updated_at";

fn row_to_scene(row: &rusqlite::Row) -> rusqlite::Result<PersistedScene> {
    Ok(PersistedScene {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        coordinate_system: row.get(3)?,
        camera: row.get(4)?,
        bounds: row.get(5)?,
        layers: row.get(6)?,
        bindings: row.get(7)?,
        variables: row.get(8)?,
        layout: row.get(9)?,
        editor_components: row.get(10)?,
        editor_layers: row.get(11)?,
        canvas_config: row.get(12)?,
        global_components: row.get(13)?,
        views: row.get(14)?,
        active_view_id: row.get(15)?,
        viewport_sync_rules: row.get(16)?,
        category_id: row.get(17)?,
        tags: row.get(18)?,
        thumbnail: row.get(19)?,
        status: row.get(20)?,
        published_at: row.get(21)?,
        metadata: row.get(22)?,
        theme: row.get(23)?,
        api_config: row.get(24)?,
        data_sources: row.get(25)?,
        event_definitions: row.get(26)?,
        created_at: row.get(27)?,
        updated_at: row.get(28)?,
    })
}

pub struct SceneRepo;

const SCENE_INSERT_SQL: &str = "INSERT INTO scenes (id, name, description, coordinate_system, camera, \
    bounds, layers, bindings, variables, layout, editor_components, editor_layers, \
    canvas_config, global_components, views, active_view_id, viewport_sync_rules, \
    category_id, tags, thumbnail, status, published_at, metadata, theme, api_config, \
    data_sources, event_definitions, created_at, updated_at) \
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, \
    ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29)";

const SCENE_UPDATE_SQL: &str = "UPDATE scenes SET name = ?2, description = ?3, \
    coordinate_system = ?4, camera = ?5, bounds = ?6, layers = ?7, bindings = ?8, \
    variables = ?9, layout = ?10, editor_components = ?11, editor_layers = ?12, \
    canvas_config = ?13, global_components = ?14, views = ?15, active_view_id = ?16, \
    viewport_sync_rules = ?17, category_id = ?18, tags = ?19, thumbnail = ?20, \
    status = ?21, published_at = ?22, metadata = ?23, theme = ?24, api_config = ?25, \
    data_sources = ?26, event_definitions = ?27, created_at = ?28, updated_at = ?29 WHERE id = ?1";

fn bind_scene_params(scene: &PersistedScene) -> Vec<&dyn rusqlite::ToSql> {
    vec![
        &scene.id,
        &scene.name,
        &scene.description,
        &scene.coordinate_system,
        &scene.camera,
        &scene.bounds,
        &scene.layers,
        &scene.bindings,
        &scene.variables,
        &scene.layout,
        &scene.editor_components,
        &scene.editor_layers,
        &scene.canvas_config,
        &scene.global_components,
        &scene.views,
        &scene.active_view_id,
        &scene.viewport_sync_rules,
        &scene.category_id,
        &scene.tags,
        &scene.thumbnail,
        &scene.status,
        &scene.published_at,
        &scene.metadata,
        &scene.theme,
        &scene.api_config,
        &scene.data_sources,
        &scene.event_definitions,
        &scene.created_at,
        &scene.updated_at,
    ]
}

impl SceneRepo {
    pub fn get_all(db: &Database) -> Result<Vec<PersistedScene>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!("SELECT {SCENE_COLUMNS} FROM scenes ORDER BY updated_at DESC"))?;
        let rows = stmt.query_map([], row_to_scene)?;
        let mut scenes = Vec::new();
        for row in rows {
            scenes.push(row?);
        }
        Ok(scenes)
    }

    pub fn get_by_id(db: &Database, id: &str) -> Result<Option<PersistedScene>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!("SELECT {SCENE_COLUMNS} FROM scenes WHERE id = ?1"))?;
        let mut rows = stmt.query_map(rusqlite::params![id], row_to_scene)?;
        if let Some(row) = rows.next() {
            Ok(Some(row?))
        } else {
            Ok(None)
        }
    }

    pub fn get_by_category(db: &Database, category_id: &str) -> Result<Vec<PersistedScene>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!(
            "SELECT {SCENE_COLUMNS} FROM scenes WHERE category_id = ?1 ORDER BY updated_at DESC"
        ))?;
        let rows = stmt.query_map(rusqlite::params![category_id], row_to_scene)?;
        let mut scenes = Vec::new();
        for row in rows {
            scenes.push(row?);
        }
        Ok(scenes)
    }

    /// 写入二分之一：新身份。id 撞已有行 = 调用方的语义错误，绝不静默替换
    /// （曾用 INSERT OR REPLACE 时，任何持旧快照的调用方都能复活已删场景）。
    pub fn insert_new(db: &Database, scene: &PersistedScene) -> Result<()> {
        let conn = db.conn();
        conn.execute(SCENE_INSERT_SQL, rusqlite::params_from_iter(bind_scene_params(scene)))
            .map_err(|e| match &e {
                rusqlite::Error::SqliteFailure(_, msg)
                    if msg.as_deref().map(|m| m.contains("UNIQUE")).unwrap_or(false) =>
                {
                    Error::Validation(format!(
                        "WC_SCENE_ID_EXISTS: scene {} 已存在；新建请换 id，更新请走 update_row",
                        scene.id
                    ))
                }
                _ => Error::from(e),
            })?;
        Ok(())
    }

    /// 写入二分之一：既有身份。0 行受影响 = 行不存在，绝不回插
    /// （删除就是删除；复活请走 create 走全新 id）。
    pub fn update_row(db: &Database, scene: &PersistedScene) -> Result<()> {
        let conn = db.conn();
        let n = conn.execute(
            SCENE_UPDATE_SQL,
            rusqlite::params_from_iter(bind_scene_params(scene)),
        )?;
        if n == 0 {
            return Err(Error::Validation(format!(
                "scene {} not found; update_row never re-inserts deleted rows",
                scene.id
            )));
        }
        Ok(())
    }

    /// 一目录一活场景：返回除 `exclude_id` 外还持有 `dir` 的活场景（如有）。
    /// localWorkDir 存在 metadata JSON 里，只能全表扫描（场景表很小，可接受）。
    pub fn workdir_holder(
        db: &Database,
        dir: &str,
        exclude_id: &str,
    ) -> Result<Option<PersistedScene>> {
        for s in Self::get_all(db)? {
            if s.id == exclude_id {
                continue;
            }
            let meta: serde_json::Value = match serde_json::from_str(&s.metadata) {
                Ok(v @ serde_json::Value::Object(_)) => v,
                _ => continue,
            };
            if meta.get("localWorkDir").and_then(|v| v.as_str()) == Some(dir) {
                return Ok(Some(s));
            }
        }
        Ok(None)
    }

    /// 外部写入入口（Tauri 命令层 + 站点同步层）统一过的目录闸门：
    /// 场景要落的 localWorkDir 已被其它活场景占用 → WC_SCENE_WORKDIR_TAKEN。
    /// 无目录 / 目录为空 = DB-only 场景，直接放行。
    pub fn ensure_workdir_free(db: &Database, scene: &PersistedScene) -> Result<()> {
        let dir = match serde_json::from_str::<serde_json::Value>(&scene.metadata) {
            Ok(v) => v
                .get("localWorkDir")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string(),
            Err(_) => String::new(),
        };
        if dir.trim().is_empty() {
            return Ok(());
        }
        if let Some(holder) = Self::workdir_holder(db, &dir, &scene.id)? {
            return Err(Error::Validation(format!(
                "WC_SCENE_WORKDIR_TAKEN: 工作目录 {} 已被场景「{}」（{}）占用；一目录一活场景，先解除对方绑定或改绑其它目录",
                dir, holder.name, holder.id
            )));
        }
        Ok(())
    }

    pub fn delete(db: &Database, id: &str) -> Result<()> {
        let conn = db.conn();
        conn.execute("DELETE FROM scenes WHERE id = ?1", rusqlite::params![id])?;
        Ok(())
    }
}

// ---------- scene_categories 表 ----------

const CATEGORY_COLUMNS: &str = "id, name, icon, color, sort_order, parent_id, description, \
     created_at, updated_at";

fn row_to_category(row: &rusqlite::Row) -> rusqlite::Result<SceneCategoryRust> {
    Ok(SceneCategoryRust {
        id: row.get(0)?,
        name: row.get(1)?,
        icon: row.get(2)?,
        color: row.get(3)?,
        sort_order: row.get(4)?,
        parent_id: row.get(5)?,
        description: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

impl SceneRepo {
    pub fn get_all_categories(db: &Database) -> Result<Vec<SceneCategoryRust>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!(
            "SELECT {CATEGORY_COLUMNS} FROM scene_categories ORDER BY sort_order ASC"
        ))?;
        let rows = stmt.query_map([], row_to_category)?;
        let mut cats = Vec::new();
        for row in rows {
            cats.push(row?);
        }
        Ok(cats)
    }

    pub fn get_category_by_id(db: &Database, id: &str) -> Result<Option<SceneCategoryRust>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!(
            "SELECT {CATEGORY_COLUMNS} FROM scene_categories WHERE id = ?1"
        ))?;
        let mut rows = stmt.query_map(rusqlite::params![id], row_to_category)?;
        if let Some(row) = rows.next() {
            Ok(Some(row?))
        } else {
            Ok(None)
        }
    }

    pub fn upsert_category(db: &Database, cat: &SceneCategoryRust) -> Result<()> {
        let conn = db.conn();
        conn.execute(
            "INSERT OR REPLACE INTO scene_categories (id, name, icon, color, sort_order, \
             parent_id, description, created_at, updated_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            rusqlite::params![
                cat.id,
                cat.name,
                cat.icon,
                cat.color,
                cat.sort_order,
                cat.parent_id,
                cat.description,
                cat.created_at,
                cat.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn delete_category(db: &Database, id: &str) -> Result<()> {
        let conn = db.conn();
        conn.execute("DELETE FROM scene_categories WHERE id = ?1", rusqlite::params![id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infra::storage::migrations;

    fn mem_db() -> Database {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        migrations::run_migrations(&mut conn).unwrap();
        Database::from_connection(conn)
    }

    fn scene_row(id: &str, workdir: Option<&str>) -> PersistedScene {
        let metadata = match workdir {
            Some(d) => serde_json::json!({ "localWorkDir": d }).to_string(),
            None => "{}".to_string(),
        };
        PersistedScene {
            id: id.to_string(),
            name: format!("scene {id}"),
            description: None,
            coordinate_system: "cartesian2d".into(),
            camera: "{}".into(),
            bounds: None,
            layers: "[]".into(),
            bindings: "{}".into(),
            variables: None,
            layout: "{}".into(),
            editor_components: None,
            editor_layers: None,
            canvas_config: None,
            global_components: None,
            views: None,
            active_view_id: None,
            viewport_sync_rules: None,
            category_id: None,
            tags: "[]".to_string(),
            thumbnail: None,
            status: "draft".to_string(),
            published_at: None,
            metadata,
            theme: None,
            api_config: None,
            data_sources: None,
            event_definitions: None,
            created_at: 1,
            updated_at: 1,
        }
    }

    /// 写入二分（口径 2）：insert_new 撞已有 id 必须报错，绝不静默替换 ——
    /// 这正是旧 upsert（INSERT OR REPLACE）复活已删场景的根源。
    #[test]
    fn insert_new_rejects_duplicate_id() {
        let db = mem_db();
        SceneRepo::insert_new(&db, &scene_row("sc1", None)).unwrap();
        let err = SceneRepo::insert_new(&db, &scene_row("sc1", None)).unwrap_err();
        assert!(
            err.to_string().contains("WC_SCENE_ID_EXISTS"),
            "duplicate id must fail loudly: {err}"
        );
    }

    /// 写入二分（口径 2）：update_row 对不存在的行必须报错，绝不回插 ——
    /// 删除就是删除；旧 upsert 让任何持旧快照的调用方都能复活已删行。
    #[test]
    fn update_row_never_resurrects() {
        let db = mem_db();
        let err = SceneRepo::update_row(&db, &scene_row("ghost", None)).unwrap_err();
        assert!(
            err.to_string().contains("not found"),
            "missing row must fail loudly: {err}"
        );
        // insert -> update -> roundtrip 正常路径不受影响
        SceneRepo::insert_new(&db, &scene_row("sc1", None)).unwrap();
        let mut renamed = scene_row("sc1", None);
        renamed.name = "renamed".to_string();
        SceneRepo::update_row(&db, &renamed).unwrap();
        assert_eq!(SceneRepo::get_by_id(&db, "sc1").unwrap().unwrap().name, "renamed");
    }

    /// 一目录一活场景（口径 3）：目录被其它活场景占用必须拒绝，且回报占用者。
    #[test]
    fn ensure_workdir_free_enforces_one_dir_one_scene() {
        let db = mem_db();
        SceneRepo::insert_new(&db, &scene_row("owner", Some("/tmp/wc-dir"))).unwrap();

        // 其它场景要占同一目录 → 拒绝，报错带占用者身份
        let err = SceneRepo::ensure_workdir_free(&db, &scene_row("intruder", Some("/tmp/wc-dir")))
            .unwrap_err();
        let msg = err.to_string();
        assert!(msg.contains("WC_SCENE_WORKDIR_TAKEN"), "must name the caliber: {msg}");
        assert!(msg.contains("owner"), "must name the holder: {msg}");

        // 自己持有自己的目录 → 放行（update 场景）
        SceneRepo::insert_new(&db, &scene_row("owner2", None)).unwrap();
        let mut self_hold = scene_row("owner", Some("/tmp/wc-dir"));
        self_hold.name = "self".to_string();
        assert!(SceneRepo::ensure_workdir_free(&db, &self_hold).is_ok());

        // 无目录 = DB-only → 放行
        assert!(SceneRepo::ensure_workdir_free(&db, &scene_row("plain", None)).is_ok());
    }
}
