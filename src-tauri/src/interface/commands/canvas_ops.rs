//! canvas_ops_reply / canvas_ops_probe —— AI 画布操作的回包入口与执行端自检（M12）。
//!
//! 前端 `src/canvasops/host.tsx` 执行完请求后 invoke 本命令，把结果投给正在 await 的
//! `canvas_ops` 工具（PendingCanvasOps 注册表）。用命令而非事件回包：点对点、不广播，
//! 多窗口重复应答在 resolve 处幂等吞掉。
//!
//! `canvas_ops_probe`（刀 60）复用**同一条派发链路**，只是发起方从 AI 换成界面。它的目的
//! 不是给前端开一条操作画布的后门（写动作一律拒），而是让"AI 的手到底通不通"这件事在
//! **不消耗模型配额、不用干等 25s 超时**的前提下当场可验 —— 这条链路此前的运行时证据是 0。

use crate::canvas_ops::{
    dispatch_canvas_op, is_probe_allowed, normalize_action, PendingCanvasOps, ResolveOutcome,
};
use crate::infra::logging::{debug_log, get_log_dir};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};

/// 探针默认等待秒数。AI 侧默认 25s（模型可以等），自检是"点一下就要看到答案"的诊断动作，
/// 等太久会被误读成"卡住了"；真正没有执行端时 8s 足够判死。
const PROBE_DEFAULT_WAIT_SECS: u64 = 8;

/* ══════════════ 刀 67（第五十七轮）：探针留痕 ══════════════
 *
 * **为什么是这一件**：这条主线唯一的债是"运行时零证据"，而证据此前只存在于用户的屏幕上
 * —— 自检结果显示在界面里，关掉就没了。自动化轮看不见屏幕，于是每轮都只能写"未验证"，
 * §10 那条"先让真机往返发生，再开新刀"的规则每轮卡死在同一格（它无法判断上一轮到底跑没跑通）。
 * 留痕之后，"上一次真机往返"从**用户动作**变成**可回读的事实**。
 *
 * **为什么不直接写 debug.log**（查证过，不是为了少写几行）：`lib.rs:316 truncate_debug_logs()`
 * 每次启动把 debug.log 清空 ⇒ 跨启动的证据在 debug.log 里活不过一轮。所以必须有一个只追加的文件。
 *
 * **复用而非新建**：落盘口用 `debug_log::write_line`（建目录 / 5MB 截断都是现成的），
 * 序号用 `debug_log::next_seq()` —— 同一轮里 `canvas-ops-probe.log` 与 `debug.log` 的 `#seq`
 * 能互相对账，这是"探针那次往返同时发生了什么"能被拼回来的前提。
 */

/// 留痕文件名（与 debug.log 同目录 = 应用日志目录）。
const PROBE_LOG_FILE: &str = "canvas-ops-probe.log";
/// 错误文案的字符上限。闸门拒绝时前端会附整份现场 JSON（刀 62-C），一次自检不该写出半屏日志；
/// 截断由 `debug_log::clamp` 明说总数，不装作那是完整文案。
const PROBE_ERR_MAX_CHARS: usize = 400;

/// 留痕目标路径。日志目录未初始化（单测、命令先于 init 到达）时为 `None` ——
/// 那时**不猜一个路径写**，只在回包里如实说"没留痕"。
fn probe_log_path() -> Option<PathBuf> {
    get_log_dir().map(|dir| dir.join(PROBE_LOG_FILE))
}

/// 探针结果里值得进那一行的现场事实。
///
/// 口径：**只认已知键，缺键一律 `None`**。非 overview 的读动作没有这些键，日志就写 `-`；
/// 宁缺毋滥 —— 写进日志的每个值都必须是被读到的，不是猜的（回包换形状宁可少一列）。
#[derive(Debug, Default, Clone)]
struct ProbeFacts {
    scene_id: Option<String>,
    scene_name: Option<String>,
    component_count: Option<u64>,
    not_rendered_roots: Option<u64>,
}

fn probe_facts_of(data: &Value) -> ProbeFacts {
    let scene = data.get("scene");
    let text = |v: Option<&Value>| v.and_then(|x| x.as_str()).map(str::to_string);
    ProbeFacts {
        scene_id: text(scene.and_then(|s| s.get("sceneId"))),
        scene_name: text(scene.and_then(|s| s.get("sceneName"))),
        component_count: data.get("componentCount").and_then(Value::as_u64),
        not_rendered_roots: data
            .get("assembly")
            .and_then(|a| a.get("notRenderedRoots"))
            .and_then(Value::as_u64),
    }
}

/// 那一行的正文（纯函数：形状可测，不必真开文件）。
///
/// 与 `debug_log::structured` 同族：单行、`key=value`、可 grep。刻意**不**并进 `structured`，
/// 因为它写的是会被启动清空的 debug.log（见本节开头）。
#[allow(clippy::too_many_arguments)]
fn format_probe_line(
    seq: u64,
    time: &str,
    evt: &str,
    action: &str,
    ok: bool,
    target: Option<&str>,
    facts: &ProbeFacts,
    elapsed_ms: u128,
    err: Option<&str>,
) -> String {
    let level = if ok { "INFO" } else { "WARN" };
    let scene_name = facts
        .scene_name
        .as_deref()
        .map(|n| format!(" sceneName={:?}", debug_log::one_line(n)))
        .unwrap_or_default();
    format!(
        "[canvas-ops-probe] #{seq:06} {time} {level:<5} evt={evt} action={action} ok={ok} target={} scene={} components={} notRenderedRoots={} elapsedMs={elapsed_ms}{} err={}",
        target.unwrap_or("-"),
        facts.scene_id.as_deref().unwrap_or("-"),
        facts.component_count.map(|n| n.to_string()).unwrap_or_else(|| "-".into()),
        facts.not_rendered_roots.map(|n| n.to_string()).unwrap_or_else(|| "-".into()),
        scene_name,
        match err {
            Some(e) => debug_log::one_line(&debug_log::clamp(e, PROBE_ERR_MAX_CHARS)),
            None => "-".to_string(),
        },
    )
}

/// 落一条痕。**绝不因为留痕失败而让自检本身失败**（自检是诊断动作，加一层故障只会更看不清）；
/// 但成败与否要回传给界面，界面才能说清"这一行日志在不在"。
///
/// 路径由调用方给（`probe_log_path()`）：注入式是为了让"只追加、一次一条"这件事被真测到，
/// 而不是依赖全局日志目录是否已初始化 —— 测试替身少一个字段比少一个测试更坏（§8 老账）。
fn record_probe(
    path: Option<&Path>,
    evt: &str,
    action: &str,
    ok: bool,
    target: Option<&str>,
    facts: &ProbeFacts,
    elapsed_ms: u128,
    err: Option<&str>,
) -> (bool, Option<String>) {
    let Some(path) = path else {
        return (false, None);
    };
    let line = format_probe_line(
        debug_log::next_seq(),
        &chrono::Local::now().format("%H:%M:%S%.3f").to_string(),
        evt,
        action,
        ok,
        target,
        facts,
        elapsed_ms,
        err,
    );
    match debug_log::write_line(path, &line) {
        Ok(()) => (true, Some(path.display().to_string())),
        Err(e) => {
            tracing::warn!("[canvas_ops] 探针留痕失败（不影响自检结果）: {}", e);
            (false, None)
        }
    }
}

/// 刀 67c：失败那一格的统一形状 —— `error` 原样带上错误码文案，留痕回执与成功包同形。
///
/// 为什么回 `ok:false` 而不是 `Err(字符串)`：错误通道只有一个字符串，装不下
/// `probeLogged`/`probeLogPath`，而自动化轮最需要回读的恰恰是红灯那一格（没人应答 /
/// 被设计拒掉）。刀 66 对 AI 工具面做过同一条裁决：**这类失败是内容，不是传输故障** ——
/// 该进回包，不该进 reject。probe.ts 从 `error` 串里按同一规则解析错误码，
/// 分类（refused / failed）与旧通道一字不差：本刀只给失败格买回执，不改任何判定。
fn probe_failure_payload(
    action: &str,
    elapsed_ms: u128,
    target: Option<&str>,
    error: &str,
    logged: bool,
    log_path: Option<String>,
) -> Value {
    json!({
        "ok": false,
        "action": action,
        "elapsedMs": elapsed_ms,
        "targetWindow": target,
        "error": error,
        // 回执没写成时字段也在（false + null）："带了回执但没写成"与"没带回执"是两件事
        "probeLogged": logged,
        "probeLogPath": log_path,
    })
}

/// 探针入参（wire 契约与 checkpoint/site_binding 同族：camelCase）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasOpsProbeInput {
    /// 必须是读动作（见 `is_probe_allowed`）
    pub action: String,
    #[serde(default)]
    pub args: Option<Value>,
    /// 定向窗口 = pong 里那个窗口。**指哪打哪**，证的才是"说在的那个窗口真能应答"
    #[serde(default)]
    pub window_label: Option<String>,
    #[serde(default)]
    pub wait_secs: Option<u64>,
}

/// 执行端自检：不经过模型，用 AI 的同一条链路发一次**只读**请求并等真应答。
///
/// 返回 `{ ok, action, elapsedMs, targetWindow, probeLogged, probeLogPath, data? }`；
/// 失败也回结构化包（`ok:false` + `error`，错误码原文与工具侧一字不差），界面因此
/// 可以把 `WC_CANVAS_NO_EDITOR` / `WC_CANVAS_NO_WINDOW` / `WC_CANVAS_FRONTEND_REJECTED`
/// 直接给出可操作的排查建议，而非"未知错误"。**命令体内禁止出现 `return Err`**（刀 67c，判据见
/// `probe_failure_payload`）—— 为什么只能靠源码级护栏而不是类型：本命令带 `State<'_>`
/// 引用入参，tauri 宏硬性要求这种 async 命令返回 `Result`（实测 E0277），废不掉。
/// Tauri 传输层的意外（命令不存在 / 入参反序列化失败）仍走 reject，由 probe.ts 的
/// catch 兜住并报成"旧构建/看不懂" —— 那是真正该 reject 的传输故障，与画布侧失败两回事。
///
/// 刀 67：三种结局（真往返 / 设计拒绝 / 动作名不认识）**都留痕**，一行一条写
/// `logs/canvas-ops-probe.log`。为什么要写全 —— 只记成功的那次，"没人点过"与"点了但被拦"
/// 在日志里就长一个样，而这两件事对下一轮的意义完全相反。
#[tauri::command]
pub async fn canvas_ops_probe(
    app: AppHandle,
    state: State<'_, std::sync::Arc<PendingCanvasOps>>,
    input: CanvasOpsProbeInput,
) -> Result<Value, String> {
    let started = std::time::Instant::now();
    let target = input
        .window_label
        .clone()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let ms = |t: std::time::Instant| t.elapsed().as_millis();

    let action = match normalize_action(Some(input.action.as_str())) {
        Ok(a) => a,
        Err(e) => {
            // 动作名不认识也要留一行：否则"点了自检但打错动作"与"从没点过"无法区分
            let (logged, log_path) = record_probe(
                probe_log_path().as_deref(),
                "probe_rejected",
                input.action.as_str(),
                false,
                target.as_deref(),
                &ProbeFacts::default(),
                ms(started),
                Some(&e),
            );
            // 刀 67c：这一格也带回执。action 原样回显（未归一的名字正是它的病历）
            return Ok(probe_failure_payload(
                input.action.as_str(),
                ms(started),
                target.as_deref(),
                &e,
                logged,
                log_path,
            ));
        }
    };
    if !is_probe_allowed(action) {
        // 分两种口径说清楚：不是"探针坏了"，是"探针不许干这个"
        let msg = if action == "window_list" {
            "WC_PROBE_NO_FRONTEND: window_list 由 Rust 就地应答，不经过编辑器执行端，自检它等于自欺 —— 换一个读动作（推荐 overview）".to_string()
        } else {
            format!(
                "WC_PROBE_WRITE_FORBIDDEN: 探针只跑读动作，{} 不在读侧。写画布必须走 AI 的 canvas_ops（权限卡 + 首次写自动检查点），界面后门不开",
                action
            )
        };
        let (logged, log_path) = record_probe(
            probe_log_path().as_deref(),
            "probe_denied",
            action,
            false,
            target.as_deref(),
            &ProbeFacts::default(),
            ms(started),
            Some(&msg),
        );
        // 刀 67c：设计拒绝也带回执 —— 界面从此能对"被拦下的那一格"说清证据落在哪
        return Ok(probe_failure_payload(
            action,
            ms(started),
            target.as_deref(),
            &msg,
            logged,
            log_path,
        ));
    }
    let wait_secs = input.wait_secs.unwrap_or(PROBE_DEFAULT_WAIT_SECS).clamp(5, 60);
    let args = input.args.unwrap_or_else(|| json!({}));
    match dispatch_canvas_op(&app, state.inner(), action, &args, target.clone(), wait_secs, "probe").await {
        Ok(data) => {
            let facts = probe_facts_of(&data);
            let (logged, log_path) = record_probe(
                probe_log_path().as_deref(),
                "probe_result",
                action,
                true,
                target.as_deref(),
                &facts,
                ms(started),
                None,
            );
            Ok(json!({
                "ok": true,
                "action": action,
                "elapsedMs": ms(started),
                "targetWindow": target,
                // 留痕状态要跟着结果走：界面说"已留痕"时必须有依据，没写成就说没写成
                "probeLogged": logged,
                "probeLogPath": log_path,
                "data": data,
            }))
        }
        Err(e) => {
            // 真没人回的那一格 —— 恰恰是自动化轮最需要回读证据的一格（刀 67c）
            let (logged, log_path) = record_probe(
                probe_log_path().as_deref(),
                "probe_result",
                action,
                false,
                target.as_deref(),
                &ProbeFacts::default(),
                ms(started),
                Some(&e),
            );
            Ok(probe_failure_payload(action, ms(started), target.as_deref(), &e, logged, log_path))
        }
    }
}

/// 前端回传执行结果：`{requestId, ok, data?, error?}`。
///
/// `window` 由 Tauri 注入 = 真正发起本次 invoke 的窗口，前端伪造不了。
/// 刀 45 用它做**来源校验**：请求登记了目标窗口时，别的窗口抢答一律作废（登记项保留，
/// 正确窗口仍可应答）—— 多编辑器窗口场景下 AI 不会改到错误的站点。
/// 返回 true = 已投递给等待中的工具；false = 已超时 / 未知 id / 来源窗口不符。
#[tauri::command]
pub async fn canvas_ops_reply(
    state: tauri::State<'_, std::sync::Arc<PendingCanvasOps>>,
    window: tauri::WebviewWindow,
    payload: Value,
) -> Result<bool, String> {
    let id = match payload.get("requestId") {
        Some(v) => v.as_str().unwrap_or_default().to_string(),
        None => String::new(),
    };
    Ok(match state.resolve(&id, window.label(), payload).await {
        ResolveOutcome::Delivered => true,
        ResolveOutcome::Unknown => false,
        ResolveOutcome::Mismatch => {
            tracing::warn!(
                "[canvas_ops] 窗口 {} 应答了一个不属于它的请求（id={}），已丢弃",
                window.label(),
                id
            );
            false
        }
    })
}


#[cfg(test)]
mod probe_trace_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn filled_facts() -> ProbeFacts {
        ProbeFacts {
            scene_id: Some("scene-7".into()),
            scene_name: Some("首页".into()),
            component_count: Some(12),
            not_rendered_roots: Some(3),
        }
    }

    /// 文件名是下一轮自动化回读证据的**唯一入口**，改它必须同时改台账/衔接记忆里的取证命令
    #[test]
    fn probe_log_file_name_is_stable_for_grep() {
        assert_eq!(PROBE_LOG_FILE, "canvas-ops-probe.log");
    }

    #[test]
    fn success_line_carries_every_fact_a_reader_needs() {
        let line = format_probe_line(
            42,
            "22:48:31.123",
            "probe_result",
            "overview",
            true,
            Some("main"),
            &filled_facts(),
            37,
            None,
        );
        assert!(line.starts_with("[canvas-ops-probe] #000042 22:48:31.123 INFO "));
        assert!(line.contains("evt=probe_result"));
        assert!(line.contains("action=overview"));
        assert!(line.contains("ok=true"));
        assert!(line.contains("target=main"));
        assert!(line.contains("scene=scene-7"));
        assert!(line.contains("components=12"));
        assert!(line.contains("notRenderedRoots=3"));
        assert!(line.contains("elapsedMs=37"));
        assert!(line.contains("err=-"));
        assert!(!line.contains('\n'), "一条自检必须占满一行，否则 grep 会把一次往返切成碎片");
    }

    /// 本轮最重要的一条诚实锁：**读不到 ≠ 0**。
    /// 写成 `components=0` 等于声称"这个场景一个组件都没有"，那是日志凭空造出来的事实。
    #[test]
    fn absent_facts_are_dashes_never_zero() {
        let line = format_probe_line(
            1, "00:00:00.000", "probe_result", "layer_tree", true, None, &ProbeFacts::default(), 7, None,
        );
        assert!(line.contains("scene=-"));
        assert!(line.contains("components=-"));
        assert!(line.contains("notRenderedRoots=-"));
        assert!(line.contains("target=-"));
        assert!(!line.contains("components=0"));
        assert!(!line.contains("notRenderedRoots=0"));
        assert!(!line.contains("sceneName="), "没读到的字段整列消失，不许写 sceneName=null");
    }

    #[test]
    fn denied_line_is_warn_and_keeps_the_error_code() {
        let msg = "WC_PROBE_WRITE_FORBIDDEN: 探针只跑读动作，component_add 不在读侧";
        let line = format_probe_line(
            9, "00:00:00.000", "probe_denied", "component_add", false, Some("main"),
            &ProbeFacts::default(), 0, Some(msg),
        );
        assert!(line.contains(" WARN "), "被拦下的自检不该看起来像一次成功");
        assert!(line.contains("evt=probe_denied"));
        assert!(line.contains("WC_PROBE_WRITE_FORBIDDEN"));
        assert!(line.contains("ok=false"));
    }

    /// 闸门拒绝时前端会附整份现场 JSON（刀 62-C），里面全是换行；截断与单行化都要看得见。
    #[test]
    fn long_multiline_error_is_clamped_and_collapsed() {
        let hostile = format!("WC_CANVAS_FRONTEND_REJECTED: {}\n{}", "x".repeat(2000), "第二行");
        let line = format_probe_line(
            3, "00:00:00.000", "probe_result", "overview", false, None, &ProbeFacts::default(), 1, Some(&hostile),
        );
        assert!(!line.contains('\n'));
        assert!(line.contains("truncated"));
        // 原文长度按被测值推导，不手写魔数：写死数字的断言只会在我改测试文案那天假红
        let total = hostile.chars().count();
        assert!(line.contains(&format!("total {total} chars")), "截断了也要说清原文多长，否则读者以为那就是全部");
    }

    #[test]
    fn facts_only_read_known_keys() {
        let overview = json!({
            "scene": { "sceneId": "s1", "sceneName": "首页", "activeViewId": "v1" },
            "componentCount": 5,
            "assembly": { "notRenderedRoots": 2, "placement": {} },
            "rules": []
        });
        let f = probe_facts_of(&overview);
        assert_eq!(f.scene_id.as_deref(), Some("s1"));
        assert_eq!(f.scene_name.as_deref(), Some("首页"));
        assert_eq!(f.component_count, Some(5));
        assert_eq!(f.not_rendered_roots, Some(2));

        // 别的读动作（layer_tree / component_list）没有这些键 ⇒ 全 None，不是 0
        let other = probe_facts_of(&json!({ "tree": [], "components": [] }));
        assert_eq!(other.scene_id, None);
        assert_eq!(other.component_count, None);
        assert_eq!(other.not_rendered_roots, None);

        // sceneName 为 null（未命名场景）同样算"没读到"，不许写成字符串 "null"
        let nullish = probe_facts_of(&json!({ "scene": { "sceneId": "s2", "sceneName": null } }));
        assert_eq!(nullish.scene_id.as_deref(), Some("s2"));
        assert_eq!(nullish.scene_name, None);
    }

    #[test]
    fn record_probe_appends_one_line_per_call_and_creates_dir() {
        let dir = std::env::temp_dir().join(format!(
            "webcraft_test_probe_{}_{}",
            std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()
        ));
        let path = dir.join(PROBE_LOG_FILE); // 父目录此刻还不存在

        let (ok1, p1) = record_probe(Some(&path), "probe_result", "overview", true, Some("main"), &filled_facts(), 12, None);
        let (ok2, _) = record_probe(Some(&path), "probe_denied", "component_add", false, None, &ProbeFacts::default(), 0, Some("WC_PROBE_WRITE_FORBIDDEN"));
        assert!(ok1, "留痕失败不该无声无息");
        assert!(p1.unwrap().ends_with(PROBE_LOG_FILE), "界面要能指出文件在哪");

        let text = std::fs::read_to_string(&path).expect("探针留痕文件应存在");
        let hits: Vec<&str> = text.lines().filter(|l| l.contains("[canvas-ops-probe]")).collect();
        assert_eq!(hits.len(), 2, "两次自检 = 两行，只追加、不覆盖");
        assert!(hits[0].contains("evt=probe_result"));
        assert!(hits[1].contains("evt=probe_denied"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 日志目录没初始化（单测 / 命令早于 init 到达）时：不猜路径、不 panic、也不谎称已留痕。
    #[test]
    fn missing_path_means_no_trace_but_never_a_failure() {
        let (ok, path) = record_probe(None, "probe_result", "overview", true, None, &ProbeFacts::default(), 1, None);
        assert!(!ok);
        assert!(path.is_none());
    }

    /// 源码级闸门（与刀 66 "不许再出现 `.await?`" 同族做法）：
    /// 探针的每一条出口都必须留痕 —— 少一条，"没人点过"与"点了没记上"就又是同一个样子。
    #[test]
    fn every_probe_exit_path_leaves_a_trace() {
        let src = include_str!("canvas_ops.rs");
        let start = src.find("pub async fn canvas_ops_probe").expect("探针命令必须存在");
        let body = &src[start..start + src[start..].find("\n/// 前端回传执行结果").expect("探针函数边界")];
        assert!(
            body.matches("record_probe(").count() >= 4,
            "探针四条出口（未知动作 / 写侧拒答 / 成功 / 失败）都要留痕，现在是 {}",
            body.matches("record_probe(").count()
        );
        // 正向锁（负向锁会随调用签名改动悄悄失效 = 假绿）：探针必须显式带
        // source="probe"，让前端检查点/审计能分清这次往返不是 AI 改的画布。
        assert!(
            body.contains("dispatch_canvas_op(&app, state.inner(), action, &args, target.clone(), wait_secs, \"probe\").await"),
            "探针派发必须带 source=\"probe\"，否则来源又会退回写死的 agent"
        );
        assert!(
            !body.contains(".await?"),
            "派发失败用了 `?` 早退 = 偷偷少记一条，必须走 match 的 Err 分支"
        );
    }

    /// 刀 67c：失败包必须同时带着错误原文与留痕回执 —— 红灯那一格不再是唯一没回执的出口。
    #[test]
    fn failure_payload_carries_error_and_trace_receipt() {
        let v = probe_failure_payload(
            "component_add",
            5,
            Some("main"),
            "WC_PROBE_WRITE_FORBIDDEN: 探针只跑读动作",
            true,
            Some("/tmp/wc/logs/canvas-ops-probe.log".into()),
        );
        assert_eq!(v["ok"], json!(false));
        assert_eq!(v["action"], json!("component_add"));
        assert_eq!(v["error"], json!("WC_PROBE_WRITE_FORBIDDEN: 探针只跑读动作"));
        assert_eq!(v["probeLogged"], json!(true));
        assert_eq!(v["probeLogPath"], json!("/tmp/wc/logs/canvas-ops-probe.log"));
        assert_eq!(v["targetWindow"], json!("main"));
        assert_eq!(v["elapsedMs"], json!(5));

        // 没写成时字段也必须在：logged=false + path=null 是"带了回执、明确没写成"，
        // 与"没带回执"（旧构建）是两件事 —— 前端 readProbeTrace 分得开的前提是本函数不许省键
        let v2 = probe_failure_payload("ghost", 1, None, "WC_CANVAS_BAD_ACTION: 未知动作", false, None);
        assert_eq!(v2["ok"], json!(false));
        assert_eq!(v2["probeLogged"], json!(false));
        assert!(v2["probeLogPath"].is_null());
        assert!(v2["targetWindow"].is_null());
    }

    /// 刀 67c 源码级锁：探针命令**没有 Err 通道** —— 四条出口全回结构化包。
    /// 为什么锁源码而不是锁行为：`#[tauri::command]` 要 AppHandle/State，单测起不来；
    /// 而"将来有人顺手加一条 `return Err`"恰好会把回执又弄丢一次，且没人点就没人发现。
    #[test]
    fn probe_command_has_no_error_channel() {
        let src = include_str!("canvas_ops.rs");
        let start = src
            .find("pub async fn canvas_ops_probe")
            .expect("探针命令必须存在");
        let rel = src[start..]
            .find("pub async fn canvas_ops_reply")
            .expect("探针函数边界（reply 必须排在 probe 之后）");
        let body = &src[start..start + rel];
        // 类型系统帮不上忙（带引用入参的 async 命令被 tauri 宏硬性要求返回 Result，实测 E0277），
        // 所以这一锁只能锁到源码：签名保持 Result，但体内一律 Ok(结构包)，Err 只许出现在 match 模式里
        assert!(
            body.contains("-> Result<Value, String> {"),
            "签名被改走时先在这里红，别等运行时才发现回包形状变了"
        );
        assert_eq!(
            body.matches("Ok(probe_failure_payload(").count(),
            3,
            "三支失败出口（未知动作 / 写侧拒答 / 派发失败）都要走统一失败包"
        );
        assert!(
            !body.contains("return Err("),
            "命令体内再出现 return Err = 又造出一格没有回执的出口"
        );
    }
}
