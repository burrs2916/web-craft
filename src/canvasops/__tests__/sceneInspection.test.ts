/**
 * Architecture Phase 7 — an external agent must be able to see the WHOLE live
 * canvas and remove stale views/components before it starts reproducing a
 * reference site.
 *
 * The bug this locks: `overview` / `component_list` only saw the active view,
 * `scene_read` saw SQLite rather than live memory, and `view_add` simply
 * appended a fifth view to an already-populated scene. The published preview
 * merges every view, so the residue physically overlapped the replica.
 *
 * These tests exercise the real synchronous executor with a small in-memory
 * OpsCtx that mimics the store's important rules — notably removeView refusing
 * to delete the LAST view (which is why scene_reset creates a blank landing
 * view first when no keepViewIds are given).
 */
import { describe, expect, it } from "vitest";

import {
  executeCanvasOps,
  type OpsComponent,
  type OpsCtx,
  type OpsInspection,
  type OpsLayer,
  type OpsView,
} from "../executor";

interface FakeViewState {
  id: string;
  name: string;
  path?: string | null;
  comps: OpsComponent[];
  layers?: OpsLayer[];
  events?: Array<Record<string, unknown>>;
}

function mkComp(id: string, config: Record<string, unknown> = {}, locked = false): OpsComponent {
  return {
    id,
    type: "text",
    name: `组件 ${id}`,
    transform: { x: 0, y: 0, width: 100, height: 40 },
    layerId: "L1",
    parentId: null,
    children: [],
    visible: true,
    locked,
    zIndex: 1,
    config,
  };
}

const DEFAULT_LAYER: OpsLayer = {
  id: "L1", name: "默认图层", type: "layer", parentId: null,
  children: [], order: 0, visible: true, locked: false, opacity: 1, isDefault: true,
};

function makeState(initial: FakeViewState[]) {
  const views = initial.map((v) => ({ ...v, comps: [...v.comps] }));
  let activeViewId = views[0]?.id ?? "";
  const calls: string[] = [];
  const globals: {
    theme: Record<string, unknown> | null;
    apiConfig: Record<string, unknown>;
    dataSources: Array<Record<string, unknown>>;
    eventDefinitions?: Array<Record<string, unknown>>;
    canvasConfig: Record<string, unknown>;
  } = {
    theme: { colors: { primary: "#EF9F27" } },
    apiConfig: { baseUrl: "https://api.example.test" },
    dataSources: [{ id: "ds1", name: "旧数据源" }],
    canvasConfig: {
      width: 1920, height: 1080,
      background: {
        type: "solid", color: "#ffffff",
        gradient: { direction: "to-bottom", colors: ["#1a1a2e", "#16213e"] },
        imageUrl: "", imageFit: "cover", videoUrl: "",
        videoAutoplay: true, videoMuted: true, videoLoop: true,
      },
    },
  };

  const asOpsViews = (): OpsView[] => views.map((v) => ({
    id: v.id, name: v.name, path: v.path ?? null,
    componentCount: v.comps.length, active: v.id === activeViewId,
  }));

  const inspect = (): OpsInspection => ({
    views: views.map((v) => ({
      id: v.id, name: v.name, path: v.path ?? null, icon: null,
      active: v.id === activeViewId,
      components: v.comps.map((c) => ({ ...c })),
      layers: (v.layers ?? [DEFAULT_LAYER]).map((l) => ({ ...l })),
      eventBindings: (v.events ?? []).map((e) => ({ ...e })),
      canvasConfig: { ...globals.canvasConfig },
      viewport: { zoom: 1 },
    })),
    globals: {
      theme: globals.theme ? { ...globals.theme } : null,
      apiConfig: { ...globals.apiConfig },
      dataSources: globals.dataSources.map((d) => ({ ...d })),
      eventDefinitions: (globals.eventDefinitions ?? []).map((d) => ({ ...d })),
      canvasConfig: { ...globals.canvasConfig },
      activeBreakpoint: "desktop",
    },
  });

  const ctx = {
    isReady: () => true,
    sceneMeta: () => ({ sceneId: "s1", sceneName: "测试", activeViewId }),
    views: asOpsViews,
    inspectViews: inspect,
    // realCtx 返回 (st().components ?? []).map(toOps) —— 一份新数组。不能把活数组
    // 递出去：删除时 splice 会缩短正在被 for...of 迭代的那份，假造出「跳过锁定件」。
    listComponents: () => [...(views.find((v) => v.id === activeViewId)?.comps ?? [])],
    getComponent: (id: string) => views
      .find((v) => v.id === activeViewId)?.comps.find((c) => c.id === id),
    removeComponent: (id: string) => {
      calls.push(`remove:${id}`);
      const list = views.find((v) => v.id === activeViewId)?.comps;
      const at = list?.findIndex((c) => c.id === id) ?? -1;
      if (list && at >= 0) list.splice(at, 1);
    },
    addView: (name: string) => {
      calls.push(`addView:${name}`);
      const id = `v-new-${views.length + 1}`;
      views.push({ id, name, comps: [], events: [] });
      activeViewId = id;
      return id;
    },
    removeView: (id: string) => {
      // Mirrors store/editorStore/actions/views.ts:41 — refuse to delete the last view.
      calls.push(`removeView:${id}`);
      if (views.length <= 1) return;
      const at = views.findIndex((v) => v.id === id);
      if (at < 0) return;
      views.splice(at, 1);
      if (activeViewId === id) activeViewId = views[0]?.id ?? "";
    },
    switchView: (id: string) => {
      if (!views.some((v) => v.id === id)) return false;
      activeViewId = id;
      return true;
    },
    theme: () => globals.theme,
    setSceneTheme: (t: Record<string, unknown> | null) => {
      calls.push("setSceneTheme");
      globals.theme = t;
    },
    apiConfig: () => ({ ...globals.apiConfig }),
    canvasConfig: () => ({ ...globals.canvasConfig }),
    dataSources: () => globals.dataSources.map((d) => ({ ...d })),
    removeDataSource: (id: string) => {
      const at = globals.dataSources.findIndex((d) => d.id === id);
      if (at < 0) return false;
      globals.dataSources.splice(at, 1);
      return true;
    },
  } as unknown as OpsCtx;

  return { ctx, views, calls, globals, active: () => activeViewId };
}

function stateWithResidue() {
  return makeState([
    { id: "v1", name: "首页", path: "/", comps: [mkComp("c1", { title: "旧首页横幅" }), mkComp("c2", { text: "欢迎" })] },
    { id: "v2", name: "项目列表", path: "/projects", comps: [mkComp("c3", { title: "项目" })] },
    { id: "v3", name: "Biosphere 复刻首页", path: "/replica", comps: [mkComp("c4", { title: "Biosphere" })] },
  ]);
}

function call(ctx: OpsCtx, action: string, args: Record<string, unknown> = {}) {
  return executeCanvasOps({ action, args } as Parameters<typeof executeCanvasOps>[0], ctx);
}

describe("Phase 7 — live whole-canvas inspection", () => {
  it("returns every view with full component fields, plus a stable digest", () => {
    const s = stateWithResidue();
    const a = call(s.ctx, "scene_inspect");
    const b = call(s.ctx, "scene_inspect");
    expect(a.ok).toBe(true);
    const d = a.data as Record<string, unknown>;
    expect(d.source).toBe("live");
    expect(d.degraded).toBe(false);
    expect((d.totals as Record<string, number>).viewCount).toBe(3);
    expect((d.totals as Record<string, number>).componentCount).toBe(4);
    expect(d.digest).toBe(b.data && (b.data as Record<string, unknown>).digest);

    const views = d.views as Array<Record<string, unknown>>;
    expect(views.map((v) => v.name)).toEqual(["首页", "项目列表", "Biosphere 复刻首页"]);
    // Non-active views are NOT reduced to a count: full config/style/geometry survive.
    const third = views[2];
    expect((third.components as OpsComponent[])[0].config.title).toBe("Biosphere");
    expect(third.layers).toHaveLength(1);
    expect(third.canvasConfig).toMatchObject({ width: 1920 });
    expect((d.globals as Record<string, unknown>).theme).toMatchObject({ colors: { primary: "#EF9F27" } });
  });

  it("viewSignals give the residue facts an external agent needs to decide", () => {
    const s = stateWithResidue();
    const d = call(s.ctx, "scene_inspect").data as Record<string, unknown>;
    const signals = d.viewSignals as Array<Record<string, unknown>>;
    expect(signals[0].sampleTexts).toContain("旧首页横幅");
    expect(signals[1].sampleTexts).toContain("项目");
    expect(signals[2].sampleTexts).toContain("Biosphere");
    expect(signals.map((v) => v.componentCount)).toEqual([2, 1, 1]);
    // The reply must tell the agent how to act on what it just saw.
    const next = (d.nextActions as string[]).join(" ");
    expect(next).toContain("scene_reset");
    expect(next).toContain("keepViewIds");
  });

  it("detail=ids omits the heavy payload but keeps the digest", () => {
    const s = stateWithResidue();
    const d = call(s.ctx, "scene_inspect", { detail: "ids" }).data as Record<string, unknown>;
    expect(d.detail).toBe("ids");
    expect(d.views).toBeUndefined();
    expect(d.viewSignals).toHaveLength(3);
    expect(String(d.digest)).toMatch(/^fnv1a-/);
  });

  it("degrades honestly when the host has no inspectViews adapter", () => {
    const s = stateWithResidue();
    const ctx = { ...s.ctx } as OpsCtx;
    delete (ctx as Partial<OpsCtx>).inspectViews;
    const d = call(ctx, "scene_inspect").data as Record<string, unknown>;
    expect(d.source).toBe("live-degraded");
    expect(d.degraded).toBe(true);
    expect(String(d.howToFix)).toContain("stage_editor");
    expect(d.activeViewComponents).toHaveLength(2);
    expect(d.views).toEqual([]);
  });

  it("exposes per-view background so an external agent sees the real canvas background", () => {
    const s = stateWithResidue();
    const d = call(s.ctx, "scene_inspect").data as Record<string, unknown>;
    const signals = d.viewSignals as Array<Record<string, unknown>>;
    expect(signals).toHaveLength(3);
    const first = signals[0].canvas as Record<string, unknown>;
    expect(first.backgroundType).toBe("solid");
    expect(first.backgroundColor).toBe("#ffffff");
    // 背景摘要同样进 inspectionSummary 的 views（scene_reset 前后比对用同一份）
    const reset = call(s.ctx, "scene_reset", { confirm: true }).data as Record<string, unknown>;
    const after = reset.after as Record<string, unknown>;
    const afterViews = after.views as Array<Record<string, unknown>>;
    expect((afterViews[0].canvas as Record<string, unknown>).backgroundType).toBe("solid");
  });

  it("enumerates every navigation link site-wide and flags broken internal page links", () => {
    const s = makeState([
      {
        id: "v1", name: "首页", path: "/",
        comps: [
          mkComp("nav", {
            // 真实存储形态：menuItems 是 JSON 字符串
            menuItems: JSON.stringify([
              { label: "首页", linkType: "page", href: "v1" },
              { label: "外链", linkType: "url", href: "https://x.test", newTab: true },
            ]),
          }),
          // 链接按钮（顶层 link + linkTarget）
          mkComp("btn1", { link: "/about", linkTarget: "_self" }),
          mkComp("btn2", { link: "https://ext.test", linkTarget: "_blank" }),
        ],
      },
      {
        id: "v2", name: "项目", path: "/projects",
        comps: [
          mkComp("badNav", {
            menuItems: JSON.stringify([
              { label: "断链", linkType: "page", href: "v_missing" },
            ]),
          }),
        ],
      },
    ]);
    const d = call(s.ctx, "scene_inspect").data as Record<string, unknown>;
    const linkSummary = d.linkSummary as Record<string, unknown>;
    expect(linkSummary).not.toBeNull();
    expect(linkSummary.totalLinks).toBe(5);
    expect(linkSummary.byType).toMatchObject({ page: 2, url: 2, raw: 1 });
    const entries = linkSummary.entries as Array<Record<string, unknown>>;
    // 外链带 newTab
    const ext = entries.find((e) => e.target === "https://x.test");
    expect(ext?.newTab).toBe(true);
    expect(ext?.linkType).toBe("url");
    // 站内 page 链接被归一为视图 id 目标
    const home = entries.find((e) => e.target === "v1");
    expect(home?.linkType).toBe("page");
    // 断裂的内部 page 链接被标出
    expect(linkSummary.unresolvedInternal).toEqual([
      "项目/组件 badNav(text): page→v_missing",
    ]);
    const broken = entries.find((e) => e.target === "v_missing");
    expect(broken?.broken).toBe(true);
  });
});

describe("Phase 7 — atomic residue cleanup", () => {
  it("rejects unknown keepViewIds with zero side effects", () => {
    const s = stateWithResidue();
    const r = call(s.ctx, "scene_reset", { keepViewIds: ["v3", "ghost"], confirm: true });
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain("WC_CANVAS_NOT_FOUND");
    expect(String(r.error)).toContain("ghost");
    expect(s.calls).toEqual([]);
    expect(s.views).toHaveLength(3);
  });

  it("keeps exactly the listed views and reports a changed digest", () => {
    const s = stateWithResidue();
    const r = call(s.ctx, "scene_reset", { keepViewIds: ["v3"], confirm: true });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(d.removedViewIds).toEqual(["v1", "v2"]);
    expect(d.keptViewIds).toEqual(["v3"]);
    expect(d.removedViewCount).toBe(2);
    expect((d.before as Record<string, number>).componentCount).toBe(4);
    expect((d.after as Record<string, number>).componentCount).toBe(1);
    expect(d.digestBefore).not.toBe(d.digestAfter);
    expect(s.views.map((v) => v.id)).toEqual(["v3"]);
    expect((d.warnings as Array<{ code: string }>).map((w) => w.code)).toContain("history-wiped");
  });

  it("with no keepViewIds creates a blank landing view and deletes ALL old views", () => {
    const s = stateWithResidue();
    const r = call(s.ctx, "scene_reset", { confirm: true, newViewName: "复刻首页" });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(s.calls[0]).toBe("addView:复刻首页");
    // store refuses to delete the last view, so the blank one MUST exist first.
    expect(String(d.createdViewId)).toMatch(/^v-new-/);
    expect(d.removedViewCount).toBe(3);
    expect(s.views).toHaveLength(1);
    expect(s.views[0].name).toBe("复刻首页");
    expect(s.views[0].comps).toHaveLength(0);
    expect((d.after as Record<string, number>).componentCount).toBe(0);
    expect(d.digestBefore).not.toBe(d.digestAfter);
  });

  it("clearKeptComponents empties kept views but never deletes locked components", () => {
    const s = makeState([
      { id: "v1", name: "旧页", comps: [mkComp("c1")] },
      { id: "v2", name: "保留页", comps: [mkComp("c2"), mkComp("c3", {}, true)] },
    ]);
    const r = call(s.ctx, "scene_reset", {
      keepViewIds: ["v2"], clearKeptComponents: true, confirm: true,
    });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(d.removedFromKept).toBe(1);
    expect(d.skippedLocked).toEqual(["c3"]);
    expect(s.views[0].comps.map((c) => c.id)).toEqual(["c3"]);
    expect((d.warnings as Array<{ code: string }>).map((w) => w.code)).toContain("locked-skipped");
  });

  it("clearGlobals resets theme and data sources, and says what it cleared", () => {
    const s = stateWithResidue();
    const r = call(s.ctx, "scene_reset", {
      keepViewIds: ["v3"], clearGlobals: true, confirm: true,
    });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(d.cleared).toMatchObject({ theme: true, dataSources: 1 });
    expect(s.globals.theme).toBeNull();
    expect(s.globals.dataSources).toHaveLength(0);
  });

  it("a post-cleanup scene_inspect agrees with the reset's after summary", () => {
    const s = stateWithResidue();
    const reset = call(s.ctx, "scene_reset", { keepViewIds: ["v3"], confirm: true });
    const after = (reset.data as Record<string, unknown>).after as Record<string, unknown>;
    const insp = call(s.ctx, "scene_inspect").data as Record<string, unknown>;
    expect((insp.totals as Record<string, unknown>).viewCount).toBe(after.viewCount);
    expect((insp.totals as Record<string, unknown>).componentCount).toBe(after.componentCount);
    expect(insp.digest).toBe((reset.data as Record<string, unknown>).digestAfter);
  });
});
