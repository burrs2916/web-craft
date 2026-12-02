/**
 * Architecture Phase 5 — layout contract locks.
 *
 * The layout model deliberately does NOT emit CSS flex/grid: both the editor
 * canvas and the published HTML position children with absolute rects. A
 * layout is a deterministic placement computation whose result is written
 * into child transforms. These locks prove three things:
 *   1. the pure computation is correct and honest about bad input;
 *   2. `layout_set` really rewrites child transforms through the executor;
 *   3. a stored layout spec produces ZERO byte difference in the published
 *      HTML, while the recomputed child rects DO change it — i.e. the two
 *      ends stay identical and the feature is not a no-op.
 */
import { describe, expect, it } from "vitest";

import {
  computeLayout,
  detectLayoutOverflow,
  layoutFromConfig,
  LAYOUT_CONFIG_KEYS,
  normalizeLayout,
  type LayoutItem,
} from "../data/layoutModel";
import { executeCanvasOps, type OpsComponent, type OpsCtx } from "../../canvasops/executor";
import { generateHTML } from "../../codegen/engine";
import { initBuiltinCodegens } from "../../codegen/components";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";

const BOX = { width: 400, height: 300 };
const ITEMS: LayoutItem[] = [
  { id: "a", width: 100, height: 80 },
  { id: "b", width: 100, height: 80 },
  { id: "c", width: 100, height: 80 },
];

describe("layoutModel — deterministic placement computation", () => {
  it("grid: 2 columns, gap, rowGap, padding produce exact rects and converge", () => {
    const spec = normalizeLayout({
      mode: "grid",
      columns: 2,
      gap: 10,
      rowGap: 20,
      padding: 5,
      itemWidth: 100,
      itemHeight: 80,
    }).value!;
    const placements = computeLayout(spec, BOX, ITEMS);
    expect(placements.map((p) => [p.x, p.y])).toEqual([
      [5, 5],
      [115, 5],
      [5, 105],
    ]);
    expect(placements.every((p) => p.width === 100 && p.height === 80)).toBe(true);
    // Same input must always give byte-identical output.
    expect(JSON.stringify(computeLayout(spec, BOX, ITEMS))).toBe(JSON.stringify(placements));
  });

  it("row / column / stack each place every child exactly once", () => {
    for (const mode of ["row", "column", "stack"] as const) {
      const placements = computeLayout(
        normalizeLayout({ mode, gap: 10, padding: 8 }).value!,
        BOX,
        ITEMS,
      );
      expect(placements, mode).toHaveLength(3);
      expect(new Set(placements.map((p) => p.id)).size, mode).toBe(3);
      expect(placements.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), mode).toBe(true);
    }
    expect(computeLayout(normalizeLayout({ mode: "stack" }).value!, BOX, [] )).toEqual([]);
  });

  it("normalizeLayout rejects bad mode, out-of-range numbers and unknown keys", () => {
    expect(normalizeLayout({ mode: "flex" }).errors.join(" ")).toContain("layout.mode");
    const g = normalizeLayout({ mode: "grid", columns: 999, gap: -1, bogus: 1, align: "middle" });
    expect(g.value?.mode).toBe("grid");
    expect(g.droppedKeys.map((d) => d.key).sort()).toEqual(["align", "bogus", "columns", "gap"]);
    expect(normalizeLayout(null).value).toBeNull();
    expect(normalizeLayout("grid").errors.length).toBeGreaterThan(0);
  });

  it("spec survives a config round-trip without a JSON blob", () => {
    const g = normalizeLayout({ mode: "grid", columns: 3, gap: 12, align: "center" });
    const back = layoutFromConfig(g.config);
    expect(back).toEqual({ mode: "grid", columns: 3, gap: 12, align: "center" });
    expect(layoutFromConfig({})).toBeNull();
    for (const k of LAYOUT_CONFIG_KEYS) expect(typeof k).toBe("string");
    expect(g.config.layoutMode).toBe("grid");
  });
});

// ── executor: layout_set must really move children ──
function comp(id: string, opts: Partial<OpsComponent> = {}): OpsComponent {
  return {
    id,
    type: opts.type ?? "text",
    name: id,
    transform: { x: 0, y: 0, width: 100, height: 80 },
    layerId: "L1",
    zIndex: 0,
    config: { content: id },
    ...opts,
  };
}

function fakeCtx(comps: OpsComponent[]): OpsCtx {
  const byId = new Map(comps.map((c) => [c.id, c]));
  return {
    isReady: () => true,
    getComponent: (id: string) => byId.get(id),
    listComponents: () => comps,
    layers: () => [],
    mergeConfig: (id: string, patch: Record<string, unknown>) => {
      const c = byId.get(id);
      if (c) c.config = { ...c.config, ...patch };
    },
    mergeTransform: (id: string, patch: Record<string, number>) => {
      const c = byId.get(id);
      if (c) c.transform = { ...c.transform, ...patch };
    },
  } as unknown as OpsCtx;
}

function run(ctx: OpsCtx, action: string, args: Record<string, unknown>) {
  return executeCanvasOps({ action, args } as never, ctx) as { ok: boolean; data?: Record<string, unknown>; error?: string };
}

describe("layout_set — honest executor behaviour", () => {
  it("rewrites child transforms, skips locked children and reports from→to truth", () => {
    const parent = comp("cont", { type: "container", transform: { x: 0, y: 0, width: 400, height: 300 } });
    const children = [
      comp("a", { parentId: "cont" }),
      comp("b", { parentId: "cont" }),
      comp("locked", { parentId: "cont", locked: true }),
    ];
    const ctx = fakeCtx([parent, ...children]);
    const r = run(ctx, "layout_set", {
      id: "cont",
      layout: { mode: "grid", columns: 2, gap: 10, padding: 5, itemWidth: 100, itemHeight: 80, bogus: 1 },
    });
    expect(r.ok, String(r.error)).toBe(true);
    const data = r.data!;
    expect(data.childCount).toBe(3);
    expect(data.skippedLocked).toEqual(["locked"]);
    expect((data.droppedKeys as Array<{ key: string }>).map((d) => d.key)).toContain("bogus");
    const applied = data.applied as Array<{ id: string; to: { x: number; y: number } }>;
    expect(applied.map((a) => a.id)).toEqual(["a", "b"]);
    expect(applied.map((a) => [a.to.x, a.to.y])).toEqual([[5, 5], [115, 5]]);
    expect(children[2].transform.x).toBe(0);

    const got = run(ctx, "layout_get", { id: "cont" });
    expect(got.ok).toBe(true);
    expect((got.data!.layout as { mode: string }).mode).toBe("grid");
    expect(got.data!.childCount).toBe(3);
  });

  it("apply:false stores the spec but moves nothing; layout:null clears the spec", () => {
    const parent = comp("cont", { type: "container", transform: { x: 0, y: 0, width: 400, height: 300 } });
    const child = comp("a", { parentId: "cont" });
    const ctx = fakeCtx([parent, child]);
    const dry = run(ctx, "layout_set", {
      id: "cont",
      apply: false,
      layout: { mode: "row", gap: 10 },
    });
    expect(dry.ok).toBe(true);
    expect(child.transform.x).toBe(0);
    expect((dry.data!.applied as unknown[])).toHaveLength(0);
    const cleared = run(ctx, "layout_set", { id: "cont", layout: null });
    expect(cleared.ok).toBe(true);
    expect(layoutFromConfig(parent.config)).toBeNull();
    expect(run(ctx, "layout_set", { id: "cont", layout: { mode: "bogus" } }).ok).toBe(false);
  });
});

// ── P1-2: never return warnings:[] while planning children outside the box ──
describe("layout_set — overflow honesty", () => {
  it("detectLayoutOverflow is pure and honours forced sizes", () => {
    const box = { width: 400, height: 300 };
    const items: LayoutItem[] = [{ id: "a", width: 300, height: 80 }];
    const spec = normalizeLayout({ mode: "row", padding: 5, itemWidth: 500 }).value!;
    const placements = computeLayout(spec, box, items);
    const r1 = detectLayoutOverflow(box, items, placements);
    const r2 = detectLayoutOverflow(box, items, placements);
    expect(r1).toEqual(r2);
    expect(r1.overflow).toHaveLength(1);
    expect(r1.overflow[0]).toMatchObject({ axis: "x", edge: 505, limit: 400, overBy: 105 });
    expect(r1.warnings[0].code).toBe("layout-overflow-x");
    expect(detectLayoutOverflow(box, items, [])).toEqual({ overflow: [], warnings: [] });
  });

  it("row with children wider than the container reports x overflow in the reply", () => {
    const parent = comp("cont", { type: "container", transform: { x: 0, y: 0, width: 400, height: 300 } });
    const children = ["a", "b", "c"].map((id) =>
      comp(id, { parentId: "cont", transform: { x: 0, y: 0, width: 300, height: 80 } }),
    );
    const ctx = fakeCtx([parent, ...children]);
    const r = run(ctx, "layout_set", { id: "cont", apply: false, layout: { mode: "row", gap: 10, padding: 5 } });
    expect(r.ok, String(r.error)).toBe(true);
    const d = r.data!;
    expect((d.warnings as Array<{ code: string }>).map((w) => w.code)).toContain("layout-overflow-x");
    const overflow = d.overflow as Array<{ axis: string; limit: number; overBy: number }>;
    expect(overflow.find((o) => o.axis === "x")).toMatchObject({ axis: "x", limit: 400 });
    expect(overflow.find((o) => o.axis === "x")!.overBy).toBeGreaterThan(0);
    // The warning is not decorative: the planned rects really do leave the box.
    const planned = d.planned as Array<{ x: number }>;
    expect(Math.max(...planned.map((p) => p.x))).toBeGreaterThan(400);
  });

  it("column taller than the container reports y overflow", () => {
    const parent = comp("cont", { type: "container", transform: { x: 0, y: 0, width: 400, height: 300 } });
    const children = ["a", "b"].map((id) =>
      comp(id, { parentId: "cont", transform: { x: 0, y: 0, width: 100, height: 200 } }),
    );
    const ctx = fakeCtx([parent, ...children]);
    const r = run(ctx, "layout_set", { id: "cont", apply: false, layout: { mode: "column", gap: 10, padding: 5 } });
    expect(r.ok).toBe(true);
    expect((r.data!.warnings as Array<{ code: string }>).map((w) => w.code)).toContain("layout-overflow-y");
  });

  it("a grid that fits reports zero overflow (no crying wolf)", () => {
    const parent = comp("cont", { type: "container", transform: { x: 0, y: 0, width: 400, height: 300 } });
    const children = ["a", "b", "c"].map((id) => comp(id, { parentId: "cont" }));
    const ctx = fakeCtx([parent, ...children]);
    const r = run(ctx, "layout_set", {
      id: "cont", apply: false,
      layout: { mode: "grid", columns: 2, gap: 10, padding: 5, itemWidth: 100, itemHeight: 80 },
    });
    expect(r.ok, String(r.error)).toBe(true);
    expect(r.data!.warnings).toEqual([]);
    expect(r.data!.overflow).toEqual([]);
  });
});

// ── published HTML: layout spec is metadata, coordinates are the truth ──
function buildScene(
  containerConfig: Record<string, unknown>,
  childRects: Array<{ x: number; y: number; width: number; height: number }>,
): SceneDSL {
  initBuiltinCodegens();
  return {
    id: "layout-test",
    name: "Layout",
    status: "draft",
    tags: [],
    metadata: {},
    createdAt: 0,
    updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 800, height: 600 },
    views: [{
      id: "v1",
      name: "Layout",
      layers: [{
        id: "l1", name: "L", type: "layer", parentId: null, isDefault: true,
        children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
      }],
      components: [
        {
          id: "cont", type: "container", name: "容器",
          transform: createDefaultTransform({ x: 20, y: 20, width: 400, height: 300 }),
          layerId: "l1", zIndex: 0, locked: false, visible: true,
          config: { ...containerConfig },
          children: ["t1", "t2"],
        },
        ...childRects.map((r, i) => ({
          id: `t${i + 1}`, type: "text", name: `文本${i + 1}`, parentId: "cont",
          transform: createDefaultTransform(r),
          layerId: "l1", zIndex: 0, locked: false, visible: true,
          config: { content: `T${i + 1}` },
        })),
      ],
    }],
  } as SceneDSL;
}

function htmlOf(scene: SceneDSL): string {
  return generateHTML(scene, { framework: "static-html", preview: false })[0].html;
}

/**
 * codegen uids come from Math.random(). Without a seeded PRNG, two renders of
 * the SAME scene differ and a "zero byte difference" assertion is a false
 * positive. Seed identically before every render (same rule as
 * panel-honesty-scan.test.ts).
 */
function withSeed<T>(fn: () => T): T {
  let seed = 20261107;
  const original = Math.random;
  Math.random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

describe("layout — published HTML parity", () => {
  const rects = [
    { x: 0, y: 0, width: 100, height: 80 },
    { x: 0, y: 0, width: 100, height: 80 },
  ];
  const spec = normalizeLayout({
    mode: "grid", columns: 2, gap: 10, padding: 5, itemWidth: 100, itemHeight: 80,
  });
  const placed = computeLayout(spec.value!, BOX, [
    { id: "t1", width: 100, height: 80 },
    { id: "t2", width: 100, height: 80 },
  ]);

  it("storing a layout spec produces ZERO byte difference in the published HTML", () => {
    const plain = withSeed(() => htmlOf(buildScene({}, rects)));
    const withSpec = withSeed(() => htmlOf(buildScene(spec.config, rects)));
    // The editor renders the same rects and never reads layout* as a style;
    // if this ever differs, someone introduced a one-sided CSS layout again.
    expect(withSpec).toBe(plain);
  });

  it("the recomputed child rects DO change the published HTML (not a no-op)", () => {
    const plain = withSeed(() => htmlOf(buildScene({}, rects)));
    const moved = withSeed(() => htmlOf(buildScene(spec.config, placed.map((p) => ({
      x: p.x, y: p.y, width: p.width ?? 100, height: p.height ?? 80,
    })))));
    expect(moved).not.toBe(plain);
    expect(moved).toContain(`left: ${placed[1].x}px`);
  });
});
