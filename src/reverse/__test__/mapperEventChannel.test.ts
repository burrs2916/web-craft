/**
 * 刀 D · Mapper 事件通道防回退锁
 *
 * 锁面（对应"每刀收口"的防回退要求）：
 * ① 落地面单源：MAPPER_EVENT_LANDABLE_ACTIONS ⊆ 内置动作注册表，且六个动作
 *    在发布端 scaffold/events.ts 各有 case（画布动=产物动，不许单端落）；
 * ② 闸门裁决：动作 ∈ 注册表 / 事件 ∈ 类型事件表 / 参数同款闸门 / 目标必填；
 *    注册表内但非落地面 ⇒ unresolved 点名走 canvas_ops event_bind（修复路径）；
 *    交互坏绝不连坐组件映射（提案仍 accepted）；闸门未注入 ⇒ 一律诚实丢弃；
 * ③ 物化二遍账：id 确定性、命名空间前缀剥离、跨视图/悬空/自环三类诚实丢弃、
 *    零交互不落空数组（老产物字节不变）、重放字节级一致；
 * ④ 通道纪律（源码级）：规则提案零事件；registryBridge 只转接不造第二词表；
 *    kickoffBrief 修复诊断句在位且点名动作 ∈ 双端词表；Rust 两处文案在位。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAPPER_EVENT_LANDABLE_ACTIONS,
  validateProposalEventBindings,
  type EventGateSource,
} from "../mapper/eventRules";
import { validateBlocksMap, validateProposal, type ComponentSpecSource } from "../mapper/validateProposal";
import { assembleSceneDraft, type ComponentDefaultsSource } from "../mapper/materialize";
import { buildRuleBlocksMap } from "../mapper/roleRules";
import { renderReportMd } from "../pipeline/renderReport";
import { prepareImportedScene } from "../pipeline/importScene";
import { SITE_IR_VERSION, type IrBlock, type IrPage, type MappingProposal, type ProposalEventBinding, type SiteIR } from "../siteIr";
import { BUILTIN_ACTIONS } from "../../editor/utils/eventActionRegistry";
import { CANVAS_OPS_ACTION_LIST } from "../../canvasops/executor";
import { studioRequiredCanvasActions, buildStudioKickoffBrief } from "../studio/kickoffBrief";

// ───────────────────────── 假闸门（形状 = EventGateSource；词汇刻意只用真注册表的子集） ─────────────────────────

const GATE_ACTIONS = [...MAPPER_EVENT_LANDABLE_ACTIONS, "navigateToScene", "navigate", "switchView", "executeScript", "callApi"];

const fakeGate: EventGateSource = {
  hasAction: (a) => GATE_ACTIONS.includes(a),
  eventsForComponent: (t) =>
    t === "form-input"
      ? ["onClick", "onDblClick", "onMouseEnter", "onMouseLeave", "input", "change", "focus", "blur", "keyup"]
      : ["onClick", "onDblClick", "onMouseEnter", "onMouseLeave"],
  gateActionParams: (action, params) => {
    const droppedKeys: Array<{ key: string; reason: string }> = [];
    const errors: string[] = [];
    if (action === "setData" || action === "toggleData") {
      if (!params || typeof params !== "object" || Array.isArray(params)) {
        return { droppedKeys, errors: [`动作 ${action} 缺必填参数 property/value`] };
      }
      const p = params as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      const known = action === "setData" ? ["property", "value"] : ["property", "valueA", "valueB"];
      for (const [k, v] of Object.entries(p)) {
        if (known.includes(k)) out[k] = v;
        else droppedKeys.push({ key: `params.${k}`, reason: `${action} 只认 ${known.join("/")}（其余会被忽略）` });
      }
      const missing = known.filter((k) => out[k] === undefined);
      if (missing.length > 0) errors.push(`动作 ${action} 缺必填参数 ${missing.join("/")}`);
      return { value: out, droppedKeys, errors };
    }
    if (params && typeof params === "object" && !Array.isArray(params)) {
      for (const k of Object.keys(params as object)) {
        droppedKeys.push({ key: `params.${k}`, reason: `${action} 在注册表里没有参数定义，已忽略` });
      }
    }
    return { droppedKeys, errors };
  },
};

// ───────────────────────── 单页 IR 夹具（n1 源 · n2 目标 · n3 无关块） ─────────────────────────

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
function blk(id: string, role: string): IrBlock {
  return {
    id,
    role: role as IrBlock["role"],
    tag: "div",
    provenance: { sourcePageUrl: "https://example.com/", sourceSelector: `.${id}`, sourceRect: rect(0, 0, 1440, 100) },
    content: [],
    children: [],
  } as IrBlock;
}
function pageWith(children: IrBlock[]): IrPage {
  const root = blk("root", "section");
  root.children = children;
  return {
    viewSlug: "home",
    url: "https://example.com/",
    viewport: { width: 1440, height: 900 },
    root,
    unresolved: [],
    meta: { title: "Home" },
  };
}
function irWith(p: IrPage): SiteIR {
  return {
    version: SITE_IR_VERSION,
    jobId: "jobD",
    source: { kind: "url", entryUrl: "https://example.com/", capturedAt: 0, viewports: [1440] },
    siteMap: { pages: [{ url: "https://example.com/", viewSlug: "home", isEntry: true, reachedVia: "entry", status: "captured" }], entryIndex: 0 },
    pages: [p],
    stats: { pageCount: 1, blockCount: 0, mergedGroups: 0, unresolvedCount: 0 },
  };
}
const SPEC_KEYS: Record<string, string[]> = {
  container: ["paddingX", "paddingY", "backgroundEnabled", "backgroundColor"],
  text: ["content", "textAlign", "verticalAlign"],
};
const fakeSpec: ComponentSpecSource = {
  has: (t) => t in SPEC_KEYS,
  configKeys: (t) => (t in SPEC_KEYS ? new Set(SPEC_KEYS[t]) : null),
};
const fakeDefaults: ComponentDefaultsSource = { defaults: () => ({}) };

/** n1/n2/n3 三块的标准提案（三块都落位，交互目标才解析得到）；extra 追加（如幽灵块提案） */
function baseProposals(extra: MappingProposal[] = []): MappingProposal[] {
  return [
    { blockId: "n1", componentType: "text", config: { content: "缩略图A" }, confidence: 0.9, unresolved: [] },
    { blockId: "n2", componentType: "container", config: {}, confidence: 0.9, unresolved: [] },
    { blockId: "n3", componentType: "text", config: { content: "图B" }, confidence: 0.9, unresolved: [] },
    ...extra,
  ];
}
const okBind: ProposalEventBinding = { sourceEvent: "onClick", targetAction: "show", targetBlockId: "n2" };
/** n1 提案挂一组交互（其余块不挂） */
function proposalsWith(bindings: ProposalEventBinding[]): MappingProposal[] {
  const [n1, ...rest] = baseProposals();
  return [{ ...n1, eventBindings: bindings }, ...rest];
}

function runWith(proposals: MappingProposal[], gate: EventGateSource | null) {
  const ir = irWith(pageWith([blk("n1", "text"), blk("n2", "section"), blk("n3", "text")]));
  const validation = validateBlocksMap({ version: SITE_IR_VERSION, jobId: "jobD", proposals }, fakeSpec, undefined, gate);
  const materialized = assembleSceneDraft(ir, validation, { defaults: fakeDefaults, now: () => 1730000000 });
  return { ir, validation, materialized };
}

// ───────────────────────── ① 落地面单源 ─────────────────────────

describe("刀 D ① · 落地面 = 注册表子集且双端可执行", () => {
  it("六个落地面动作逐字 ∈ BUILTIN_ACTIONS（第二事实源 = 零）", () => {
    const names = new Set(BUILTIN_ACTIONS.map((a) => a.name));
    for (const act of MAPPER_EVENT_LANDABLE_ACTIONS) expect(names.has(act), `${act} 不在内置动作注册表`).toBe(true);
    expect(MAPPER_EVENT_LANDABLE_ACTIONS.length).toBe(6);
  });
  it("导航/运行时系动作刻意不在落地面（不落假绑定）", () => {
    for (const act of ["navigateToScene", "switchView", "openDialog", "navigate", "executeScript", "callApi", "setVariable", "playSound"]) {
      expect(MAPPER_EVENT_LANDABLE_ACTIONS, `${act} 不该被 Mapper 自动落`).not.toContain(act);
    }
  });
  it("落地面六动作在发布端 scaffold/events.ts 各有 case（画布动=产物动）", () => {
    const src = readFileSync(new URL("../../codegen/scaffold/events.ts", import.meta.url), "utf8");
    for (const act of MAPPER_EVENT_LANDABLE_ACTIONS) {
      expect(src, `发布端缺 case '${act}'`).toContain(`case '${act}'`);
    }
  });
});

// ───────────────────────── ② 闸门裁决 ─────────────────────────

describe("刀 D ② · 闸门裁决（validateProposal ⑤）", () => {
  const good = { blockId: "b", componentType: "text", config: { content: "x" }, confidence: 0.8, unresolved: [] };

  it("合法落地面绑定通过：字段透传（condition trim、enabled 布尔；空 params 不落键）", () => {
    const out = validateProposal(
      { ...good, eventBindings: [{ sourceEvent: "onClick", targetAction: "show", targetBlockId: "t1", params: {}, condition: " v>1 ", enabled: false }] },
      fakeSpec, "text", fakeGate,
    )!;
    expect(out.eventBindings).toEqual([{ sourceEvent: "onClick", targetAction: "show", targetBlockId: "t1", condition: "v>1", enabled: false }]);
    expect(out.unresolved).toEqual([]);
  });
  it("动作不在注册表 ⇒ 丢交互 + event-unknown-action；组件映射不受连坐", () => {
    const out = validateProposal(
      { ...good, eventBindings: [{ sourceEvent: "onClick", targetAction: "launchMissiles", targetBlockId: "t1" }] },
      fakeSpec, "text", fakeGate,
    )!;
    expect(out.componentType).toBe("text");
    expect(out.eventBindings).toEqual([]);
    expect(out.unresolved.join("|")).toContain("event-unknown-action");
    expect(out.issues.some((i) => i.code === "event-binding-dropped")).toBe(true);
  });
  it("注册表内但非落地面 ⇒ event-action-deferred 且修复路径点名 event_bind", () => {
    const out = validateProposal(
      { ...good, eventBindings: [{ sourceEvent: "onClick", targetAction: "navigateToScene", targetBlockId: "t1", params: { sceneId: "scene_guess" } }] },
      fakeSpec, "text", fakeGate,
    )!;
    expect(out.eventBindings).toEqual([]);
    const u = out.unresolved.join("|");
    expect(u).toContain("event-action-deferred");
    expect(u).toContain("event_bind"); // unresolved 自带修复路径（跳转不通 → canvas_ops event_bind）
  });
  it("sourceEvent 不在源类型事件表 ⇒ event-source-unknown", () => {
    const out = validateProposal(
      { ...good, eventBindings: [{ sourceEvent: "onHover", targetAction: "hide", targetBlockId: "t1" }] },
      fakeSpec, "text", fakeGate,
    )!;
    expect(out.eventBindings).toEqual([]);
    expect(out.unresolved.join("|")).toContain("event-source-unknown");
  });
  it("组件目标型动作缺 targetBlockId ⇒ event-target-missing（不造无目标孤儿）", () => {
    const out = validateProposal(
      { ...good, eventBindings: [{ sourceEvent: "onClick", targetAction: "toggleVisible" }] },
      fakeSpec, "text", fakeGate,
    )!;
    expect(out.eventBindings).toEqual([]);
    expect(out.unresolved.join("|")).toContain("event-target-missing");
  });
  it("setData 必填参数缺失 ⇒ event-params-invalid 整条丢", () => {
    const out = validateProposal(
      { ...good, eventBindings: [{ sourceEvent: "onClick", targetAction: "setData", targetBlockId: "t1", params: { property: "content" } }] },
      fakeSpec, "text", fakeGate,
    )!;
    expect(out.eventBindings).toEqual([]);
    expect(out.unresolved.join("|")).toContain("event-params-invalid");
  });
  it("越界参数键/越界条目键 ⇒ 丢键留绑并点名（triggerSource 这类词表外键不许透传）", () => {
    const out = validateProposal(
      {
        ...good,
        eventBindings: [
          { sourceEvent: "onClick", targetAction: "setData", targetBlockId: "t1", params: { property: "content", value: "ok", ghost: 1 } },
          { sourceEvent: "onClick", targetAction: "show", targetBlockId: "t2", triggerSource: "timer" },
        ],
      },
      fakeSpec, "text", fakeGate,
    )!;
    expect(out.eventBindings.length).toBe(2);
    expect(out.eventBindings[0].params).toEqual({ property: "content", value: "ok" });
    const u = out.unresolved.join("|");
    expect(u).toContain("event-param-dropped");
    expect(u).toContain("event-key-dropped");
    expect(out.eventBindings[1]).not.toHaveProperty("triggerSource");
  });
  it("条目畸形 / eventBindings 非数组 ⇒ 明确点名，不静默；且不连坐组件映射", () => {
    const a = validateProposal({ ...good, eventBindings: [null, { sourceEvent: "", targetAction: "hide", targetBlockId: "t" }] }, fakeSpec, "text", fakeGate)!;
    expect(a.eventBindings).toEqual([]);
    expect(a.unresolved.join("|")).toContain("event-binding-malformed");
    const b = validateProposal({ ...good, eventBindings: "onClick->hide" }, fakeSpec, "text", fakeGate)!;
    expect(b.unresolved.join("|")).toContain("event-bindings-not-array");
    expect(b.componentType).toBe("text"); // 交互坏不连坐组件映射
  });
  it("闸门未注入：携带交互 ⇒ 全部诚实丢弃并点名；没携带 ⇒ 零噪音（老产物重放零扰动）", () => {
    const withEvents = validateProposal({ ...good, eventBindings: [{ sourceEvent: "onClick", targetAction: "show", targetBlockId: "t" }] }, fakeSpec, "text")!;
    expect(withEvents.eventBindings).toEqual([]);
    expect(withEvents.unresolved.join("|")).toContain("event-gate-unavailable");
    const without = validateProposal(good, fakeSpec, "text")!;
    expect(without.eventBindings).toEqual([]);
    expect(without.unresolved).toEqual([]);
  });
  it("纯函数本体单独可测（空入参零噪音）", () => {
    expect(validateProposalEventBindings(undefined, "text", fakeGate)).toEqual({ accepted: [], unresolved: [] });
    expect(validateProposalEventBindings([], "text", fakeGate)).toEqual({ accepted: [], unresolved: [] });
  });
});

// ───────────────────────── ③ 物化二遍账 ─────────────────────────

describe("刀 D ③ · 物化二遍账（view.eventBindings）", () => {
  it("成功路径：id 确定性 + 源/目标解析到真组件 + EventBinding 契约字段齐", () => {
    const { validation, materialized } = runWith(proposalsWith([okBind]), fakeGate);
    const view = materialized.scene.views![0];
    expect(view.eventBindings).toBeDefined();
    expect(view.eventBindings!.length).toBe(1);
    const b = view.eventBindings![0];
    expect(b.id).toBe("evt_home_n1_1");
    expect(b.sourceComponentId).toBe("rev_home_n1");
    expect(b.targetComponentId).toBe("rev_home_n2");
    expect(b.sourceEvent).toBe("onClick");
    expect(b.targetAction).toBe("show");
    expect(validation.accepted.find((a) => a.blockId === "n1")!.eventBindings.length).toBe(1);
    expect(materialized.report.views[0].eventBindingCount).toBe(1);
  });
  it("report.md 逐视图列出交互绑定数", () => {
    const { ir, validation, materialized } = runWith(proposalsWith([okBind]), fakeGate);
    const md = renderReportMd(ir, validation, materialized.report);
    expect(md).toContain("交互绑定");
    expect(md).toContain("view.eventBindings");
  });
  it("本页命名空间前缀（home#n2）剥得动；他页前缀 ⇒ event-target-cross-view 丢弃", () => {
    const samePage = runWith(proposalsWith([{ ...okBind, targetBlockId: "home#n2" }]), fakeGate);
    expect(samePage.materialized.scene.views![0].eventBindings![0].targetComponentId).toBe("rev_home_n2");
    const cross = runWith(proposalsWith([okBind, { sourceEvent: "onClick", targetAction: "hide", targetBlockId: "pricing#n9" }]), fakeGate);
    expect(cross.materialized.scene.views![0].eventBindings!.length).toBe(1);
    expect(cross.materialized.report.views[0].needsReview.join("|")).toContain("event-target-cross-view");
  });
  it("目标块没落成组件 ⇒ event-target-unmaterialized；源块没落成 ⇒ event-source-unmaterialized", () => {
    const ghostTarget = runWith(proposalsWith([{ sourceEvent: "onClick", targetAction: "show", targetBlockId: "ghost" }]), fakeGate);
    expect(ghostTarget.materialized.scene.views![0].eventBindings).toBeUndefined();
    expect(ghostTarget.materialized.report.views[0].needsReview.join("|")).toContain("event-target-unmaterialized");
    const ghostSource = runWith(
      baseProposals([{ blockId: "zz", componentType: "text", config: { content: "z" }, confidence: 0.9, unresolved: [], eventBindings: [okBind] }]),
      fakeGate,
    );
    expect(ghostSource.materialized.scene.views![0].eventBindings).toBeUndefined();
    expect(ghostSource.materialized.report.views[0].needsReview.join("|")).toContain("event-source-unmaterialized");
  });
  it("源=目标 ⇒ event-self-target（canvas_ops event_bind 闸门同判据）", () => {
    const { materialized } = runWith(proposalsWith([{ sourceEvent: "onClick", targetAction: "show", targetBlockId: "n1" }]), fakeGate);
    expect(materialized.scene.views![0].eventBindings).toBeUndefined();
    expect(materialized.report.views[0].needsReview.join("|")).toContain("event-self-target");
  });
  it("零交互 ⇒ view 不落下 eventBindings 空键（老 scene.draft 形状字节不变）", () => {
    const { materialized } = runWith(baseProposals(), fakeGate);
    expect(JSON.stringify(materialized.scene.views![0])).not.toContain("eventBindings");
  });
  it("确定性重放：同输入两次全场景 JSON 逐字节一致（含交互账）", () => {
    const props = proposalsWith([okBind, { sourceEvent: "onMouseEnter", targetAction: "highlight", targetBlockId: "n3" }]);
    const a = JSON.stringify(runWith(props, fakeGate).materialized.scene);
    const b = JSON.stringify(runWith(props, fakeGate).materialized.scene);
    expect(b).toBe(a);
    expect(a).toContain("evt_home_n1_2");
  });
});

// ───────────────────────── ④ 通道纪律（源码级） ─────────────────────────

describe("刀 D ④ · 通道纪律", () => {
  it("规则提案通道零事件（刀 B/C 同口径：规则承接位要真机证据再焊）", () => {
    const ir = irWith(pageWith([blk("n1", "text"), blk("n2", "section")]));
    for (const prop of buildRuleBlocksMap(ir).proposals) {
      expect(prop, `规则提案 ${prop.blockId} 不应携带 eventBindings`).not.toHaveProperty("eventBindings");
    }
  });
  it("契约字面同名：ProposalEventBinding 的键与 EventBinding 逐字一致（targetBlockId 除外）", () => {
    const ebSrc = readFileSync(new URL("../../types/editor.ts", import.meta.url), "utf8");
    const irSrc = readFileSync(new URL("../siteIr.ts", import.meta.url), "utf8");
    const ebIface = ebSrc.slice(ebSrc.indexOf("export interface EventBinding"), ebSrc.indexOf("export interface DataSchema"));
    // EventBinding 必填两键 + 可选三键（types/editor.ts 实测形状；判据随之写死，回改接口必红）
    expect(ebIface).toMatch(/\n\s+sourceEvent: string;/);
    expect(ebIface).toMatch(/\n\s+targetAction: string;/);
    for (const key of ["params", "condition", "enabled"]) expect(ebIface, `EventBinding 缺可选 ${key}`).toContain(`  ${key}?:`);
    const propIface = irSrc.slice(irSrc.indexOf("export interface ProposalEventBinding"), irSrc.indexOf("export interface MappingProposal"));
    expect(propIface).toMatch(/\n\s+sourceEvent: string;/);
    expect(propIface).toMatch(/\n\s+targetAction: string;/);
    for (const key of ["params", "condition", "enabled", "targetBlockId"]) expect(propIface, `ProposalEventBinding 缺 ${key}`).toContain(`  ${key}?:`);
  });
  it("registryBridge 只转接不造词表：参数闸门 import canvasops/executor 的 gateActionParams", () => {
    const src = readFileSync(new URL("../pipeline/registryBridge.ts", import.meta.url), "utf8");
    expect(src).toContain('import("../../canvasops/executor")');
    expect(src).toContain("gateActionParams");
    expect(src).not.toContain("paramsSchema"); // 出现本地参数表 = 第二事实源，红
  });
  it("kickoffBrief 修复诊断句在位；点名动作 ∈ 守门名单 ∧ 双端词表", () => {
    const text = buildStudioKickoffBrief({ projectRoot: "/p/x" });
    expect(text).toContain("跳转不通");
    expect(text).toContain("event_bind");
    for (const act of ["event_bind", "event_list", "event_actions_doc"]) {
      expect(studioRequiredCanvasActions()).toContain(act);
      expect(CANVAS_OPS_ACTION_LIST, `${act} 必须真实存在于词表`).toContain(act);
    }
  });
  it("Rust 两处修复指南文案在位（site_reverse schema + prompt REPAIR RULE）", () => {
    const tool = readFileSync(new URL("../../../src-tauri/src/plugins/ai_agent/site_reverse_tool.rs", import.meta.url), "utf8");
    expect(tool).toContain("eventBindings");
    expect(tool).toContain("hide/show/toggleVisible/highlight/setData/toggleData");
    const prompt = readFileSync(new URL("../../../src-tauri/src/interface/commands/agent/run/prompt.rs", import.meta.url), "utf8");
    expect(prompt).toContain("REPAIR RULE");
    expect(prompt).toContain("event_bind");
  });
  it("prepareImportedScene 透传 view.eventBindings（落库整形不加不减）", () => {
    const { materialized } = runWith(proposalsWith([okBind]), fakeGate);
    const scene = prepareImportedScene(materialized.scene, { existingIds: new Set<string>(), now: () => 1, nonce: () => "abc" });
    expect(scene.views![0].eventBindings!.length).toBe(1);
  });
});
