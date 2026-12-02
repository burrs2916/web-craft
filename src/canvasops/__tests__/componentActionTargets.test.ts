/**
 * 层 3 V2 · 组件动作参数「实例级候选值」契约锁。
 *
 * 锁的是两件最容易造假的事：
 *  1. `componentActionParamValues()` 给出的 id 必须和**发布产物里真实存在的
 *     data-modal-id / data-drawer-id / data-tab-pane-id** 完全一致。
 *     defaultConfig 里的 modals/tabs 是 JSON 字符串不是数组 —— 只认数组的实现会回空列表，
 *     Agent 拿着空列表照样得瞎编，等于造了个更隐蔽的假控件。
 *  2. `event_actions_doc` / `editor_introspect` 必须真的把候选值回给外部 Agent，
 *     不能只把字段写进源码里没人调用。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { componentActionTargetsOf, executeCanvasOps, type OpsComponent, type OpsCtx } from "../executor";
import { COMPONENT_ACTIONS } from "../../editor/utils/eventActionRegistry";
import { componentActionParamValues } from "../../editor/data/componentActionValues";
import { modalCodegen } from "../../codegen/components/layout/modal";
import { drawerCodegen } from "../../codegen/components/layout/drawer";
import { tabsCodegen } from "../../codegen/components/layout/tabs";
import { createDefaultTransform, type SceneComponent } from "../../types/editor";

const MODALS = JSON.stringify([
  { id: "m-alpha", name: "A", title: "A", content: "a" },
  { id: "m-beta", name: "B", title: "B", content: "b" },
]);
const DRAWERS = JSON.stringify([
  { id: "d-left", name: "L", title: "L", content: "l" },
  { id: "d-right", name: "R", title: "R", content: "r" },
]);
const TABS = JSON.stringify([
  { id: "tab-a", label: "甲" },
  { id: "tab-b", label: "乙" },
  { id: "tab-c", label: "丙" },
]);

function sceneComp(type: string, config: Record<string, unknown>): SceneComponent {
  return {
    id: "c1", type, name: type,
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "L1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
}

function render(
  fn: (c: SceneComponent, ctx: never) => string,
  type: string,
  config: Record<string, unknown>,
): string {
  const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;
  return String(fn(sceneComp(type, config), ctx) ?? "");
}

function idsOf(html: string, attr: string): string[] {
  return Array.from(html.matchAll(new RegExp(attr + '="([^"]+)"', "g")), (m) => m[1]);
}

function fakeComp(over: Partial<OpsComponent>): OpsComponent {
  return {
    id: over.id ?? "c1", type: over.type ?? "text", name: over.name ?? "文本",
    transform: { x: 0, y: 0, width: 100, height: 40 },
    layerId: "L1", config: over.config ?? {},
  };
}

function fakeCtx(comps: OpsComponent[]): OpsCtx {
  return {
    isReady: () => true,
    listComponents: () => comps,
    sceneMeta: () => ({ activeViewId: "v1" }),
  } as unknown as OpsCtx;
}

function doc(args: Record<string, unknown>, ctx: OpsCtx): Record<string, unknown> {
  const r = executeCanvasOps({ requestId: "r1", action: "event_actions_doc", args } as never, ctx);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return (r.data ?? {}) as Record<string, unknown>;
}

describe("组件动作参数 · 候选值与发布产物同集", () => {
  it("每个组件动作的必填参数都声明了机读 valuesFrom（不许只留一句人话 source）", () => {
    for (const spec of COMPONENT_ACTIONS) {
      for (const p of spec.paramsSchema ?? []) {
        if (p.required !== true) continue;
        expect(p.valuesFrom, `${spec.name}.${p.key} 缺 valuesFrom，Agent 只能瞎编 id`).toBeTruthy();
        expect(componentActionParamValues(p.valuesFrom!, {}).length).toBeGreaterThan(0);
      }
    }
  });

  it("modalIds = 产物里的 data-modal-id 集合（JSON 字符串不是数组也必须认）", () => {
    const config = { modals: MODALS };
    expect(componentActionParamValues("modalIds", config)).toEqual(["m-alpha", "m-beta"]);
    expect(idsOf(render(modalCodegen as never, "content-modal", config), "data-modal-id"))
      .toEqual(["m-alpha", "m-beta"]);
  });

  it("drawerIds = 产物里的 data-drawer-id 集合", () => {
    const config = { modals: DRAWERS };
    expect(componentActionParamValues("drawerIds", config)).toEqual(["d-left", "d-right"]);
    expect(idsOf(render(drawerCodegen as never, "content-drawer", config), "data-drawer-id"))
      .toEqual(["d-left", "d-right"]);
  });

  it("tabIds = 产物里的 data-tab-pane-id 集合（走共享 parseTabs，不写第二份解析）", () => {
    const config = { tabs: TABS, activeTabId: "tab-a" };
    expect(componentActionParamValues("tabIds", config)).toEqual(["tab-a", "tab-b", "tab-c"]);
    expect(idsOf(render(tabsCodegen as never, "tabs", config), "data-tab-pane-id"))
      .toEqual(["tab-a", "tab-b", "tab-c"]);
  });

  it("非法/空 JSON 回落到与 codegen 相同的缺省条目 id，不回空列表", () => {
    for (const bad of ["", "not-json", "[]", "[{}]"]) {
      const config = { modals: bad };
      const fromValues = componentActionParamValues("modalIds", config);
      const fromProduct = idsOf(render(modalCodegen as never, "content-modal", config), "data-modal-id");
      expect(fromValues, `modal config=${bad}`).toEqual(fromProduct);
      const drawerValues = componentActionParamValues("drawerIds", config);
      const drawerProduct = idsOf(render(drawerCodegen as never, "content-drawer", config), "data-drawer-id");
      expect(drawerValues, `drawer config=${bad}`).toEqual(drawerProduct);
    }
  });
});

describe("候选值真的回给外部 Agent", () => {
  const comps: OpsComponent[] = [
    fakeComp({ id: "modal-1", type: "content-modal", config: { modals: MODALS } }),
    fakeComp({ id: "drawer-1", type: "content-drawer", config: { modals: DRAWERS } }),
    fakeComp({ id: "tabs-1", type: "tabs", config: { tabs: TABS } }),
    fakeComp({ id: "text-1", type: "text", config: { content: "hello" } }),
  ];

  it("componentActionTargetsOf 只列带组件动作的实例，值取自各自 config", () => {
    const rows = componentActionTargetsOf(fakeCtx(comps));
    expect(rows.map((r) => r.componentId)).toEqual(["modal-1", "drawer-1", "tabs-1"]);
    const modal = rows.find((r) => r.componentId === "modal-1")!;
    expect(modal.actions.map((a) => a.name)).toEqual(["openModal", "closeModal"]);
    expect(modal.actions[0].params[0].values).toEqual(["m-alpha", "m-beta"]);
    expect(rows.find((r) => r.componentId === "tabs-1")!.actions[0].params[0].values)
      .toEqual(["tab-a", "tab-b", "tab-c"]);
  });

  it("按 componentType 过滤，且 doc 回包里带 componentActionTargets", () => {
    const ctx = fakeCtx(comps);
    const all = doc({}, ctx).componentActionTargets as Array<{ componentId: string }>;
    expect(all.map((r) => r.componentId)).toEqual(["modal-1", "drawer-1", "tabs-1"]);
    const only = doc({ componentType: "content-modal" }, ctx).componentActionTargets as Array<{ componentId: string }>;
    expect(only.map((r) => r.componentId)).toEqual(["modal-1"]);
    const none = doc({ componentType: "text" }, ctx).componentActionTargets as Array<{ componentId: string }>;
    expect(none).toEqual([]);
  });

  it("没有组件动作实例时回空数组，且不伪造候选值", () => {
    const rows = componentActionTargetsOf(fakeCtx([fakeComp({ id: "t1", type: "text" })]));
    expect(rows).toEqual([]);
  });

  it("editor_introspect 的 events 分支也接了候选值（源码级接线锁）", () => {
    const src = readFileSync(resolve(process.cwd(), "src/canvasops/executor.ts"), "utf8");
    expect(src).toContain("data.componentActionTargets = componentActionTargetsOf(ctx)");
    const caps = readFileSync(resolve(process.cwd(), "src/canvasops/capabilities.ts"), "utf8");
    expect(caps).toContain("i18n.t(\"canvasops:capabilities.purpose_返回事件系统文档_系统内置动作_ta_32\")");
    const capsZh = JSON.parse(readFileSync(resolve(process.cwd(), "src/locales/zh-CN/canvasops.json"), "utf8"));
    expect(capsZh.capabilities.purpose_返回事件系统文档_系统内置动作_ta_32).toContain("componentActionTargets，按当前场景每个组件实例");
  });
});
