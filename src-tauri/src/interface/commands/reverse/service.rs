//! ReverseCaptureService —— 反推采集作业状态机（Stage 1）
//!
//! 职责：
//! 1. 懒启动 loopback sink（全进程一个，随机端口；path/body 双 token 逐 job 随机）；
//! 2. 登记作业（jobId → captureRoot + 期望页面集合 + token 校验值）；
//! 3. 消费 sink 回传：dom+styles 配对齐全 → 写
//!    `{captureRoot}/{pageSlug}/{viewport}/dom.json|computed.json` →
//!    发 `reverse-capture-page` 事件并关闭对应隐藏窗口；
//! 4. 供前端轮询的对账视图（status，LEDGER 续跑判断"哪些页还缺"）
//!    与终止（finish：关窗 + 出登记表，已落盘产物保留）。
//!
//! 产物目录与 `src/reverse/siteIr.ts REVERSE_JOB_LAYOUT` 对齐；多宽度采样在
//! capture/ 下加 `{pageSlug}/{viewport}/` 两级子目录（Stage 2 结构化只读主宽度，
//! 其余宽度用于断点推导）。

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{mpsc, Mutex};

use super::sink;

/// 事件名（前端 listen 契约）
pub const EVENT_PAGE_DONE: &str = "reverse-capture-page";
pub const EVENT_PAGE_ERROR: &str = "reverse-capture-error";

type PageKey = (String, u32);
type PartKey = (String, u32, String);

struct JobState {
    token: String,
    capture_root: PathBuf,
    app: AppHandle,
    expected: HashSet<PageKey>,
    received: HashMap<PartKey, Value>,
    completed: Vec<Value>,
    failed: Vec<Value>,
}

struct Inner {
    sink_url: Option<String>,
    jobs: HashMap<String, JobState>,
}

/// (app, event, payload)：锁外统一发射
type PendingEvent = (AppHandle, &'static str, Value);

pub struct ReverseCaptureService {
    inner: Arc<Mutex<Inner>>,
}

impl Default for ReverseCaptureService {
    fn default() -> Self {
        Self::new()
    }
}

impl ReverseCaptureService {
    pub fn new() -> Self {
        ReverseCaptureService {
            inner: Arc::new(Mutex::new(Inner {
                sink_url: None,
                jobs: HashMap::new(),
            })),
        }
    }

    /// 启动（或复用）sink。幂等；并发下只绑一次端口。
    pub async fn ensure_sink(&self) -> Result<String, String> {
        {
            let g = self.inner.lock().await;
            if let Some(url) = g.sink_url.clone() {
                return Ok(url);
            }
        }
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("WC_REVERSE_SINK_BIND: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("WC_REVERSE_SINK_ADDR: {}", e))?
            .port();
        let base = format!("http://127.0.0.1:{}", port);

        let (tx, mut rx) = mpsc::unbounded_channel::<(String, String, Value)>();
        tokio::spawn(sink::serve_loop(listener, tx));

        let inner = self.inner.clone();
        tokio::spawn(async move {
            loop {
                let item = rx.recv().await;
                let Some((path_token, body_token, value)) = item else { break };
                handle_payload(&inner, path_token, body_token, value).await;
            }
        });

        let mut g = self.inner.lock().await;
        let url = g.sink_url.get_or_insert_with(|| base).clone();
        Ok(url)
    }

    /// 登记作业，返回该 job 专用 ingest URL（含随机 token path）。
    ///
    /// `append=true` 续采模式：作业已存在时在**原作业上追加**页面（复用同一 token /
    /// captureRoot / 本地服务，expected 合并），让多页 dom.json 落到同一 capture 目录，
    /// 管线一次扫全；返回复用既有 token 的 ingest URL。作业不存在则退化为新建。
    /// `append=false`（缺省）：按 jobId 重建作业（覆盖原 expected）。
    pub async fn register_job(
        &self,
        app: AppHandle,
        job_id: String,
        capture_root: PathBuf,
        pages: Vec<PageKey>,
        append: bool,
    ) -> Result<String, String> {
        let token = uuid::Uuid::new_v4().simple().to_string();
        std::fs::create_dir_all(&capture_root)
            .map_err(|e| format!("WC_REVERSE_MKDIR: {}", e))?;
        let mut g = self.inner.lock().await;
        let base = match g.sink_url.clone() {
            Some(b) => b,
            None => return Err("WC_REVERSE_SINK_DOWN: sink 未启动".into()),
        };
        if append {
            if let Some(job) = g.jobs.get_mut(&job_id) {
                for p in pages {
                    job.expected.insert(p);
                }
                return Ok(format!("{}/ingest/{}", base, job.token));
            }
            // 作业不存在 → 落到下方新建分支（仅消耗已生成的 token，无害）
        }
        g.jobs.insert(
            job_id.clone(),
            JobState {
                token: token.clone(),
                capture_root,
                app,
                expected: pages.into_iter().collect(),
                received: HashMap::new(),
                completed: Vec::new(),
                failed: Vec::new(),
            },
        );
        Ok(format!("{}/ingest/{}", base, token))
    }

    /// 前端对账视图
    pub async fn job_status(&self, job_id: &str) -> Option<Value> {
        let g = self.inner.lock().await;
        let job = g.jobs.get(job_id)?;
        let mut received_kinds: HashMap<String, Vec<String>> = HashMap::new();
        for (slug, vp, kind) in job.received.keys() {
            received_kinds
                .entry(format!("{}@{}", slug, vp))
                .or_default()
                .push(kind.clone());
        }
        Some(json!({
            "jobId": job_id,
            "captureRoot": job.capture_root.to_string_lossy(),
            "expected": job
                .expected
                .iter()
                .map(|(s, v)| json!({ "pageSlug": s, "viewport": v }))
                .collect::<Vec<Value>>(),
            "received": received_kinds,
            "completed": job.completed,
            "failed": job.failed,
        }))
    }

    /// 结束作业：关闭本 job 全部隐藏窗口并从登记表移除（产物保留）。
    pub async fn finish_job(&self, job_id: &str) -> bool {
        let job = {
            let mut g = self.inner.lock().await;
            g.jobs.remove(job_id)
        };
        let job = match job {
            Some(j) => j,
            None => return false,
        };
        for (slug, vp) in job.expected {
            close_window(&job.app, &window_label(job_id, &slug, vp));
        }
        true
    }

    /// 某作业的 (slug, viewport) 是否已 dom+styles 配齐（watchdog 判据，不落盘判据同源）。
    /// 作业不存在视为已完成（job 已收尾/清退，watchdog 无需再强制）。
    pub async fn viewport_completed(&self, job_id: &str, slug: &str, vp: u32) -> bool {
        let g = self.inner.lock().await;
        match g.jobs.get(job_id) {
            None => true,
            Some(job) => {
                job.received.contains_key(&(slug.to_string(), vp, "dom".to_string()))
                    && job.received.contains_key(&(slug.to_string(), vp, "styles".to_string()))
            }
        }
    }
}

/// 采集窗口 label：三维（jobId + pageSlug + viewport）。
/// 只有 (jobId, viewport) 两维时，append 续采页与首采窗口同名撞车 →
/// WebviewWindowBuilder::build 失败 → 子页根本没有采集窗口 → 续采必然超时。
fn window_label(job_id: &str, page_slug: &str, viewport: u32) -> String {
    format!("wc-rev-{}-{}-{}", job_id, page_slug, viewport)
}

fn close_window(app: &AppHandle, label: &str) {
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.close();
    }
}

/// sink 消费者：token 双比对 → 记录 → dom/styles 配齐则落盘 + 事件 + 关窗
async fn handle_payload(
    inner: &Arc<Mutex<Inner>>,
    path_token: String,
    body_token: String,
    value: Value,
) {
    let job_id = value
        .get("jobId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let page_slug = value
        .get("pageSlug")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let viewport = value
        .get("viewport")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let kind = value
        .get("kind")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let mut events: Vec<PendingEvent> = Vec::new();
    let mut close_target: Option<(AppHandle, String)> = None;

    {
        let mut g = inner.lock().await;
        let job = match g.jobs.get_mut(&job_id) {
            Some(j) => j,
            None => {
                tracing::warn!("[reverse-capture] ingest for unknown job {}", job_id);
                return;
            }
        };
        if job.token != path_token || job.token != body_token {
            tracing::warn!("[reverse-capture] token mismatch for job {}", job_id);
            return;
        }

        if kind == "error" {
            let msg = value
                .pointer("/payload/message")
                .and_then(|v| v.as_str())
                .unwrap_or("collector error")
                .to_string();
            let mut record = json!({ "pageSlug": page_slug, "viewport": viewport, "message": msg });
            stamp_job(&mut record, &job_id);
            job.failed.push(record.clone());
            events.push((job.app.clone(), EVENT_PAGE_ERROR, record));
            return;
        }

        let payload = value.get("payload").cloned().unwrap_or(Value::Null);
        job
            .received
            .insert((page_slug.clone(), viewport, kind.clone()), payload);

        // 挂起诊断：任一半边到达即打 trace（配齐落盘前 (slug,viewport) 的另一侧是否已挂）。
        // 「probe 有、dom/styles 缺」类静默问题的判读数据源。
        let peer = if kind == "dom" { "styles" } else { "dom" };
        let peer_ready = job.received.contains_key(&(page_slug.clone(), viewport, peer.to_string()));
        tracing::info!(
            "[reverse-capture] recv {} {} {} (peer {})",
            page_slug, viewport, kind,
            if peer_ready { "ready" } else { "pending" }
        );

        // dom + styles 配齐 → 落盘
        let dom = job.received.get(&(page_slug.clone(), viewport, "dom".to_string()));
        let styles = job.received.get(&(page_slug.clone(), viewport, "styles".to_string()));
        if let (Some(dom), Some(styles)) = (dom, styles) {
            let dir = job.capture_root.join(&page_slug).join(viewport.to_string());
            let dom_path = dir.join("dom.json");
            let computed_path = dir.join("computed.json");
            let write_result = (|| -> Result<(), String> {
                std::fs::create_dir_all(&dir).map_err(|e| format!("mkdir: {}", e))?;
                write_json(&dom_path, dom).map_err(|e| format!("dom.json: {}", e))?;
                write_json(&computed_path, styles).map_err(|e| format!("computed.json: {}", e))
            })();
            let mut record = json!({ "pageSlug": page_slug.clone(), "viewport": viewport });
            match write_result {
                Ok(()) => {
                    record["domPath"] = json!(dom_path.to_string_lossy());
                    record["computedPath"] = json!(computed_path.to_string_lossy());
                    // close_target 先借 page_slug 构造（expected.remove 会移动它）
                    close_target = Some((job.app.clone(), window_label(&job_id, &page_slug, viewport)));
                    job.expected.remove(&(page_slug, viewport));
                    stamp_job(&mut record, &job_id);
                    job.completed.push(record.clone());
                    events.push((job.app.clone(), EVENT_PAGE_DONE, record));
                }
                Err(e) => {
                    record["message"] = json!(format!("write failed: {}", e));
                    stamp_job(&mut record, &job_id);
                    job.failed.push(record.clone());
                    events.push((job.app.clone(), EVENT_PAGE_ERROR, record));
                }
            }
        }
    }

    // 锁外发射（emit 可能回到主线程，避免持锁等待）
    for (app, event, payload) in events {
        if let Err(e) = app.emit(event, payload) {
            tracing::warn!("[reverse-capture] emit {} failed: {}", event, e);
        }
    }
    if let Some((app, label)) = close_target {
        close_window(&app, &label);
    }
}

fn stamp_job(record: &mut Value, job_id: &str) {
    if let Some(obj) = record.as_object_mut() {
        obj.insert("jobId".to_string(), json!(job_id));
    }
}

fn write_json(path: &Path, value: &Value) -> Result<(), String> {
    let text = serde_json::to_string(value).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_label_format() {
        assert_eq!(window_label("job1", "home", 1440), "wc-rev-job1-home-1440");
    }

    #[test]
    fn window_label_is_unique_per_page() {
        // P0 续采根因锁：同 job 不同页/不同视口必须拿到不同 label，
        // 否则 append 续采窗口与首采窗口同名 → build 失败 → 子页采不到。
        let a = window_label("job1", "home", 1440);
        let b = window_label("job1", "about", 1440);
        let c = window_label("job1", "about", 390);
        assert_ne!(a, b);
        assert_ne!(b, c);
    }

    #[test]
    fn stamp_job_inserts_id() {
        let mut v = json!({ "pageSlug": "home" });
        stamp_job(&mut v, "j9");
        assert_eq!(v["jobId"], "j9");
    }
}
