/**
 * Architecture Phase 2 — the capability registry is the ONE source of truth.
 *
 * Before this round the same 51-action vocabulary lived in five places:
 * executor.ts, host.tsx, apiSpec.ts/ACTION_META, actionArgs.ts and
 * canvas_ops_tool.rs (plus a generated actions.json). Adding an action meant
 * editing all of them; the real agent-API test proved they had already drifted.
 *
 * These assertions lock the derivation edges: every consumer must read from
 * CAPABILITY_REGISTRY, and the generated contracts must carry the whole
 * control-plane description (routing owner, guardrail class, argument schema).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ACTION_ARGS,
  CAPABILITY_BY_NAME,
  CAPABILITY_ORDER,
  CAPABILITY_REGISTRY,
  DESTRUCTIVE_ACTIONS,
  ORCHESTRATED_ACTIONS,
  PLAN_FORBIDDEN_ACTIONS,
  RUST_NATIVE_ACTIONS,
  SCENE_WRITE_ACTIONS,
  isReadAction,
} from "../../canvasops/capabilities";
import { ACTION_META, buildActionsManifest, buildComponentApiSpec, buildOpenApi } from "../apiSpec";
import { CANVAS_OPS_ACTION_LIST, PLAN_FORBIDDEN } from "../../canvasops/executor";
import { ARGS_SCHEMA_OVERRIDES, argsHintOf, argsSchemaOf } from "../actionArgs";
import { CANVAS_ARG_SCHEMA } from "../../canvasops/canvasContract";

function src(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

describe("Capability Registry — single source of truth", () => {
  it("vocabulary is unique, ordered and identical to the runtime executor list", () => {
    expect(CAPABILITY_REGISTRY.length).toBe(100);
    expect(new Set(CAPABILITY_ORDER).size).toBe(CAPABILITY_ORDER.length);
    expect(CAPABILITY_REGISTRY.map((c) => c.name)).toEqual([...CAPABILITY_ORDER]);
    expect([...CANVAS_OPS_ACTION_LIST]).toEqual([...CAPABILITY_ORDER]);
    expect(Object.keys(ACTION_META).sort()).toEqual([...CAPABILITY_ORDER].sort());
    expect(Object.keys(ACTION_ARGS).sort()).toEqual([...CAPABILITY_ORDER].sort());
  });

  it("every capability carries a complete, well-formed contract", () => {
    for (const c of CAPABILITY_REGISTRY) {
      expect(c.purpose.length, `${c.name} needs a description`).toBeGreaterThan(4);
      expect(c.category.length, `${c.name} needs a category`).toBeGreaterThan(0);
      expect(["read", "write", "none"], `${c.name} sideEffect`).toContain(c.sideEffect);
      expect(["frontend", "rust", "orchestrated"], `${c.name} executor`).toContain(c.executor);
      // destructive actions always require explicit confirmation
      if (c.destructive) expect(c.confirmRequired, `${c.name} must require confirm`).toBe(true);
      for (const k of c.argsRequired) {
        expect(c.argsKeys, `${c.name}.${k} required but not declared`).toContain(k);
      }
      expect(new Set(c.argsKeys).size, `${c.name} duplicate arg keys`).toBe(c.argsKeys.length);
    }
  });

  it("derived policy sets equal the sets the runtime actually uses", () => {
    expect([...PLAN_FORBIDDEN].sort()).toEqual([...PLAN_FORBIDDEN_ACTIONS].sort());
    expect([...DESTRUCTIVE_ACTIONS].sort()).toEqual(
      CAPABILITY_REGISTRY.filter((c) => c.destructive).map((c) => c.name).sort(),
    );
    expect([...SCENE_WRITE_ACTIONS].sort()).toEqual(
      CAPABILITY_REGISTRY.filter((c) => c.sceneWrite).map((c) => c.name).sort(),
    );
    expect([...ORCHESTRATED_ACTIONS].sort()).toEqual(
      CAPABILITY_REGISTRY.filter((c) => c.executor === "orchestrated").map((c) => c.name).sort(),
    );
    expect([...RUST_NATIVE_ACTIONS].sort()).toEqual(
      CAPABILITY_REGISTRY.filter((c) => c.executor === "rust").map((c) => c.name).sort(),
    );
  });

  it("read classification matches the sideEffect column", () => {
    for (const c of CAPABILITY_REGISTRY) {
      expect(isReadAction(c.name)).toBe(c.sideEffect === "read");
      expect(CAPABILITY_BY_NAME[c.name]).toBe(c);
    }
  });

  it("executor.ts and host.tsx derive from the registry instead of restating it", () => {
    const executor = src("src/canvasops/executor.ts");
    const host = src("src/canvasops/host.tsx");
    expect(executor).toContain('from "./capabilities"');
    expect(executor).toContain("export const CANVAS_OPS_ACTION_LIST = CAPABILITY_ORDER;");
    expect(executor).toContain("new Set<string>(PLAN_FORBIDDEN_ACTIONS)");
    expect(host).toContain('from "./capabilities"');
    expect(host).toContain("new Set<string>(SCENE_WRITE_ACTIONS)");
    expect(host).toContain("new Set<string>(ORCHESTRATED_NAMES)");
    // The old hand-maintained lists must be gone.
    expect(host).not.toContain('"checkpoint_save", "checkpoint_list", "checkpoint_restore"');
  });

  it("ACTIONS_ARGS / hint / schema all come from the registry", () => {
    for (const c of CAPABILITY_REGISTRY) {
      expect(ACTION_ARGS[c.name].keys).toEqual(c.argsKeys);
      expect(ACTION_ARGS[c.name].required).toEqual(c.argsRequired);
      expect(argsHintOf(c.name)).toBe(
        "{ " + c.argsKeys.map((k) => (c.argsRequired.includes(k) ? k : k + "?")).join(", ") + " }",
      );
      if (c.name === "canvas_set") {
        // The canvas argument is deliberately richer than a placeholder: an
        // external agent must see the full field set from the static contract.
        expect(argsSchemaOf(c.name)).toEqual({
          type: "object",
          properties: { canvas: CANVAS_ARG_SCHEMA },
          required: c.argsRequired,
          additionalProperties: false,
        });
      } else {
        // 2026-11-14 黑盒复检：静态契约必须自描述。旧断言把所有参数锁成
        // 「运行期闸门消费的键：xxx」占位串，等于把「外部 Agent 只能猜」写进回归锁 ——
        // 现在改为锁结构不变 + 每个参数都必须带 type 且不是占位描述。
        const schema = argsSchemaOf(c.name) as {
          type: string;
          properties: Record<string, { type?: string; description?: string }>;
          required: string[];
          additionalProperties: boolean;
        };
        expect(schema.type).toBe("object");
        expect(Object.keys(schema.properties).sort()).toEqual([...c.argsKeys].sort());
        expect(schema.required).toEqual(c.argsRequired);
        expect(schema.additionalProperties).toBe(false);
        for (const k of c.argsKeys) {
          expect(schema.properties[k].type).toBeTruthy();
          expect(schema.properties[k].description).not.toMatch(/^运行期闸门消费的键/);
        }
      }
    }
    // Enriching an argument's schema is a conscious, auditable act — the
    // override table must not silently grow into a second vocabulary.
    expect(Object.keys(ARGS_SCHEMA_OVERRIDES)).toEqual(["canvas_set"]);
  });

  it("generated contracts expose the full self-describing control plane", () => {
    const spec = buildComponentApiSpec([], { generatedAt: "FIXED-FOR-TEST" });
    const openapi = buildOpenApi(spec);
    const manifest = buildActionsManifest(spec);
    const caps = openapi["x-capabilities"] as Record<string, Record<string, unknown>>;
    const schemas = openapi["x-action-schemas"] as Record<string, unknown>;

    expect(Object.keys(caps).sort()).toEqual([...CAPABILITY_ORDER].sort());
    expect(Object.keys(schemas).sort()).toEqual([...CAPABILITY_ORDER].sort());
    for (const a of spec.actions) {
      const c = CAPABILITY_BY_NAME[a.action];
      expect(a.executor).toBe(c.executor);
      expect(a.destructive).toBe(c.destructive);
      expect(a.confirmRequired).toBe(c.confirmRequired);
      expect(a.sceneWrite).toBe(c.sceneWrite);
      expect(a.purpose).toBe(c.purpose);
      expect(caps[a.action].argsSchema).toEqual(a.argsSchema);
      expect(caps[a.action].executor).toBe(c.executor);
      expect(caps[a.action].destructive).toBe(c.destructive);
    }
    for (const a of manifest.actions) {
      const c = CAPABILITY_BY_NAME[a.action];
      expect(a.executor).toBe(c.executor);
      expect(a.destructive).toBe(c.destructive);
      expect(a.confirmRequired).toBe(c.confirmRequired);
      expect(a.sceneWrite).toBe(c.sceneWrite);
      expect(a.argsHint).toBe(argsHintOf(a.action));
    }
  });

  it("the drift that broke the real e2e test stays fixed end-to-end", () => {
    const spec = buildComponentApiSpec([], { generatedAt: "FIXED-FOR-TEST" });
    const get = spec.actions.find((a) => a.action === "component_get")!;
    expect(get.argsHint).toBe("{ id }");
    expect((get.argsSchema as { required: string[] }).required).toEqual(["id"]);
    // component_add never consumed `position`.
    const add = CAPABILITY_BY_NAME.component_add;
    expect(add.argsKeys).not.toContain("position");
    expect(add.argsKeys).toContain("transform");
    expect(spec.actions.find((a) => a.action === "component_add")!.argsHint).not.toContain("position");
    expect(CAPABILITY_BY_NAME.layer_add.argsKeys).toContain("kind");
    expect(CAPABILITY_BY_NAME.view_add.argsKeys).not.toContain("path");
  });

  it("Phase 6 visual chain is fully described and owned by Rust", () => {
    // Appended last: the frozen prefix stays byte-comparable for vocabParity.
    // (length - 26 points at preview_open: component_duplicate / editor_undo /
    // editor_redo, the two Phase-10 write actions, the five Phase 9 black-box
    // actions, the two P1 artefact-read actions, 2026-11-13 reverse_remap and
    // 2026-11-14 reverse_apply were appended afterwards — the frozen 63-item
    // prefix is untouched.)
    // 2026-11-27 追加 event_definition_* 五个动作，尾窗再移 5 位。
    // 2026-11-28 追加 checkpoint_delete（检查点安全机制强化），尾窗再移 1 位。
    // 2026-11-30 追加 scene_undo（一键撤销），尾窗再移 1 位。
    expect(CAPABILITY_ORDER[CAPABILITY_ORDER.length - 43]).toBe("preview_open");
    const open = CAPABILITY_BY_NAME.preview_open;
    expect(open.executor).toBe("rust");
    expect(open.planForbidden).toBe(true);
    expect(open.argsKeys).toEqual(["framework", "sceneId", "viewId", "force"]);
    // sceneId is optional: the frontend falls back to the active scene.
    expect(open.argsRequired).toEqual([]);
    expect(open.purpose).toContain("windowLabel");
    // 测试态强势清空：force 显式广告 + 默认守写保护的语义说明。
    expect(open.purpose).toContain("force=true");
    expect(open.purpose).toContain("WC_FOREIGN_DIR");
    expect(RUST_NATIVE_ACTIONS).toContain("preview_open");

    // Every spelling the runtime accepts must be advertised in the contract,
    // otherwise OpenAPI/MCP clients silently get a text snapshot with ok=true.
    const shot = CAPABILITY_BY_NAME.preview_screenshot;
    expect(shot.argsKeys).toContain("target");
    expect(shot.argsKeys).toContain("windowLabel");
    expect(shot.purpose).toContain("fallback:true");
    expect(argsSchemaOf("preview_screenshot")).toHaveProperty(["properties", "windowLabel"]);
    expect(CAPABILITY_BY_NAME.layout_set.purpose).toContain("warnings");
  });

  it("Rust control plane routes preview_open and never hides a capture failure", () => {
    const mod = src("src-tauri/src/interface/agent_api/mod.rs");
    const native = src("src-tauri/src/interface/agent_api/native.rs");
    const tool = src("src-tauri/src/canvas_ops/mod.rs");
    // A PNG of whatever window happens to cover the target is worse than no
    // PNG at all: raise the window before grabbing screen pixels.
    expect(tool).toContain("let _ = win.set_focus();");
    expect(mod).toContain('if action == "preview_open"');
    expect(native).toContain("pub async fn preview_open");
    expect(native).toContain("pub fn explain_missing_entity");
    // P1-7：主语实体由**动作**决定（组件/视图/图层/数据源/事件/场景共用 id 键时
    // 只有动作能分辨）—— 这条机制不许退化成「只看组件」。
    expect(native).toContain("pub(crate) fn entity_kind_of");
    // The fallback must be labelled, not disguised as a successful screenshot.
    expect(mod).toContain('obj.insert("fallback".to_string(), json!(true))');
    expect(mod).toContain('obj.insert("captureError".to_string()');
    expect(mod).toContain('obj.insert("howToFix".to_string()');
    // All three target spellings are consumed (args.* and the body-level target).
    expect(mod).toContain('let args_label = args');
    expect(mod).toContain('.get("target")');
    expect(mod).toContain('.get("windowLabel")');
    expect(mod).toContain('let label = target.clone().or(args_label);');
    // Cross-view NOT_FOUND enrichment covers both the plain and guarded paths.
    expect(mod).toContain("enrich_not_found(app, action, args, result)");
    expect(mod).toContain("enrich_not_found(app, action, args, guarded)");
  });

  it("Phase 7 residue-awareness chain is complete, guarded and Rust-routed", () => {
    // 尾部冻结窗随新动作**追加**而平移（前缀不变）：Phase 10 新增两个结构化写入动作，
    // Phase 9 黑盒补齐再追加五个，P1 产物回读再追加两个，2026-11-13 reverse_remap
    // 与 2026-11-14 reverse_apply 各再追加一个，2026-11-17 component_reparent 再追加一个，
    // 故尾窗从 11 → 13 → 18 → 20 → 21 → 22 → 23 → 26（2026-11-18 design_guide/memory_read/memory_write）。
    // 2026-11-27 追加 event_definition_* 五个动作，尾窗再移 5 位（-36/-32 → -41/-37）。
    // 2026-11-28 追加 checkpoint_delete，尾窗再移 1 位（-41/-37 → -42/-38）。
    // 2026-11-30 追加 scene_undo，尾窗再移 1 位（-42/-38 → -43/-39）。
    expect(CAPABILITY_ORDER.slice(-43, -39)).toEqual([
      "preview_open", "scene_inspect", "scene_reset", "contract_sync",
    ]);

    const inspect = CAPABILITY_BY_NAME.scene_inspect;
    expect(inspect.executor).toBe("frontend");
    expect(inspect.sideEffect).toBe("read");
    expect(isReadAction("scene_inspect")).toBe(true);
    expect(inspect.argsKeys).toContain("detail");

    const reset = CAPABILITY_BY_NAME.scene_reset;
    expect(reset.destructive).toBe(true);
    expect(reset.confirmRequired).toBe(true);
    expect(reset.planForbidden).toBe(true);
    expect(reset.sceneWrite).toBe(true);
    expect(DESTRUCTIVE_ACTIONS).toContain("scene_reset");
    expect(SCENE_WRITE_ACTIONS).toContain("scene_reset");
    expect(PLAN_FORBIDDEN_ACTIONS).toContain("scene_reset");
    expect(reset.argsKeys).toContain("confirm");

    const sync = CAPABILITY_BY_NAME.contract_sync;
    expect(sync.executor).toBe("rust");
    expect(RUST_NATIVE_ACTIONS).toContain("contract_sync");
    expect(sync.planForbidden).toBe(true);
    expect(sync.destructive).toBe(false);

    // The full-canvas read must be wired to the REAL store adapter (active view
    // reads live state, other views read their own assets), not just to a name.
    const real = src("src/canvasops/realCtx.ts");
    expect(real).toContain("inspectViews: (): OpsInspection");
    expect(real).toContain("active ? (s.components ?? []) : (v.components ?? [])");
    const exec = src("src/canvasops/executor.ts");
    expect(exec).toContain("inspectViews?(): OpsInspection");
    expect(exec).toContain('case "scene_inspect"');
    expect(exec).toContain('case "scene_reset"');

    const mod = src("src-tauri/src/interface/agent_api/mod.rs");
    const native = src("src-tauri/src/interface/agent_api/native.rs");
    const tool = src("src-tauri/src/plugins/ai_agent/canvas_ops_tool.rs");
    expect(mod).toContain('if action == "contract_sync"');
    expect(native).toContain("pub fn contract_sync");
    expect(tool).toContain('"contract_sync" => native::contract_sync');

    // The shipped handbook must stop telling external agents there are 51
    // actions / a manually opened editor window / a `position` argument.
    const readme = src("agent-api/README.md");
    expect(readme).not.toContain("51 个动作");
    expect(readme).not.toContain('"position":{"x":120,"y":80}');
    expect(readme).toContain("stage_editor");
    expect(readme).toContain("scene_inspect");
    expect(readme).toContain("scene_reset");
  });

  it("Phase 8 full self-description and parity audit are read-only and additive", () => {
    expect(CAPABILITY_ORDER.slice(-42)).toEqual([
      "scene_inspect", "scene_reset", "contract_sync",
      "editor_introspect", "parity_audit", "component_duplicate",
      "editor_undo", "editor_redo",
      // Phase 9 (P0-A): reverse pipeline exposed to external agents.
      "reverse_inspect", "reverse_from_dir",
      // Phase 10 (P1-10 甲): 结构化写入 —— 整键 patch + 字段内路径写入。
      "component_config_set", "component_field_set",
      // Phase 9 (black-box parity): field effectiveness + publish/deploy loop.
      "field_state", "site_list", "site_deploy_check", "deployment_list", "site_deploy",
      // Phase 9 (P1): deterministic read-back of the published artefact.
      "preview_dom", "preview_computed",
      // 2026-11-13: existing-job replay with explicit stale-map invalidation.
      "reverse_remap",
      // 2026-11-14: explicit DB WRITE — turn a job draft into an editable scene.
      "reverse_apply",
      // 2026-11-17: component reparent (改父 + 坐标换算 + children 双向维护 + 环检测).
      "component_reparent",
      // 2026-11-18 第十九轮: 设计规范速查 + 推进记忆目录.
      "design_guide", "memory_read", "memory_write",
      // 2026-11-24 P0 场景生命周期: 让外部 Agent 从零开始.
      "scene_create", "scene_rename", "scene_delete",
      // 2026-11-24 P0 响应式断点: 安全覆写层（不碰 store）.
      "breakpoint_list", "breakpoint_get", "breakpoint_switch",
      // 2026-11-24 P0 画布场景发布闭环: 纯产物生成写磁盘.
      "codegen_publish",
      // 2026-11-24 P1: 批量移除组件（语义更清晰 + 不占 plan_apply 额度）.
      "component_batch_remove",
      // 2026-11-24 P2: 图标库查询（只读，不暴露 upload/delete）.
      "icon_list",
      // 2026-11-24 高频实用：复制场景（比从零创建快）.
      "scene_duplicate",
      // 2026-11-27 「先定义、再绑定」：站点级事件定义 CRUD + 关联查询.
      "event_definition_list", "event_definition_add",
      "event_definition_update", "event_definition_remove",
      "event_definition_refs",
      // 2026-11-28 检查点安全机制强化：锚点/检查点清理口（压轴追加）.
      "checkpoint_delete",
      // 2026-11-30 一键撤销：危险操作后的立即回滚通路（无需先查 id，回包不含 payload）.
      "scene_undo",
    ]);
    for (const name of ["reverse_inspect", "reverse_from_dir", "reverse_remap", "reverse_apply"] as const) {
      const c = CAPABILITY_BY_NAME[name];
      expect(c.executor).toBe("orchestrated");
      expect(c.planForbidden).toBe(true);
      expect(c.sceneWrite).toBe(false); // job artifacts only; never the live scene
      expect(c.destructive).toBe(false);
      expect(ORCHESTRATED_ACTIONS).toContain(name);
    }
    expect(CAPABILITY_BY_NAME.reverse_from_dir.argsRequired).toEqual(["referenceDir"]);
    expect(CAPABILITY_BY_NAME.reverse_inspect.argsKeys).toContain("jobId");
    for (const name of ["editor_introspect", "parity_audit"] as const) {
      const c = CAPABILITY_BY_NAME[name];
      expect(c.executor).toBe("frontend");
      expect(c.sideEffect).toBe("read");
      expect(c.destructive).toBe(false);
      expect(c.sceneWrite).toBe(false);
      expect(isReadAction(name)).toBe(true);
      expect(DESTRUCTIVE_ACTIONS).not.toContain(name);
      expect(SCENE_WRITE_ACTIONS).not.toContain(name);
    }
    expect(CAPABILITY_BY_NAME.editor_introspect.argsKeys).toContain("detail");
    expect(CAPABILITY_BY_NAME.parity_audit.argsKeys).toContain("viewId");

    const exec = src("src/canvasops/executor.ts");
    const real = src("src/canvasops/realCtx.ts");
    expect(exec).toContain("editorFacts?(): EditorFacts");
    expect(exec).toContain('case "editor_introspect"');
    expect(exec).toContain('case "parity_audit"');
    // Reuse the handbook's serializer; never define a second component schema.
    expect(real).toContain("componentRegistry.getAll().map(serializeComponent)");
    expect(real).toContain("HANDLED_FIELD_TYPES");
    expect(real).toContain("LINK_TYPE_LABELS");
    // No renderer/codegen/drag implementation is touched by these read actions.
    expect(exec).toContain('source: "editor registry + apiSpec.serializeComponent (runtime)"');
    expect(exec).toContain('method: "static-contract"');
  });

  it("component_duplicate 复用 store 原生克隆：写类、可撤销、不需确认、已填缺口表", () => {
    const dup = CAPABILITY_BY_NAME.component_duplicate;
    expect(dup.executor).toBe("frontend");
    expect(dup.sideEffect).toBe("write");
    expect(dup.sceneWrite).toBe(true);
    expect(dup.destructive).toBe(false);
    expect(dup.confirmRequired).toBe(false);
    expect(dup.argsRequired).toEqual(["id"]);
    expect(SCENE_WRITE_ACTIONS).toContain("component_duplicate");
    expect(DESTRUCTIVE_ACTIONS).not.toContain("component_duplicate");
    expect(PLAN_FORBIDDEN_ACTIONS).not.toContain("component_duplicate");

    const exec = src("src/canvasops/executor.ts");
    const real = src("src/canvasops/realCtx.ts");
    const store = src("src/store/editorStore/actions/components.ts");
    const parity = src("src/canvasops/parityFacts.ts");
    expect(exec).toContain('case "component_duplicate"');
    expect(exec).toContain("ctx.duplicateComponent(id)");
    expect(real).toContain("duplicateComponent: (id) =>");
    expect(store).toContain("duplicateComponent: (id) =>");
    // 缺口表：复制/克隆从「缺口」升级为已覆盖
    expect(parity).toContain('i18n.t("canvasops:parityFacts.feature_41"), api: ["component_duplicate"]');
  });

  it("editor_undo/editor_redo 复用 store 原生撤销栈：写类、非破坏、不需确认、已填缺口表", () => {
    for (const name of ["editor_undo", "editor_redo"] as const) {
      const a = CAPABILITY_BY_NAME[name];
      expect(a.executor).toBe("frontend");
      expect(a.sideEffect).toBe("write");
      expect(a.sceneWrite).toBe(true);
      expect(a.destructive).toBe(false);
      expect(a.confirmRequired).toBe(false);
      expect(a.argsRequired).toEqual([]);
      expect(SCENE_WRITE_ACTIONS).toContain(name);
      expect(DESTRUCTIVE_ACTIONS).not.toContain(name);
      expect(PLAN_FORBIDDEN_ACTIONS).not.toContain(name);
    }
    const exec = src("src/canvasops/executor.ts");
    const real = src("src/canvasops/realCtx.ts");
    const store = src("src/store/editorStore/actions/history.ts");
    const parity = src("src/canvasops/parityFacts.ts");
    expect(exec).toContain('case "editor_undo"');
    expect(exec).toContain('case "editor_redo"');
    expect(exec).toContain("ctx.undo()");
    expect(exec).toContain("ctx.redo()");
    expect(real).toContain("undo: () => st().undo()");
    expect(real).toContain("redo: () => st().redo()");
    expect(store).toContain("undo: () => {");
    expect(store).toContain("redo: () => {");
    // 缺口表：撤销/重做从「缺口」升级为已覆盖
    expect(parity).toContain('i18n.t("canvasops:parityFacts.feature_39"), api: ["editor_undo", "editor_redo"]');
  });
});


describe("动作 purpose 的关系/作用域语义（2026-11-19 视图收口配套）", () => {
  it("view_switch 点名「动作作用域 = 当前视图」与 undo 栈清空", () => {
    const c = CAPABILITY_BY_NAME.view_switch;
    expect(c.purpose).toContain("当前活动视图");
    expect(c.purpose).toContain("undo");
  });

  it("layer/canvas/组件挪移动作说清「管什么、不管什么」", () => {
    expect(CAPABILITY_BY_NAME.layer_add.purpose).toContain("不决定组件坐标");
    expect(CAPABILITY_BY_NAME.canvas_set.purpose).toContain("组件装配前定稿");
    expect(CAPABILITY_BY_NAME.component_move_to_layer.purpose).toContain("不改几何坐标");
    expect(CAPABILITY_BY_NAME.component_add.purpose).toContain("绝对定位");
  });
});
