//! 站点项目绑定（诉求 3：本地工作目录 → 反向绑定已有项目；账本 §6.2，M5-A）。
//!
//! 两种绑定语义：
//! - **managed**：目录归建站工具全权所有（工具产物之外不许有外来文件），
//!   允许 manifest 化的清理/重建；
//! - **adopted**：接管用户已有项目。**源码目录只读、永不清理**；工具只在
//!   可写区按 `manifest_only` 策略写产物（P0 的 `.webcraft-manifest.json`
//!   治理继续兜底）。
//!
//! 本模块是决策无关的地基层：不碰 codegen 产物面、不碰两端同构红线。
//! `cleanOtherFrameworkDirs` 的 adopted 禁用与写回 diff 属 M5-B（消费
//! [`SiteRepo::is_adopted`] 做保护性判断）。
//!
//! 探测规则（账本 §6.2 定案）：
//! - `package.json` 依赖含 `vue` → vue；`react` → react；`@angular/core` → angular（按此顺序首中）
//! - 无 `package.json` 但有 `index.html` → static-html
//! - 其余 → unknown（存 `''`）
//! 外来文件标记（managed 拒绑 / adopted 重点保护）：`.git`、`src`、`node_modules`、`package.json`。

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::core::automation::now_ms;
use crate::core::error::{Error, Result};
use crate::core::types::{Site, SiteBinding};
use crate::infra::storage::database::Database;
use crate::infra::storage::scene_repo::SceneRepo;
use crate::infra::storage::site_repo::SiteRepo;

pub const MODE_MANAGED: &str = "managed";
pub const MODE_ADOPTED: &str = "adopted";
pub const POLICY_MANIFEST_ONLY: &str = "manifest_only";

/// 项目探测结果（绑定向导的预览数据；wire 层 camelCase）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectProbe {
    /// 规范化后的绝对根路径（无尾部分隔符）
    pub root: String,
    /// static-html | vue | react | angular | ''（unknown）
    pub framework: String,
    pub has_package_json: bool,
    pub has_index_html: bool,
    /// 外来文件/目录标记：非空 ⇒ 该目录不是"本工具全权所有"，禁 managed
    pub foreign_markers: Vec<String>,
    /// 静态产物候选（M9：反推第三来源 / 本地预览的可用根）。已按"可反推程度"排序，
    /// 首项即推荐项；空数组 ⇒ 该目录里没有能直接打开的静态入口。
    pub candidates: Vec<StaticCandidate>,
    /// 可作入口的 HTML 相对路径（浅层扫描，供反推选页；含候选目录内部）
    pub html_entries: Vec<String>,
    /// 包管理器回显（第三十四轮）：npm / pnpm / yarn / bun——与构建引擎同一锁文件
    /// 优先规则（pnpm > yarn > bun > npm）；无 package.json ⇒ ''（原生站没有包管理器的概念）。
    pub package_manager: String,
}

/// 静态产物候选目录（[`static_candidates`] 产出；wire camelCase）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaticCandidate {
    /// 相对项目根的路径；`""` = 项目根自身
    pub rel: String,
    /// 绝对路径（供采集/预览直接当根用）
    pub path: String,
    /// 目录标签：root | dist | build | out | public | _site | docs | www
    pub label: String,
    pub exists: bool,
    pub has_index_html: bool,
    /// 浅层 `.html` 文件数（上限 [`MAX_HTML_SCAN_FILES`]，够用即停）
    pub html_count: usize,
}

/// 常见静态产物目录名（顺序 = 推荐优先级：构建产物优先于源码公共目录）
pub const STATIC_DIST_DIRS: [&str; 7] = ["dist", "build", "out", "_site", "public", "docs", "www"];

/// HTML 扫描的目录深度上限（相对候选根）：再深就不是"站点页面"而是资源树了
const MAX_HTML_SCAN_DEPTH: usize = 3;
/// HTML 扫描的文件数上限（大项目全量遍历无意义，且防符号链接风暴）
const MAX_HTML_SCAN_FILES: usize = 200;
/// 扫描时跳过的目录（非站点内容）
const SCAN_SKIP_DIRS: [&str; 6] = ["node_modules", ".git", ".svn", ".hg", "target", "__pycache__"];

fn bad(msg: String) -> Error {
    Error::Cms(msg)
}

/// 归一化路径字符串：trim 两端空白 + 去掉尾部 `/`（根目录除外）。
fn normalize_root_str(path: &Path) -> String {
    let s = path.to_string_lossy().trim().to_string();
    let trimmed = s.trim_end_matches(['/', '\\']).to_string();
    if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed
    }
}

/// 路径安全校验（与 P0 的 FileTool 越界拦截同族规则）：
/// 非空、绝对路径、不含 `..`、深度 ≥3（拒绝 `/`、`/tmp`、`/Users` 这类系统层目录）、
/// 不等于 $HOME、存在且是目录。
pub fn validate_project_root(raw: &str) -> Result<PathBuf> {
    let trimmed = raw.trim().trim_end_matches(['/', '\\']);
    if trimmed.is_empty() {
        return Err(bad("项目路径不能为空".into()));
    }
    let path = PathBuf::from(trimmed);
    if !path.is_absolute() {
        return Err(bad(format!("项目路径必须是绝对路径: {}", raw.trim())));
    }
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(bad(format!("项目路径不能包含 ..: {}", raw.trim())));
    }
    if path.components().any(|c| matches!(c, Component::Normal(s) if s == "..")) {
        return Err(bad(format!("项目路径不能包含 ..: {}", raw.trim())));
    }
    // 成分数 ≥3：至少是 /a/b（如 /tmp/proj、/Volumes/Vol/proj）。
    // 注：不用 Path::depth()（部分工具链未稳定），components().count() 语义等价。
    if path.components().count() < 3 {
        return Err(bad(format!(
            "拒绝绑定系统层级目录（需至少两级子目录）: {}",
            normalize_root_str(&path)
        )));
    }
    if let Some(home) = dirs_next::home_dir() {
        if path == home.as_path() {
            return Err(bad("不能把用户主目录整体绑定为项目根".into()));
        }
    }
    let md = fs::metadata(&path)
        .map_err(|_| bad(format!("目录不存在或不可访问: {}", normalize_root_str(&path))))?;
    if !md.is_dir() {
        return Err(bad(format!("路径不是目录: {}", normalize_root_str(&path))));
    }
    Ok(path)
}

fn deps_contain(pkg: &serde_json::Value, keys: &[&str]) -> bool {
    for section in ["dependencies", "devDependencies", "peerDependencies"] {
        if let Some(map) = pkg.get(section).and_then(|v| v.as_object()) {
            if keys.iter().any(|k| map.contains_key(*k)) {
                return true;
            }
        }
    }
    false
}

/// 浅层收集目录下 `.html`/`.htm` 的相对路径（跳过依赖/VCS 目录，够数即停）。
/// 返回升序去重，供"可反推入口"列表与 html_count 计数共用一套遍历。
/// `pub`：本地静态服务（reverse/local_serve）用它做"这目录有没有网页入口"的同一判定，
/// 避免探测与采集两套扫描规则打架。
pub fn collect_html(base: &Path, limit: usize) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut stack: Vec<(PathBuf, usize)> = vec![(base.to_path_buf(), 0)];
    while let Some((dir, depth)) = stack.pop() {
        if out.len() >= limit {
            break;
        }
        let Ok(read) = fs::read_dir(&dir) else { continue };
        for entry in read.flatten() {
            let Ok(ft) = entry.file_type() else { continue };
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if ft.is_dir() {
                if depth + 1 <= MAX_HTML_SCAN_DEPTH && !SCAN_SKIP_DIRS.contains(&name.as_str()) {
                    stack.push((entry.path(), depth + 1));
                }
            } else if name.ends_with(".html") || name.ends_with(".htm") {
                if let Ok(rel) = entry.path().strip_prefix(base) {
                    out.push(rel.to_string_lossy().replace('\\', "/"));
                    if out.len() >= limit {
                        break;
                    }
                }
            }
        }
    }
    out.sort();
    out.dedup();
    out
}

/// 静态产物候选（M9 反推第三来源的地基）：项目根自身 + [`STATIC_DIST_DIRS`] 各候选目录。
///
/// 排序规则（首项即推荐项，UI 不再猜）：
/// ① 有 `index.html` 者优先 → ② 有任意 html 者优先 → ③ 按 STATIC_DIST_DIRS 原序，
/// 根目录恒排最后（源码根直接反推通常不如构建产物干净）。
pub fn static_candidates(root: &Path) -> Vec<StaticCandidate> {
    let mut items: Vec<StaticCandidate> = Vec::new();
    // (rel, label) —— rel 为空串代表项目根
    let mut specs: Vec<(String, String)> = STATIC_DIST_DIRS
        .iter()
        .map(|d| (d.to_string(), d.to_string()))
        .collect();
    specs.push((String::new(), "root".to_string()));

    for (rel, label) in specs {
        let dir = if rel.is_empty() {
            root.to_path_buf()
        } else {
            root.join(&rel)
        };
        let exists = dir.is_dir();
        let html = if exists {
            collect_html(&dir, MAX_HTML_SCAN_FILES)
        } else {
            Vec::new()
        };
        items.push(StaticCandidate {
            rel,
            path: normalize_root_str(&dir),
            label,
            exists,
            has_index_html: exists && dir.join("index.html").is_file(),
            html_count: html.len(),
        });
    }

    let rank = |c: &StaticCandidate| -> u8 {
        if !c.exists {
            3
        } else if c.has_index_html {
            0
        } else if c.html_count > 0 {
            1
        } else {
            2
        }
    };
    // 稳定排序：同档保持 STATIC_DIST_DIRS 原序，root 靠后（specs 里已排最后）
    items.sort_by(|a, b| rank(a).cmp(&rank(b)));
    items
}

/// 项目根及其候选目录内所有可作入口的 HTML（带目录前缀，供反推逐页采集勾选）。
pub fn html_entries(root: &Path) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for c in static_candidates(root) {
        if !c.exists {
            continue;
        }
        let base = if c.rel.is_empty() {
            root.to_path_buf()
        } else {
            root.join(&c.rel)
        };
        for rel in collect_html(&base, MAX_HTML_SCAN_FILES) {
            let full = if c.rel.is_empty() {
                rel
            } else {
                format!("{}/{}", c.rel, rel)
            };
            if !out.contains(&full) {
                out.push(full);
            }
        }
    }
    out.sort();
    out.truncate(MAX_HTML_SCAN_FILES);
    out
}

/// 探测目录（假定已通过 [`validate_project_root`]）：框架判定 + 外来文件标记。
pub fn probe_project(root: &Path) -> ProjectProbe {
    let pkg_path = root.join("package.json");
    let has_package_json = pkg_path.is_file();
    let has_index_html = root.join("index.html").is_file();

    let framework = if has_package_json {
        let parsed = fs::read_to_string(&pkg_path)
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
        match parsed {
            Some(pkg) => {
                if deps_contain(&pkg, &["vue"]) {
                    "vue"
                } else if deps_contain(&pkg, &["react", "react-dom"]) {
                    "react"
                } else if deps_contain(&pkg, &["@angular/core"]) {
                    "angular"
                } else if deps_contain(&pkg, &["svelte"]) {
                    "svelte"
                } else {
                    ""
                }
            }
            None => "",
        }
    } else if has_index_html {
        "static-html"
    } else {
        ""
    };

    let mut foreign_markers = Vec::new();
    for marker in [".git", "src", "node_modules", "package.json"] {
        if root.join(marker).exists() {
            foreign_markers.push(marker.to_string());
        }
    }

    // 包管理器回显：复用构建引擎的同一判定（锁文件优先 pnpm > yarn > bun > npm），
    // 探测说什么、构建就跑什么——两处绝不允许各猜各的。
    let package_manager = if has_package_json {
        crate::app::automation_service::util::detect_package_manager(root).to_string()
    } else {
        String::new()
    };

    ProjectProbe {
        root: normalize_root_str(root),
        framework: framework.to_string(),
        has_package_json,
        has_index_html,
        foreign_markers,
        candidates: static_candidates(root),
        html_entries: html_entries(root),
        package_manager,
    }
}

/// 向导预览：校验 + 探测一步到位。
pub fn detect_project(raw: &str) -> Result<ProjectProbe> {
    let root = validate_project_root(raw)?;
    Ok(probe_project(&root))
}

/// 站点工作目录变更的**命令侧场景同步**（M11 刀4：封"前端补丁"旁路）。
///
/// 双向同步铁律的落库半边：站点 local_workdir 一旦因绑定/解绑改变，绑定该站点的
/// 场景必须同一事务语义内跟进——此前靠前端 `handleProjectBound` 补写，刷新/崩溃即丢。
/// - `set_dir = Some(dir)`：绑定/换绑 → 场景 metadata.localWorkDir 一律置为 dir
///   （项目根变了，继承值跟着走；场景被站点接管，站点是事实源）。
/// - `set_dir = None`：解绑且清目录 → **只清继承值**（场景现值 == `only_matching`
///   才移除字段），场景自设的独立目录不动。
/// metadata 非 JSON 对象 / 未绑定该站点 → 跳过该场景（坏数据不猜结构）。
/// 返回更新条数。
pub fn sync_scenes_workdir(
    db: &Database,
    site_id: &str,
    set_dir: Option<&str>,
    only_matching: Option<&str>,
) -> Result<usize> {
    let mut updated = 0usize;
    for mut scene in SceneRepo::get_all(db)? {
        let mut meta: serde_json::Value = match serde_json::from_str(&scene.metadata) {
            Ok(v @ serde_json::Value::Object(_)) => v,
            _ => continue,
        };
        if meta.get("boundSiteId").and_then(|v| v.as_str()) != Some(site_id) {
            continue;
        }
        let current = meta
            .get("localWorkDir")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let changed = match set_dir {
            Some(dir) => {
                if current == dir {
                    false
                } else {
                    meta["localWorkDir"] = serde_json::Value::String(dir.to_string());
                    true
                }
            }
            None => {
                if !current.is_empty() && only_matching == Some(current.as_str()) {
                    if let Some(obj) = meta.as_object_mut() {
                        obj.remove("localWorkDir");
                    }
                    true
                } else {
                    false
                }
            }
        };
        if changed {
            // Caliber (2026-11-20): one live scene per workdir. Setting a dir
            // already held by another scene is skipped (never overwritten on
            // top of it); clearing is always safe.
            if let Some(dir) = set_dir {
                if SceneRepo::workdir_holder(db, dir, &scene.id)?.is_some() {
                    tracing::warn!(
                        "[scene-workdir] sync skipped {}: dir {} already held by another scene",
                        scene.id,
                        dir
                    );
                    continue;
                }
            }
            scene.metadata = serde_json::to_string(&meta).map_err(|e| bad(e.to_string()))?;
            // scenes.updated_at 沿用前端约定（秒级 epoch），不要写毫秒污染排序
            scene.updated_at = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            // metadata（localWorkDir）变了必须连磁盘投影一起落——scene.json 是外部
            // Agent 的文件真源，只写 DB 会让磁盘拿到过期的目录关联（P1 教训）。
            crate::infra::storage::scene_workdir::update_row_and_project(db, &scene)?;
            updated += 1;
        }
    }
    Ok(updated)
}

/// 绑定项目到站点（账本 §6.2）：
/// 1. 路径安全校验（非法即拒）
/// 2. 探测框架与外来文件；managed 遇外来文件直接拒绝（要求 adopted 或换子目录）
/// 3. 一目录一站点（沿用 `workdir_taken` 既有约束）
/// 4. `sites.local_workdir` = projectRoot（deploy/ssg/preview 全部既有消费方零改动跟随）
/// 5. 写绑定列；adopted 固定 `manifest_only`，源码区只读
/// 6. M11：命令侧同步绑定该站点的场景 localWorkDir（双向同步铁律落库半边）
pub fn bind_project(db: &Database, site_id: &str, project_root: &str, mode: &str) -> Result<SiteBinding> {
    if mode != MODE_MANAGED && mode != MODE_ADOPTED {
        return Err(bad(format!("未知绑定模式: {}（仅支持 managed / adopted）", mode)));
    }
    let root = validate_project_root(project_root)?;
    let probe = probe_project(&root);

    if mode == MODE_MANAGED && !probe.foreign_markers.is_empty() {
        return Err(bad(format!(
            "该目录包含已有项目文件（{}），不能作为托管输出目录。请改用「接管已有项目」，或绑定一个空的子目录。",
            probe.foreign_markers.join(", ")
        )));
    }

    let root_str = normalize_root_str(&root);
    let mut site = SiteRepo::get_by_id(db, site_id)?
        .ok_or_else(|| bad(format!("站点不存在: {}", site_id)))?;
    if SiteRepo::workdir_taken(db, &root_str, Some(site_id))? {
        return Err(bad(format!("工作目录已被其他站点使用: {}", root_str)));
    }

    let binding = SiteBinding {
        site_id: site_id.to_string(),
        binding_mode: mode.to_string(),
        source_dir: if mode == MODE_ADOPTED { root_str.clone() } else { String::new() },
        output_dir: root_str.clone(),
        write_policy: POLICY_MANIFEST_ONLY.to_string(),
        detected_framework: probe.framework.clone(),
    };

    site.local_workdir = root_str;
    site.updated_at = now_ms();
    SiteRepo::update(db, &site)?;
    SiteRepo::set_binding(db, &binding)?;
    sync_scenes_workdir(db, site_id, Some(&binding.output_dir), None)?;
    Ok(binding)
}

/// 解绑：绑定列回到 managed 缺省。
/// - `clear_workdir = false`：local_workdir 保留（解绑不是删目录，回到托管继续用）。
/// - `clear_workdir = true`：连同清除站点 local_workdir 与**场景侧继承值**——
///   adopted 解绑的语义是"项目还给你"，留着项目根当托管输出目录才是事故源。
///   场景自设的独立目录不受影响（见 [`sync_scenes_workdir`]）。
pub fn unbind_project(db: &Database, site_id: &str, clear_workdir: bool) -> Result<SiteBinding> {
    let site = SiteRepo::get_by_id(db, site_id)?
        .ok_or_else(|| bad(format!("站点不存在: {}", site_id)))?;
    let n = SiteRepo::clear_binding(db, site_id)?;
    if n == 0 {
        return Err(bad(format!("站点不存在: {}", site_id)));
    }
    if clear_workdir && !site.local_workdir.is_empty() {
        let old_dir = site.local_workdir.clone();
        let cleared = Site {
            local_workdir: String::new(),
            updated_at: now_ms(),
            ..site
        };
        SiteRepo::update(db, &cleared)?;
        sync_scenes_workdir(db, site_id, None, Some(&old_dir))?;
    }
    SiteRepo::get_binding(db, site_id)?
        .ok_or_else(|| bad(format!("站点不存在: {}", site_id)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::types::PersistedScene;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "wc-binding-test-{}-{}-{}",
            tag,
            std::process::id(),
            now_ms()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_file(path: &Path, content: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn test_db() -> Database {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::infra::storage::migrations::run_migrations(&mut conn).unwrap();
        Database::from_connection(conn)
    }

    fn sample_site(id: &str, workdir: &str) -> Site {
        Site {
            id: id.to_string(),
            name: id.to_string(),
            domain: String::new(),
            local_workdir: workdir.to_string(),
            connection_id: None,
            deploy_config_json: "{}".to_string(),
            build_config_json: "{}".to_string(),
            theme_id: "craft-blog".to_string(),
            theme_config_json: "{}".to_string(),
            db_type: "none".to_string(),
            status: "active".to_string(),
            last_deployed_at: None,
            created_at: 1000,
            updated_at: 1000,
        }
    }

    #[test]
    fn detect_vue_react_angular_static_and_unknown() {
        let vue = temp_dir("vue");
        write_file(&vue.join("package.json"), r#"{"dependencies":{"vue":"^3.4.0"}}"#);
        assert_eq!(probe_project(&vue).framework, "vue");
        // 包管理器回显：有 package.json 无锁文件 → npm（与构建引擎同源规则）
        assert_eq!(probe_project(&vue).package_manager, "npm");

        let react = temp_dir("react");
        write_file(&react.join("package.json"), r#"{"devDependencies":{"react":"^18.0.0"}}"#);
        assert_eq!(probe_project(&react).framework, "react");

        let ng = temp_dir("angular");
        write_file(&ng.join("package.json"), r#"{"dependencies":{"@angular/core":"^17.0.0"}}"#);
        assert_eq!(probe_project(&ng).framework, "angular");

        // 锁文件优先规则与构建引擎同源：回显说什么，构建就跑什么
        write_file(&vue.join("pnpm-lock.yaml"), "");
        assert_eq!(probe_project(&vue).package_manager, "pnpm");

        let stat = temp_dir("static");
        write_file(&stat.join("index.html"), "<html></html>");
        assert_eq!(probe_project(&stat).framework, "static-html");
        // 原生站（无 package.json）→ 不回显包管理器
        assert_eq!(probe_project(&stat).package_manager, "");

        let empty = temp_dir("empty");
        assert_eq!(probe_project(&empty).framework, "");

        let broken = temp_dir("broken");
        write_file(&broken.join("package.json"), "{ not json");
        assert_eq!(probe_project(&broken).framework, "", "坏 JSON 不抛异常，framework 判 unknown");

        for d in [vue, react, ng, stat, empty, broken] {
            let _ = fs::remove_dir_all(&d);
        }
    }

    #[test]
    fn foreign_markers_flagged() {
        let dir = temp_dir("foreign");
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        write_file(&dir.join("package.json"), "{}");
        let probe = probe_project(&dir);
        assert!(probe.foreign_markers.contains(&"src".to_string()));
        assert!(probe.foreign_markers.contains(&".git".to_string()));
        assert!(probe.foreign_markers.contains(&"package.json".to_string()));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn static_candidates_prefer_built_output_over_source_root() {
        let dir = temp_dir("cands");
        // 典型 SPA：源码根有 index.html（模板），dist 里才是真产物
        write_file(&dir.join("index.html"), "<html>template</html>");
        write_file(&dir.join("dist/index.html"), "<html>built</html>");
        write_file(&dir.join("dist/about.html"), "<html></html>");
        write_file(&dir.join("node_modules/junk/x.html"), "<html></html>");

        let cands = static_candidates(&dir);
        assert!(cands.iter().any(|c| c.rel == "dist" && c.has_index_html && c.html_count == 2));
        assert!(cands.iter().any(|c| c.rel.is_empty() && c.label == "root"));
        assert!(!cands.iter().any(|c| c.rel == "build" && c.exists), "不存在的目录 exists=false");
        // 首项必须是可用的产物根（dist 排在无 index.html 的根之前？两者都有 index.html → dist 原序优先）
        assert_eq!(cands[0].rel, "dist", "同档保持 STATIC_DIST_DIRS 原序，构建产物优先于源码根");

        let entries = html_entries(&dir);
        assert!(entries.contains(&"index.html".to_string()));
        assert!(entries.contains(&"dist/index.html".to_string()));
        assert!(entries.contains(&"dist/about.html".to_string()));
        assert!(
            !entries.iter().any(|e| e.contains("node_modules")),
            "依赖目录不参与入口发现: {:?}",
            entries
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn static_candidates_empty_dir_has_no_usable_root() {
        let dir = temp_dir("cands-empty");
        let cands = static_candidates(&dir);
        assert!(cands.iter().all(|c| !c.has_index_html && c.html_count == 0));
        assert!(html_entries(&dir).is_empty());
        // probe 把两者带出（前端零二次探测）
        let probe = probe_project(&dir);
        assert_eq!(probe.candidates.len(), cands.len());
        assert!(probe.html_entries.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn validate_rejects_unsafe_roots() {
        // 相对路径 / 空串
        assert!(validate_project_root("projects/my-app").is_err());
        assert!(validate_project_root("   ").is_err());
        // .. 越界（即便绝对路径拼接）
        assert!(validate_project_root("/tmp/../etc").is_err());
        // 系统层级目录（深度 < 3）
        assert!(validate_project_root("/").is_err());
        assert!(validate_project_root("/tmp").is_err());
        assert!(validate_project_root("/Users").is_err());
        // 不存在的目录
        assert!(validate_project_root("/tmp/wc-binding-test-not-exist-42").is_err());
        // 文件不是目录
        let dir = temp_dir("notdir");
        let file = dir.join("inner");
        write_file(&file, "x");
        assert!(validate_project_root(file.to_str().unwrap()).is_err());
        // 正常路径 + 尾斜杠归一
        let ok = validate_project_root(&format!("{}/", dir.to_str().unwrap())).unwrap();
        assert_eq!(ok, dir);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn bind_adopted_updates_workdir_and_binding() {
        let db = test_db();
        SiteRepo::insert(&db, &sample_site("s1", "")).unwrap();
        let proj = temp_dir("bind-adopted");
        fs::create_dir_all(proj.join("src")).unwrap();
        write_file(&proj.join("package.json"), r#"{"dependencies":{"vue":"^3.0.0"}}"#);

        let b = bind_project(&db, "s1", &proj.to_str().unwrap(), MODE_ADOPTED).unwrap();
        assert_eq!(b.binding_mode, "adopted");
        assert_eq!(b.source_dir, b.output_dir);
        assert_eq!(b.write_policy, "manifest_only");
        assert_eq!(b.detected_framework, "vue");
        assert!(SiteRepo::is_adopted(&db, "s1").unwrap());
        assert_eq!(
            SiteRepo::get_by_id(&db, "s1").unwrap().unwrap().local_workdir,
            b.output_dir
        );

        // 同目录再绑第二个站点 → 唯一性拒绝
        SiteRepo::insert(&db, &sample_site("s2", "")).unwrap();
        let dup = bind_project(&db, "s2", &proj.to_str().unwrap(), MODE_ADOPTED);
        assert!(dup.is_err(), "一目录一站点约束必须生效");

        // 解绑回 managed，workdir 保留（clear_workdir=false 语义不变）
        let cleared = unbind_project(&db, "s1", false).unwrap();
        assert_eq!(cleared.binding_mode, "managed");
        assert_eq!(
            SiteRepo::get_by_id(&db, "s1").unwrap().unwrap().local_workdir,
            b.output_dir
        );
        let _ = fs::remove_dir_all(&proj);
    }

    /// 造一条绑定到 site 的场景（metadata 形状与前端 SceneDSL 一致：秒级 epoch、camelCase）
    fn sample_scene(id: &str, bound_site: &str, workdir: Option<&str>) -> PersistedScene {
        let mut meta = serde_json::json!({ "boundSiteId": bound_site });
        if let Some(w) = workdir {
            meta["localWorkDir"] = serde_json::Value::String(w.to_string());
        }
        PersistedScene {
            id: id.to_string(),
            name: id.to_string(),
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
            tags: "[]".into(),
            thumbnail: None,
            status: "draft".into(),
            published_at: None,
            metadata: serde_json::to_string(&meta).unwrap(),
            theme: None,
            api_config: None,
            data_sources: None,
            event_definitions: None,
            created_at: 1000,
            updated_at: 1000,
        }
    }

    fn scene_meta(db: &Database, id: &str) -> serde_json::Value {
        let s = SceneRepo::get_by_id(db, id).unwrap().expect("scene exists");
        serde_json::from_str(&s.metadata).unwrap()
    }

    #[test]
    fn bind_project_syncs_bound_scene_workdir() {
        let db = test_db();
        SiteRepo::insert(&db, &sample_site("s1", "")).unwrap();
        SceneRepo::insert_new(&db, &sample_scene("sc1", "s1", None)).unwrap();
        // 别的站点 + 场景自设目录：本站点绑定不得越界写它
        SiteRepo::insert(&db, &sample_site("s2", "")).unwrap();
        SceneRepo::insert_new(&db, &sample_scene("sc2", "s2", Some("/scene/own/dir"))).unwrap();

        let proj = temp_dir("bind-sync");
        write_file(&proj.join("index.html"), "<html></html>");
        let b = bind_project(&db, "s1", proj.to_str().unwrap(), MODE_ADOPTED).unwrap();

        let m1 = scene_meta(&db, "sc1");
        assert_eq!(m1["localWorkDir"].as_str().unwrap(), b.output_dir.as_str());
        let m2 = scene_meta(&db, "sc2");
        assert_eq!(m2["localWorkDir"].as_str().unwrap(), "/scene/own/dir");
        let _ = fs::remove_dir_all(&proj);
    }

    #[test]
    fn unbind_clear_workdir_only_clears_inherited_value() {
        let db = test_db();
        let proj = temp_dir("unbind-clear");
        write_file(&proj.join("index.html"), "<html></html>");
        SiteRepo::insert(&db, &sample_site("s1", "")).unwrap();
        let b = bind_project(&db, "s1", proj.to_str().unwrap(), MODE_ADOPTED).unwrap();
        let root = b.output_dir.clone();

        // sc1 = 继承值（== 站点目录）→ 清；sc2 = 场景自设 → 保留；sc3 = 未绑定该站点 → 不动
        SceneRepo::insert_new(&db, &sample_scene("sc1", "s1", Some(&root))).unwrap();
        SceneRepo::insert_new(&db, &sample_scene("sc2", "s1", Some("/scene/own/dir"))).unwrap();
        SceneRepo::insert_new(&db, &sample_scene("sc3", "other-site", Some(&root))).unwrap();

        unbind_project(&db, "s1", true).unwrap();
        assert_eq!(
            SiteRepo::get_by_id(&db, "s1").unwrap().unwrap().local_workdir,
            "",
            "clear_workdir=true 站点目录必须清空"
        );
        assert!(
            scene_meta(&db, "sc1").get("localWorkDir").is_none(),
            "场景继承值随解绑清除"
        );
        assert_eq!(
            scene_meta(&db, "sc2")["localWorkDir"].as_str().unwrap(),
            "/scene/own/dir",
            "场景自设目录是用户资产，解绑不许动"
        );
        assert_eq!(
            scene_meta(&db, "sc3")["localWorkDir"].as_str().unwrap(),
            root.as_str()
        );
        let _ = fs::remove_dir_all(&proj);
    }

    #[test]
    fn managed_rejects_foreign_dir_and_bad_inputs() {
        let db = test_db();
        SiteRepo::insert(&db, &sample_site("s1", "")).unwrap();

        // 已有源码的目录禁 managed
        let proj = temp_dir("bind-managed");
        fs::create_dir_all(proj.join("src")).unwrap();
        let err = bind_project(&db, "s1", &proj.to_str().unwrap(), MODE_MANAGED).unwrap_err();
        let msg = err.to_string();
        assert!(msg.contains("托管输出目录"), "报错要讲人话并给改法: {}", msg);

        // 空目录可 managed
        let clean = temp_dir("bind-clean");
        let b = bind_project(&db, "s1", &clean.to_str().unwrap(), MODE_MANAGED).unwrap();
        assert_eq!(b.binding_mode, "managed");
        assert_eq!(b.source_dir, "");

        // 非法 mode / 不存在的站点
        assert!(bind_project(&db, "s1", &clean.to_str().unwrap(), "yolo").is_err());
        assert!(bind_project(&db, "ghost", &clean.to_str().unwrap(), MODE_ADOPTED).is_err());

        let _ = fs::remove_dir_all(&proj);
        let _ = fs::remove_dir_all(&clean);
    }
}

/// 框架不一致判定（第三十二轮审计 · 发布前建议性闸门的纯判据）。
///
/// 背景：发布写 `{localWorkDir}/{framework}/`，各框架子目录分离互不覆盖，
/// 硬破坏面已由 manifest/diff 确认挡住；这里管的是**语义误导**：接管了
/// vue 项目却选 react 发布，目录里会多出一坨并存框架产物，用户容易误以为
/// 发布产物就是自己工程的运行版本。判定刻意保守——任何一侧为空或不在
/// 已知词表（'' = unknown）都算"不提示"：宁可不提醒，不瞎提醒。
/// 词表与 `codegen/frameworks/`、`detect_framework` 对齐。
pub fn framework_conflict(detected: &str, selected: &str) -> bool {
    const KNOWN: [&str; 4] = ["static-html", "vue", "react", "angular"];
    let d = detected.trim().to_lowercase();
    let s = selected.trim().to_lowercase();
    // KNOWN 成员资格已覆盖空值/词表外（'' 与非词表值永远进不了 KNOWN）
    KNOWN.contains(&d.as_str()) && KNOWN.contains(&s.as_str()) && d != s
}

#[cfg(test)]
mod framework_conflict_tests {
    use super::framework_conflict;

    #[test]
    fn known_mismatch_is_flagged() {
        assert!(framework_conflict("vue", "react"));
        assert!(framework_conflict("react", "vue"));
        assert!(framework_conflict("angular", "static-html"));
    }

    #[test]
    fn same_framework_never_flagged() {
        assert!(!framework_conflict("vue", "vue"));
        assert!(!framework_conflict("static-html", "static-html"));
    }

    #[test]
    fn unknown_or_empty_side_never_flagged() {
        // '' = 探测未知（存 ''）：不瞎提醒
        assert!(!framework_conflict("", "vue"));
        assert!(!framework_conflict("vue", ""));
        assert!(!framework_conflict("svelte", "vue")); // 词表外一律放行不提示
        assert!(!framework_conflict("  ", "vue"));
    }

    #[test]
    fn case_and_space_insensitive() {
        assert!(framework_conflict(" Vue ", "REACT"));
        assert!(!framework_conflict("Vue", "vue"));
    }
}
