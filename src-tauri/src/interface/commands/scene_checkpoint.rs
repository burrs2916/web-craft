//! 场景检查点命令（第四十四轮 · 刀 46「先提供可回退能力，再授予写权限」）。
//!
//! 四个命令构成一条完整的版本回退通路：
//! - `scene_checkpoint_save`   存一版（AI 写动作前自动调 / 用户在编辑器手动存版）
//! - `scene_checkpoint_list`   列最近版本（**不含 payload**，列表不携带全量 JSON）
//! - `scene_checkpoint_get`    取单版全量（恢复时才取）
//! - `scene_checkpoint_delete` 删单版
//!
//! 恢复动作**不在这里**：恢复是把 JSON 灌回 editorStore（`loadSceneWithViews` +
//! `setSceneTheme` + `setApiConfig` + `setDataSources`），只有编辑器窗口有那份运行时状态，
//! 所以编排在 TS 侧（`src/canvasops/host.tsx` 与编辑器工具栏），本文件只做持久化面。
//!
//! wire 契约与 reverse/automation/site_binding 同族（camelCase）。

use std::fs;
use std::path::Path;
use std::sync::Arc;

use serde::Deserialize;
use tauri::State;

use crate::infra::storage::checkpoint_repo::{CheckpointMeta, SceneCheckpoint, CheckpointRepo};
use crate::infra::storage::database::Database;
use crate::infra::storage::scene_repo::SceneRepo;

/// 单版 payload 体积上限（字节）。整份场景切片实测在几百 KB 量级，
/// 超过 16MB 只可能是误传（例如将 data URL 图片全量写入）—— 拒收优于写入损坏数据。
const MAX_PAYLOAD_BYTES: usize = 16 * 1024 * 1024;

/// ── 快照镜像（统一快照目录）+ 快照前清理 ──────────────────────────────────
/// 用户纪律（2026-11-30）：**所有快照统一放 `{workDir}/snapshots/`**（与
/// .webcraft / agent-api 同级），不允许散落各处；显式快照（source=user/anchor）
/// 前系统**先自动清理一遍**可再生物（node_modules / dist / *.bak-* /
/// contract-backups），释放磁盘空间 —— 此为功能内置行为，不依赖 AI 或用户主动执行。
/// 恢复仍统一走 DB（checkpoint_restore 按 id），镜像文件是人类可读、可迁移的档案。
const SNAPSHOT_DIR_NAME: &str = "snapshots";
/// 清理永不触碰的目录（应用自身资产）：不遍历其内部，也不删除
const CLEANUP_SKIP_DIRS: &[&str] = &["snapshots", "media", "agent-memory", ".webcraft"];
/// 可再生构建产物目录名：整目录删除（深度 ≤2，见 cleanup_workspace_before_snapshot）
const CLEANUP_REGEN_DIRS: &[&str] = &["node_modules", "dist", "contract-backups"];
/// 防止异常目录树拖慢存版：清理最多扫描 500 个条目
const CLEANUP_MAX_ENTRIES: usize = 500;

/// 场景绑定的工作目录（scenes.metadata.localWorkDir）；未绑定返回 None。
fn scene_work_dir(db: &Database, scene_id: &str) -> Option<String> {
    let scene = SceneRepo::get_by_id(db, scene_id).ok()??;
    let meta: serde_json::Value = serde_json::from_str(&scene.metadata).ok()?;
    let dir = meta.get("localWorkDir")?.as_str()?;
    let dir = dir.trim();
    if dir.is_empty() { None } else { Some(dir.to_string()) }
}

/// 快照前清理：BFS 限深 2，删可再生物。规则：
/// - 目录名 ∈ {node_modules, dist, contract-backups} → 整目录删除；
/// - 文件名含 ".bak-" → 删除；
/// - `snapshots/media/agent-memory/.webcraft` 与一切隐藏目录（.git/.trae…）
///   **不触碰也不下钻**；深度超过 2 不再下钻。
fn cleanup_workspace_before_snapshot(root: &Path) -> usize {
    let mut removed = 0usize;
    let mut visited = 0usize;
    let mut queue: Vec<(std::path::PathBuf, usize)> = vec![(root.to_path_buf(), 0)];
    while let Some((dir, depth)) = queue.pop() {
        visited += 1;
        if visited > CLEANUP_MAX_ENTRIES {
            break;
        }
        let entries = match fs::read_dir(&dir) {
            Ok(it) => it,
            Err(_) => continue,
        };
        for entry in entries.filter_map(|e| e.ok()) {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if p.is_dir() {
                if CLEANUP_SKIP_DIRS.contains(&name.as_str()) || name.starts_with('.') {
                    continue;
                }
                if CLEANUP_REGEN_DIRS.contains(&name.as_str()) {
                    if fs::remove_dir_all(&p).is_ok() {
                        removed += 1;
                    }
                    continue;
                }
                if depth < 2 {
                    queue.push((p, depth + 1));
                }
            } else if name.contains(".bak-") {
                if fs::remove_file(&p).is_ok() {
                    removed += 1;
                }
            }
        }
    }
    removed
}

/// 镜像一版快照到统一目录：`{created_at}__{scene_id}__{id}.json`，
/// 内容 = 元数据 + 整份 payload（pretty JSON，人可直接打开看）。
fn mirror_snapshot_file(work_dir: &str, cp: &SceneCheckpoint) -> Result<String, String> {
    let dir = Path::new(work_dir).join(SNAPSHOT_DIR_NAME);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{}__{}__{}.json", cp.created_at, cp.scene_id, cp.id));
    let payload: serde_json::Value = serde_json::from_str(&cp.payload).unwrap_or(serde_json::Value::Null);
    let doc = serde_json::json!({
        "id": cp.id,
        "sceneId": cp.scene_id,
        "label": cp.label,
        "source": cp.source,
        "createdAt": cp.created_at,
        "payload": payload,
    });
    fs::write(&file, serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    Ok(file.file_name().unwrap().to_string_lossy().to_string())
}

/// 池裁剪同步到镜像目录：本场景的镜像文件若其 id 已不在 DB（被池裁掉）→ 删文件。
/// 文件名按 `__` 切三段（created_at / scene_id / id），只动本场景的文件。
fn prune_mirror_files(work_dir: &str, scene_id: &str, keep_ids: &[String]) -> usize {
    let dir = match Path::new(work_dir).join(SNAPSHOT_DIR_NAME).read_dir() {
        Ok(it) => it,
        Err(_) => return 0,
    };
    let mut pruned = 0usize;
    for entry in dir.filter_map(|e| e.ok()) {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.ends_with(".json") {
            continue;
        }
        let stem = name.trim_end_matches(".json");
        let parts: Vec<&str> = stem.split("__").collect();
        if parts.len() == 3
            && parts[1] == scene_id
            && !keep_ids.iter().any(|id| id == parts[2])
            && fs::remove_file(entry.path()).is_ok()
        {
            pruned += 1;
        }
    }
    pruned
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCheckpointInput {
    pub scene_id: String,
    #[serde(default)]
    pub label: String,
    /// `agent` | `user` | `anchor`（缺省 user：只有 AI 通道会显式带 agent，留痕更严格）
    #[serde(default)]
    pub source: String,
    pub payload: String,
}

#[tauri::command]
pub fn scene_checkpoint_save(
    input: SaveCheckpointInput,
    db: State<'_, Arc<Database>>,
) -> Result<serde_json::Value, String> {
    let scene_id = input.scene_id.trim();
    if scene_id.is_empty() {
        return Err("WC_CP_NO_SCENE: 检查点必须挂在具体场景上".to_string());
    }
    if input.payload.trim().is_empty() {
        return Err("WC_CP_EMPTY_PAYLOAD: 空快照不予保存（无法恢复出任何内容）".to_string());
    }
    if input.payload.len() > MAX_PAYLOAD_BYTES {
        return Err(format!(
            "WC_CP_TOO_LARGE: 快照 {} 字节，超上限 {}；拒绝写入",
            input.payload.len(),
            MAX_PAYLOAD_BYTES
        ));
    }
    // 来源白名单与 `src/canvasops/source.ts` 的 checkpointSourceOf() 一一对应。
    // 未知值回落 "user"（人工兜底），绝不把来路不明的来源当成 AI 自动存版。
    // `anchor` 只能经 TS host 的 checkpoint_save {pin:true} 裁决后到达这里，
    // 外部调用方不得自选 source 伪装锚点（见 source.ts 的纪律注释）。
    let source = match input.source.trim() {
        "agent" | "agent-api" | "in-app-ai" | "probe" | "anchor" => input.source.trim(),
        _ => "user",
    };
    let label = if input.label.trim().is_empty() {
        "手动存版".to_string()
    } else {
        input.label.trim().chars().take(120).collect()
    };
    let cp = CheckpointRepo::save(&db, scene_id, &label, source, &input.payload).map_err_to_string()?;

    // ── 快照镜像 + 快照前清理（统一目录纪律）───────────────────────────
    // 显式快照（user/anchor）先清理工作目录内的可再生物，再落镜像文件；
    // AI 自动快照（写前快照/agent-guard）仅落镜像、不执行清理（高频路径，清理
    // 会拖慢写动作，还可能干扰正在运行的构建）。fail-open：镜像/清理失败绝不
    // 阻塞存版本身 —— DB 才是恢复的事实源，镜像只是统一目录中的档案。
    let is_explicit_photo = matches!(source, "user" | "anchor");
    let mut out = serde_json::json!({
        "id": cp.id,
        "sceneId": cp.scene_id,
        "label": cp.label,
        "source": cp.source,
        "createdAt": cp.created_at,
        "sizeBytes": cp.payload.len(),
    });
    if let Some(work_dir) = scene_work_dir(&db, scene_id) {
        let cleaned = if is_explicit_photo {
            cleanup_workspace_before_snapshot(Path::new(&work_dir))
        } else {
            0
        };
        if let Ok(mirrored) = mirror_snapshot_file(&work_dir, &cp) {
            let keep_ids: Vec<String> = CheckpointRepo::list(&db, scene_id, 200, None)
                .unwrap_or_default()
                .into_iter()
                .map(|m| m.id)
                .collect();
            let pruned = prune_mirror_files(&work_dir, scene_id, &keep_ids);
            out["snapshotMirror"] = serde_json::json!({
                "snapshotDir": format!("{work_dir}/snapshots"),
                "mirrored": mirrored,
                "cleanedArtifacts": cleaned,
                "prunedMirrorFiles": pruned,
                "note": if is_explicit_photo {
                    "显式快照：已先清理工作目录可再生物（node_modules/dist/.bak）再落盘快照"
                } else {
                    "AI 自动快照：已写入统一目录（清理仅在显式快照时执行）"
                },
            });
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn scene_checkpoint_list(
    scene_id: String,
    limit: Option<i64>,
    source: Option<String>,
    db: State<'_, Arc<Database>>,
) -> Result<Vec<CheckpointMeta>, String> {
    // 上限 200：分池后 agent 池就有 50 版，旧 clamp(1, KEEP_PER_SCENE=20)
    // 会把列表截断成"仅 20 版"的假象（隐性缺陷，事故复盘后修正）。
    let limit = limit.unwrap_or(50).clamp(1, 200);
    CheckpointRepo::list(&db, scene_id.trim(), limit, source.as_deref())
        .map_err_to_string()
}

#[tauri::command]
pub fn scene_checkpoint_get(id: String, db: State<'_, Arc<Database>>) -> Result<Option<SceneCheckpoint>, String> {
    CheckpointRepo::get(&db, id.trim()).map_err_to_string()
}

#[tauri::command]
pub fn scene_checkpoint_delete(id: String, db: State<'_, Arc<Database>>) -> Result<usize, String> {
    CheckpointRepo::delete(&db, id.trim()).map_err_to_string()
}

/// 小工具：内部 `Error` → 命令面字符串（与 scene.rs 一致的失败口径）。
/// 本仓库各命令族都是就地 `map_err(|e| e.to_string())`，这里抽出来避免五处重复。
trait MapErrToString<T> {
    fn map_err_to_string(self) -> Result<T, String>;
}

impl<T> MapErrToString<T> for Result<T, crate::core::error::Error> {
    fn map_err_to_string(self) -> Result<T, String> {
        self.map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_workdir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!(
            "wc-snap-mirror-{}-{}",
            tag,
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn cp(id: &str, scene_id: &str, created_at: i64) -> SceneCheckpoint {
        SceneCheckpoint {
            id: id.to_string(),
            scene_id: scene_id.to_string(),
            label: "测试版".to_string(),
            source: "user".to_string(),
            payload: r#"{"views":[]}"#.to_string(),
            created_at,
        }
    }

    #[test]
    fn cleanup_removes_regen_artifacts_and_baks_but_never_touches_app_assets() {
        let root = temp_workdir("cleanup");
        // 可再生物：站点项目的 node_modules/dist + 根级 .bak + contract-backups
        fs::create_dir_all(root.join("burrs-web/node_modules/vite")).unwrap();
        fs::create_dir_all(root.join("burrs-web/dist")).unwrap();
        fs::create_dir_all(root.join("contract-backups")).unwrap();
        fs::write(root.join("burrs-web/package.json"), "{}").unwrap();
        fs::write(root.join("scene.json.bak-20261115"), "old").unwrap();
        // 应用资产：绝不触碰
        fs::create_dir_all(root.join(".webcraft/deep")).unwrap();
        fs::write(root.join(".webcraft/scene.json"), "keep").unwrap();
        fs::create_dir_all(root.join("media")).unwrap();
        fs::write(root.join("media/img.png"), "keep").unwrap();
        fs::create_dir_all(root.join(".git/objects")).unwrap();
        fs::write(root.join(".git/config"), "keep").unwrap();

        let removed = cleanup_workspace_before_snapshot(&root);
        assert!(removed >= 3, "至少应清理 node_modules/dist/contract-backups/.bak，实际 {removed}");
        assert!(!root.join("burrs-web/node_modules").exists());
        assert!(!root.join("burrs-web/dist").exists());
        assert!(!root.join("contract-backups").exists());
        assert!(!root.join("scene.json.bak-20261115").exists());
        // 有效文件应全部保留
        assert!(root.join("burrs-web/package.json").exists());
        assert!(root.join(".webcraft/scene.json").exists());
        assert!(root.join("media/img.png").exists());
        assert!(root.join(".git/config").exists());
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn mirror_then_prune_keeps_pool_ids_and_other_scenes_files() {
        let root = temp_workdir("mirror");
        let scene_a = "scene_1793348979295_jgwljk";
        let scene_b = "scene_1794021442651_rm9zrz";

        let a1 = cp("cp-1-aaa", scene_a, 1000);
        let a2 = cp("cp-2-bbb", scene_a, 2000);
        let b1 = cp("cp-3-ccc", scene_b, 1500);
        assert!(mirror_snapshot_file(root.to_str().unwrap(), &a1).is_ok());
        assert!(mirror_snapshot_file(root.to_str().unwrap(), &a2).is_ok());
        assert!(mirror_snapshot_file(root.to_str().unwrap(), &b1).is_ok());

        let dir = root.join("snapshots");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 3);

        // 场景 A 的池只剩 a1 → a2 镜像被裁，b1（其他场景）不得删除
        let pruned = prune_mirror_files(root.to_str().unwrap(), scene_a, &["cp-1-aaa".to_string()]);
        assert_eq!(pruned, 1);
        let left: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(left.len(), 2);
        assert!(left.iter().any(|n| n.contains("cp-1-aaa")));
        assert!(left.iter().any(|n| n.contains("cp-3-ccc")));

        // 镜像内容可读：元数据 + 整份 payload
        let doc: serde_json::Value = serde_json::from_str(
            &fs::read_to_string(dir.join(format!("1000__{scene_a}__cp-1-aaa.json"))).unwrap(),
        )
        .unwrap();
        assert_eq!(doc["id"], "cp-1-aaa");
        assert_eq!(doc["payload"]["views"], serde_json::json!([]));
        fs::remove_dir_all(&root).ok();
    }
}
