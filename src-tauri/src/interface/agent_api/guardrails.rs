//! Guardrails for destructive Agent API calls (architecture Phase 4).
//!
//! User decision: **snapshot + confirm + audit**. An external agent deleting
//! a view, a component, a layer or a batch of components must:
//!   1. pass an explicit `confirm:true`;
//!   2. get an automatic checkpoint *before* anything is destroyed;
//!   3. leave an audit record with the checkpoint id, so the action can be
//!      reversed in one call and traced after the fact.
//!
//! Scope discipline: the **confirmation** form differs by entry — HTTP / MCP
//! requires `args.confirm=true` (plus an automatic checkpoint); the in-app AI
//! tool raises destructive actions to `High` risk so the user's permission card
//! is the confirmation. Both entries now write the **same** audit ledger
//! (`crate::canvas_ops::audit`), so `audit_read` is a complete account of who
//! changed the scene, not just of external calls.
//!
//! Fail-closed on the snapshot (without a checkpoint there is no rollback),
//! fail-honest on the audit (a write failure is reported in `_guard`, never
//! silently claimed as written).

use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};
use tauri::AppHandle;

use crate::canvas_ops::audit::{append_audit, unix_secs};
use crate::canvas_ops::{dispatch_canvas_op, PendingCanvasOps};

use super::capabilities::find_action;

fn guard_id() -> String {
    let n = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    format!("guard-{n:x}")
}

/// 护栏前置：确认 + 生成真正下发给编辑器执行器的 args。
///
/// **`confirm` 必须原样透传，不得剥离**。它不只是本护栏的凭证，也是前端
/// `layer_remove` 的「非空图层可删」闸门凭证（`src/canvasops/executor.ts` 的
/// `WC_CANVAS_LAYER_NOT_EMPTY` 判据）。旧实现在此把 confirm 键从下发参数中剥离，
/// 导致外部 Agent 携带 `confirm:true` 通过 Rust 护栏、checkpoint 也已保存，
/// 前端却因读取不到该键而拒绝删除 —— 动作必然失败，审计还记录为「已确认」。
/// 其余破坏性动作的执行器不读 `confirm`，多余键不会造成副作用。
pub fn prepare_editor_args(action: &str, args: &Value) -> Result<Value, String> {
    check_confirm(action, args)?;
    Ok(args.clone())
}

/// True when the call destroys something — including a `plan_apply` batch that
/// carries any destructive op. Without this second check, batching would be a
/// trivial bypass of the whole guardrail.
pub fn needs_guard(action: &str, args: &Value) -> bool {
    if let Some(e) = find_action(action) {
        if e.destructive {
            return true;
        }
    }
    if action == "plan_apply" {
        return args
            .get("ops")
            .and_then(|v| v.as_array())
            .is_some_and(|ops| {
                ops.iter().any(|op| {
                    op.get("action")
                        .and_then(|v| v.as_str())
                        .and_then(find_action)
                        .is_some_and(|e| e.destructive)
                })
            });
    }
    false
}

/// Confirmation gate. Missing/false is a terminal, self-explaining error:
/// retrying without the flag can never succeed.
pub fn check_confirm(action: &str, args: &Value) -> Result<(), String> {
    if args.get("confirm").and_then(|v| v.as_bool()) == Some(true) {
        return Ok(());
    }
    let reason = if action == "plan_apply" {
        "该批量计划含破坏性子动作"
    } else {
        "该动作会删除或覆盖既有内容"
    };
    Err(format!(
        "WC_GUARD_CONFIRM_REQUIRED: {reason}（{action}）—— 未执行任何操作。若确属用户指令，请附加 args.confirm=true 后重试；执行前将自动保存检查点并写入审计日志，响应中的 _guard.checkpointId 可用于调用 checkpoint_restore 回退。"
    ))
}


/// Execute a destructive call behind the full guardrail.
#[allow(clippy::too_many_arguments)]
pub async fn run_guarded(
    app: &AppHandle,
    pending: &Arc<PendingCanvasOps>,
    action: &'static str,
    args: &Value,
    target: Option<String>,
    wait: u64,
    source: &str,
) -> Result<Value, String> {
    let clean = prepare_editor_args(action, args)?;

    let gid = guard_id();
    let label = format!("agent-guard/{action}/{gid}");
    // Snapshot uses the editor's own checkpoint path (host orchestration), so
    // it captures the same in-memory scene the user's manual save would.
    let checkpoint = dispatch_canvas_op(
        app,
        pending,
        "checkpoint_save",
        &json!({ "label": label }),
        target.clone(),
        wait,
        source,
    )
    .await
    .map_err(|e| {
        format!("WC_GUARD_CHECKPOINT_FAILED: {action} 未执行 —— 执行前自动保存检查点失败：{e}")
    })?;
    let checkpoint_id = checkpoint
        .get("saved")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if checkpoint_id.is_empty() {
        return Err(format!(
            "WC_GUARD_NO_CHECKPOINT: {action} 未执行 —— 检查点保存响应缺少 saved id（{checkpoint}）"
        ));
    }

    let result = dispatch_canvas_op(app, pending, action, &clean, target, wait, source).await;
    let (ok, error) = match &result {
        Ok(_) => (true, Value::Null),
        Err(e) => (false, json!(e)),
    };
    let audit_written = append_audit(
        app,
        &json!({
            "guardId": gid,
            "ts": unix_secs(),
            "source": source,
            "action": action,
            "confirm": true,
            "checkpointId": checkpoint_id,
            "checkpointLabel": label,
            "args": clean,
            "ok": ok,
            "error": error,
        }),
    )
    .is_ok();

    let guard = json!({
        "guardId": gid,
        "checkpointId": checkpoint_id,
        "checkpointLabel": label,
        "confirm": true,
        "auditWritten": audit_written,
        "restore": { "action": "checkpoint_restore", "args": { "id": checkpoint_id } },
        "note": "执行前已自动保存检查点。如需回退，调用 checkpoint_restore {id: <checkpointId>}；审计记录可通过 audit_read 查询。",
    });

    match result {
        Ok(data) => {
            let mut out: Map<String, Value> = match data {
                Value::Object(m) => m,
                other => {
                    let mut m = Map::new();
                    m.insert("result".to_string(), other);
                    m
                }
            };
            // Additive envelope: every pre-existing reply field stays where it
            // was, so old clients keep working and gain one `_guard` object.
            out.insert("_guard".to_string(), guard);
            Ok(Value::Object(out))
        }
        Err(e) => Err(format!(
            "{e}\n[guard] 动作未执行成功，但执行前快照 {checkpoint_id} 已保存；如需回退，调用 checkpoint_restore {{\"id\":\"{checkpoint_id}\"}}"
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::interface::agent_api::native::capabilities_snapshot;

    #[test]
    fn guard_covers_direct_deletes_and_batched_deletes() {
        assert!(needs_guard("component_remove", &json!({})));
        assert!(needs_guard("view_remove", &json!({})));
        assert!(needs_guard("layer_remove", &json!({})));
        assert!(!needs_guard("component_update", &json!({})));
        assert!(!needs_guard(
            "plan_apply",
            &json!({ "ops": [{ "action": "component_add" }, { "action": "component_update" }] })
        ));
        assert!(needs_guard(
            "plan_apply",
            &json!({ "ops": [{ "action": "component_add" }, { "action": "component_remove" }] })
        ));
    }

    #[test]
    fn confirm_gate_is_terminal_and_self_explaining() {
        let err = check_confirm("component_remove", &json!({ "id": "c1" }))
            .expect_err("missing confirm must be refused");
        assert!(err.contains("WC_GUARD_CONFIRM_REQUIRED"));
        assert!(err.contains("未执行任何操作"));
        assert!(check_confirm("component_remove", &json!({ "id": "c1", "confirm": true })).is_ok());
        assert!(check_confirm("component_remove", &json!({ "confirm": false })).is_err());
    }

    /// P0 回归锁：外部 Agent 携带 confirm:true 删除非空层时，Rust 护栏**不得**把
    /// confirm 从下发 args 中剥离 —— 前端 executor.ts 的 layer_remove 判据还要读取它。
    #[test]
    fn confirm_reaches_the_frontend_gate_untouched() {
        let args = json!({ "layerId": "L1", "confirm": true });
        let clean = prepare_editor_args("layer_remove", &args)
            .expect("带 confirm:true 必须过护栏");
        assert_eq!(clean["confirm"], json!(true), "confirm 被剥离 = 外部 Agent 无法删除非空层");
        assert_eq!(clean["layerId"], json!("L1"), "业务参数必须原样透传");
        assert!(
            prepare_editor_args("layer_remove", &json!({ "layerId": "L1" })).is_err(),
            "缺 confirm 仍必须被终局拒绝"
        );
    }

    #[test]
    fn capability_snapshot_exposes_the_whole_control_plane() {
        let snap = capabilities_snapshot();
        let actions = snap["actions"].as_array().expect("actions[]");
        assert_eq!(actions.len(), CANVAS_OPS_ACTIONS_LEN);
        for a in actions {
            assert!(a["argsSchema"].is_object(), "{} missing argsSchema", a["action"]);
            assert!(a["purpose"].as_str().unwrap_or("").len() > 4);
            assert!(["frontend", "rust", "orchestrated"].contains(
                &a["executor"].as_str().unwrap_or("")
            ));
        }
        let destructive: Vec<&str> = actions
            .iter()
            .filter(|a| a["destructive"].as_bool() == Some(true))
            .map(|a| a["action"].as_str().unwrap_or(""))
            .collect();
        assert!(destructive.contains(&"component_remove"));
        assert!(destructive.contains(&"view_remove"));
    }

    /// Phase 9 P1: the binary must be able to tell a black-box agent WHICH
    /// contract it implements. If build.rs ever stops compiling the digest,
    /// /health and contract_sync would silently advertise "unknown".
    #[test]
    fn compiled_contract_digest_is_exposed_to_black_box_agents() {
        use crate::interface::agent_api::capabilities::CANVAS_OPS_CONTRACT_DIGEST;
        assert_eq!(CANVAS_OPS_CONTRACT_DIGEST.len(), 14);
        assert!(CANVAS_OPS_CONTRACT_DIGEST.starts_with("fnv1a-"));
        let openapi = include_str!(concat!(env!("OUT_DIR"), "/openapi.json"));
        assert!(
            openapi.contains(CANVAS_OPS_CONTRACT_DIGEST),
            "openapi.json x-contract-digest drifted from the compiled binary"
        );
        let api_mod = include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/src/interface/agent_api/mod.rs"
        ));
        assert!(api_mod.contains("\"contractDigest\": capabilities::CANVAS_OPS_CONTRACT_DIGEST"));
        let native = include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/src/interface/agent_api/native.rs"
        ));
        assert!(native.contains("\"contractDigest\": CANVAS_OPS_CONTRACT_DIGEST"));
    }

    const CANVAS_OPS_ACTIONS_LEN: usize =
        crate::interface::agent_api::capabilities::CANVAS_OPS_ACTIONS.len();
}
