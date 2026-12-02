//! 活动模板标记（第二十三轮）：
//! 四个导出模板（static-html / vue / react / angular）的产物按目录隔离共存于
//! `{workDir}/{framework}/`，但"当前/最新用的是哪个模板"此前没有任何全局标记：
//! - project.json 的 framework 取 site.detectedFramework（绑定时探测到的原站框架），
//!   不是当前生成模板，第三方 Agent 读不到；
//! - 部署 paths.rs 无显式 framework 时按固定顺序取首个含 dist 的目录，会认错；
//! - 每个模板目录自己的 .webcraft-manifest.json 只用于写保护，无跨目录聚合。
//!
//! 本模块在 `{workDir}/.webcraft/active-framework.json` 维护一个 workdir 级标记，
//! 由 codegen 写盘成功后原子更新（framework + sceneId + chain + generation），
//! project.json / preview_open 回包 / 部署 dist 解析都读它。这样四个模板目录
//! 结构一行不动，就能让"生成的模板是哪个"成为全局可查的单一事实。
//!
//! generation 权威关系（2026-11-28 契约修复）：`.webcraft-manifest.json`（产物目录
//! 内，由 codegen::clean_output_dir_with_owner 每轮写盘前递增）是**权威计数器**；
//! 本标记**读取并沿用**它的值，不再自持第二套"按 framework 递增"的计数器 ——
//! 两套各自 +1 会在同一动作链里漂移（实测 active-framework=72 vs manifest=75）。
//! manifest 缺失 / 无归属（generation=0，如 dist 脚手架、旧清单）或未提供产物目录
//! 时，退回旧的按 framework 计数逻辑。
//!
//! 安全：路径锁死在 `{workDir}/.webcraft/` 内；framework 走白名单；原子写
//! （临时文件 + rename），绝不留下半截 JSON。
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// 标记文件名（点目录内，不参与页面产物）
pub const ACTIVE_FRAMEWORK_FILE: &str = "active-framework.json";

/// 五个合法模板（与前端 ALL_CODEGEN_FRAMEWORKS 同口径；static-html 为存量兜底，
/// 用户可选四模板 = react/vue/angular/svelte，2026-11-21 第三十三轮）
const FRAMEWORKS: [&str; 5] = ["static-html", "vue", "react", "angular", "svelte"];

/// 标记内容
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveFramework {
    pub active_framework: String,
    #[serde(default)]
    pub scene_id: String,
    #[serde(default)]
    pub chain: String,
    #[serde(default)]
    pub generation: u64,
    #[serde(default)]
    pub updated_at: i64,
}

fn valid_framework(raw: &str) -> bool {
    let t = raw.trim();
    FRAMEWORKS.iter().any(|f| *f == t)
}

/// `{workDir}/.webcraft/active-framework.json`，路径锁死在 workdir 的 .webcraft 内。
fn marker_path_of(work_dir: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(work_dir.trim());
    if !root.is_absolute() {
        return Err("WC_ACTIVE_FW_BAD_DIR: workDir 必须是绝对路径（从 project.json.workDir 读，不要拼猜）".to_string());
    }
    if !root.is_dir() {
        return Err(format!("WC_ACTIVE_FW_BAD_DIR: workDir 不存在: {}", work_dir));
    }
    Ok(root.join(".webcraft").join(ACTIVE_FRAMEWORK_FILE))
}

/// 纯读：从 workDir 读标记，返回 None 表示还没生成过任何模板。
/// paths.rs / project_context.rs 都用这个，避免各自拼路径。
pub fn read_active_framework_from(work_dir: &str) -> Option<ActiveFramework> {
    let path = marker_path_of(work_dir).ok()?;
    read_marker_at(&path)
}

fn read_marker_at(path: &Path) -> Option<ActiveFramework> {
    let bytes = fs::read(path).ok()?;
    let marker: ActiveFramework = serde_json::from_slice(&bytes).ok()?;
    if !valid_framework(&marker.active_framework) {
        return None;
    }
    Some(marker)
}

/// 标记写入（内部纯逻辑，供命令与测试用）。
/// generation：优先沿用 `output_dir` 内 `.webcraft-manifest.json` 的权威计数
/// （见模块头注释）；manifest 不可用（缺失 / generation=0）或未提供 output_dir
/// 时退回旧逻辑 —— 同一 framework 连续更新 +1，换 framework 重置为 1。
fn write_marker_at(
    path: &Path,
    framework: &str,
    scene_id: &str,
    chain: &str,
    output_dir: Option<&str>,
) -> Result<ActiveFramework, String> {
    let fw = framework.trim();
    if !valid_framework(fw) {
        return Err(format!("WC_ACTIVE_FW_BAD_VALUE: 非法模板 '{}'，只接受 {:?}", framework, FRAMEWORKS));
    }
    let generation = match output_dir.map(|dir| {
        crate::interface::commands::codegen::load_manifest(Path::new(dir.trim())).generation
    }) {
        // 权威来源：生成管线本轮写盘刚递增过的 manifest generation。
        Some(g) if g > 0 => g,
        // manifest 缺失/无归属（generation=0）→ 退回按 framework 计数。
        _ => match read_marker_at(path) {
            Some(p) if p.active_framework == fw => p.generation.saturating_add(1).max(1),
            _ => 1,
        },
    };
    let marker = ActiveFramework {
        active_framework: fw.to_string(),
        scene_id: scene_id.trim().to_string(),
        chain: chain.trim().to_string(),
        generation,
        updated_at: Utc::now().timestamp(),
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("WC_ACTIVE_FW_MKDIR: {}", e))?;
    }
    // 原子写：临时文件 + rename，避免读者读到半截 JSON。
    let tmp = path.with_extension("json.tmp");
    let bytes = serde_json::to_vec_pretty(&marker).map_err(|e| format!("WC_ACTIVE_FW_SERIALIZE: {}", e))?;
    {
        let mut f = fs::File::create(&tmp).map_err(|e| format!("WC_ACTIVE_FW_TMP: {}", e))?;
        f.write_all(&bytes).map_err(|e| format!("WC_ACTIVE_FW_TMP_WRITE: {}", e))?;
        f.flush().map_err(|e| format!("WC_ACTIVE_FW_TMP_FLUSH: {}", e))?;
    }
    fs::rename(&tmp, path).map_err(|e| format!("WC_ACTIVE_FW_RENAME: {}", e))?;
    Ok(marker)
}

/// 生成写盘成功后调用：原子更新活动模板标记。
/// `output_dir`：本轮产物目录（{workDir}/{英文工程名}/ 或自定义输出目录）。提供时
/// 标记沿用其中 .webcraft-manifest.json 的权威 generation；缺省走按 framework 计数。
#[tauri::command]
pub fn mark_active_framework(
    work_dir: String,
    framework: String,
    scene_id: Option<String>,
    chain: Option<String>,
    output_dir: Option<String>,
) -> Result<Value, String> {
    let path = marker_path_of(&work_dir)?;
    let marker = write_marker_at(
        &path,
        &framework,
        scene_id.as_deref().unwrap_or(""),
        chain.as_deref().unwrap_or(""),
        output_dir.as_deref(),
    )?;
    Ok(json!({
        "path": path.to_string_lossy(),
        "activeFramework": marker.active_framework,
        "sceneId": marker.scene_id,
        "chain": marker.chain,
        "generation": marker.generation,
        "updatedAt": marker.updated_at,
    }))
}

/// 读活动模板标记（供 Agent API 自检 / 前端调试）。
#[tauri::command]
pub fn get_active_framework(work_dir: String) -> Result<Value, String> {
    let path = marker_path_of(&work_dir)?;
    match read_marker_at(&path) {
        Some(m) => Ok(json!({
            "path": path.to_string_lossy(),
            "activeFramework": m.active_framework,
            "sceneId": m.scene_id,
            "chain": m.chain,
            "generation": m.generation,
            "updatedAt": m.updated_at,
        })),
        None => Ok(json!({
            "path": path.to_string_lossy(),
            "activeFramework": Value::Null,
            "note": "还没有生成过任何模板（标记文件不存在或内容非法）",
        })),
    }
}

// ───────────────────────── 测试 ─────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_workdir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("wc-active-fw-{}-{}", tag, std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn marker_path_locks_inside_webcraft() {
        let wd = tmp_workdir("path");
        let p = marker_path_of(&wd.to_string_lossy()).unwrap();
        assert!(p.starts_with(wd.join(".webcraft")));
        assert!(p.ends_with(ACTIVE_FRAMEWORK_FILE));
        assert!(marker_path_of("relative/path").is_err());
        assert!(marker_path_of("/definitely/not/exist-xyz-active-fw").is_err());
        let _ = fs::remove_dir_all(&wd);
    }

    #[test]
    fn write_rejects_unknown_framework() {
        let wd = tmp_workdir("badfw");
        let p = marker_path_of(&wd.to_string_lossy()).unwrap();
        assert!(write_marker_at(&p, "not-a-fw", "s1", "editor", None).is_err());
        assert!(write_marker_at(&p, "svelte", "s1", "editor", None).is_ok());
        assert!(write_marker_at(&p, "", "s1", "editor", None).is_err());
        assert!(write_marker_at(&p, "react", "s1", "editor", None).is_ok());
        let _ = fs::remove_dir_all(&wd);
    }

    #[test]
    fn generation_monotonic_per_framework_reset_on_switch() {
        let wd = tmp_workdir("gen");
        let p = marker_path_of(&wd.to_string_lossy()).unwrap();
        let m1 = write_marker_at(&p, "angular", "s1", "agent", None).unwrap();
        let m2 = write_marker_at(&p, "angular", "s1", "agent", None).unwrap();
        let m3 = write_marker_at(&p, "angular", "s1", "editor", None).unwrap();
        assert_eq!(m1.generation, 1);
        assert_eq!(m2.generation, 2);
        assert_eq!(m3.generation, 3);
        // 换模板 → 重置 1
        let m4 = write_marker_at(&p, "react", "s1", "agent", None).unwrap();
        assert_eq!(m4.generation, 1);
        assert_eq!(m4.active_framework, "react");
        let _ = fs::remove_dir_all(&wd);
    }

    #[test]
    fn generation_adopts_manifest_of_output_dir() {
        let wd = tmp_workdir("adopt");
        let out = wd.join("burrs-web");
        fs::create_dir_all(&out).unwrap();
        let wd_s = wd.to_string_lossy().to_string();
        let p = marker_path_of(&wd_s).unwrap();
        // 生成管线每轮写盘前把 manifest.generation 递增到 75（权威计数器），
        // 标记必须沿用 75，而不是自持按 framework 递增的第二套计数。
        fs::write(
            out.join(".webcraft-manifest.json"),
            r#"{"tool":"web-craft","generation":75,"sceneId":"s1","chain":"agent"}"#,
        )
        .unwrap();
        let m = write_marker_at(&p, "react", "s1", "agent", Some(out.to_str().unwrap())).unwrap();
        assert_eq!(m.generation, 75);
        // 下一轮 manifest 递增到 76 → 标记跟随 76（同源，零漂移）
        fs::write(
            out.join(".webcraft-manifest.json"),
            r#"{"tool":"web-craft","generation":76,"sceneId":"s1","chain":"agent"}"#,
        )
        .unwrap();
        let m2 = write_marker_at(&p, "react", "s1", "agent", Some(out.to_str().unwrap())).unwrap();
        assert_eq!(m2.generation, 76);
        // manifest 无归属（generation=0，如 dist 脚手架）→ 退回按 framework 计数
        // （沿上次标记 76 → 77）
        fs::write(
            out.join(".webcraft-manifest.json"),
            r#"{"tool":"web-craft","generation":0}"#,
        )
        .unwrap();
        let m3 = write_marker_at(&p, "react", "s1", "agent", Some(out.to_str().unwrap())).unwrap();
        assert_eq!(m3.generation, 77);
        let _ = fs::remove_dir_all(&wd);
    }

    #[test]
    fn write_then_read_roundtrip() {
        let wd = tmp_workdir("roundtrip");
        let wd_s = wd.to_string_lossy().to_string();
        let p = marker_path_of(&wd_s).unwrap();
        write_marker_at(&p, "vue", "scene_42", "studio", None).unwrap();
        let got = read_active_framework_from(&wd_s).unwrap();
        assert_eq!(got.active_framework, "vue");
        assert_eq!(got.scene_id, "scene_42");
        assert_eq!(got.chain, "studio");
        assert_eq!(got.generation, 1);
        // 命令读回包
        let val = get_active_framework(wd_s.clone()).unwrap();
        assert_eq!(val["activeFramework"], json!("vue"));
        let _ = fs::remove_dir_all(&wd);
    }

    #[test]
    fn read_returns_none_when_missing_or_corrupt() {
        let wd = tmp_workdir("none");
        let wd_s = wd.to_string_lossy().to_string();
        assert!(read_active_framework_from(&wd_s).is_none());
        let p = marker_path_of(&wd_s).unwrap();
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, b"{ not json").unwrap();
        assert!(read_active_framework_from(&wd_s).is_none());
        fs::write(&p, b"{\"activeFramework\":\"not-a-fw\"}").unwrap();
        assert!(read_active_framework_from(&wd_s).is_none());
        let _ = fs::remove_dir_all(&wd);
    }

    #[test]
    fn mark_command_writes_and_reads() {
        let wd = tmp_workdir("cmd");
        let wd_s = wd.to_string_lossy().to_string();
        let r = mark_active_framework(wd_s.clone(), "static-html".into(), Some("s9".into()), Some("editor".into()), None).unwrap();
        assert_eq!(r["activeFramework"], json!("static-html"));
        assert_eq!(r["generation"], json!(1));
        let r2 = mark_active_framework(wd_s.clone(), "static-html".into(), Some("s9".into()), Some("editor".into()), None).unwrap();
        assert_eq!(r2["generation"], json!(2));
        // 带 output_dir：沿用产物目录 manifest 的权威 generation，不再自持计数
        let out = wd.join("burrs-web");
        fs::create_dir_all(&out).unwrap();
        fs::write(
            out.join(".webcraft-manifest.json"),
            r#"{"tool":"web-craft","generation":9,"sceneId":"s9","chain":"editor"}"#,
        )
        .unwrap();
        let r3 = mark_active_framework(wd_s.clone(), "static-html".into(), Some("s9".into()), Some("editor".into()), Some(out.to_string_lossy().to_string())).unwrap();
        assert_eq!(r3["generation"], json!(9));
        let _ = fs::remove_dir_all(&wd);
    }
}
