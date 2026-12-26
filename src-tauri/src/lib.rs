pub mod core;
pub mod domain;
pub mod infra;
pub mod app;
pub mod interface;
pub mod canvas_ops;
mod plugins;
mod ssg;

use std::sync::Arc;
use tauri::Manager;
use tauri::Emitter;
use tauri::Listener;

use infra::storage::database::Database;
use app::terminal_service::TerminalService;
use app::agent_service::AgentService;
use app::plugin_service::PluginService;
use app::icon_service::IconService;
use app::remote_exec_service::RemoteExecService;
use app::ops_service::{cert_autorenew, OpsService};
use app::automation_service::AutomationService;
use app::preview_service::PreviewService;
use app::sftp_service::SftpService;
use infra::ssh::pool::ConnectionPool;
use app::licensing::LicensingService;
use domain::command::executor::CommandExecutor;
use interface::commands::codegen::CodegenPreviewService;

fn get_dev_data_dir() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join(".data")
        .join("dev")
}

fn get_dev_log_dir() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."))
        .to_path_buf()
        .join("logs")
}

/// Paths are owned by `infra::logging::debug_log`, which also exposes a
/// process-global sink so services/commands (and the frontend, via IPC) can
/// append to the very same file instead of only `lib.rs` bootstrap code.
type DebugLogPaths = infra::logging::debug_log::DebugLogPaths;

/// Writable log locations (AppData first, exe dir as fallback).
fn resolve_debug_log_paths(exe_path: &Option<std::path::PathBuf>) -> DebugLogPaths {
    let mut paths = Vec::new();

    if let Some(local) = dirs_next::data_local_dir() {
        paths.push(
            local
                .join("com.webcraft.app")
                .join("debug.log"),
        );
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        let p = std::path::PathBuf::from(appdata)
            .join("com.webcraft.app")
            .join("debug.log");
        if !paths.contains(&p) {
            paths.push(p);
        }
    }
    // The project's `logs/debug.log` is the canonical, user-facing trace file
    // the support workflow asks users to attach. It must be written in EVERY
    // build profile — not only `debug_assertions` — otherwise a release/non-dev
    // run silently routes the Remote Desktop guide trace to the OS data dir and
    // the file at this path stays empty. `get_dev_log_dir` resolves to
    // `<project>/logs` via `CARGO_MANIFEST_DIR`, which is exactly the path the
    // user inspects, so always include it alongside the OS/persistent copies.
    let proj_log = get_dev_log_dir().join("debug.log");
    if !paths.contains(&proj_log) {
        paths.push(proj_log);
    }
    if let Some(exe) = exe_path.as_ref().and_then(|p| p.parent()) {
        let exe_log = exe.join("debug.log");
        if !paths.contains(&exe_log) {
            paths.push(exe_log);
        }
    }
    if paths.is_empty() {
        paths.push(std::path::PathBuf::from("debug.log"));
    }

    std::sync::Arc::new(paths)
}

fn write_debug_log_all(paths: &DebugLogPaths, message: &str) {
    infra::logging::debug_log::write_to(paths, message);
}

fn install_panic_hook(paths: DebugLogPaths) {
    std::panic::set_hook(Box::new(move |info| {
        let msg = format!("[panic] {}", info);
        write_debug_log_all(&paths, &msg);
        eprintln!("{msg}");
        // 通知前端：后端命令 panic 时 invoke Promise 会永远 pending，
        // 前端靠该事件解除 loading（否则界面永远"思考中"）。
        if let Some(handle) = GLOBAL_APP_HANDLE.get() {
            let payload: String = info.to_string();
            let _ = handle.emit("app-panic", serde_json::json!({
                "message": payload,
                "location": info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default(),
            }));
        }
    }));
}

static GLOBAL_APP_HANDLE: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

const JS_ERROR_HOOKS: &str = r#"
(function(){
    if (window.__webcraft_hooks_installed) return;
    window.__webcraft_hooks_installed = true;
    window.__webcraft_errors = window.__webcraft_errors || [];
    window.onerror = function(msg, src, line, col, err) {
        var entry = 'onerror: ' + msg + ' at ' + src + ':' + line + ':' + col;
        if (err && err.stack) entry += ' stack=' + err.stack;
        window.__webcraft_errors.push(entry);
    };
    window.addEventListener('unhandledrejection', function(e) {
        window.__webcraft_errors.push('unhandledrejection: ' + (e.reason && e.reason.stack || e.reason || e));
    });
    document.addEventListener('securitypolicyviolation', function(e) {
        window.__webcraft_errors.push('CSP violation: ' + e.violatedDirective + ' blocked ' + e.blockedURI);
    });
    Array.from(document.querySelectorAll('script[src]')).forEach(function(node, index) {
        node.addEventListener('error', function() {
            window.__webcraft_errors.push('script.load.failed[' + index + ']=' + (node.src || node.getAttribute('src')));
        });
    });
})();
"#;

const JS_COLLECT_SNAPSHOT: &str = r#"
(function(){
    var errs = window.__webcraft_errors || [];
    var scripts = Array.from(document.querySelectorAll('script')).map(function(s, i) {
        return i + ':' + (s.src || s.getAttribute('src') || 'inline') + ' type=' + (s.type || '');
    }).join('; ');
    var styles = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(function(l) {
        return l.href;
    }).join('; ');
    var root = document.getElementById('root');
    var payload = {
        href: String(location.href),
        readyState: String(document.readyState),
        title: String(document.title),
        bodyLen: document.body ? document.body.innerHTML.length : -1,
        rootChildren: root ? root.childElementCount : -1,
        rootInnerLen: root ? root.innerHTML.length : -1,
        scriptCount: document.querySelectorAll('script').length,
        scripts: scripts,
        stylesheets: styles,
        errorCount: errs.length,
        errors: errs,
        userAgent: String(navigator.userAgent),
        hasTauriInternals: !!window.__TAURI_INTERNALS__,
        hasTauriGlobal: !!window.__TAURI__
    };
    var msg = JSON.stringify(payload);
    window.__webcraft_last_diag = msg;
    try {
        if (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) {
            window.__TAURI_INTERNALS__.invoke('write_frontend_log', {
                level: 'info',
                tag: 'js-snapshot',
                message: msg
            });
        }
    } catch (e) {
        window.__webcraft_errors.push('invoke.write_frontend_log.failed: ' + e);
    }
    return msg;
})();
"#;

/// Panic-safe `window.eval()`.
///
/// On macOS WKWebView, evaluating JS on a still-blank webview internally
/// touches `webview.URL()` (which wry unwraps and panics when None). A transient
/// blank state must never crash the app, so we catch the panic and treat it as a
/// no-op (the diagnostics simply skip until the webview has loaded).
fn safe_eval(window: &tauri::WebviewWindow, js: &str) -> bool {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| window.eval(js))) {
        Ok(Ok(())) => true,
        _ => false,
    }
}

fn eval_webview_snapshot(
    window: &tauri::WebviewWindow,
    paths: &DebugLogPaths,
    label: &str,
) {
    if safe_eval(window, JS_COLLECT_SNAPSHOT) {
        write_debug_log_all(paths, &format!("[{label}] JS snapshot eval submitted (see js-snapshot in logs)"));
    } else {
        write_debug_log_all(paths, &format!("[{label}] JS snapshot eval skipped (webview likely blank)"));
    }
}

fn inject_js_error_hooks(
    window: &tauri::WebviewWindow,
    paths: &DebugLogPaths,
    label: &str,
) {
    if safe_eval(window, JS_ERROR_HOOKS) {
        write_debug_log_all(paths, &format!("[{label}] JS error hooks injected"));
    } else {
        write_debug_log_all(paths, &format!("[{label}] JS error hooks skipped (webview likely blank)"));
    }
}

/// Panic-safe wrapper around `window.url()`.
///
/// On macOS WKWebView, `webview.URL()` returns `None` while the webview is
/// still blank (navigation not yet committed) and wry internally unwraps that
/// `None` and panics. A transient blank state must never crash the whole app,
/// so we catch the panic and treat it as "URL not available yet". Normal GUI
/// sessions always have a committed URL, so behavior is unchanged there.
fn safe_window_url(window: &tauri::WebviewWindow, paths: &DebugLogPaths) -> Option<tauri::Url> {
    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| window.url()));
    match res {
        Ok(Ok(url)) => Some(url),
        Ok(Err(_)) => None,
        Err(_) => {
            write_debug_log_all(
                paths,
                "[diag] window.url() panicked (webview likely blank) — treated as no URL",
            );
            None
        }
    }
}

fn log_webview_state(
    window: &tauri::WebviewWindow,
    paths: &DebugLogPaths,
    label: &str,
) {
    write_debug_log_all(
        paths,
        &format!("[{label}] window label={}", window.label()),
    );
    write_debug_log_all(
        paths,
            &format!(
                "[{label}] window visible={} decorated={}",
                window.is_visible().unwrap_or(false),
                window.is_decorated().unwrap_or(false)
            ),
    );
    if let Ok(size) = window.inner_size() {
        write_debug_log_all(
            paths,
            &format!("[{label}] window inner_size={}x{}", size.width, size.height),
        );
    }
    match safe_window_url(window, paths) {
        Some(url) => {
            write_debug_log_all(paths, &format!("[{label}] webview URL: {url}"));
            write_debug_log_all(paths, &format!("[{label}] webview scheme: {:?}", url.scheme()));
            write_debug_log_all(paths, &format!("[{label}] webview host: {:?}", url.host_str()));
        }
        None => write_debug_log_all(paths, &format!("[{label}] webview URL not available yet (blank)")),
    }
}

fn maybe_navigate_from_blank(
    window: &tauri::WebviewWindow,
    paths: &DebugLogPaths,
    label: &str,
) {
    let Some(url) = safe_window_url(window, paths) else {
        return;
    };
    if url.scheme() != "about" {
        write_debug_log_all(paths, &format!("[{label}] webview has non-blank URL, no navigation needed"));
        return;
    }

    let target_url_str = if cfg!(target_os = "windows") {
        "https://tauri.localhost/"
    } else {
        "tauri://localhost/"
    };
    write_debug_log_all(
        paths,
        &format!("[{label}] webview still about:blank, navigating to {target_url_str}"),
    );
    match tauri::Url::parse(target_url_str) {
        Ok(target_url) => match window.navigate(target_url) {
            Ok(()) => write_debug_log_all(paths, &format!("[{label}] navigate to {target_url_str} succeeded")),
            Err(e) => write_debug_log_all(paths, &format!("[{label}] navigate to {target_url_str} failed: {e}")),
        },
        Err(e) => write_debug_log_all(
            paths,
            &format!("[{label}] failed to parse URL {target_url_str}: {e}"),
        ),
    }
}

fn spawn_webview_diagnostics(app_handle: tauri::AppHandle, paths: DebugLogPaths) {
    let schedules: &[(u64, &str)] = &[
        (0, "immediate"),
        (1, "1s"),
        (3, "3s"),
        (8, "8s"),
        (15, "15s"),
    ];

    for (secs, label) in schedules {
        let app = app_handle.clone();
        let paths = paths.clone();
        let wait = *secs;
        let tag = *label;
        std::thread::spawn(move || {
            if wait > 0 {
                std::thread::sleep(std::time::Duration::from_secs(wait));
            }
            write_debug_log_all(&paths, &format!("[diag-{tag}] webview diagnostic check"));
            let Some(window) = app.get_webview_window("main") else {
                write_debug_log_all(&paths, &format!("[diag-{tag}] no main webview window"));
                return;
            };

            // On macOS WKWebView, calling url()/eval() on a still-blank webview
            // sends a request handled on the MAIN thread that unwraps a None URL
            // and panics the whole process. The webview is blank only for the
            // first ~1s after launch; it has navigated well before 8s. Skip the
            // webview-touching diagnostics until then so we never race the blank
            // state. (Normal GUI sessions load the webview within <1s, so the
            // 8s/15s diagnostics still capture real state.)
            if wait < 8 {
                write_debug_log_all(&paths, &format!("[diag-{tag}] skip webview-touching (webview may still be blank)"));
                return;
            }

            log_webview_state(&window, &paths, &format!("diag-{tag}"));
            inject_js_error_hooks(&window, &paths, &format!("diag-{tag}"));
            if wait >= 3 {
                maybe_navigate_from_blank(&window, &paths, &format!("diag-{tag}"));
            }
            eval_webview_snapshot(&window, &paths, &format!("diag-{tag}"));
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    let exe_path = std::env::current_exe().ok();
    let debug_paths = resolve_debug_log_paths(&exe_path);

    // Truncate debug.log on every startup so it only holds the current
    // session's diagnostics. This prevents unbounded growth over time.
    truncate_debug_logs(&debug_paths);

    // Publish the paths process-globally *before* anything else can log, so
    // services/commands (e.g. the Remote Desktop setup guide trace) and the
    // frontend IPC bridge land in the same file as bootstrap diagnostics.
    infra::logging::debug_log::init_paths(debug_paths.clone());

    install_panic_hook(debug_paths.clone());

    write_debug_log_all(
        &debug_paths,
        "=== WebCraft started ===",
    );
    let _ = write_debug_log_all(&debug_paths, &format!("exe: {:?}", exe_path));
    let _ = write_debug_log_all(&debug_paths, &format!("args: {:?}", std::env::args().collect::<Vec<_>>()));
    let _ = write_debug_log_all(&debug_paths, &format!("cwd: {:?}", std::env::current_dir().ok()));
    for path in debug_paths.iter() {
        let _ = write_debug_log_all(&debug_paths, &format!("debug.log path: {:?}", path));
    }

    // ---- System & Environment diagnostics ----
    let _ = write_debug_log_all(&debug_paths, &format!("os: {}", std::env::consts::OS));
    let _ = write_debug_log_all(&debug_paths, &format!("arch: {}", std::env::consts::ARCH));
    let _ = write_debug_log_all(&debug_paths, &format!("family: {}", std::env::consts::FAMILY));

    // Key environment variables that affect WebView2 / Tauri
    for key in &[
        "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",
        "TAURI_ENV_DEBUG",
        "APPDATA",
        "LOCALAPPDATA",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "PATH",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "HOMEDRIVE",
        "HOMEPATH",
    ] {
        match std::env::var(key) {
            Ok(val) => {
                // Truncate PATH to avoid bloating the log
                if key == &"PATH" {
                    let truncated = if val.len() > 300 { &val[..300] } else { &val };
                    let _ = write_debug_log_all(&debug_paths, &format!("env {} = {}...", truncated, if val.len() > 300 { " (truncated)" } else { "" }));
                } else {
                    let _ = write_debug_log_all(&debug_paths, &format!("env {} = {}", key, val));
                }
            }
            Err(_) => {
                let _ = write_debug_log_all(&debug_paths, &format!("env {} = (not set)", key));
            }
        }
    }

    // On Windows: check WebView2 Runtime availability
    #[cfg(target_os = "windows")]
    {
        let _ = write_debug_log_all(&debug_paths, "[diag] checking WebView2 Runtime...");
        // WebView2 runtime is typically at:
        //   C:\Program Files (x86)\Microsoft\EdgeWebView\Application
        // or bundled in the app
        let possible_paths = [
            std::path::PathBuf::from(r"C:\Program Files (x86)\Microsoft\EdgeWebView\Application"),
            std::path::PathBuf::from(r"C:\Program Files\Microsoft\EdgeWebView\Application"),
            std::path::PathBuf::from(r"C:\Program Files (x86)\Microsoft\Edge\Application"),
            std::path::PathBuf::from(r"C:\Program Files\Microsoft\Edge\Application"),
        ];
        for p in &possible_paths {
            if p.exists() {
                let _ = write_debug_log_all(&debug_paths, &format!("[diag] WebView2/Edge found at: {:?}", p));
                // Try to list subdirectories (version folders)
                if let Ok(entries) = std::fs::read_dir(p) {
                    for entry in entries.flatten() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if name.starts_with(|c: char| c.is_ascii_digit()) {
                            let _ = write_debug_log_all(&debug_paths, &format!("[diag]   version dir: {}", name));
                        }
                    }
                }
            } else {
                let _ = write_debug_log_all(&debug_paths, &format!("[diag] WebView2/Edge NOT found at: {:?}", p));
            }
        }

        // Check registry for WebView2 version
        let _ = write_debug_log_all(&debug_paths, "[diag] checking registry for WebView2...");
        if let Ok(output) = std::process::Command::new("reg")
            .args(["query", r"HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BEB-22B8B6B3A6D1}", "/v", "pv"])
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            let _ = write_debug_log_all(&debug_paths, &format!("[diag] reg query HKLM WOW6432Node stdout: {}", stdout.trim()));
            if !stderr.trim().is_empty() {
                let _ = write_debug_log_all(&debug_paths, &format!("[diag] reg query HKLM WOW6432Node stderr: {}", stderr.trim()));
            }
        }
        if let Ok(output) = std::process::Command::new("reg")
            .args(["query", r"HKLM\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BEB-22B8B6B3A6D1}", "/v", "pv"])
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            let _ = write_debug_log_all(&debug_paths, &format!("[diag] reg query HKLM stdout: {}", stdout.trim()));
            if !stderr.trim().is_empty() {
                let _ = write_debug_log_all(&debug_paths, &format!("[diag] reg query HKLM stderr: {}", stderr.trim()));
            }
        }
        if let Ok(output) = std::process::Command::new("reg")
            .args(["query", r"HKCU\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BEB-22B8B6B3A6D1}", "/v", "pv"])
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            let _ = write_debug_log_all(&debug_paths, &format!("[diag] reg query HKCU stdout: {}", stdout.trim()));
            if !stderr.trim().is_empty() {
                let _ = write_debug_log_all(&debug_paths, &format!("[diag] reg query HKCU stderr: {}", stderr.trim()));
            }
        }

        // Check if msedgewebview2.exe exists in PATH or common locations
        if let Ok(output) = std::process::Command::new("where")
            .arg("msedgewebview2.exe")
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if !stdout.trim().is_empty() {
                let _ = write_debug_log_all(&debug_paths, &format!("[diag] msedgewebview2.exe found: {}", stdout.trim()));
            } else {
                let _ = write_debug_log_all(&debug_paths, "[diag] msedgewebview2.exe NOT found in PATH");
            }
        }
    }

    // Check if the exe directory is writable (for debug.log itself)
    if let Some(exe_dir) = exe_path.as_ref().and_then(|p| p.parent()) {
        let test_file = exe_dir.join(".webcraft_write_test");
        match std::fs::write(&test_file, b"test") {
            Ok(()) => {
                let _ = std::fs::remove_file(&test_file);
                let _ = write_debug_log_all(&debug_paths, &format!("[diag] exe directory is writable: {:?}", exe_dir));
            }
            Err(e) => {
                let _ = write_debug_log_all(&debug_paths, &format!("[diag] exe directory is NOT writable: {:?} ({})", exe_dir, e));
            }
        }
    }

    let debug_paths_for_setup = debug_paths.clone();
    let debug_paths_for_after = debug_paths.clone();

    let terminal_service = Arc::new(TerminalService::new());

    let result = tauri::Builder::default()
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("notification-guard")
                .js_init_script(
                    r#"(function(){
  if(window.__TAURI_INTERNALS__&&window.__TAURI_INTERNALS__.invoke){
    var orig=window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke=function(cmd){
      if(typeof cmd==='string'&&cmd.indexOf('notification')>=0){
        return Promise.resolve(false);
      }
      return orig.apply(window.__TAURI_INTERNALS__,arguments);
    };
  }
})();
"#,
                )
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .manage(terminal_service.clone())
        .setup(move |app| {
            let app_handle = app.handle();
            let debug_paths = debug_paths_for_setup.clone();
            let _ = write_debug_log_all(&debug_paths, "[setup] Tauri setup started");
            let _ = GLOBAL_APP_HANDLE.set(app_handle.clone());

            // Resolve data/log directory based on environment.
            // In production we MUST use a user-writable location.
            //
            // Windows MSIX 特殊说明：MSIX 包运行时，`app_data_dir()`（对应
            // Windows 的 %APPDATA%\Roaming\<identifier>）会被 Package
            // Framework 重定向到
            // %LOCALAPPDATA%\Packages\<PackageFamilyName>\LocalCache\Roaming\<identifier>
            // 这条路径下 SQLite 的 fsync/flock 有时会被沙盒拦下，导致
            // Connection::open 直接返回 "disk I/O error"。
            // `app_local_data_dir()`（对应 %LOCALAPPDATA%）在 MSIX 下
            // 会被重定向到
            // %LOCALAPPDATA%\Packages\<PackageFamilyName>\LocalCache\Local\<identifier>
            // 这是 Microsoft 官方推荐的"MSIX 应用的本地可写目录"，SQLite
            // 在这里可以正常打开、创建 -journal / -shm / -wal。
            //
            // 因此生产环境优先用 local_data_dir；只有拿不到时才回退到
            // roaming data_dir。开发模式仍然沿用之前的 dev 目录。
            let (data_dir, log_dir) = if cfg!(debug_assertions) {
                (get_dev_data_dir(), get_dev_log_dir())
            } else {
                let data = match app_handle.path().app_local_data_dir() {
                    Ok(p) => {
                        let _ = write_debug_log_all(
                            &debug_paths,
                            &format!("[setup] using app_local_data_dir: {:?}", p),
                        );
                        p
                    }
                    Err(e_local) => {
                        let _ = write_debug_log_all(
                            &debug_paths,
                            &format!(
                                "[setup] app_local_data_dir failed ({}), falling back to app_data_dir",
                                e_local
                            ),
                        );
                        app_handle
                            .path()
                            .app_data_dir()
                            .map_err(|e| format!("failed to resolve app_data_dir: {}", e))?
                    }
                };
                let logs = data.join("logs");
                (data, logs)
            };

            let _ = write_debug_log_all(&debug_paths, &format!("[setup] data_dir: {:?}", data_dir));
            let _ = write_debug_log_all(&debug_paths, &format!("[setup] log_dir: {:?}", log_dir));

            if let Err(e) = std::fs::create_dir_all(&data_dir) {
                eprintln!("Warning: could not create data dir {:?}: {}", data_dir, e);
                let _ = write_debug_log_all(&debug_paths, &format!("[setup] FAILED to create data dir: {}", e));
            }
            if let Err(e) = std::fs::create_dir_all(&log_dir) {
                eprintln!("Warning: could not create log dir {:?}: {}", log_dir, e);
                let _ = write_debug_log_all(&debug_paths, &format!("[setup] FAILED to create log dir: {}", e));
            }

            infra::logging::init(&log_dir);
            let _ = write_debug_log_all(&debug_paths, "[setup] logging initialized");

            tracing::info!("[app] data directory: {:?}", data_dir);
            tracing::info!("[app] log directory: {:?}", log_dir);
            for path in debug_paths.iter() {
                tracing::info!("[app] debug log path: {:?}", path);
            }

            terminal_service.set_app_handle(app_handle.clone())?;
            let _ = write_debug_log_all(&debug_paths, "[setup] terminal_service initialized");

            let db_path = data_dir.join("webcraft.db");
            let _ = write_debug_log_all(&debug_paths, &format!("[setup] db_path: {:?}", db_path));

            // 打开数据库；失败时尝试一次 fallback 到 %USERPROFILE%\webcraft
            // （即使 MSIX 沙盒 + Package Framework 全部禁写 LocalAppData，
            // 用户目录一般是可写的）。
            let (db, effective_data_dir) = match Database::open(&db_path) {
                Ok(db) => {
                    let _ = write_debug_log_all(&debug_paths, "[setup] database opened successfully");
                    (db, data_dir.clone())
                }
                Err(e) => {
                    let _ = write_debug_log_all(&debug_paths, &format!("[setup] FAILED to open database at primary path: {}", e));
                    tracing::error!("[app] failed to open database at {:?}: {}", db_path, e);

                    // fallback: %USERPROFILE%\.webcraft
                    let fallback_dir = app_handle
                        .path()
                        .home_dir()
                        .ok()
                        .map(|home| home.join(".webcraft"));

                    if let Some(fb) = fallback_dir {
                        let _ = std::fs::create_dir_all(&fb);
                        let fb_db = fb.join("webcraft.db");
                        let _ = write_debug_log_all(
                            &debug_paths,
                            &format!("[setup] retrying database at fallback: {:?}", fb_db),
                        );
                        match Database::open(&fb_db) {
                            Ok(db) => {
                                let _ = write_debug_log_all(
                                    &debug_paths,
                                    &format!(
                                        "[setup] database opened at fallback path: {:?}",
                                        fb_db
                                    ),
                                );
                                (db, fb)
                            }
                            Err(fb_err) => {
                                let _ = write_debug_log_all(
                                    &debug_paths,
                                    &format!("[setup] fallback also failed: {}", fb_err),
                                );
                                use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
                                let _ = app_handle
                                    .dialog()
                                    .message(format!(
                                        "WebCraft failed to start.\n\nUnable to open the local database at:\n{}\n\nAlso failed at fallback:\n{}\n\nReason: {}\n\nPlease check folder permissions and try again.",
                                        db_path.display(),
                                        fb_db.display(),
                                        fb_err
                                    ))
                                    .title("Database initialization failed")
                                    .kind(MessageDialogKind::Error)
                                    .blocking_show();
                                return Err(Box::new(std::io::Error::other(format!(
                                    "failed to open database at {:?} and fallback {:?}: primary={}, fallback={}",
                                    db_path, fb_db, e, fb_err
                                ))));
                            }
                        }
                    } else {
                        use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
                        let _ = app_handle
                            .dialog()
                            .message(format!(
                                "WebCraft failed to start.\n\nUnable to open the local database at:\n{}\n\nReason: {}\n\nPlease check folder permissions and try again.",
                                db_path.display(),
                                e
                            ))
                            .title("Database initialization failed")
                            .kind(MessageDialogKind::Error)
                            .blocking_show();
                        return Err(Box::new(std::io::Error::other(format!(
                            "failed to open database at {:?}: {}",
                            db_path, e
                        ))));
                    }
                }
            };
            let db_arc = Arc::new(db);

            // 初始化连接密码加密密钥（与数据库同目录，零额外安装，at-rest 加密）。
            // 失败仅告警并降级为明文存储，不阻断 app 启动。
            if let Err(e) = crate::infra::security::crypto::init(&effective_data_dir) {
                tracing::error!("[app] 连接密码加密初始化失败（将降级为明文存储）: {}", e);
            }

            let agent_service = Arc::new(AgentService::new(db_arc.clone(), terminal_service.clone()));

            // 应用启动时重置所有运行中的会话为中断状态
            match agent_service.reset_running_conversations() {
                Ok(count) if count > 0 => {
                    tracing::info!("[setup] reset {} running conversation(s) to interrupted status", count);
                }
                Ok(_) => {}
                Err(e) => {
                    tracing::warn!("[setup] failed to reset running conversations: {}", e);
                }
            }

            // 清理「复刻工作站助手」残留：反推工作站轻量化改造（2026-11-14）后该专属
            // 助手不再被播种（前端 ensureStudioAssistant 已删），但旧库里的记录连同
            // 其"请勿删除"的描述会一直挂在用户智能体列表里误导人。幂等删除（不存在
            // 则 no-op）：固定 id 是应用命名空间，用户不可能手建同名助手。
            if let Err(e) = agent_service.delete_agent("reverse-studio-assistant") {
                tracing::warn!("[setup] 清理复刻工作站助手残留失败（忽略）: {}", e);
            }

            let plugin_service = Arc::new(PluginService::new(effective_data_dir.clone(), db_arc.clone()));
            let command_executor = Arc::new(CommandExecutor::new(db_arc.clone(), app_handle.clone()));
            let icons_dir = effective_data_dir.join("icons");
            let icon_service = Arc::new(IconService::new(db_arc.clone(), icons_dir));
            let sftp_service = Arc::new(SftpService::new());
            // Push SFTP connection-lifecycle beats (connecting/ready/dropped)
            // to the transfer window in real time via the events channel.
            {
                let handle_for_status = app_handle.clone();
                sftp_service.set_status_sink(Arc::new(move |s| {
                    let _ = tauri::Emitter::emit(&handle_for_status, "sftp-status", &s);
                }));
            }
            let preview_service = Arc::new(PreviewService::new());
            let codegen_preview_service = Arc::new(CodegenPreviewService::new());
            let ssh_pool = Arc::new(ConnectionPool::new());
            let remote_exec_service = Arc::new(RemoteExecService::new(ssh_pool));
            let ops_service = Arc::new(OpsService::new(remote_exec_service.clone()));
            if let Err(e) = ops_service.ensure_builtins(&db_arc) {
                tracing::warn!("[setup] seed builtin ops scripts failed: {}", e);
            }
            // SSL 证书自动续期调度：证书剩余 ≤1 天时每小时扫描自动执行
            // certbot renew（每站点每自然日最多一次），无需手动点击。
            cert_autorenew::spawn(db_arc.clone(), ops_service.clone());
            let automation_service = Arc::new(AutomationService::new(
                db_arc.clone(),
                remote_exec_service.clone(),
                sftp_service.clone(),
                app_handle.clone(),
            ));
            let licensing_service = Arc::new(LicensingService::new(effective_data_dir.clone()));
            let _ = write_debug_log_all(
                &debug_paths,
                &format!("[setup] build: {}", env!("GIT_COMMIT_SHA")),
            );
            let _ = write_debug_log_all(&debug_paths, "[setup] all services initialized");

            // 启动后异步与 Microsoft Store 同步 entitlement，防止本地缓存被人工编辑。
            // 仅 Windows 平台有意义，其他平台是 no-op。
            // 必须把 app_handle 传下去：Windows Store API 要求在 UI 线程
            // 上调用，sync_with_store 内部会用 run_on_main_thread 投递。
            {
                let licensing_for_sync = licensing_service.clone();
                let app_handle_for_sync = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    licensing_for_sync.sync_with_store(&app_handle_for_sync).await;
                });
            }

            app_handle.manage(db_arc);
            app_handle.manage(agent_service);
            app_handle.manage(plugin_service);
            app_handle.manage(command_executor);
            app_handle.manage(icon_service);
            app_handle.manage(sftp_service);
            app_handle.manage(crate::interface::commands::connection::CredentialStash::default());
            app_handle.manage(preview_service);
            app_handle.manage(codegen_preview_service);
            // 网站反推（M1 采集层）：作业状态机 + 懒启动 loopback 回传 sink
            app_handle.manage(Arc::new(
                interface::commands::reverse::ReverseCaptureService::new(),
            ));
            // 反推第三来源（M9）：本地静态目录 / 已绑定项目产物 → loopback 投影服务
            app_handle.manage(Arc::new(
                interface::commands::reverse::LocalStaticService::new(),
            ));
            // M12：AI 画布组件级操作 —— 在途请求注册表（canvas_ops 工具 ↔ canvas_ops_reply 回包）
            app_handle.manage(Arc::new(
                crate::canvas_ops::PendingCanvasOps::new(),
            ));
            app_handle.manage(remote_exec_service);
            app_handle.manage(ops_service);
            // 启动自动化周期调度器（保证工作连续性：startup 触发 + 周期调度）。
            // 必须在 manage 之前调用：manage 会移动 automation_service 的所有权。
            if let Err(e) = automation_service.ensure_builtin_tasks() {
                tracing::warn!("[automation] 内置任务初始化失败: {}", e);
            }
            // 启动自愈（账本 §7.1 P5-1）：上次进程崩溃/强退时停在 running 的运行
            // 置为 interrupted，检查点保留，历史页可「从检查点续跑」。
            match automation_service.reset_running_runs() {
                Ok(n) if n > 0 => {
                    tracing::info!("[setup] 自动化启动自愈：{} 条 running 运行置 interrupted", n)
                }
                Ok(_) => {}
                Err(e) => tracing::warn!("[setup] 自动化启动自愈失败: {}", e),
            }
            // 启动时清理过期的运行历史（保留 90 天 + 每任务最近 200 条），防止库无限膨胀。
            match automation_service.prune_run_history(90, 200) {
                Ok((runs, steps)) if runs > 0 => {
                    tracing::info!("[automation] 历史清理：删除 {} 条运行、{} 条步骤", runs, steps);
                }
                Ok(_) => {}
                Err(e) => tracing::warn!("[automation] 历史清理失败: {}", e),
            }
            automation_service.start_scheduler();
            app_handle.manage(automation_service);
            app_handle.manage(licensing_service.clone());
            let _ = write_debug_log_all(&debug_paths, "[setup] all services registered with app_handle");

            // 本地智能体端点（HTTP + MCP）：外部 AI（Custom GPT / Claude Desktop / Cursor）经此
            // 操控编辑器。仅绑 127.0.0.1，所有调用仍过前端 canvas_ops 闸门。失败不影响主程序。
            //
            // P1-9：端点虽然只绑回环地址，但「本机可达」≠「可信」——
            //   - 来源边界（Host / Origin / Sec-Fetch-Site）默认开启，挡 DNS rebinding 与跨站直连；
            //   - token 可选，配了则恒定时间比较；显式降级开关 WEBCRAFT_AGENT_ALLOW_ANON=1。
            {
                let pending = app_handle
                    .state::<std::sync::Arc<crate::canvas_ops::PendingCanvasOps>>()
                    .inner()
                    .clone();
                let auth = crate::interface::agent_api::guard::AuthConfig::from_env();
                let extra_hosts = crate::interface::agent_api::guard::extra_hosts_from_env();
                let port: u16 = std::env::var("WEBCRAFT_AGENT_PORT")
                    .ok()
                    .and_then(|s| s.parse::<u16>().ok())
                    .unwrap_or(crate::interface::agent_api::DEFAULT_PORT);
                crate::interface::agent_api::start_agent_api(
                    app_handle.clone(),
                    pending,
                    port,
                    auth,
                    extra_hosts,
                    licensing_service.clone(),
                );
            }

            // Inspect the webview: log if main window exists and its URL.
            // NOTE: During setup the webview URL may still be about:blank because
            // Tauri navigates to the embedded frontend AFTER setup completes.
            // Do NOT manually navigate here – on Windows, navigating to
            // tauri://localhost/ overrides Tauri's own navigation and WebView2
            // does not support the tauri:// scheme (it uses https://tauri.localhost/).
            if let Some(window) = app_handle.get_webview_window("main") {
                let _ = write_debug_log_all(&debug_paths, "[setup] main webview window found");

                // NOTE: intentionally NOT reading window.url() here. On macOS
                // WKWebView, `webview.URL()` is None while the webview is still
                // blank and wry unwraps it → panic on the MAIN thread event loop
                // (the url() request is handled by `handle_user_message`). The
                // URL is inspected later by the diagnostics thread once loaded.

                // Log window properties (these do not touch the webview URL)
                let _ = write_debug_log_all(&debug_paths, &format!("[setup] window label: {}", window.label()));
                let _ = write_debug_log_all(&debug_paths, &format!("[setup] window is_visible: {}", window.is_visible().unwrap_or(false)));
                let _ = write_debug_log_all(&debug_paths, &format!("[setup] window is_decorated: {}", window.is_decorated().unwrap_or(false)));
                if let Ok(size) = window.inner_size() {
                    let _ = write_debug_log_all(&debug_paths, &format!("[setup] window inner_size: {}x{}", size.width, size.height));
                }
                if let Ok(pos) = window.outer_position() {
                    let _ = write_debug_log_all(&debug_paths, &format!("[setup] window position: ({}, {})", pos.x, pos.y));
                }
            } else {
                let _ = write_debug_log_all(&debug_paths, "[setup] WARNING: no main webview window found");
            }

            // Log all available windows (label only — URL skipped to avoid the
            // blank-webview panic described above)
            let all_windows = app_handle.webview_windows();
            let _ = write_debug_log_all(&debug_paths, &format!("[setup] total webview windows: {}", all_windows.len()));
            for (label, _win) in &all_windows {
                let _ = write_debug_log_all(&debug_paths, &format!("[setup]   window '{}' (URL skipped during blank)", label));
            }

            // Log Tauri app info
            let _ = write_debug_log_all(&debug_paths, &format!("[setup] app identifier: {}", app_handle.config().identifier));
            let _ = write_debug_log_all(&debug_paths, &format!("[setup] app product_name: {:?}", app_handle.config().product_name));
            let _ = write_debug_log_all(&debug_paths, &format!("[setup] app version: {:?}", app_handle.config().version));
            if let Some(frontend_dist) = &app_handle.config().build.frontend_dist {
                let _ = write_debug_log_all(&debug_paths, &format!("[setup] config frontendDist: {:?}", frontend_dist));
            } else {
                let _ = write_debug_log_all(&debug_paths, "[setup] config frontendDist: (not set)");
            }
            if let Some(dev_url) = &app_handle.config().build.dev_url {
                let _ = write_debug_log_all(&debug_paths, &format!("[setup] config devUrl: {}", dev_url));
            }
            if let Some(csp) = &app_handle.config().app.security.csp {
                let _ = write_debug_log_all(&debug_paths, &format!("[setup] config CSP: {}", csp));
            } else {
                let _ = write_debug_log_all(&debug_paths, "[setup] config CSP: (not set)");
            }

            // Mirror frontend diagnostic events into debug.log and tracing.
            let debug_paths_listener = debug_paths.clone();
            let _frontend_diag_listener = app_handle.listen("frontend-diagnostic", move |event| {
                let payload = event.payload().to_string();
                write_debug_log_all(&debug_paths_listener, &format!("[frontend-diagnostic] {payload}"));
                tracing::info!("[frontend-diagnostic] {payload}");
            });
            let debug_paths_js_listener = debug_paths.clone();
            let _js_diag_listener = app_handle.listen("js-diagnostic", move |event| {
                let payload = event.payload().to_string();
                write_debug_log_all(&debug_paths_js_listener, &format!("[js-diagnostic] {payload}"));
                tracing::info!("[js-diagnostic] {payload}");
            });

            if let Some(window) = app_handle.get_webview_window("main") {
                inject_js_error_hooks(&window, &debug_paths, "setup-immediate");
            }

            spawn_webview_diagnostics(app_handle.clone(), debug_paths.clone());

            let _ = write_debug_log_all(&debug_paths, "[setup] setup completed successfully");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            interface::commands::terminal::spawn_terminal,
            interface::commands::terminal::write_to_terminal,
            interface::commands::terminal::kill_terminal,
            interface::commands::terminal::resize_terminal,
            interface::commands::terminal::relay_execute_command,
            interface::commands::terminal::get_terminal_cwd,
            interface::commands::terminal::local_copy_files,
            interface::commands::terminal::ensure_local_dir,
            interface::commands::terminal::read_local_text_file,
            interface::commands::terminal::write_local_text_file,
            interface::commands::terminal::remove_local_dir,
            interface::commands::terminal::append_terminal_log,
            interface::commands::terminal::list_available_shells,
            interface::commands::terminal::terminal_session_alive,
            interface::commands::session::list_sessions,
            interface::commands::session::create_session,
            interface::commands::session::delete_session,
            interface::commands::command::get_command_history,
            interface::commands::command::save_command_history,
            interface::commands::command::search_command_history,
            interface::commands::command::list_snippets,
            interface::commands::command::save_snippet,
            interface::commands::command::delete_snippet,
            interface::commands::command::parse_command,
            interface::commands::command::parse_command_only,
            interface::commands::command::record_exit_code,
            interface::commands::command::delete_command_history,
            interface::commands::command::clear_command_history,
            interface::commands::command::delete_command_history_batch,
            interface::commands::profile::list_profiles,
            interface::commands::profile::save_profile,
            interface::commands::profile::delete_profile,
            interface::commands::connection::list_connections,
            interface::commands::connection::save_connection,
            interface::commands::connection::delete_connection,
            interface::commands::connection::test_connection,
            interface::commands::connection::stash_sftp_credentials,
            interface::commands::connection::take_stashed_credentials,
            interface::commands::agent::list_providers,
            interface::commands::agent::save_provider,
            interface::commands::agent::delete_provider,
            interface::commands::agent::list_endpoints,
            interface::commands::agent::list_endpoints_by_provider,
            interface::commands::agent::save_endpoint,
            interface::commands::agent::delete_endpoint,
            interface::commands::agent::list_models,
            interface::commands::agent::list_models_by_endpoint,
            interface::commands::agent::save_model,
            interface::commands::agent::delete_model,
            interface::commands::agent::test_endpoint_connection,
            interface::commands::agent::test_model_chat,
            interface::commands::agent::scan_ollama_models,
            interface::commands::agent::check_ollama_status,
            interface::commands::agent::list_agents,
            interface::commands::agent::save_agent,
            interface::commands::agent::delete_agent,
            interface::commands::agent::list_conversations,
            interface::commands::agent::create_conversation,
            interface::commands::agent::delete_conversation,
            interface::commands::agent::cleanup_old_conversations,
            interface::commands::agent::update_conversation_title,
            interface::commands::agent::set_conversation_model,
            interface::commands::agent::list_messages,
            interface::commands::agent::save_message,
            interface::commands::agent::delete_messages_after,
            interface::commands::agent::run_agent,
            interface::commands::agent::stop_agent,
            interface::commands::agent::write_frontend_log,
            interface::commands::agent::append_env_ops_log,
            interface::commands::agent::append_ai_exec_log,
            interface::commands::logging::write_log_batch,
            interface::commands::logging::get_log_dir_path,
            interface::commands::agent::respond_permission,
            interface::commands::agent::update_agent_allowed_tools,
            interface::commands::agent::ensure_server_env_setup_agent,
            interface::commands::agent::ensure_ops_assistant_agent,
            interface::commands::agent::ensure_env_fix_assistant_agent,
            interface::commands::environment::get_environment,
            interface::commands::icon::list_icon_groups,
            interface::commands::icon::create_icon_group,
            interface::commands::icon::update_icon_group,
            interface::commands::icon::delete_icon_group,
            interface::commands::icon::list_custom_icons,
            interface::commands::icon::upload_custom_icon,
            interface::commands::icon::delete_custom_icon,
            interface::commands::icon::get_custom_icon_urls,
            interface::commands::icon::get_custom_icon_url,
            interface::commands::sftp::sftp_list,
            interface::commands::sftp::sftp_list_many,
            interface::commands::sftp::sftp_upload,
            interface::commands::sftp::sftp_download,
            interface::commands::sftp::sftp_remove,
            interface::commands::sftp::sftp_rename,
            interface::commands::sftp::sftp_mkdir,
            interface::commands::sftp::sftp_create_file,
            interface::commands::sftp::sftp_chmod,
            interface::commands::sftp::sftp_cancel,
            interface::commands::sftp::sftp_disconnect,
            interface::commands::licensing::check_pro_status,
            interface::commands::licensing::purchase_pro_lifetime,
            interface::commands::licensing::restore_pro_license,
            interface::commands::licensing::reset_license,
            interface::commands::licensing::extend_trial,
            interface::commands::licensing::get_pro_product_id,
            interface::commands::cms::site_create,
            interface::commands::cms::site_init_remote,
            interface::commands::deploy::site_deploy,
            interface::commands::deploy::site_deploy_check,
            interface::commands::deploy::deployment_list,
            interface::commands::deploy::deployment_get,
            interface::commands::deploy::deployment_list_by_connection,
            interface::commands::deploy::deployment_stats,
            interface::commands::deploy::deployment_rollback,
            interface::commands::deploy::site_healthz,
            interface::commands::deploy::service_get_status,
            interface::commands::deploy::service_restart,
            interface::commands::deploy::service_stop,
            interface::commands::deploy::service_start,
            interface::commands::deploy::deployment_delete,
            interface::commands::deploy::deployment_batch_delete,
            interface::commands::deploy::deployment_cleanup_site,
            interface::commands::deploy::deployment_delete_by_status,
            interface::commands::preview::site_preview_start,
            interface::commands::preview::site_preview_stop,
            interface::commands::preview::site_preview_list,
            interface::commands::ops::remote_exec,
            interface::commands::ops::ops_list_scripts,
            interface::commands::ops::ops_save_script,
            interface::commands::ops::ops_delete_script,
            interface::commands::ops::ops_toggle_script,
            interface::commands::ops::ops_run_script,
            interface::commands::ops::ops_script_runs,
            interface::commands::ops::ops_delete_script_run,
            interface::commands::ops::ops_clear_script_runs,
            interface::commands::ops::ops_prune_script_runs,
            interface::commands::ops::ops_read_file,
            interface::commands::ops::ops_write_file,
            interface::commands::ops::ops_list_dir,
            interface::commands::ops::ops_get_cert_info,
            interface::commands::automation::automation_list_tasks,
            interface::commands::automation::automation_get_task,
            interface::commands::automation::automation_save_task,
            interface::commands::automation::automation_delete_task,
            interface::commands::automation::automation_toggle_task,
            interface::commands::automation::automation_run_task,
            interface::commands::automation::automation_cancel_run,
            interface::commands::automation::automation_list_runs,
            interface::commands::automation::automation_get_stats,
            interface::commands::resource::resource_list,
            interface::commands::resource::resource_get,
            interface::commands::resource::resource_links,
            interface::commands::resource::resource_reconcile,
            interface::commands::resource::register_terminal_resource,
            interface::commands::automation::automation_get_run,
            interface::commands::automation::automation_export_run,
            interface::commands::automation::automation_delete_run,
            interface::commands::automation::automation_clear_runs,
            interface::commands::automation::automation_prune_runs,
            interface::commands::automation::automation_rerun,
            interface::commands::automation::automation_resume_run,
            interface::commands::cms::site_list,
            interface::commands::cms::site_get,
            interface::commands::cms::site_update,
            interface::commands::cms::site_archive,
            interface::commands::cms::site_delete,
            interface::commands::cms::site_domain_list,
            interface::commands::cms::site_domain_add,
            interface::commands::cms::site_domain_remove,
            interface::commands::cms::site_domain_dns_check,
            interface::commands::cms::content_create,
            interface::commands::cms::content_list,
            interface::commands::cms::content_get,
            interface::commands::cms::content_save,
            interface::commands::cms::content_publish,
            interface::commands::cms::content_unpublish,
            interface::commands::cms::content_delete,
            interface::commands::cms::content_restore,
            interface::commands::cms::content_purge,
            interface::commands::cms::content_set_pinned,
            interface::commands::cms::tag_list,
            interface::commands::cms::tag_list_summaries,
            interface::commands::cms::tag_create,
            interface::commands::cms::tag_rename,
            interface::commands::cms::tag_delete,
            interface::commands::cms::content_list_tags,
            interface::commands::cms::content_set_tags,
            interface::commands::cms::content_save_version,
            interface::commands::cms::content_list_versions,
            interface::commands::cms::content_rollback,
            interface::commands::ssg::ssg_build,
            interface::commands::ssg::ssg_build_full,
            interface::commands::ssg::theme_list,
            interface::commands::media::media_upload,
            interface::commands::media::media_import_remote,
            interface::commands::media::media_list,
            interface::commands::media::media_delete,
            interface::commands::media::media_get,
            // 场景（网站）管理
            interface::commands::scene::get_all_scenes,
            interface::commands::scene::get_scene,
            interface::commands::scene::get_scenes_by_category,
            interface::commands::scene::create_scene,
            interface::commands::scene::update_scene,
            interface::commands::scene::delete_scene,
            interface::commands::scene::get_all_categories,
            interface::commands::scene::get_category,
            interface::commands::scene::save_category,
interface::commands::scene::delete_category,
interface::commands::scene::read_file_as_data_url,
interface::commands::scene::reconcile_workdir_scene,
interface::commands::scene::read_workdir_scene,
interface::commands::scene::adopt_workdir_scene,
interface::commands::scene::rename_scene_workdir,
interface::commands::scene::sync_project_name,
            // Codegen（预览与发布）
            interface::commands::codegen::write_preview_file,
            interface::commands::codegen::get_preview_url,
            interface::commands::codegen::write_publish_file,
            interface::commands::codegen::clean_output_dir,
            interface::commands::codegen::output_dir_status,
            interface::commands::codegen::check_write_conflicts,
            interface::commands::codegen::stop_preview_server,
            interface::commands::codegen::check_node_available,
            interface::commands::codegen::build_project,
            interface::commands::codegen::open_in_finder,
            // 网站反推（M1 Stage 1 采集）
            interface::commands::reverse::commands::reverse_capture_start,
            interface::commands::reverse::commands::reverse_capture_status,
            interface::commands::reverse::commands::reverse_capture_close,
            interface::commands::reverse::commands::reverse_local_stop,
            interface::commands::reverse::commands::reverse_build_project,
            interface::commands::reverse::jobs::reverse_job_list,
            interface::commands::reverse::jobs::reverse_job_scan,
            interface::commands::reverse::jobs::reverse_artifact_read,
            interface::commands::reverse::jobs::reverse_artifact_write,
            interface::commands::reverse::jobs::reverse_ledger_write,
            // Agent API 推进记忆目录（第十九轮：多轮渐进开工的记忆通道）
            interface::commands::agent_memory::agent_memory_write,
            interface::commands::agent_memory::agent_memory_read,
            // 活动模板标记（第二十三轮：四模板产物共存的"当前用哪个"全局事实）
            interface::commands::active_framework::mark_active_framework,
            interface::commands::active_framework::get_active_framework,
            // 站点项目绑定（M5-A：工作目录 → 反向绑定已有项目）
            interface::commands::site_binding::site_detect_project,
            interface::commands::site_binding::site_bind_project,
            interface::commands::site_binding::site_unbind_project,
            interface::commands::site_binding::site_get_binding,
            interface::commands::site_binding::site_publish_guard,
            // 轻量窗口：输出目录落 Agent API 契约 + 显式绑定参考项目（project.json 的 explicit 真源）
            interface::agent_api::write_agent_api_contract_command,
            interface::agent_api::write_reference_binding_command,
            // M12：AI 画布组件级操作回包（canvas_ops 工具的应答通道）
            interface::commands::canvas_ops::canvas_ops_reply,
            // 刀 60：执行端自检 —— 与 canvas_ops 同一条派发链路的只读探针
            interface::commands::canvas_ops::canvas_ops_probe,
            // 刀 46：场景检查点（AI 动手前的后悔药 —— 持久化面）
            interface::commands::scene_checkpoint::scene_checkpoint_save,
            interface::commands::scene_checkpoint::scene_checkpoint_list,
            interface::commands::scene_checkpoint::scene_checkpoint_get,
            interface::commands::scene_checkpoint::scene_checkpoint_delete,
        ])
        .build(tauri::generate_context!())
        .map(|app| {
            // Drop pooled native SFTP sessions (and their keepalive probes) on
            // exit instead of relying on process teardown. `try_state` on the
            // exact `Arc<SftpService>` type keeps this exit callback panic-free.
            app.run(move |app: &tauri::AppHandle, event: tauri::RunEvent| {
                if let tauri::RunEvent::Exit = event {
                    if let Some(sftp) = app.try_state::<Arc<SftpService>>() {
                        sftp.shutdown_all();
                    }
                }
            });
        });

    match &result {
        Ok(()) => {
            write_debug_log_all(&debug_paths_for_after, "=== WebCraft exited cleanly ===");
        }
        Err(e) => {
            write_debug_log_all(
                &debug_paths_for_after,
                &format!("=== WebCraft failed: {e} ==="),
            );
        }
    }

    result.map_err(Into::into)
}

/// Truncate all debug.log files to zero bytes. Called once at startup so
/// the log only holds the current session's diagnostics.
fn truncate_debug_logs(paths: &DebugLogPaths) {
    for path in paths.iter() {
        let _ = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(path);
    }
}

/// Append a line to a single debug log file.
/// Kept as a thin alias so existing call sites read unchanged; the size-capped
/// append itself lives in `infra::logging::debug_log`, shared with the
/// process-global sink used by services, commands and the frontend bridge.
#[allow(dead_code)]
fn write_debug_log(path: &std::path::Path, message: &str) -> std::io::Result<()> {
    infra::logging::debug_log::write_line(path, message)
}
