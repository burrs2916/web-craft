use std::env;
use std::fs;
use std::path::Path;

use serde_json::Value;

fn main() {
    // Stamp the current git commit into the binary so the startup log can
    // prove exactly which build is running. A source snapshot without git
    // falls back to "dev" instead of failing the build.
    let sha = std::process::Command::new("git")
        .args(["rev-parse", "--short=7", "HEAD"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "dev".to_string());
    println!("cargo:rustc-env=GIT_COMMIT_SHA={sha}");
    println!("cargo:rerun-if-changed=.git/HEAD");

    tauri_build::build();

    // ─────────────────────────────────────────────────────────────
    // 防漂移：从 TS 真相源生成的动作清单读取，编译成 &'static str 常量。
    // 这样 Rust 端的动作名 / 分组 / 副作用 / planForbidden 永远不会和 TS 源漂开，
    // 连 `dispatch_canvas_op` 需要的 `&'static str` action 都直接从这里取。
    // ─────────────────────────────────────────────────────────────
    let manifest_dir = env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR 未设置");
    // agent-api 在仓库根目录（src-tauri 的上一级）。
    let api_dir = Path::new(&manifest_dir).join("..").join("agent-api");
    let actions_path = api_dir.join("actions.json");
    let openapi_path = api_dir.join("openapi.json");
    let readme_path = api_dir.join("README.md");
    let out_dir = env::var("OUT_DIR").expect("OUT_DIR 未设置");
    let actions_out = Path::new(&out_dir).join("canvas_ops_actions.rs");
    let openapi_out = Path::new(&out_dir).join("openapi.json");
    // 导入项目时落进项目根的契约副本（原始 actions.json / README，非构建产物）。
    let contract_actions_out = Path::new(&out_dir).join("contract-actions.json");
    let contract_readme_out = Path::new(&out_dir).join("contract-readme.md");
    let component_brief_path = api_dir.join("component-brief.json");
    let contract_brief_out = Path::new(&out_dir).join("contract-component-brief.json");

    // README 总是能拷（缺失则占位），保证 include_str! 不编译失败。
    copy_asset(&readme_path, &contract_readme_out, README_FALLBACK);
    // 冷启动组件摘要：未生成时给空表，避免旧工作区编译失败；gen:api 会写真值。
    copy_asset(&component_brief_path, &contract_brief_out, "{\"components\":[]}");

    let actions_src = match fs::read_to_string(&actions_path) {
        Ok(s) => s,
        Err(_) => {
            println!(
                "cargo:warning=未找到 {}；请先在 web-craft 仓库根目录运行 `npm run gen:api` 生成动作清单，再编译 Rust。",
                actions_path.display()
            );
            // 给出可读的编译失败，而不是默默用空表导致 MCP 词表残缺。
            let stub = "compile_error!(\"agent-api/actions.json 缺失：请先在 web-craft 仓库根目录运行 `npm run gen:api` 生成动作清单，再编译 Rust。\");\n";
            let _ = fs::write(&actions_out, stub);
            let _ = fs::write(&openapi_out, "{}");
            let _ = fs::write(&contract_actions_out, "{\"actions\":[]}");
            println!("cargo:rerun-if-changed={}", actions_path.display());
            println!("cargo:rerun-if-changed={}", openapi_path.display());
            return;
        }
    };

    let parsed: Value = serde_json::from_str(&actions_src)
        .expect("解析 actions.json 失败（格式应与 buildActionsManifest 输出一致）");
    let actions = parsed["actions"]
        .as_array()
        .expect("actions.json 缺 actions[]");
    // Compile the contract identity into the binary. An external agent can
    // compare it with an on-disk contract to detect a stale agent-api folder.
    let contract_digest = parsed
        .get("contractDigest")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown");

    let mut code = String::new();
    code.push_str("// 由 build.rs 自动生成，请勿手改。源：agent-api/actions.json（TS 真相源）。\n");
    code.push_str(
        "/// 单个 canvas_ops 动作的静态元数据（name 为 &'static str，可直接传给 dispatch_canvas_op）。\n",
    );
    code.push_str("#[derive(Debug, Clone, Copy)]\n");
    code.push_str("pub struct ActionEntry {\n");
    code.push_str("    pub name: &'static str,\n");
    code.push_str("    pub category: &'static str,\n");
    code.push_str("    pub side_effect: &'static str,\n");
    code.push_str("    pub plan_forbidden: bool,\n");
    // Per-action argument JSON Schema, generated from the TS capability
    // registry. MCP tools/list consumes it so external agents see real
    // parameter shapes instead of a hand-written hint.
    code.push_str("    pub args_schema: &'static str,\n");
    code.push_str("    pub args_hint: &'static str,\n");
    code.push_str("    pub purpose: &'static str,\n");
    // Routing owner + guardrail class: replaces the second hand-maintained
    // Rust vocabulary and the hand-written is_read_action() matches! list.
    code.push_str("    pub executor: &'static str,\n");
    code.push_str("    pub destructive: bool,\n");
    code.push_str("    pub confirm_required: bool,\n");
    code.push_str("    pub scene_write: bool,\n");
    code.push_str("}\n\n");
    code.push_str("/// 全部 canvas_ops 动作（与 TS CAPABILITY_REGISTRY 同序同源）。\n");
    code.push_str("pub const CANVAS_OPS_ACTIONS: &[ActionEntry] = &[\n");
    for a in actions {
        let name = a["action"].as_str().expect("action 必须是字符串");
        let cat = a["category"].as_str().unwrap_or("");
        let se = a["sideEffect"].as_str().unwrap_or("none");
        let pf = a["planForbidden"].as_bool().unwrap_or(false);
        let purpose = a["purpose"].as_str().unwrap_or("");
        let executor = a["executor"].as_str().unwrap_or("frontend");
        let hint = a["argsHint"].as_str().unwrap_or("{}");
        let destructive = a["destructive"].as_bool().unwrap_or(false);
        let confirm = a["confirmRequired"].as_bool().unwrap_or(false);
        let scene_write = a["sceneWrite"].as_bool().unwrap_or(false);
        // Generated from the argument single-source-of-truth; fall back to an
        // empty object so older contracts still compile.
        let schema = a
            .get("argsSchema")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "{}".to_string());
        // {:?} emits a correctly escaped Rust string literal for names,
        // Chinese descriptions and the embedded JSON schema alike.
        code.push_str(&format!(
            concat!(
                "    ActionEntry {{ name: {:?}, category: {:?}, side_effect: {:?}, ",
                "plan_forbidden: {}, args_schema: {:?}, args_hint: {:?}, ",
                "purpose: {:?}, executor: {:?}, destructive: {}, ",
                "confirm_required: {}, scene_write: {} }},\n",
            ),
            name,
            cat,
            se,
            pf,
            schema,
            hint,
            purpose,
            executor,
            destructive,
            confirm,
            scene_write
        ));
    }
    code.push_str("];\n\n");

    // Flat name list for the in-app AI tool, which used to maintain a second
    // 51-entry hand-written vocabulary (and a hand-written read-action list).
    code.push_str("/// 与 CANVAS_OPS_ACTIONS 同序的动作名（供应用内 AI 工具复用，零硬编码）。\n");
    code.push_str("pub const CANVAS_OPS_ACTION_NAMES: &[&str] = &[\n");
    for a in actions {
        let name = a["action"].as_str().expect("action 必须是字符串");
        code.push_str(&format!("    {:?},\n", name));
    }
    code.push_str("];\n\n");
    code.push_str("/// Contract identity (same value as component-api.json / openapi.json).\n");
    code.push_str(&format!(
        "pub const CANVAS_OPS_CONTRACT_DIGEST: &str = {:?};\n\n",
        contract_digest
    ));
    code.push_str("/// 查表；返回 &'static，可直接传给 dispatch_canvas_op。\n");
    code.push_str("pub fn find_action(name: &str) -> Option<&'static ActionEntry> {\n");
    code.push_str("    CANVAS_OPS_ACTIONS.iter().find(|e| e.name == name)\n");
    code.push_str("}\n\n");
    code.push_str("/// 读动作分类：与 TS CapabilityRegistry.sideEffect 同源，杜绝手写 matches! 漂移。\n");
    code.push_str("pub fn is_read_action(name: &str) -> bool {\n");
    code.push_str("    find_action(name).is_some_and(|e| e.side_effect == \"read\")\n");
    code.push_str("}\n");
    fs::write(&actions_out, code).expect("写 canvas_ops_actions.rs 失败");

    // 嵌入 openapi.json 供 include_str! 使用（缺则回退空对象，不影响编译）
    copy_asset(&openapi_path, &openapi_out, "{}");
    // 原始 actions.json 副本：导入项目时落进项目根的契约（与编译期常量同源）。
    copy_asset(&actions_path, &contract_actions_out, &actions_src);

    println!("cargo:rerun-if-changed={}", actions_path.display());
    println!("cargo:rerun-if-changed={}", openapi_path.display());
    println!("cargo:rerun-if-changed={}", readme_path.display());
    println!("cargo:rerun-if-changed={}", component_brief_path.display());
}

/// 把源文件拷进 OUT_DIR 供 `include_str!` 使用；缺失则用占位内容，保证编译不崩。
fn copy_asset(src: &Path, dst: &Path, fallback: &str) {
    let content = fs::read_to_string(src).unwrap_or_else(|_| {
        println!(
            "cargo:warning=未找到 {}；使用内置占位内容（请运行 `npm run gen:api`）。",
            src.display()
        );
        fallback.to_string()
    });
    if let Err(e) = fs::write(dst, content) {
        println!("cargo:warning=写 {} 失败：{}", dst.display(), e);
    }
}

/// actions.json 缺失时 README 的占位内容（保证 include_str! 不编译失败）。
const README_FALLBACK: &str =
    "# Agent API\n\n契约文件缺失（请先 `npm run gen:api`）。运行期端点文档见 `http://127.0.0.1:18755/openapi.json`。\n";
