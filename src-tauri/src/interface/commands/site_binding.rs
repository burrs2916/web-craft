//! 站点项目绑定命令（M5-A，账本 §6.2）。
//!
//! 三个命令构成「绑定已有项目」的 RPC 面，供 M5-B 的绑定项目对话框 /
//! 卡片 mode 徽标 / 反推向导第三入口共同消费：
//! - `site_detect_project`  纯探测，无副作用（向导预览目录形态）
//! - `site_bind_project`    校验 → 探测 → 唯一性 → 写 local_workdir + 绑定列
//!   （M11：命令侧同步绑定场景的 localWorkDir，双向同步不依赖前端补丁）
//! - `site_unbind_project`  解绑回 managed；`clearWorkdir=true` 时连工作目录与
//!   场景侧继承值一并清除（adopted 解绑的缺省预期）
//!
//! wire 契约与 reverse/automation 同族（camelCase）。绑定列在 v19 迁移，
//! `Site` 结构体与 proto/cms.ts 契约保持稳定，故 wire 类型在本文件独立定义。

use std::path::Path;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::app::project_binding::{self, StaticCandidate, MODE_ADOPTED};
use crate::core::types::SiteBinding;
use crate::interface::agent_api::{project_context, write_agent_api_contract};
use crate::infra::storage::database::Database;
use crate::infra::storage::site_repo::SiteRepo;

fn emit(app: &AppHandle, event: &str) {
    if let Err(e) = app.emit(event, ()) {
        tracing::warn!("[site-binding] emit {} failed: {}", event, e);
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectProbeDto {
    /// 包管理器回显（第三十四轮）：npm/pnpm/yarn/bun；'' = 无 package.json
    pub package_manager: String,
    pub root: String,
    pub framework: String,
    pub has_package_json: bool,
    pub has_index_html: bool,
    pub foreign_markers: Vec<String>,
    /// 静态产物候选（M9）：反推第三来源可选的静态根，首项 = 推荐项
    pub candidates: Vec<StaticCandidate>,
    /// 可作采集入口的 HTML 相对路径（含候选目录内部，已去重排序）
    pub html_entries: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteBindingDto {
    pub site_id: String,
    pub binding_mode: String,
    pub source_dir: String,
    pub output_dir: String,
    pub write_policy: String,
    pub detected_framework: String,
}

impl From<project_binding::ProjectProbe> for ProjectProbeDto {
    fn from(p: project_binding::ProjectProbe) -> Self {
        ProjectProbeDto {
            package_manager: p.package_manager,
            root: p.root,
            framework: p.framework,
            has_package_json: p.has_package_json,
            has_index_html: p.has_index_html,
            foreign_markers: p.foreign_markers,
            candidates: p.candidates,
            html_entries: p.html_entries,
        }
    }
}

impl From<SiteBinding> for SiteBindingDto {
    fn from(b: SiteBinding) -> Self {
        SiteBindingDto {
            site_id: b.site_id,
            binding_mode: b.binding_mode,
            source_dir: b.source_dir,
            output_dir: b.output_dir,
            write_policy: b.write_policy,
            detected_framework: b.detected_framework,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BindProjectInput {
    pub site_id: String,
    /// 项目根（绝对路径；校验规则见 project_binding::validate_project_root）
    pub project_root: String,
    /// managed | adopted，默认 adopted（"接管已有项目"是本命令的主场景）
    #[serde(default)]
    pub mode: Option<String>,
}

#[tauri::command]
pub fn site_detect_project(path: String) -> Result<ProjectProbeDto, String> {
    project_binding::detect_project(&path)
        .map(Into::into)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn site_bind_project(
    input: BindProjectInput,
    app: AppHandle,
    db: State<'_, Arc<Database>>,
) -> Result<SiteBindingDto, String> {
    let mode = input.mode.as_deref().unwrap_or(MODE_ADOPTED);
    let binding = project_binding::bind_project(&db, &input.site_id, &input.project_root, mode)
        .map_err(|e| e.to_string())?;
    emit(&app, "sites-changed");
    // 顺带把 Agent API 契约落进项目根，供外部 AI Agent 反推/优化时识别接口。
    // best-effort：失败仅告警，不影响绑定结果。
    write_agent_api_contract(Path::new(&binding.output_dir));
    // 三份内嵌契约是静态副本，不带运行时路径；project.json 从刚写下的绑定记录现读，
    // 把 workDir / 参考网站目录 source_dir / 场景文件的完整绝对路径告诉外部 Agent。
    if let Err(e) = project_context::write_project_context(
        Some(db.inner().as_ref()),
        Path::new(&binding.output_dir),
    ) {
        tracing::warn!("[agent_api] 写项目目录上下文失败（已跳过）：{}", e);
    }
    Ok(binding.into())
}

#[tauri::command]
pub fn site_unbind_project(
    site_id: String,
    clear_workdir: Option<bool>,
    app: AppHandle,
    db: State<'_, Arc<Database>>,
) -> Result<SiteBindingDto, String> {
    let binding =
        project_binding::unbind_project(&db, &site_id, clear_workdir.unwrap_or(false))
            .map_err(|e| e.to_string())?;
    emit(&app, "sites-changed");
    Ok(binding.into())
}

#[tauri::command]
pub fn site_get_binding(
    site_id: String,
    db: State<'_, Arc<Database>>,
) -> Result<Option<SiteBindingDto>, String> {
    SiteRepo::get_binding(&db, &site_id)
        .map(|b| b.map(Into::into))
        .map_err(|e| e.to_string())
}

/// 发布前框架一致性守卫视（第三十二轮审计）：**只报事实，不做拦截**。
/// 发布写 `{localWorkDir}/{framework}/` 子目录，硬覆盖面已由 manifest + diff 确认
/// 挡住；这里补的是语义提醒——接管了 vue 项目却选 react 时，mismatch=true，
/// 前端弹窗讲清后果，继续与否由人定（与落库/发布确认权在人同一族规则）。
/// managed / 无绑定 / 任一侧框架未知 → mismatch=false（宁可不提醒，不瞎提醒）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishGuardDto {
    pub mismatch: bool,
    /// 绑定时探测到的框架（'' = 未知/无绑定）
    pub detected: String,
    pub binding_mode: String,
}

#[tauri::command]
pub fn site_publish_guard(
    site_id: String,
    framework: String,
    db: State<'_, Arc<Database>>,
) -> Result<PublishGuardDto, String> {
    let binding = SiteRepo::get_binding(&db, &site_id).map_err(|e| e.to_string())?;
    match binding {
        Some(b) if b.binding_mode == MODE_ADOPTED => Ok(PublishGuardDto {
            mismatch: project_binding::framework_conflict(&b.detected_framework, &framework),
            detected: b.detected_framework,
            binding_mode: b.binding_mode,
        }),
        Some(b) => Ok(PublishGuardDto {
            mismatch: false,
            detected: b.detected_framework,
            binding_mode: b.binding_mode,
        }),
        None => Ok(PublishGuardDto {
            mismatch: false,
            detected: String::new(),
            binding_mode: "managed".to_string(),
        }),
    }
}
