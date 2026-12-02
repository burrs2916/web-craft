//! Workdir scene projection.
//!
//! The workdir (`scene.metadata.localWorkDir`) is the user-visible persisted
//! source of truth for a site. SQLite is only the runtime cache. This module
//! projects every scene write to `{workDir}/.webcraft/scene.json`, and supplies
//! the read/decide primitives used when a scene is opened or its workdir changes.
//!
//! Invariants:
//! - No `localWorkDir` => zero file IO, legacy DB-only behaviour is untouched.
//! - Projection is always best-effort: a disk failure never fails the DB write.
//! - `.webcraft/` sits at the workdir root, outside `{workDir}/{framework}/`,
//!   so the codegen manifest cleaner can never delete it.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::core::types::PersistedScene;

pub const SCENE_DIR: &str = ".webcraft";
pub const SCENE_FILE: &str = "scene.json";
pub const SCHEMA: &str = "webcraft.scene";
pub const SNAPSHOT_VERSION: u32 = 1;

/// Read `metadata.localWorkDir`. Absent / empty / malformed => no workdir.
pub fn workdir_of(scene: &PersistedScene) -> Option<String> {
    let meta: Value = serde_json::from_str(&scene.metadata).ok()?;
    let dir = meta.get("localWorkDir")?.as_str()?.trim();
    if dir.is_empty() {
        None
    } else {
        Some(dir.to_string())
    }
}

pub fn scene_json_path(workdir: &str) -> PathBuf {
    Path::new(workdir).join(SCENE_DIR).join(SCENE_FILE)
}

/// FNV-1a 64-bit. Stable across processes and builds; no new crate dependency.
pub fn content_hash(s: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// Hash only the DSL payload. Timestamps are excluded on purpose: a save that
/// merely bumps `updatedAt` must not look like a content conflict.
pub fn scene_hash(scene: &PersistedScene) -> Result<String, String> {
    let mut v = serde_json::to_value(scene).map_err(|e| e.to_string())?;
    if let Some(m) = v.as_object_mut() {
        m.remove("createdAt");
        m.remove("updatedAt");
    }
    let canonical = serde_json::to_string(&v).map_err(|e| e.to_string())?;
    Ok(content_hash(&canonical))
}

/// On-disk shape. `scene` is a plain `PersistedScene`, so the frontend can feed
/// it straight into the existing `toSceneDSL` mapper with zero field drift.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneSnapshot {
    pub schema: String,
    pub version: u32,
    pub scene_id: String,
    pub updated_at: i64,
    pub content_hash: String,
    pub scene: PersistedScene,
}

pub fn build_snapshot(scene: &PersistedScene) -> Result<SceneSnapshot, String> {
    Ok(SceneSnapshot {
        schema: SCHEMA.to_string(),
        version: SNAPSHOT_VERSION,
        scene_id: scene.id.clone(),
        updated_at: scene.updated_at,
        content_hash: scene_hash(scene)?,
        scene: scene.clone(),
    })
}

/// Atomic write (tmp + rename), so a crash never leaves a half-written JSON.
pub fn project(scene: &PersistedScene, workdir: &str) -> Result<PathBuf, String> {
    let path = scene_json_path(workdir);
    let parent = path
        .parent()
        .ok_or_else(|| "invalid workdir path".to_string())?;
    std::fs::create_dir_all(parent)
        .map_err(|e| format!("create {} failed: {e}", parent.display()))?;
    let snap = build_snapshot(scene)?;
    let json = serde_json::to_string_pretty(&snap).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json.as_bytes())
        .map_err(|e| format!("write {} failed: {e}", tmp.display()))?;
    std::fs::rename(&tmp, &path)
        .map_err(|e| format!("rename -> {} failed: {e}", path.display()))?;
    Ok(path)
}

/// 场景表写库的**统一入口**：update_row 与磁盘投影（scene.json）原子成对。
/// scene.json 是外部 Agent 的文件真源——只写 DB 不投影会让 DB 与磁盘漂移
/// （project_binding 的目录名联动曾漏投影，P1 教训）。所有"改场景表"的路径
/// 必须走这里，不许直接调 SceneRepo::update_row（投影失败仅 warn 不阻断写库）。
pub fn update_row_and_project(db: &crate::infra::storage::database::Database, scene: &PersistedScene) -> crate::core::error::Result<()> {
    crate::infra::storage::scene_repo::SceneRepo::update_row(db, scene)?;
    if let Some(dir) = workdir_of(scene) {
        if let Err(e) = project(scene, &dir) {
            tracing::warn!("[scene-workdir] projection failed (ignored): {}", e);
        }
    }
    Ok(())
}

/// 新建场景的同款统一入口（create 场景带 localWorkDir 时磁盘立即有 scene.json）。
pub fn insert_and_project(db: &crate::infra::storage::database::Database, scene: &PersistedScene) -> crate::core::error::Result<()> {
    crate::infra::storage::scene_repo::SceneRepo::insert_new(db, scene)?;
    if let Some(dir) = workdir_of(scene) {
        if let Err(e) = project(scene, &dir) {
            tracing::warn!("[scene-workdir] projection failed (ignored): {}", e);
        }
    }
    Ok(())
}

pub enum DiskState {
    Missing,
    Invalid(String),
    Valid(SceneSnapshot),
}

pub fn read_disk(workdir: &str) -> DiskState {
    let path = scene_json_path(workdir);
    let text = match std::fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return DiskState::Missing,
        Err(e) => return DiskState::Invalid(e.to_string()),
    };
    match serde_json::from_str::<SceneSnapshot>(&text) {
        Ok(s) if s.schema == SCHEMA && s.version == SNAPSHOT_VERSION => DiskState::Valid(s),
        Ok(_) => DiskState::Invalid("unsupported snapshot schema/version".to_string()),
        Err(e) => DiskState::Invalid(e.to_string()),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ReconcileAction {
    /// Scene has no workdir: legacy DB-only path, nothing was done.
    NoWorkdir,
    /// Disk and DB hold identical content.
    InSync,
    /// Disk missing or older: DB was projected to disk.
    Projected,
    /// Disk is newer: caller must adopt `diskScene` into the store and DB.
    UseDisk,
    /// Same timestamp but different content: keep DB, never overwrite disk.
    Conflict,
    /// Editor has unsaved changes: keep DB, touch nothing.
    KeepDirty,
    /// Disk snapshot is corrupt/unsupported: keep DB, never overwrite disk.
    DiskInvalid,
    /// Disk snapshot belongs to a DIFFERENT scene (2026-11-20 identity gate):
    /// typically a deleted card's stale snapshot or another site bound to the
    /// same dir. Keep DB, never carry the foreign row back — adopting it
    /// wholesale resurrected deleted cards on every restart.
    ForeignSnapshot,
}

/// Pure decision, no IO. `dirty` means the editor holds unsaved changes; those
/// are never silently replaced by a disk snapshot.
pub fn decide(disk: &DiskState, db_updated: i64, db_hash: &str, dirty: bool) -> ReconcileAction {
    match disk {
        DiskState::Missing => ReconcileAction::Projected,
        DiskState::Invalid(_) => ReconcileAction::DiskInvalid,
        DiskState::Valid(s) => {
            if s.content_hash == db_hash {
                return ReconcileAction::InSync;
            }
            if dirty {
                return ReconcileAction::KeepDirty;
            }
            if s.updated_at > db_updated {
                ReconcileAction::UseDisk
            } else if s.updated_at < db_updated {
                ReconcileAction::Projected
            } else {
                ReconcileAction::Conflict
            }
        }
    }
}

/// The whole reconcile for one DB row, extracted from the Tauri command so it
/// can be exercised end-to-end in a unit test without a Tauri `State`.
///
/// The only permitted side effect is projecting DB -> disk. This function never
/// writes the DB; adopting `disk_scene` is the frontend's job.
#[derive(Debug)]
pub struct ReconcileOutcome {
    pub action: ReconcileAction,
    pub disk_scene: Option<PersistedScene>,
    pub path: String,
    pub detail: String,
}

pub fn reconcile_row(row: &PersistedScene, dirty: bool) -> ReconcileOutcome {
    let dir = match workdir_of(row) {
        Some(d) => d,
        None => {
            return ReconcileOutcome {
                action: ReconcileAction::NoWorkdir,
                disk_scene: None,
                path: String::new(),
                detail: "no localWorkDir: DB-only scene".to_string(),
            }
        }
    };
    let path = scene_json_path(&dir).display().to_string();
    let db_hash = scene_hash(row).unwrap_or_default();
    let disk = read_disk(&dir);
    let mut action = decide(&disk, row.updated_at, &db_hash, dirty);

    // Identity gate (2026-11-20): a workdir snapshot is per-directory, not
    // per-scene. When the snapshot belongs to another scene — a deleted card's
    // leftover, or a second site bound to the same dir — adopting it would
    // resurrect the deleted row / swap the live card's identity. The DB row
    // always wins; only `Projected` (DB newer) may overwrite a foreign
    // snapshot, which self-heals the directory back to its owner.
    if action == ReconcileAction::UseDisk {
        if let DiskState::Valid(s) = &disk {
            if s.scene.id != row.id {
                action = ReconcileAction::ForeignSnapshot;
            }
        }
    }

    let mut disk_scene = None;
    let mut detail = match action {
        ReconcileAction::NoWorkdir => "no localWorkDir".to_string(),
        ReconcileAction::InSync => "workdir snapshot matches DB".to_string(),
        ReconcileAction::Projected => "DB projected to workdir".to_string(),
        ReconcileAction::UseDisk => "workdir snapshot is newer; adopt it".to_string(),
        ReconcileAction::Conflict => {
            "same timestamp but different content; DB kept, disk untouched".to_string()
        }
        ReconcileAction::KeepDirty => {
            "editor has unsaved changes; DB kept, disk untouched".to_string()
        }
        ReconcileAction::DiskInvalid => "workdir snapshot is invalid; DB kept".to_string(),
        ReconcileAction::ForeignSnapshot => {
            "workdir snapshot belongs to a different scene; DB kept, foreign row never adopted"
                .to_string()
        }
    };

    match action {
        ReconcileAction::Projected => {
            if let Err(e) = project(row, &dir) {
                tracing::warn!("[scene-workdir] reconcile projection failed: {}", e);
                detail = format!("projection failed (ignored): {}", e);
            }
        }
        ReconcileAction::UseDisk => {
            if let DiskState::Valid(s) = &disk {
                disk_scene = Some(s.scene.clone());
            }
        }
        ReconcileAction::DiskInvalid => {
            if let DiskState::Invalid(e) = &disk {
                detail = format!("invalid snapshot (DB kept): {}", e);
            }
        }
        _ => {}
    }

    ReconcileOutcome {
        action,
        disk_scene,
        path,
        detail,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(updated: i64, views: &str) -> PersistedScene {
        PersistedScene {
            id: "scene_test".to_string(),
            name: "T".to_string(),
            description: None,
            coordinate_system: String::new(),
            camera: "{}".to_string(),
            bounds: None,
            layers: "[]".to_string(),
            bindings: "[]".to_string(),
            variables: None,
            layout: "[]".to_string(),
            editor_components: None,
            editor_layers: None,
            canvas_config: None,
            global_components: None,
            views: Some(views.to_string()),
            active_view_id: None,
            viewport_sync_rules: None,
            category_id: None,
            tags: "[]".to_string(),
            thumbnail: None,
            status: "draft".to_string(),
            published_at: None,
            metadata: r#"{"localWorkDir":"/tmp/wc"}"#.to_string(),
            theme: None,
            api_config: None,
            data_sources: None,
            event_definitions: None,
            created_at: 1,
            updated_at: updated,
        }
    }

    fn snapshot(s: &PersistedScene, updated: i64) -> DiskState {
        let mut snap = build_snapshot(s).unwrap();
        snap.updated_at = updated;
        DiskState::Valid(snap)
    }

    #[test]
    fn workdir_of_handles_missing_and_blank() {
        let mut s = scene(1, "[]");
        assert_eq!(workdir_of(&s).as_deref(), Some("/tmp/wc"));
        s.metadata = "{}".to_string();
        assert_eq!(workdir_of(&s), None);
        s.metadata = r#"{"localWorkDir":"  "}"#.to_string();
        assert_eq!(workdir_of(&s), None);
        s.metadata = "not json".to_string();
        assert_eq!(workdir_of(&s), None);
    }

    #[test]
    fn hash_is_content_only_and_stable() {
        let a = scene(100, "[]");
        let b = scene(999, "[]");
        assert_eq!(scene_hash(&a).unwrap(), scene_hash(&b).unwrap());
        let c = scene(100, "[1]");
        assert_ne!(scene_hash(&a).unwrap(), scene_hash(&c).unwrap());
        assert_eq!(content_hash("abc"), content_hash("abc"));
    }

    // 回归：统一入口必须把磁盘投影和写库成对落。project_binding 的目录名联动
    // 曾只写 DB 不投影，scene.json 的 localWorkDir 与 DB 漂移（P1 教训）。
    // 本测试锁：改 metadata 后磁盘 scene.json 立即反映新值。
    #[test]
    fn update_row_and_project_syncs_disk() {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::infra::storage::migrations::run_migrations(&mut conn).unwrap();
        let db = crate::infra::storage::database::Database::from_connection(conn);

        // 场景绑定临时 workdir
        let tmp = std::env::temp_dir().join(format!("wc_unified_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let mut s = scene(1, "[]");
        s.metadata = format!(r#"{{"localWorkDir":"{}"}}"#, tmp.display());
        s.id = "scene_unified".to_string();
        crate::infra::storage::scene_repo::SceneRepo::insert_new(&db, &s).unwrap();

        // 改名 → 统一入口 → 磁盘 scene.json 必须带新名
        s.name = "Renamed".to_string();
        s.updated_at = 999;
        update_row_and_project(&db, &s).unwrap();
        let disk = std::fs::read_to_string(tmp.join(".webcraft").join("scene.json")).unwrap();
        assert!(disk.contains("\"Renamed\""), "磁盘投影必须带新名");

        // DB 读回也一致
        let reloaded = crate::infra::storage::scene_repo::SceneRepo::get_by_id(&db, "scene_unified")
            .unwrap()
            .unwrap();
        assert_eq!(reloaded.name, "Renamed");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn decide_covers_every_branch() {
        let db = scene(100, "[]");
        let h = scene_hash(&db).unwrap();
        assert_eq!(decide(&DiskState::Missing, 100, &h, false), ReconcileAction::Projected);
        assert_eq!(decide(&DiskState::Invalid("x".into()), 100, &h, false), ReconcileAction::DiskInvalid);

        let same = snapshot(&db, 100);
        assert_eq!(decide(&same, 100, &h, false), ReconcileAction::InSync);

        let other = scene(100, "[1]");
        let newer = snapshot(&other, 200);
        assert_eq!(decide(&newer, 100, &h, false), ReconcileAction::UseDisk);
        // unsaved editor changes win over a newer disk file
        assert_eq!(decide(&newer, 100, &h, true), ReconcileAction::KeepDirty);

        let older = snapshot(&other, 50);
        assert_eq!(decide(&older, 100, &h, false), ReconcileAction::Projected);
        let tie = snapshot(&other, 100);
        assert_eq!(decide(&tie, 100, &h, false), ReconcileAction::Conflict);
    }

    #[test]
    fn project_writes_readable_snapshot_under_dot_webcraft() {
        let dir = std::env::temp_dir().join(format!("wc_project_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let root = dir.to_str().unwrap().to_string();
        let s = scene(100, "[]");
        let path = project(&s, &root).unwrap();
        assert!(path.ends_with(".webcraft/scene.json"));
        match read_disk(&root) {
            DiskState::Valid(snap) => {
                assert_eq!(snap.scene_id, "scene_test");
                assert_eq!(snap.content_hash, scene_hash(&s).unwrap());
            }
            _ => panic!("projected snapshot must be readable"),
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Full two-way loop with a real (in-memory) SQLite row and a real workdir:
    /// DB -> disk -> external edit -> adopt into DB -> in sync again, plus the
    /// dirty-editor guard. This is what "the project directory is the source of
    /// truth" actually has to prove.
    #[test]
    fn reconcile_row_round_trip_db_to_disk_to_db() {
        use crate::infra::storage::database::Database;
        use crate::infra::storage::migrations;
        use crate::infra::storage::scene_repo::SceneRepo;

        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        migrations::run_migrations(&mut conn).unwrap();
        let db = Database::from_connection(conn);

        let dir = std::env::temp_dir().join(format!("wc_reconcile_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let root = dir.to_str().unwrap();

        let mut row = scene(100, r#"[{"id":"v1","components":[]}]"#);
        row.metadata = serde_json::json!({ "localWorkDir": root }).to_string();
        SceneRepo::insert_new(&db, &row).unwrap();

        // 1) DB is projected into the workdir.
        let out = reconcile_row(&row, false);
        assert_eq!(out.action, ReconcileAction::Projected);
        assert!(std::path::Path::new(&out.path).exists());

        // 2) A second pass is a no-op.
        assert_eq!(reconcile_row(&row, false).action, ReconcileAction::InSync);

        // 3) An external edit makes the workdir newer.
        let mut edited = row.clone();
        edited.name = "FROM_DISK".to_string();
        edited.updated_at = 900;
        project(&edited, root).unwrap();
        let out = reconcile_row(&row, false);
        assert_eq!(out.action, ReconcileAction::UseDisk);
        let adopted = out.disk_scene.expect("useDisk must carry the disk row");
        assert_eq!(adopted.name, "FROM_DISK");

        // 4) The frontend persists the adopted row -> DB and disk converge.
        SceneRepo::update_row(&db, &adopted).unwrap();
        let db_row = SceneRepo::get_by_id(&db, &row.id).unwrap().unwrap();
        assert_eq!(db_row.name, "FROM_DISK");
        assert_eq!(reconcile_row(&db_row, false).action, ReconcileAction::InSync);

        // 5) Unsaved editor changes are never silently replaced, and the disk
        //    file is left intact.
        let mut newer = edited.clone();
        newer.name = "NEWER_ON_DISK".to_string();
        newer.updated_at = 2000;
        project(&newer, root).unwrap();
        let out = reconcile_row(&db_row, true);
        assert_eq!(out.action, ReconcileAction::KeepDirty);
        assert!(out.disk_scene.is_none());
        let still: SceneSnapshot =
            serde_json::from_str(&std::fs::read_to_string(scene_json_path(root)).unwrap()).unwrap();
        assert_eq!(still.scene.name, "NEWER_ON_DISK");

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Foreign-snapshot identity gate (2026-11-20): the snapshot in a shared
    /// workdir may belong to a different (possibly deleted) scene. Reconcile
    /// must never carry that row back as `useDisk` — that is exactly how a
    /// deleted card resurrected on every restart.
    #[test]
    fn reconcile_never_adopts_a_foreign_snapshot() {
        let dir = std::env::temp_dir().join(format!("wc_foreign_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let root = dir.to_str().unwrap();

        // The live row and a foreign scene's newer snapshot share the same
        // workdir (the foreign scene was deleted; only its snapshot remains).
        let mut row = scene(100, r#"[{"id":"v1","components":[]}]"#);
        row.metadata = serde_json::json!({ "localWorkDir": root }).to_string();

        let mut foreign = row.clone();
        foreign.id = "scene_deleted".to_string();
        foreign.name = "DELETED_CARD".to_string();
        foreign.updated_at = 9000;
        project(&foreign, root).unwrap();

        let out = reconcile_row(&row, false);
        assert_eq!(out.action, ReconcileAction::ForeignSnapshot);
        assert!(out.disk_scene.is_none(), "foreign row must never be carried back");
        // The snapshot itself stays untouched for the user to inspect;
        // `Projected` (DB newer) is the only path allowed to overwrite it.
        let still: SceneSnapshot =
            serde_json::from_str(&std::fs::read_to_string(scene_json_path(root)).unwrap()).unwrap();
        assert_eq!(still.scene.id, "scene_deleted");

        // DB newer -> the owner's row cleanly overwrites the foreign snapshot.
        let mut db_newer = row.clone();
        db_newer.updated_at = 20000;
        let out = reconcile_row(&db_newer, false);
        assert_eq!(out.action, ReconcileAction::Projected);
        let healed: SceneSnapshot =
            serde_json::from_str(&std::fs::read_to_string(scene_json_path(root)).unwrap()).unwrap();
        assert_eq!(healed.scene.id, row.id);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
