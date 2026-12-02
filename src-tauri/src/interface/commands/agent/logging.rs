#[tauri::command]
pub fn write_frontend_log(level: String, tag: String, message: String) {
    // Mirror into debug.log as well: the `tracing` pipeline writes another log
    // file that users never attach to a bug report. An uncaught webview error
    // is the single most useful clue when the app dies with no backend error.
    let normalized = match level.as_str() {
        "error" => "ERROR",
        "warn" => "WARN",
        "debug" => "DEBUG",
        _ => "INFO",
    };
    crate::infra::logging::debug_log::webview_frontend(normalized, &tag, &message);

    match level.as_str() {
        "error" => tracing::error!("[Frontend:{}] {}", tag, message),
        "warn" => tracing::warn!("[Frontend:{}] {}", tag, message),
        "info" => tracing::info!("[Frontend:{}] {}", tag, message),
        _ => tracing::debug!("[Frontend:{}] {}", tag, message),
    }
}

/// 前端写入 env-ops 调试日志（环境检测 & AI 修复全链路追踪）。
/// 与后端 env_ops 日志共享同一 scope 和格式，便于端到端排查。
#[tauri::command]
pub fn append_env_ops_log(
    level: String,
    run_id: String,
    phase: String,
    event: String,
    detail: String,
) {
    let normalized = match level.to_ascii_uppercase().as_str() {
        "ERROR" => "ERROR",
        "WARN" => "WARN",
        "DEBUG" => "DEBUG",
        _ => "INFO",
    };
    crate::infra::logging::debug_log::env_ops_frontend(normalized, &run_id, &phase, &event, &detail);
}

/// 刀 99 · 前端写入 **AI 执行流**调试日志（scope=ai-exec，与后端引擎打点同格式）。
/// 工作台的人手动作（开工点击 / 探针 / 落库确认 / 生成代码）从这里进同一条流 ——
/// 一次反推的"人做了什么 + AI 跑了什么"在 debug.log 里合成一个故事。
#[tauri::command]
pub fn append_ai_exec_log(
    level: String,
    run_id: String,
    phase: String,
    event: String,
    detail: String,
) {
    let normalized = match level.to_ascii_uppercase().as_str() {
        "ERROR" => "ERROR",
        "WARN" => "WARN",
        "DEBUG" => "DEBUG",
        _ => "INFO",
    };
    crate::infra::logging::debug_log::ai_exec_frontend(normalized, &run_id, &phase, &event, &detail);
}
