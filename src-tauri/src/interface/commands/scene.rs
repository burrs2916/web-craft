use std::sync::Arc;

use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::State;

use crate::core::types::{PersistedScene, SceneCategoryRust};
use crate::infra::storage::database::Database;
use crate::infra::storage::scene_repo::SceneRepo;
use crate::infra::storage::scene_workdir::{self, ReconcileAction, SceneSnapshot};

/// Mirror a committed scene write into its workdir. Best-effort by contract:
/// a disk problem must never turn a successful DB write into a failed command.
/// Read a local file and return it as a `data:` URL (base64-encoded).
/// Used by the frontend sceneStore for migrating thumbnail file paths to
/// inline data URLs.
#[tauri::command]
pub fn read_file_as_data_url(file_path: String) -> Result<String, String> {
    let path = std::path::Path::new(&file_path);
    if !path.exists() {
        return Err(format!("File not found: {}", file_path));
    }
    let data = std::fs::read(path).map_err(|e| format!("Failed to read file: {}", e))?;
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_lowercase();
    let mime = match ext.as_str() {
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => "application/octet-stream",
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
    Ok(format!("data:{};base64,{}", mime, b64))
}

// ---------- 场景（网站）----------

#[tauri::command]
pub fn get_all_scenes(db: State<'_, Arc<Database>>) -> Result<Vec<PersistedScene>, String> {
    SceneRepo::get_all(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_scene(id: String, db: State<'_, Arc<Database>>) -> Result<Option<PersistedScene>, String> {
    SceneRepo::get_by_id(&db, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_scenes_by_category(
    category_id: String,
    db: State<'_, Arc<Database>>,
) -> Result<Vec<PersistedScene>, String> {
    SceneRepo::get_by_category(&db, &category_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_scene(scene: PersistedScene, db: State<'_, Arc<Database>>) -> Result<(), String> {
    // Caliber (2026-11-20): create is insert-only. It used INSERT OR REPLACE,
    // so a create replayed with an existing id silently replaced the row.
    SceneRepo::ensure_workdir_free(&db, &scene).map_err(|e| e.to_string())?;
    // 统一入口：insert 与磁盘投影成对落（create 带 localWorkDir 时磁盘立即有 scene.json）
    crate::infra::storage::scene_workdir::insert_and_project(&db, &scene)
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn update_scene(scene: PersistedScene, db: State<'_, Arc<Database>>) -> Result<(), String> {
    // Update-only (2026-11-20): this command used `SceneRepo::upsert`
    // (INSERT OR REPLACE), so any stale holder replaying update_scene with a
    // deleted scene's snapshot silently re-inserted the row — deleted scenes
    // resurrected on restart. Create rows through create_scene only; a missing
    // row is a hard error so deletes stay deletes.
    let current = match SceneRepo::get_by_id(&db, &scene.id) {
        Ok(Some(s)) => s,
        Ok(None) => {
            return Err(format!(
                "WC_SCENE_UPDATE_MISSING: scene {} 不存在；update_scene 只更新不新建（防删除复活），新建请改用 create_scene",
                scene.id
            ))
        }
        Err(e) => return Err(e.to_string()),
    };
    // Caliber (2026-11-20): one live scene per workdir. The gate fires only
    // when this update CLAIMS a different directory — same-dir field updates
    // must never brick on a pre-existing legacy collision (the reconcile
    // identity gate already keeps foreign snapshots out of the UI).
    if scene_workdir::workdir_of(&scene) != scene_workdir::workdir_of(&current) {
        SceneRepo::ensure_workdir_free(&db, &scene).map_err(|e| e.to_string())?;
    }
    // 统一入口：写库与磁盘投影成对落（project_best_effort 已收编进 update_row_and_project）
    crate::infra::storage::scene_workdir::update_row_and_project(&db, &scene)
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Rename a scene's bound workdir directory on disk (name-linkage, 2026-11-23).
///
/// When the user renames a site whose directory name was derived from the old
/// site name (or its English slug), the frontend calls this to `mv` the folder
/// so the disk keeps following the name. Pure same-parent rename:
/// - old path must exist, new path must not (never overwrite);
/// - both must share a parent (no cross-drive move);
/// - contents move as a whole, so `{workDir}/{framework}/` products and
///   `.webcraft/scene.json` keep their relative layout untouched.
#[tauri::command]
pub fn rename_scene_workdir(old_path: String, new_path: String) -> Result<String, String> {
    let old = std::path::Path::new(&old_path);
    let new = std::path::Path::new(&new_path);
    if !old.is_dir() {
        return Err(format!("旧目录不存在: {}", old_path));
    }
    if new.exists() {
        return Err(format!("目标目录已存在，拒绝覆盖: {}", new_path));
    }
    let old_parent = old
        .parent()
        .ok_or_else(|| format!("路径非法: {}", old_path))?;
    let new_parent = new
        .parent()
        .ok_or_else(|| format!("路径非法: {}", new_path))?;
    if old_parent != new_parent {
        return Err("只支持同一父目录下的重命名".to_string());
    }
    std::fs::rename(old, new).map_err(|e| format!("重命名目录失败: {e}"))?;
    tracing::info!("[scene-workdir] directory renamed: {} -> {}", old_path, new_path);
    Ok(new_path)
}

/// Sync the generated product's identity fields after a site rename
/// (2026-11-23 name-linkage). Rewrites `{product_dir}/package.json` `name`
/// and the first `# ` heading of `README.md` to the new project name so the
/// bound directory reflects the rename without a full re-publish.
/// `product_dir` is the full path of the generated product directory
/// (`{workDir}/{projectDirName}/`, dir name = English project name).
/// Every step is best-effort: a missing file is skipped, a malformed JSON is
/// left untouched — products are regenerated on the next publish anyway.
#[tauri::command]
pub fn sync_project_name(
    product_dir: String,
    project_name: String,
) -> Result<Vec<String>, String> {
    let name = project_name.trim().to_string();
    if name.is_empty() {
        return Err("project name is empty".to_string());
    }
    let product = std::path::Path::new(&product_dir);
    if !product.is_dir() {
        return Ok(vec![]); // no product yet: nothing to sync
    }
    let mut touched: Vec<String> = Vec::new();

    // 1) package.json -> "name": "<project>"
    let pkg = product.join("package.json");
    if pkg.is_file() {
        if let Ok(text) = std::fs::read_to_string(&pkg) {
            if let Ok(mut v) = serde_json::from_str::<serde_json::Value>(&text) {
                if let Some(obj) = v.as_object_mut() {
                    obj.insert("name".to_string(), Value::String(name.clone()));
                    if let Ok(json) = serde_json::to_string_pretty(&v) {
                        if std::fs::write(&pkg, format!("{json}\n")).is_ok() {
                            touched.push("package.json".to_string());
                        }
                    }
                }
            }
        }
    }

    // 2) README.md -> first `# ` heading becomes `# <project>`
    let readme = product.join("README.md");
    if readme.is_file() {
        if let Ok(text) = std::fs::read_to_string(&readme) {
            if let Some(pos) = text.find("# ") {
                let line_end = text[pos..].find('\n').map(|i| pos + i).unwrap_or(text.len());
                let head = text[pos..line_end].trim_end();
                // Only replace the top-level title (single `#`), not `##` sections.
                if head.starts_with("# ") && !head.starts_with("## ") {
                    let mut next = String::with_capacity(text.len() + name.len());
                    next.push_str(&text[..pos]);
                    next.push_str(&format!("# {name}"));
                    next.push_str(&text[line_end..]);
                    if std::fs::write(&readme, next).is_ok() {
                        touched.push("README.md".to_string());
                    }
                }
            }
        }
    }

    tracing::info!("[scene-workdir] project name synced in {}: {}", product_dir, touched.join(","));
    Ok(touched)
}

/// Outcome of reconciling one scene against its workdir snapshot.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReconcileResult {
    pub action: ReconcileAction,
    /// Present only for `useDisk`: the snapshot's persisted row, ready for the
    /// frontend `toSceneDSL` mapper and a subsequent `update_scene`.
    pub scene: Option<PersistedScene>,
    pub path: String,
    pub detail: String,
}

/// Reconcile a scene with `{workDir}/.webcraft/scene.json` on open / refresh.
///
/// Side effects are deliberately narrow: it may project the DB row to disk,
/// but it never writes the DB itself. The frontend owns adopting `useDisk`.
#[tauri::command]
pub fn reconcile_workdir_scene(
    id: String,
    dirty: Option<bool>,
    db: State<'_, Arc<Database>>,
) -> Result<ReconcileResult, String> {
    let scene = match SceneRepo::get_by_id(&db, &id).map_err(|e| e.to_string())? {
        Some(s) => s,
        None => return Err(format!("scene {} not found", id)),
    };
    let out = scene_workdir::reconcile_row(&scene, dirty.unwrap_or(false));
    Ok(ReconcileResult {
        action: out.action,
        scene: out.disk_scene,
        path: out.path,
        detail: out.detail,
    })
}

/// Read-only peek at a directory's snapshot, used *before* switching a scene's
/// workdir so an existing site is adopted instead of being overwritten.
#[tauri::command]
pub fn read_workdir_scene(workdir: String) -> Result<Option<SceneSnapshot>, String> {
    match scene_workdir::read_disk(workdir.trim()) {
        scene_workdir::DiskState::Valid(s) => Ok(Some(s)),
        scene_workdir::DiskState::Missing => Ok(None),
        scene_workdir::DiskState::Invalid(e) => Err(format!("invalid scene snapshot: {}", e)),
    }
}

/// Adopt an existing workdir snapshot as this scene's content in one atomic
/// step. Switching the workdir through `update_scene` alone would project the
/// old canvas over the directory's site before it could ever be read; this
/// command makes the directory win without any intermediate write.
#[tauri::command]
pub fn adopt_workdir_scene(
    id: String,
    workdir: String,
    db: State<'_, Arc<Database>>,
) -> Result<PersistedScene, String> {
    let current = SceneRepo::get_by_id(&db, &id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("scene {} not found", id))?;
    let dir = workdir.trim();
    if dir.is_empty() {
        return Err("empty workdir".to_string());
    }
    let snap = match scene_workdir::read_disk(dir) {
        scene_workdir::DiskState::Valid(s) => s,
        scene_workdir::DiskState::Missing => {
            return Err(format!("no scene snapshot in {}", dir))
        }
        scene_workdir::DiskState::Invalid(e) => {
            return Err(format!("invalid scene snapshot: {}", e))
        }
    };
    if snap.scene.id != id {
        return Err(format!(
            "workdir belongs to another site ({}), refused to mix",
            snap.scene.id
        ));
    }

    // Rewrite only the workdir inside metadata; keep every DSL field from disk.
    let mut meta: Value =
        serde_json::from_str(&snap.scene.metadata).unwrap_or_else(|_| json!({}));
    meta["localWorkDir"] = json!(dir);
    let mut scene = snap.scene;
    scene.metadata = serde_json::to_string(&meta).map_err(|e| e.to_string())?;
    scene.updated_at = scene.updated_at.max(current.updated_at);
    SceneRepo::ensure_workdir_free(&db, &scene).map_err(|e| e.to_string())?;
    // 统一入口：写库与磁盘投影成对落（绑定目录变更同样要同步 scene.json）
    crate::infra::storage::scene_workdir::update_row_and_project(&db, &scene)
        .map_err(|e| e.to_string())?;
    Ok(scene)
}

#[tauri::command]
pub fn delete_scene(id: String, db: State<'_, Arc<Database>>) -> Result<(), String> {
    SceneRepo::delete(&db, &id).map_err(|e| e.to_string())
}

// ---------- 场景分类 ----------

#[tauri::command]
pub fn get_all_categories(db: State<'_, Arc<Database>>) -> Result<Vec<SceneCategoryRust>, String> {
    SceneRepo::get_all_categories(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_category(id: String, db: State<'_, Arc<Database>>) -> Result<Option<SceneCategoryRust>, String> {
    SceneRepo::get_category_by_id(&db, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_category(category: SceneCategoryRust, db: State<'_, Arc<Database>>) -> Result<(), String> {
    SceneRepo::upsert_category(&db, &category).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_category(id: String, db: State<'_, Arc<Database>>) -> Result<(), String> {
    SceneRepo::delete_category(&db, &id).map_err(|e| e.to_string())
}
