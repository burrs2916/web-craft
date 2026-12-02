//! 网站反推（reverse）—— M1 Stage 1 采集层
//!
//! 管线位置（详见 docs/网站反推为可运维组件-方案与账本-2026-10-30.md）：
//!
//! ```text
//! reverse_capture_start ── 隐藏 WebviewWindow（initialization_script 注入采集 JS）
//!        │                     · 实测几何 rect + computed 样式 + DOM 轻结构
//!        ▼                     · load + MutationObserver 静默后采集，SPA 可落
//!   127.0.0.1 sink（POST /ingest/{token}）
//!        ▼
//!   配对落盘 {captureRoot}/{pageSlug}/{viewport}/dom.json|computed.json
//!        ▼
//!   事件 reverse-capture-page ── 前端/LEDGER 续跑对账
//! ```
//!
//! 设计定案（与账本第二处偏差，已在账本登记）：回传通道用 loopback HTTP sink
//! 而非原计划的 `reverse_ingest` Tauri 命令 —— 外部站点 origin 不会被注入
//! `__TAURI_INTERNALS__`，为采集放开 remote capability 属安全反模式。
//! Schema 单一事实源仍是 `src/reverse/siteIr.ts`（Rust 只透传 JSON 落盘）。

pub mod collector_script;
pub mod commands;
pub mod jobs;
pub mod local_serve;
pub mod service;
pub mod sink;

pub use local_serve::LocalStaticService;
pub use service::ReverseCaptureService;
