/**
 * 2026-11-16 黑盒复检 · 「组件嵌套」自描述回归锁。
 *
 * 外部 Agent 只看 Agent API。此前 `component_schema` 不回 capabilities，
 * 静态 `component-api.json` 也没有 nesting facet，`component_catalog` 没有
 * nestable 标记 —— 于是 Agent 不知道 card 可以当容器、不知道 parentId 该配
 * 哪个动作，更不知道挂到非容器上拿到的 ok:true 是「编辑区有、产物没有」。
 *
 * 本文件锁：单一裁决源 / 静态契约与运行期回包同口径 / 目录标记 /
 * 非容器父级的显式警告 / 缺口如实登记。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { nestingOf } from "../data/nestingContract";
import { serializeComponent } from "../apiSpec";
import { executeCanvasOps, type OpsCtx, type OpsRegistryDef } from "../../canvasops/executor";
import { UI_FEATURE_COVERAGE } from "../../canvasops/parityFacts";

const CARD_DEF: OpsRegistryDef = {
  type: "card",
  name: "卡片",
  defaultConfig: {},
  configSchema: [],
  capabilities: {
    resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: true,
  },
} as unknown as OpsRegistryDef;

const TEXT_DEF: OpsRegistryDef = {
  type: "text",
  name: "文本",
  defaultConfig: {},
  configSchema: [],
  capabilities: {
    resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
  },
} as unknown as OpsRegistryDef;

describe("nesting facet · 单一裁决源", () => {
  it("embeddable=true ⇒ canNestChildren=true，关系键与创建样例齐全", () => {
    const n = nestingOf(CARD_DEF);
    expect(n.canNestChildren).toBe(true);
    expect(n.relation.childKey).toBe("parentId");
    expect(n.relation.parentListKey).toBe("children");
    expect(n.relation.engineLookup).toBe("childrenByParent");
    expect(n.createExample.action).toBe("component_add");
    expect(n.createExample.args.parentId).toBe("<父组件 id>");
    expect(n.createExample.args.config).toMatchObject({ linkType: "url" });
    expect(n.note).toContain("发布端");
  });

  it("embeddable=false ⇒ 明确不可用，note 点名假联动与无 reparent 动作", () => {
    const n = nestingOf(TEXT_DEF);
    expect(n.canNestChildren).toBe(false);
    expect(n.note).toContain("产物里不会出现");
    expect(n.note).toContain("没有重挂父级的动作");
  });

  it("缺省定义不抛错，也不假装有能力", () => {
    expect(nestingOf(null).canNestChildren).toBe(false);
    expect(nestingOf(undefined).canNestChildren).toBe(false);
  });
});

describe("nesting facet · 静态契约与运行期回包同口径", () => {
  it("serializeComponent 带出 nesting，且与 nestingOf 逐字一致", () => {
    const out = serializeComponent(CARD_DEF as never) as { nesting?: ReturnType<typeof nestingOf> };
    expect(out.nesting?.canNestChildren).toBe(true);
    expect(out.nesting).toEqual(nestingOf(CARD_DEF));
    expect((serializeComponent(TEXT_DEF as never) as { nesting: ReturnType<typeof nestingOf> }).nesting.canNestChildren).toBe(false);
  });

  it("运行期 component_schema 回 capabilities + nesting（此前两样都缺）", () => {
    const ctx = {
      isReady: () => true,
      sceneMeta: () => ({ sceneId: "s1", activeViewId: "v1", activeBreakpoint: "desktop" }),
      registryGet: (t: string) => [CARD_DEF, TEXT_DEF].find((d) => d.type === t),
      catalog: () => [],
    } as unknown as OpsCtx;
    const call = (type: string) => executeCanvasOps(
      { requestId: "r1", action: "component_schema", args: { type } } as never,
      ctx,
    ) as unknown as {
      data?: {
        capabilities?: { embeddable?: boolean };
        nesting?: ReturnType<typeof nestingOf>;
      };
    };
    expect(call("card").data?.capabilities?.embeddable).toBe(true);
    expect(call("card").data?.nesting?.canNestChildren).toBe(true);
    expect(call("text").data?.nesting?.canNestChildren).toBe(false);
  });

  it("component_catalog 每条都带 nestable 标记", () => {
    const ctx = {
      isReady: () => true,
      sceneMeta: () => ({ sceneId: "s1", activeViewId: "v1", activeBreakpoint: "desktop" }),
      registryGet: (t: string) => [CARD_DEF, TEXT_DEF].find((d) => d.type === t),
      catalog: () => [
        { type: "card", name: "卡片", category: "ccat_layout", description: null, defaultSize: null, keyCount: 0, scalarKeys: [], trickyKeys: [], avoidKeys: [], dataBindable: false },
        { type: "text", name: "文本", category: "ccat_basic", description: null, defaultSize: null, keyCount: 0, scalarKeys: [], trickyKeys: [], avoidKeys: [], dataBindable: false },
      ],
    } as unknown as OpsCtx;
    const reply = executeCanvasOps(
      { requestId: "r2", action: "component_catalog", args: {} } as never,
      ctx,
    ) as unknown as { data?: { items?: Array<{ type: string; nestable: boolean }> } };
    const items = reply.data?.items ?? [];
    expect(items.find((i) => i.type === "card")?.nestable).toBe(true);
    expect(items.find((i) => i.type === "text")?.nestable).toBe(false);
  });
});

describe("component_add · 非容器父级必须显式警告，不许 ok:true 假联动", () => {
  function ctxWithParent(parentType: string): OpsCtx {
    const parent = {
      id: "p1", type: parentType, name: "父", parentId: null, children: [],
      layerId: "l1", zIndex: 0, locked: false, visible: true, config: {},
      transform: { x: 0, y: 0, width: 320, height: 360, rotation: 0, scale: { x: 1, y: 1 } },
    };
    const created = { ...parent, id: "c_new", type: "link-button", parentId: "p1" };
    return {
      isReady: () => true,
      sceneMeta: () => ({ sceneId: "s1", activeViewId: "v1", activeBreakpoint: "desktop" }),
      registryGet: (t: string) => [CARD_DEF, TEXT_DEF, { ...TEXT_DEF, type: "link-button" }].find((d) => d.type === t),
      catalog: () => [],
      layers: () => [{ id: "l1" }],
      getComponent: (id: string) => (id === "p1" ? parent : id === "c_new" ? created : undefined),
      listComponents: () => [parent, created],
      addComponent: () => created,
      mergeConfig: () => undefined,
      mergeTransform: () => undefined,
      updateComponent: () => undefined,
    } as unknown as OpsCtx;
  }

  function add(parentType: string) {
    return executeCanvasOps(
      { requestId: "r3", action: "component_add", args: { type: "link-button", parentId: "p1", transform: { x: 16, y: 280 } } } as never,
      ctxWithParent(parentType),
    ) as unknown as { data?: { warnings?: Array<{ code: string }> }; error?: string };
  }

  it("挂在 text 上 ⇒ parent-not-container 警告", () => {
    const r = add("text");
    expect(r.error).toBeUndefined();
    expect((r.data?.warnings ?? []).map((w) => w.code)).toContain("parent-not-container");
  });

  it("挂在 card 上 ⇒ 无该警告（card 已是真容器）", () => {
    const r = add("card");
    expect(r.error).toBeUndefined();
    expect((r.data?.warnings ?? []).map((w) => w.code)).not.toContain("parent-not-container");
  });
});

describe("真注册表与真实现 · 不许纸面能力", () => {
  it("card 注册为 embeddable，且 hitTestContainer 仍以 embeddable 为判据", async () => {
    const { registerBuiltinComponents, componentRegistry } = await import("../registry");
    registerBuiltinComponents();
    const card = componentRegistry.get("card");
    expect(card?.capabilities?.embeddable).toBe(true);
    expect((serializeComponent(card!) as { nesting: ReturnType<typeof nestingOf> }).nesting.canNestChildren).toBe(true);
    const hit = readFileSync(resolve(process.cwd(), "src/editor/canvas/EditorCanvas/hitTest.ts"), "utf8");
    expect(hit).toContain("def?.capabilities?.embeddable");
  }, 20000);

  it("宿主 realCtx 必须把 capabilities 透传给执行器（源码级锁，防运行时漂移）", () => {
    const src = readFileSync(resolve(process.cwd(), "src/canvasops/realCtx.ts"), "utf8");
    expect(src).toContain("capabilities: def.capabilities ?? null");
  });

  it("cardCodegen 真的消费 childrenByParent（否则 facet 是在撒谎）", () => {
    const src = readFileSync(resolve(process.cwd(), "src/codegen/components/layout/card.ts"), "utf8");
    expect(src).toContain("ctx.childrenByParent?.get(component.id)");
    expect(src).toContain("generateChildHTML(child, ctx");
  });

  it("UI coverage 如实登记嵌套能力与 reparent（component_reparent 已补齐，不再列缺口）", () => {
    const rows = UI_FEATURE_COVERAGE.filter((r) => r.feature.includes("嵌套") || r.feature.includes("重挂父级"));
    expect(rows.find((r) => r.feature.includes("嵌套"))?.api).toContain("component_add");
    expect(rows.find((r) => r.feature.includes("重挂父级"))?.api).toContain("component_reparent");
  });
});
