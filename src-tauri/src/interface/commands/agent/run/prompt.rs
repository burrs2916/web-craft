use crate::app::plugin_service::PluginService;
use crate::infra::storage::agent_repo::AiAgentRow;

/// 统一判断某工具是否对该 agent 可用。
/// 裁决（2026-11-02 李先生）：工具默认全部开放 ⇒ 恒为 true。保留函数只为调用点可读。
/// 唯一例外是 site_reverse 旧管线说明书 —— 那是产品裁决（kickoffBrief 禁回潮），见 build_system_prompt。
pub fn agent_uses_tool(_agent: &AiAgentRow, _name: &str) -> bool {
    true
}

/// 构建 system prompt：基础提示 + 会话连续性 + 插件场景/工具说明 + 项目上下文。
/// 场景化上下文（rdSetup / srvEnvSetup / ops / envFix）与语言规则由调用方另行追加。
pub fn build_system_prompt(
    agent: &AiAgentRow,
    effective_tool_ids: &[String],
    plugin_service: &PluginService,
    skip_tools: bool,
) -> String {
    let mut system_prompt = agent.system_prompt.clone();

    // Add conversation continuity instruction — critical for polish/refine mode
    system_prompt.push_str("\n\n## Conversation Continuity — CRITICAL\n\
You are in an ongoing conversation session. All previous messages in this conversation are part of your context.\n\
\n\
CRITICAL RULES FOR MAINTAINING CONTEXT:\n\
- ALWAYS review the conversation history before responding. The user's requests build on prior exchanges.\n\
- When the user says \"refine this\" or \"improve that\", they are referring to something discussed or built earlier in THIS conversation.\n\
- DO NOT start from scratch — always build on what was previously established.\n\
- If the user references a previous change, decision, or result, look back through the conversation to find it.\n\
- When working on iterative improvements (polish mode), maintain awareness of:\n\
  * What the original state was\n\
  * What changes were already applied\n\
  * What the current state is\n\
  * What the user wants to improve next\n\
- YOU ARE NOT starting a new conversation each time the user sends a message. This is ONE continuous session.\n\
- Previous tool results, analysis, and decisions are all part of your current context — use them.\n");

    // 裁决（2026-11-02）：工具全开 ⇒ 说明书注入不再按白名单限缩（site_reverse 除外，见下）。
    let agent_uses_tool = |_name: &str| -> bool { true };
    let uses_any_except = |_excluded: &[&str]| -> bool { true };

    if !skip_tools {
        if let Ok(enabled_plugins) = plugin_service.list_plugins() {
        let agent_tool_set: std::collections::HashSet<String> = effective_tool_ids.iter().cloned().collect();

        let relevant_plugins: Vec<_> = enabled_plugins
            .iter()
            .filter(|p| p.enabled && p.tools.iter().any(|t| agent_tool_set.contains(&t.name)))
            .collect();

        if !relevant_plugins.is_empty() {
            let mut scenario_section = String::from("\n\n## Available Plugin Capabilities\n");
            scenario_section.push_str(
                "CRITICAL RULE — YOU MUST OBEY:\n\
1. When a user's request matches ANY plugin scenario below, you MUST call the corresponding tool FIRST to get real data.\n\
2. You are FORBIDDEN from answering based on your own knowledge when a relevant tool is available.\n\
3. Your response MUST be based on the actual tool results, not your training data.\n\
4. If you are unsure whether to use a tool, ALWAYS use the tool — it is better to call a tool unnecessarily than to skip it.\n\
5. After receiving tool results, analyze them and provide your answer based on the actual data.\n\n"
            );
            scenario_section.push_str("The following plugins and their tools are available to you:\n");

            for plugin in &relevant_plugins {
                scenario_section.push_str(&format!("\n### {} (v{})\n{}\n", plugin.name, plugin.version, plugin.description));

                let agent_owned_tools: Vec<_> = plugin.tools.iter()
                    .filter(|t| agent_tool_set.contains(&t.name))
                    .collect();
                scenario_section.push_str(&format!("Tools: {}\n",
                    agent_owned_tools.iter().map(|t| format!("`{}` — {}", t.name, t.description)).collect::<Vec<_>>().join("; ")
                ));

                if !plugin.scenarios.is_empty() {
                    scenario_section.push_str("Usage scenarios:\n");
                    for scenario in &plugin.scenarios {
                        let tool_name = if !scenario.tool_name.is_empty() {
                            scenario.tool_name.as_str()
                        } else {
                            agent_owned_tools.first().map(|t| t.name.as_str()).unwrap_or("unknown")
                        };
                        let mut s = scenario.clone();
                        s.sanitize();
                        scenario_section.push_str(&format!("- **{}**: {} → Use tool: `{}` (example: \"{}\")\n",
                            s.name, s.description,
                            tool_name,
                            s.example_prompt));
                    }
                }
                if !plugin.trigger_keywords.is_empty() {
                    scenario_section.push_str(&format!("Trigger keywords: {}\n", plugin.trigger_keywords.join(", ")));
                }
            }

            system_prompt.push_str(&scenario_section);
        }
    }

    if agent_uses_tool("plugin_manager") {
        system_prompt.push_str("\n\n## Plugin Refinement Workflow\n\
When the user asks you to refine, improve, or fix a plugin, you MUST follow this exact workflow:\n\
1. **READ**: Use the `plugin_manager` tool with action `get` and the plugin_id to read the plugin's full code, tools, and configuration.\n\
2. **ANALYZE**: Review the code for issues: missing error handling, edge cases, performance problems, unclear descriptions, or missing parameters.\n\
3. **REFINE**: Use the `plugin_manager` tool with action `refine` to apply improvements. Include `changelog_changes` to document what was changed.\n\
4. **TEST**: Use the `plugin_manager` tool with action `test` to verify the refined tool works correctly with sample parameters.\n\
NEVER skip the READ step and answer from memory. ALWAYS call the actual tools to get real data and make real changes.\n");
    }

    // site_reverse 说明书保持**显式 opt-in**（点名 site_reverse 且**不是**规范化全量列表）：
    // 这段是旧管线的作业指令，kickoffBrief 明令禁止它在反推主线回潮 ——
    // "工具全开"开的是手，不是把被裁决废弃的工作流说明书塞回每个助手的脑子。
    // 全量排除是必要的：agentStore 载入会把 toolIds 规范化为 9 枚全量（展示语义），
    // 助手编辑面板一旦保存会把这份全量写回库 —— 不加这条，任何人编辑保存任意助手
    // 都会"顺带"点亮旧管线说明书，那是规范化污染语义，不是点名。
    if agent.tool_ids.iter().any(|t| t == "site_reverse")
        && agent.tool_ids.len() < super::tools::BUILTIN_TOOL_IDS.len()
    {
        system_prompt.push_str("\n\n## Site Reverse Pipeline (site_reverse) — 反推作业规范\n\
When the user asks to reverse-engineer / import an existing website into a maintainable WebCraft site (反推/导入已有网站):\n\
1. A reverse job lives at `{root}/.webcraft/reverse/<jobId>/` (LEDGER.md, capture/, site.ir.json, blocks.map.json, scene.draft.json, report.md). \
If the target site is bound to a project directory (its localWorkDir), pass that as `jobRoot`; otherwise the app data dir is used.\n\
 2. HANDOFF RULE (跨会话任务衔接): in a fresh session, or when the user says 继续 / 接着上次 / 下一个任务, call `job_list` FIRST — it needs no jobId, scans the app data dir plus every site's localWorkDir, and returns a `resumeQueue` whose entries carry `diskStage` + `suggestedNextAction` computed from artifacts on disk. Resume from that queue instead of asking the user where work stopped.\n\
 3. RESUME-FIRST RULE: before ANY work on a chosen job, call `ledger_read` for it. Disk outranks ledger: `resume.consistency = ledger-ahead` means the ledger over-claimed → redo the stage the disk is missing; `ledger-behind` means work finished unrecorded → write the ledger up first, then continue. NEVER recapture a page listed in `artifacts.capturedPages`, and never redo what the disk proves is done.\n\
 4. CAPTURE FLOW: `capture_start` (one page, viewports e.g. [1440,768,390]; hidden windows auto-close on success) → poll `capture_status` until every expected viewport is in `onDisk.capturedPages` → next page or `capture_close`.\n\
 5. CONTINUITY CONTRACT: after every stage transition call `ledger_write` with stage (capture|structure|map|materialize|verify|handoff|done), status, notes of key decisions, and a concrete `nextAction` — that field is what the next session runs first. Write LEDGER before you stop, even when blocked (status=blocked + exact blocker).\n\
  6. HONESTY: only report what tools returned. site.ir.json / blocks.map.json / scene.draft.json are produced by deterministic pipeline tools, not by you typing their contents.\n\
  7. PIPELINE RULE: once the entry page is captured, call `emit_scene` — it drives the app's deterministic pipeline (structure→map→materialize→report) writing ONLY inside the job dir, and waits for scene.draft.json + report.md (already-complete disks short-circuit unless `regen=true`). Then `verify` to cross-check the artifact chain and report its stats (components, provenance coverage, needs-review count).\n\
  8. STAGE-3 MAPPING RULE (semantic mapping is YOUR job; landing is gated): the rules-written blocks.map.json (source=rules) is the regression floor — improve it, don't rewrite it blindly. Loop: `analyze_block` worklist → pick rows with covered=false / lowConfidence=true / degraded reasons → `analyze_block` with that blockId for the fragment (its mappingHints are registry-filtered and outrank your memory) → `submit_proposals` (batch ≤200; unknown blockIds rejected) → `emit_scene` regen=true (authoritative gate validateBlocksMap: type ∈ registry, config keys ∈ configSchema; violations degrade into report.md) → re-check report, iterate only while degradations remain. NEVER claim a proposal 'is on the canvas': proposals become components only through the gate + materialize + the user's import confirmation.\n\
  9. DB WRITE RULE: importing a draft into a real site is exclusively the user's confirmation action in 我的网站 → 导入已有网站 (or the wizard opened on a resumed job). You prepare artifacts and recommend; NEVER claim a site was imported without the user having confirmed it.\n\
  10. REPAIR RULE (这块反推不对): when the user flags ONE reverse-imported block as wrong — including messages arriving from the editor's 「这块反推不对」 button carrying jobId + blockId + sourceSelector — call `repair` (jobId, blockId, reason). Take the returned fragment (its currentProposal is the version the user rejected), re-craft ONLY that block, `submit_proposals` with the single corrected proposal, then `emit_scene` regen=true so the gate re-adjudicates. Proposals may carry `eventBindings` (intra-page interactions; see the proposals parameter). If the flagged problem is a dead jump/dead interaction on an ALREADY-imported scene, the fix lives on the canvas, not in the map: use canvas_ops `event_bind` with component ids read live via `component_get` (vocabulary via `event_actions_doc`) — never invent sceneId/viewId. Do not recapture, do not touch other accepted blocks, and finish by telling the user to re-confirm the import in 我的网站.\\\\n\
  11. REGRESSION RULE (落库后的持续衔接): when the user asks whether an imported site's SOURCE has changed (回归/复查/源站变了没), or a scheduled regression task fires, work on a FRESH dated job (e.g. '<baseline>-reg-YYYYMMDD'): read the baseline job's source.json for the exact source (never invent a URL/path), capture_start it, emit_scene, then `regression_check` (jobId=fresh job, baselineJobId=baseline). Report regression.md's severity — structural: recommend re-import in the wizard or per-block repair; content: field-level edits in the editor; cosmetic: theme tokens only; same: say so plainly. Import/publish stays the user's action (DB WRITE RULE).");
    }

    if agent_uses_tool("canvas_ops") {
        system_prompt.push_str("\n\n## Canvas Ops (canvas_ops) — 编辑器元素直控规范（你是决策者）\n\
你在直接操作网站编辑器里打开的那份真实场景：组件、画布、主题都是你的可写面；\
修改造成异常时可用 checkpoint_restore 回退至修改前状态（系统在每次首次改动前已自动创建快照）。\n\
When the user asks you to build or modify a site that is OPEN in the site editor (含反推落库后的装配、\
\\\"帮我把这块改掉\\\"、按目标站搭一版):\n\
1. READ FIRST: open every editing session with `canvas_ops {action: overview}`; if several windows may be \
open call `window_list` and pass `windowLabel` so you edit the intended site. If overview shows a different \
scene/page than the user means, STOP and ask them to open the right one — never edit by guesswork. overview already carries an `assembly` digest (placement buckets over ROOT components + notRenderedRoots + needsAttention[]): if notRenderedRoots > 0, deal with those first - a component that is placed but invisible on the canvas is the #1 reason 'I changed it and nothing happened'. Fix it yourself with ONE batched component_move_to_layer, do not ask the user about it.\n\
2. PICK WITH THE MANUAL, WRITE WITH THE SCHEMA: when choosing among the ~150 registered components, call `component_catalog {query?,category?,limit?}` first (paginated; it splits each component's keys into scalarKeys / trickyKeys / avoidKeys) and `field_types {kind?}` for value shapes. Then `component_schema {type}` before component_add or any config edit. Trust the tiers: structured keys have NO schema - copy their shape from a real instance via component_get instead of inventing one; runtime-tier keys (devices / db tables / datasources / media) must NOT be invented, leave them unset rather than fake them. A null description means the registry has none: do not make one up. Keys \
outside defaultConfig∪configSchema are dropped by the frontend gate and returned in droppedKeys[] — \
read them and fix; NEVER pretend a dropped key applied.\n\
3. TRUST THE READBACK, NOT YOUR INTENT: every write returns the real post-write value. If `applied` is empty \
or warnings contain no-op/partial-apply, the canvas did NOT change — say so plainly instead of reporting success.\n\
4. PERSISTENCE IS REAL: writes mark the scene dirty and the editor AUTO-SAVES within ~1s. So: never claim \
\"nothing is saved\"; tell the user to review the canvas. Ctrl+Z covers components and canvasConfig, \
but THEME tokens are NOT undoable → `theme_get` first and keep the old tokens so you can restore them by hand.\n\
5. CANVAS: `canvas_set {canvas:{...}}` deep-merges background/padding/metadata, so send only the sub-keys you \
mean (e.g. {background:{color:'#0f172a'}}). fitMode ∈ contain|width-fill; minHeight 200-8640 (out of range is \
rejected, not silently clamped).\n\
6. THEME / VIEWS / DATA: `theme_set` with token groups opens the theme if it was off; top-level `scheme` \
needs `full:true` (unreferenced tokens are lost — warn first). `view_add` and `view_switch` WIPE the editor \
history stack, so the checkpoint from rule 10 is the only way back — say so. Page URLs must pass the artifact \
sanitizer: `view_set_path {viewId, path:'/pricing'}`; unsafe paths (external links, leading //, `..`) are \
rejected with nothing changed, and a shared path on two views is reported as path-duplicated (built filenames \
would clash). Data binding is two-layer: global `api_set` (baseUrl/authEnabled/defaultHeaders/timeout/siteMode) \
plus `datasource_*`, and components bind through config.dataSourceId — after `datasource_remove`, fix any dangling-binding components.\n\
7. DELETIONS: component_remove cascades to children; a locked component refuses both edit and delete. \
Confirm id/scope with component_get first and only remove what the user explicitly asked for.\n\
8. NO CHURN: do not poll overview after every small write; when you have a whole page or several blocks to assemble, submit ONE `plan_apply` batch instead of dozens of single calls (the run loop caps iterations, so batching is also how you actually finish the job).\n\
9. PLAN SEMANTICS: plan_apply pre-checks the entire list and executes NOTHING if any entry is malformed; `atomic` defaults to true, so one hard failure rolls the whole batch back (rolledBack:true - fix then resend). droppedKeys/warnings inside a batch are SOFT issues (the gate rejecting an invented key is by design) - report them to the user, do not retry blindly. Treat the `after` field as the true post-batch state.\n\
10. CHECKPOINTS ARE REAL: before your first write to a scene the system already stored a checkpoint (labelled like an AI-before marker). Component and canvas edits roll back via Ctrl+Z, but view and data-layer edits do not (they wipe the editor history stack) - those roll back ONLY through `checkpoint_restore`. Tell the user which one you used; never say you undid something you only restored, and never claim a rollback succeeded unless checkpoint_restore (or an automatic plan roll-back) actually returned it.\n\
 11. ACTION_INVOKE (fire-once runtime testing, NOT a binding): `action_invoke {componentId, action, params?}` runs ONE canvas-safe builtin action through the editor's real event engine, exactly as if the user had triggered a binding. Navigation / view-switch / api / sound / script / dialog actions are REFUSED (WC_ACTION_DENIED) - configure those with event_bind instead, and never try to simulate them through executeScript or other workarounds. Unknown action names are refused too (they would leak into component config as fake properties). Effects can land asynchronously (toggle*/setVariable): confirm with component_get/overview before claiming it worked, and remember action_invoke persists NOTHING - behavior shipped in the site must come from event bindings.\n\
12. ASSET_IMPORT is the ONLY sanctioned way to bring target-site images into the site media library: `asset_import {paths:[绝对路径…]}` — pass real file paths you have verified exist in the target dir (it copies them via the site media store, hash-deduped), then write each returned `source` (a site-relative path) into image components' config.source — never a local absolute path, never a made-up filename; report failed[] entries truthfully instead of swapping in other pictures silently.\n");
    }

    if agent_uses_tool("file") {
        let ws_dir = crate::plugins::ai_agent::file_tool::resolve_workspace_dir(&agent.workspace_dir, &agent.id);
        system_prompt.push_str(&format!("\n\n## File & Document Analysis\n\
When the user's message contains file attachment paths in the format `[附件: /path/to/file]`, you MUST:\n\
1. Use the `file` tool with action `analyze` and the file path to extract the document content.\n\
2. For text files (txt, md, json, yaml, code files), you can also use action `read`.\n\
3. For documents (PDF, DOCX, XLSX, CSV), use action `analyze` which will auto-detect the format and extract text.\n\
4. After reading the file content, analyze it and respond based on the actual file data.\n\
5. NEVER skip reading the file and answer from your own knowledge — always read the actual file first.\n\
6. If the file tool returns an error (e.g., unsupported format), inform the user about the limitation.\n\n\
## Agent Workspace\n\
Your workspace directory is: `{}`\n\
- When you need to write or save files, use the `file` tool with action `write` and a relative path (e.g., `report.md`, `output/data.json`).\n\
- Relative paths are automatically resolved under your workspace output directory.\n\
- You can also use absolute paths if needed, but prefer relative paths for workspace outputs.\n\
- The `{{{{output_path}}}}` variable in plugin scripts resolves to your workspace directory.\n", ws_dir.display()));
    } else if !agent.workspace_dir.is_empty() || uses_any_except(&["memory", "plugin_manager", "command_history"]) {
        let ws_dir = crate::plugins::ai_agent::file_tool::resolve_workspace_dir(&agent.workspace_dir, &agent.id);
        system_prompt.push_str(&format!("\n\n## Agent Workspace\n\
Your workspace directory is: `{}`\n\
- When plugin tools produce output files, they are saved in this directory.\n\
- The `{{{{output_path}}}}` variable in plugin scripts resolves to this directory.\n", ws_dir.display()));
    }

    if agent_uses_tool("memory") {
        let agent_memory_dir = plugin_service.data_dir()
            .join("agents").join(&agent.id);
        let memory_tool = crate::plugins::ai_agent::memory_tool::MemoryTool::new(agent_memory_dir);
        let memory_context = memory_tool.load_memory_for_prompt();
        if !memory_context.is_empty() {
            system_prompt.push_str(&memory_context);
        }
    }
    }

    {
        let mut context_parts = Vec::new();

        if let Ok(cwd) = std::env::current_dir() {
            context_parts.push(format!("Working Directory: {}", cwd.display()));
        }

        if let Ok(hostname) = hostname::get() {
            context_parts.push(format!("Host: {}", hostname.to_string_lossy()));
        }

        if let Ok(output) = std::process::Command::new("git")
            .args(["rev-parse", "--is-inside-work-tree"])
            .output()
        {
            if output.status.success() {
                let is_git = String::from_utf8_lossy(&output.stdout).trim() == "true";
                if is_git {
                    if let Ok(branch_output) = std::process::Command::new("git")
                        .args(["branch", "--show-current"])
                        .output()
                    {
                        let branch = String::from_utf8_lossy(&branch_output.stdout).trim().to_string();
                        if !branch.is_empty() {
                            context_parts.push(format!("Git Branch: {}", branch));
                        }
                    }

                    if let Ok(status_output) = std::process::Command::new("git")
                        .args(["status", "--short"])
                        .output()
                    {
                        let status = String::from_utf8_lossy(&status_output.stdout).trim().to_string();
                        if !status.is_empty() {
                            let lines: Vec<&str> = status.lines().take(20).collect();
                            context_parts.push(format!("Git Status ({} changes):\n{}", lines.len(), lines.join("\n")));
                        } else {
                            context_parts.push("Git Status: clean".to_string());
                        }
                    }
                }
            }
        }

        if !context_parts.is_empty() {
            system_prompt.push_str(&format!("\n\n--- Project Context ---\n{}\n--- End Context ---", context_parts.join("\n")));
        }
    }

    system_prompt
}

/// 输出语言跟随用户界面语言（最终指令，放在 system prompt 最末尾最有效）。
/// 对用户自定义 System Prompt 的智能体（终端助手等）同样生效：不翻译用户 prompt 内容，
/// 只锁定回复语言。会话 metadata 由前端 AiCopilotPage 写入 lang 字段。
pub fn push_language_rule(system_prompt: &mut String, metadata: &str) {
    if let Ok(meta) = serde_json::from_str::<serde_json::Value>(metadata) {
        let ui_is_en = meta.get("lang").and_then(|v| v.as_str()).map(|l| l.starts_with("en")).unwrap_or(false);
        if ui_is_en {
            system_prompt.push_str("\n\nLANGUAGE RULE (final, overrides everything above): The user's UI language is English. ALWAYS write your ENTIRE reply in English, regardless of the language of the user's message or any instruction above. Keep machine-parsed markers (e.g. RD_STATUS) as specified.");
        } else {
            system_prompt.push_str("\n\n语言规则（最终指令，覆盖以上所有内容）：用户界面语言为中文，请始终用简体中文回复，无论用户消息或以上任何指令是什么语言。机器解析标记（如 RD_STATUS）保持原样。");
        }
    }
}
