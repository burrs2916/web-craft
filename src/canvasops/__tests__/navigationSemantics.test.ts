/**
 * Tier A（2026-11-14 · 三 Tab 职责收口）：AgentAPI「可点击跳转」语义锁。
 *
 * 用户点名的缺口：link 在 configSchema 里只是个 text 字段，外部 Agent 看不见它是
 * 导航通道 —— 于是改用 onClick→navigate 事件，与声明式 link 并存触发双导航。
 * 本文件锁三处显式发掘（与 codegen 双导航仲裁 / 编辑器事件面板告警同口径）：
 *   1. component_schema.navigation：link+linkType 契约 → clickable:true + 声明式键表 + viaEvent 引导；
 *   2. component_catalog 条目：一键 clickable 标记；
 *   3. event_actions_doc.navigationGuidance：纯跳转用 link、复合行为才用事件、冲突裁决规则。
 */
import { describe, expect, it } from "vitest";
import { executeCanvasOps, type OpsCtx, type OpsRegistryDef } from "../executor";
import type { CatalogEntry } from "../registryCatalog";

const LINK_DEF: OpsRegistryDef = {
  type: "link-ish",
  name: "链接件",
  defaultConfig: { link: "", linkType: "url", linkTarget: "_self" },
  configSchema: [
    { key: "link", label: "跳转链接", type: "text" },
    { key: "linkType", label: "链接类型", type: "select" },
    { key: "linkTarget", label: "打开方式", type: "select" },
    { key: "sourceUrl", label: "源站 URL", type: "text" },
  ],
};

/** 只有 link 没有 linkType —— 不是导航契约，探测必须如实 clickable:false */
const LONE_LINK_DEF: OpsRegistryDef = {
  type: "lone-link",
  name: "裸链接件",
  configSchema: [{ key: "link", label: "链接", type: "text" }],
};

const TEXT_DEF: OpsRegistryDef = {
  type: "text",
  name: "文本",
  configSchema: [{ key: "content", label: "内容", type: "text" }],
};

const CATALOG: CatalogEntry[] = [
  { type: "link-ish", name: "链接件", category: "ccat_basic", description: null, defaultSize: null, keyCount: 4, scalarKeys: ["link", "linkType", "linkTarget", "sourceUrl"], trickyKeys: [], avoidKeys: [], dataBindable: false },
  { type: "text", name: "文本", category: "ccat_basic", description: null, defaultSize: null, keyCount: 1, scalarKeys: ["content"], trickyKeys: [], avoidKeys: [], dataBindable: false },
];

function makeCtx(defs: OpsRegistryDef[], catalog: CatalogEntry[]): OpsCtx {
  return {
    isReady: () => true,
    sceneMeta: () => ({ sceneId: "s1", activeViewId: "v1", activeBreakpoint: "desktop" }),
    listComponents: () => [],
    getComponent: () => undefined,
    layers: () => [],
    registryGet: (t: string) => defs.find((d) => d.type === t),
    catalog: () => catalog,
  } as unknown as OpsCtx;
}

function call(ctx: OpsCtx, action: string, args: Record<string, unknown>): Record<string, unknown> {
  const reply = executeCanvasOps({ requestId: "r1", action, args } as never, ctx);
  return reply as unknown as Record<string, unknown>;
}

describe("Tier A · component_schema.navigation facet", () => {
  it("link+linkType 契约 → clickable:true，键表含 link/linkType/linkTarget/sourceUrl，viaEvent 引导不绑事件", () => {
    const reply = call(makeCtx([LINK_DEF, TEXT_DEF], CATALOG), "component_schema", { type: "link-ish" });
    const data = (reply as { data?: Record<string, unknown> }).data ?? {};
    const nav = data.navigation as Record<string, unknown>;
    expect(nav).toBeTruthy();
    expect(nav.clickable).toBe(true);
    const decl = nav.declarative as { keys: string[]; vocabulary: string };
    expect(decl.keys).toEqual(["link", "linkType", "linkTarget", "sourceUrl"]);
    expect(decl.vocabulary).toContain("page");
    const via = nav.viaEvent as { actions: string[]; note: string };
    expect(via.actions).toEqual(["navigate", "switchView"]);
    expect(via.note).toContain("唯一真源");
  });

  it("只有 link 没有 linkType → 不是导航契约，clickable:false", () => {
    const reply = call(makeCtx([LONE_LINK_DEF], []), "component_schema", { type: "lone-link" });
    const data = (reply as { data?: Record<string, unknown> }).data ?? {};
    expect((data.navigation as { clickable: boolean }).clickable).toBe(false);
  });

  it("普通组件（text）→ clickable:false", () => {
    const reply = call(makeCtx([TEXT_DEF], []), "component_schema", { type: "text" });
    const data = (reply as { data?: Record<string, unknown> }).data ?? {};
    expect((data.navigation as { clickable: boolean }).clickable).toBe(false);
  });
});

describe("Tier A · component_catalog.clickable 一键标记", () => {
  it("默认条目带 clickable，link+linkType 契约组件为 true，普通组件为 false", () => {
    const reply = call(makeCtx([LINK_DEF, TEXT_DEF], CATALOG), "component_catalog", {});
    const data = (reply as { data?: { items?: Array<{ type: string; clickable: boolean }> } }).data ?? {};
    const items = data.items ?? [];
    const linkItem = items.find((i) => i.type === "link-ish");
    const textItem = items.find((i) => i.type === "text");
    expect(linkItem?.clickable).toBe(true);
    expect(textItem?.clickable).toBe(false);
  });

  it("fields:true 分支同样带 clickable（两分支一致）", () => {
    const reply = call(makeCtx([LINK_DEF, TEXT_DEF], CATALOG), "component_catalog", { fields: true });
    const data = (reply as { data?: { items?: Array<{ type: string; clickable: boolean }> } }).data ?? {};
    const items = data.items ?? [];
    expect(items.every((i) => typeof i.clickable === "boolean")).toBe(true);
    expect(items.find((i) => i.type === "link-ish")?.clickable).toBe(true);
  });
});

describe("Tier A · event_actions_doc.navigationGuidance", () => {
  it("回包带 navigationGuidance：声明式首选 / 事件仅复合行为 / 冲突裁决规则三段齐", () => {
    const reply = call(makeCtx([], []), "event_actions_doc", {});
    const data = (reply as { data?: Record<string, unknown> }).data ?? {};
    const guide = data.navigationGuidance as Record<string, string>;
    expect(guide).toBeTruthy();
    expect(guide.declarativeLink).toContain("link");
    expect(guide.eventNavigate).toContain("navigate");
    expect(guide.conflictRule).toContain("唯一真源");
    expect(guide.conflictRule).toContain("双触发");
  });
});
