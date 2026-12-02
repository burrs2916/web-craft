use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::app::media_service::MediaService;
use crate::core::types::MediaAsset;
use crate::infra::network::remote_media;
use crate::infra::storage::database::Database;

fn emit(app: &AppHandle, event: &str) {
    if let Err(e) = app.emit(event, ()) {
        tracing::warn!("[media] emit {} failed: {}", event, e);
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaListResult {
    items: Vec<MediaAsset>,
    total: i64,
}

/// 上传单个文件到站点媒体库（从本地路径拷贝）。
/// 支持秒传：同站点同哈希文件直接返回已有记录。
#[tauri::command]
pub fn media_upload(
    site_id: String,
    source_path: PathBuf,
    filename: String,
    app: AppHandle,
    db: State<'_, Arc<Database>>,
) -> Result<MediaAsset, String> {
    let asset = MediaService::upload_file(&db, &site_id, &source_path, &filename)
        .map_err(|e| e.to_string())?;
    emit(&app, "media-changed");
    Ok(asset)
}

/// 抓取一个远程素材并**直接入库**（下载 → 媒体库）。
///
/// 为什么单独一个命令：`asset_import` 原本只吃本机绝对路径，而外部 Agent 是
/// 独立进程 —— 它手里只有 URL，这条「把远程图放进站点」的路是断的。
///
/// 这个命令把「下载到临时目录 → 走 `media_upload` 内核（哈希秒传 + 规范目录）
/// → 删临时文件」包在一起 ⇒ **媒体库那条路一步不改**，且临时文件不会留在磁盘上。
///
/// SSRF 防护在 Rust 侧（前端校验挡不住伪造）：见 `infra::network::remote_media`。
#[tauri::command]
pub async fn media_import_remote(
    app: AppHandle,
    db: State<'_, Arc<Database>>,
    site_id: String,
    url: String,
) -> Result<MediaAsset, String> {
    let fetched = remote_media::fetch_remote_media(&app, &url).await?;
    let temp_path = fetched.temp_path.clone();
    let filename = fetched.filename.clone();
    let site = site_id.clone();
    let db_inner = db.inner().clone();
    // 文件拷贝是阻塞 IO ⇒ 丢进 blocking 线程池，别占住 async worker
    let asset = tauri::async_runtime::spawn_blocking(move || {
        MediaService::upload_file(&db_inner, &site, &temp_path, &filename)
    })
    .await
    .map_err(|e| format!("上传任务失败：{e}"))?
    .map_err(|e| e.to_string())?;
    remote_media::cleanup_temp_media(&fetched.temp_path);
    emit(&app, "media-changed");
    Ok(asset)
}

/// 列出站点媒体资源（按创建时间倒序，分页）。
#[tauri::command]
pub fn media_list(
    site_id: String,
    limit: Option<i64>,
    offset: Option<i64>,
    db: State<'_, Arc<Database>>,
) -> Result<MediaListResult, String> {
    let limit = limit.unwrap_or(50).clamp(1, 200);
    let offset = offset.unwrap_or(0).max(0);
    let (items, total) = MediaService::list(&db, &site_id, limit, offset)
        .map_err(|e| e.to_string())?;
    Ok(MediaListResult { items, total })
}

/// 根据 ID 获取单个媒体资产。
#[tauri::command]
pub fn media_get(
    asset_id: String,
    db: State<'_, Arc<Database>>,
) -> Result<Option<MediaAsset>, String> {
    MediaService::get_by_id(&db, &asset_id)
        .map_err(|e| e.to_string())
}

/// 删除媒体资源（同时删除数据库记录和物理文件）。
#[tauri::command]
pub fn media_delete(
    site_id: String,
    asset_id: String,
    app: AppHandle,
    db: State<'_, Arc<Database>>,
) -> Result<(), String> {
    MediaService::delete(&db, &site_id, &asset_id)
        .map_err(|e| e.to_string())?;
    emit(&app, "media-changed");
    Ok(())
}
