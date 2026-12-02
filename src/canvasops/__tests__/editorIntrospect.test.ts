/**
 * Architecture Phase 8 — the external API must expose the editor's full detail
 * set (component definitions, field types, events, links, UI coverage) and be
 * able to audit editor-vs-published interaction parity for the live scene.
 *
 * Purely additive: no renderer, codegen or drag code is touched.
 */
import { describe, expect, it } from "vitest";

import {
  executeCanvasOps,
  type EditorFacts,
  type OpsComponent,
  type OpsCtx,
  type OpsInspection,
} from "../executor";
import { UI_FEATURE_COVERAGE } from "../parityFacts";

function mkComp(id: string, type: string, config: Record<string, unknown> = {}): OpsComponent {
  return {
    id, type, name: id,
    transform: { x: 0, y: 0, width: 100, height: 40 },
    layerId: "L1", parentId: null, children: [],
    visible: true, locked: false, zIndex: 1, config,
  };
}

function def(type: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type, name: type, category: "basic", icon: "x", description: null,
    categoryLabel: "基础", version: "1.0.0", defaultSize: { width: 100, height: 40 },
    minSize: null, defaultConfig: {},
    capabilities: { resizable: true, rotatable: false, draggable: false, connectable: false, embeddable: false },
    configSchema: [{ key: "content", label: "内容", type: "text", group: "内容", kind: "scalar" }],
    events: [], actions: [], dataSchema: null, dataConfigMixin: false,
    layerType: null, requiresInteraction: false, defaultChildren: null,
    ...over,
  };
}

const FACTS: EditorFacts = {
  components: [
    def("text", { events: [{ id: "onClick" }], capabilities: { draggable: true } }),
    def("tree-draggable", { requiresInteraction: true, events: [{ id: "onNodeDrop" }] }),
    def("navbar-horizontal", { configSchema: [{ key: "menuItems", type: "menu-items", group: "内容", kind: "structured" }] }),
    def("mystery-widget", { requiresInteraction: true }),
  ],
  fieldTypes: [{ type: "text", kind: "scalar", handled: true }, { type: "list-editor", kind: "structured", handled: true }],
  events: { interactionDefault: [{ name: "onClick" }], triggerSources: ["interaction", "data"] },
  actions: [{ name: "navigateToScene", label: "跳转", params: [{ key: "sceneId", required: true }] }],
  links: { types: ["none", "page", "url"], labels: { page: "站内页面" }, dataAttrs: ["data-href"] },
  coverage: UI_FEATURE_COVERAGE,
  parity: {
    publishedModules: [
      "src/codegen/components/text.ts",
      "src/codegen/components/tree-draggable.ts",
      "src/codegen/components/layout/navbarHorizontal.ts",
    ],
    contracts: ["tree-draggable-parity.test.ts"],
    linkDataAttrs: ["data-href", "data-pane-link"],
  },
  sources: { components: "apiSpec.serializeComponent", parity: "parityFacts.ts" },
};

const INSPECTION: OpsInspection = {
  views: [{
    id: "v1", name: "首页", path: "/", icon: null, active: true,
    components: [
      mkComp("c1", "text", { content: "hi" }),
      mkComp("c2", "tree-draggable"),
      mkComp("c3", "navbar-horizontal", { menuItems: '[{"label":"项目","linkType":"page","href":"v2"}]' }),
      mkComp("c4", "mystery-widget"),
    ],
    layers: [],
    eventBindings: [{ targetAction: "navigateToScene" }, { targetAction: "ghostAction" }],
    canvasConfig: {}, viewport: {},
  }],
  globals: {
    theme: null, apiConfig: {}, dataSources: [], eventDefinitions: [],
    canvasConfig: { width: 1920 }, activeBreakpoint: "desktop",
  },
};

function makeCtx(withFacts = true, withInspection = true): OpsCtx {
  return {
    isReady: () => true,
    sceneMeta: () => ({ sceneId: "s1", activeViewId: "v1" }),
    ...(withFacts ? { editorFacts: () => FACTS } : {}),
    ...(withInspection ? { inspectViews: () => INSPECTION } : {}),
  } as unknown as OpsCtx;
}

function call(ctx: OpsCtx, action: string, args: Record<string, unknown> = {}) {
  return executeCanvasOps({ action, args } as Parameters<typeof executeCanvasOps>[0], ctx);
}

describe("Phase 8 — editor_introspect", () => {
  it("overview reports real counts, sections and honest UI gaps", () => {
    const d = call(makeCtx(), "editor_introspect").data as Record<string, unknown>;
    expect(d.source).toContain("apiSpec.serializeComponent");
    expect(d.detail).toBe("overview");
    const counts = d.counts as Record<string, number>;
    expect(counts.components).toBe(4);
    expect(counts.fieldTypes).toBe(2);
    expect(counts.builtinActions).toBe(1);
    expect(counts.apiActions).toBeGreaterThanOrEqual(63);
    expect(counts.uiGaps).toBeGreaterThan(0);
    expect(d.sections).toEqual(["components", "fields", "events", "links", "coverage", "parity"]);
    const gaps = d.uiGaps as Array<{ feature: string }>;
    // 撤销/重做已在 Phase 8.2 由 editor_undo/editor_redo 覆盖，不再是缺口
    expect(gaps.map((g) => g.feature)).not.toContain("撤销/重做");
  });

  it("components section filters by type and carries the full serialized definition", () => {
    const d = call(makeCtx(), "editor_introspect", { detail: "components", type: "navbar-horizontal" })
      .data as Record<string, unknown>;
    const block = d.components as Record<string, unknown>;
    expect(block.total).toBe(1);
    const item = (block.items as Array<Record<string, unknown>>)[0];
    expect(item.configSchema).toEqual([{ key: "menuItems", type: "menu-items", group: "内容", kind: "structured" }]);
    expect(item.capabilities).toBeTruthy();
  });

  it("full returns every section; bad detail is rejected rather than ignored", () => {
    const full = call(makeCtx(), "editor_introspect", { detail: "full" }).data as Record<string, unknown>;
    for (const k of ["components", "fieldTypes", "events", "builtinActions", "links", "uiCoverage", "parity"]) {
      expect(full[k], `full 缺 ${k}`).toBeDefined();
    }
    const bad = call(makeCtx(), "editor_introspect", { detail: "whatever" });
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toContain("WC_CANVAS_BAD_ARGS");
  });

  it("degrades honestly when the host has no editorFacts adapter", () => {
    const r = call(makeCtx(false), "editor_introspect");
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain("WC_CANVAS_NO_FACTS");
    expect(String(r.error)).toContain("stage_editor");
  });
});

describe("Phase 8 — parity_audit", () => {
  it("marks dragging/linking components covered and reports real gaps", () => {
    const d = call(makeCtx(), "parity_audit").data as Record<string, unknown>;
    expect(d.method).toBe("static-contract");
    expect(d.live).toBe(true);
    const totals = d.totals as Record<string, number>;
    expect(totals.componentCount).toBe(4);
    expect(totals.dragCapable).toBe(1);
    expect(totals.gaps).toBe(1);

    const rows = (d.views as Array<Record<string, unknown>>)[0].components as Array<Record<string, unknown>>;
    const drag = rows.find((r) => r.type === "tree-draggable")!;
    expect(drag.requiresInteraction).toBe(true);
    expect(drag.publishedModule).toBe("tree-draggable");
    expect(drag.parityContract).toBe("tree-draggable");
    expect(drag.verdict).toBe("covered");

    const nav = rows.find((r) => r.type === "navbar-horizontal")!;
    expect(nav.linkTypes).toEqual(["page"]);
    expect(nav.verdict).toBe("covered"); // camelCase module name normalises to the same type

    const mystery = rows.find((r) => r.type === "mystery-widget")!;
    expect(mystery.verdict).toBe("gap");
    expect((d.gaps as unknown[])[0]).toMatchObject({ type: "mystery-widget", verdict: "gap" });
    expect(String(d.note)).toContain("不修改任何渲染");
  });

  it("reports event bindings that reference actions unknown to the published runtime", () => {
    const d = call(makeCtx(), "parity_audit").data as Record<string, unknown>;
    const v = (d.views as Array<Record<string, unknown>>)[0];
    expect(v.unknownEventActions).toEqual(["ghostAction"]);
    expect((d.totals as Record<string, number>).unverifiedEventActions).toBe(1);
  });

  it("rejects a nonexistent viewId and still works without the live inspection adapter", () => {
    const bad = call(makeCtx(), "parity_audit", { viewId: "ghost" });
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toContain("WC_CANVAS_NOT_FOUND");
    const degraded = call(makeCtx(true, false), "parity_audit");
    expect(degraded.ok).toBe(true);
    expect((degraded.data as Record<string, unknown>).live).toBe(false);
  });
});
