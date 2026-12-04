import i18n from "../../core/i18n";
/**
 * Layout model for the absolute-coordinate canvas (architecture Phase 5).
 *
 * Deliberate design decision: WebCraft's editor canvas AND its published HTML
 * both place child components with absolute x/y/width/height. Introducing CSS
 * flex/grid on only one side would make the editor and the published page
 * diverge — the exact failure mode this repository's parity locks exist for.
 *
 * So a layout here is a **deterministic placement computation**, not a CSS
 * display mode: `layout_set` stores the spec on the container and immediately
 * rewrites each child's transform. Both ends keep rendering the same rects.
 * The spec is metadata for re-application (`layout_apply`) and for an external
 * agent to read back (`layout_get`); it never becomes a style declaration.
 *
 * This module is a LEAF: zero React, zero store, zero editor imports. It is
 * shared by the canvasops executor and by the contract tests.
 */

export type LayoutMode = "grid" | "row" | "column" | "stack";

export interface LayoutSpec {
  mode: LayoutMode;
  /** grid: columns (1-24) */
  columns?: number;
  /** gap between items on the main axis, px */
  gap?: number;
  /** grid: gap between rows; defaults to gap */
  rowGap?: number;
  /** inset from the container's edges, px */
  padding?: number;
  /** optional forced item width / height (px) */
  itemWidth?: number;
  itemHeight?: number;
  /** cross/main axis alignment when there is spare room */
  align?: "start" | "center" | "end";
}

/** Keys stored in the container's `config` (flat scalars only — no JSON blob). */
export const LAYOUT_CONFIG_KEYS = [
  "layoutMode",
  "layoutColumns",
  "layoutGap",
  "layoutRowGap",
  "layoutPadding",
  "layoutItemWidth",
  "layoutItemHeight",
  "layoutAlign",
] as const;

export type LayoutConfigKey = (typeof LAYOUT_CONFIG_KEYS)[number];

const MODES: LayoutMode[] = ["grid", "row", "column", "stack"];
const ALIGNS = ["start", "center", "end"] as const;

function finite(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * Validate and normalise an incoming layout spec. Unknown keys are reported,
 * never silently accepted (same honesty rule as the config gate).
 */
export function normalizeLayout(input: unknown): {
  value: LayoutSpec | null;
  config: Record<string, unknown>;
  droppedKeys: Array<{ key: string; reason: string }>;
  errors: string[];
} {
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const errors: string[] = [];
  if (input === null) {
    return { value: null, config: {}, droppedKeys, errors };
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    return {
      value: null,
      config: {},
      droppedKeys,
      errors: [i18n.t("editor:layoutModel.s_1")],
    };
  }
  const raw = input as Record<string, unknown>;
  const mode = raw.mode;
  if (typeof mode !== "string" || !MODES.includes(mode as LayoutMode)) {
    errors.push(i18n.t(`editor:layoutModel.t_2`, { p0: MODES.join("/") }));
  }
  const spec: LayoutSpec = { mode: (mode as LayoutMode) || "grid" };
  const config: Record<string, unknown> = { layoutMode: spec.mode };

  const numeric: Array<[keyof LayoutSpec, LayoutConfigKey, number, number]> = [
    ["columns", "layoutColumns", 1, 24],
    ["gap", "layoutGap", 0, 400],
    ["rowGap", "layoutRowGap", 0, 400],
    ["padding", "layoutPadding", 0, 400],
    ["itemWidth", "layoutItemWidth", 1, 4000],
    ["itemHeight", "layoutItemHeight", 1, 4000],
  ];
  for (const [key, configKey, min, max] of numeric) {
    if (!(key in raw)) continue;
    const n = finite(raw[key]);
    if (n === null || n < min || n > max) {
      droppedKeys.push({ key, reason: i18n.t(`editor:layoutModel.t_3`, { p0: key, p1: min, p2: max }) });
      continue;
    }
    const v = key === "columns" ? Math.round(n) : n;
    (spec as unknown as Record<string, unknown>)[key] = v;
    config[configKey] = v;
  }
  if ("align" in raw) {
    const a = raw.align;
    if (typeof a === "string" && (ALIGNS as readonly string[]).includes(a)) {
      spec.align = a as LayoutSpec["align"];
      config.layoutAlign = a;
    } else {
      droppedKeys.push({ key: "align", reason: i18n.t(`editor:layoutModel.t_4`, { p0: ALIGNS.join("/") }) });
    }
  }
  for (const k of Object.keys(raw)) {
    if (!["mode", "align", ...numeric.map((n) => n[0])].includes(k)) {
      droppedKeys.push({ key: k, reason: i18n.t(`editor:layoutModel.t_5`, { p0: k }) });
    }
  }
  if (errors.length > 0) return { value: null, config: {}, droppedKeys, errors };
  return { value: spec, config, droppedKeys, errors };
}

/** Read a stored spec back out of a container's config. */
export function layoutFromConfig(config: Record<string, unknown>): LayoutSpec | null {
  const mode = config.layoutMode;
  if (typeof mode !== "string" || !MODES.includes(mode as LayoutMode)) return null;
  const spec: LayoutSpec = { mode: mode as LayoutMode };
  const pairs: Array<[keyof LayoutSpec, LayoutConfigKey]> = [
    ["columns", "layoutColumns"],
    ["gap", "layoutGap"],
    ["rowGap", "layoutRowGap"],
    ["padding", "layoutPadding"],
    ["itemWidth", "layoutItemWidth"],
    ["itemHeight", "layoutItemHeight"],
  ];
  for (const [k, ck] of pairs) {
    const n = finite(config[ck]);
    if (n !== null) (spec as unknown as Record<string, unknown>)[k] = n;
  }
  if (typeof config.layoutAlign === "string" && (ALIGNS as readonly string[]).includes(config.layoutAlign)) {
    spec.align = config.layoutAlign as LayoutSpec["align"];
  }
  return spec;
}

export interface LayoutItem {
  id: string;
  width: number;
  height: number;
}

export interface LayoutPlacement {
  id: string;
  x: number;
  y: number;
  /** Only present when the spec forces a size. */
  width?: number;
  height?: number;
}

function alignOffset(align: LayoutSpec["align"], spare: number): number {
  if (align === "center") return Math.max(0, spare / 2);
  if (align === "end") return Math.max(0, spare);
  return 0;
}

/**
 * Compute child rects inside a container. Pure and deterministic: the same
 * spec + box + item list always yields byte-identical coordinates, which is
 * what lets the editor and the published HTML agree without a layout engine.
 */
export function computeLayout(
  spec: LayoutSpec,
  box: { width: number; height: number },
  items: LayoutItem[],
): LayoutPlacement[] {
  if (items.length === 0) return [];
  const gap = spec.gap ?? 16;
  const rowGap = spec.rowGap ?? gap;
  const padding = spec.padding ?? 0;
  const align = spec.align ?? "start";
  const innerW = Math.max(0, box.width - padding * 2);
  const innerH = Math.max(0, box.height - padding * 2);
  const sized = items.map((it) => ({
    ...it,
    w: spec.itemWidth ?? it.width,
    h: spec.itemHeight ?? it.height,
  }));

  const withSize = (p: Omit<LayoutPlacement, "width" | "height">): LayoutPlacement => {
    const out: LayoutPlacement = { ...p };
    if (spec.itemWidth !== undefined) out.width = spec.itemWidth;
    if (spec.itemHeight !== undefined) out.height = spec.itemHeight;
    return out;
  };

  if (spec.mode === "row" || spec.mode === "column") {
    const horizontal = spec.mode === "row";
    const totalItem = sized.reduce((s, it) => s + (horizontal ? it.w : it.h), 0);
    const total = totalItem + gap * (sized.length - 1);
    const spare = Math.max(0, (horizontal ? innerW : innerH) - total);
    let cursor = padding + alignOffset(align, spare);
    return sized.map((it) => {
      const main = horizontal ? it.w : it.h;
      const crossMax = horizontal
        ? Math.max(...sized.map((x) => x.h))
        : Math.max(...sized.map((x) => x.w));
      const crossSpare = Math.max(0, (horizontal ? innerH : innerW) - crossMax);
      const cross = padding + alignOffset(align, crossSpare);
      const p = horizontal
        ? { id: it.id, x: cursor, y: cross }
        : { id: it.id, x: cross, y: cursor };
      cursor += main + gap;
      return withSize(p);
    });
  }

  if (spec.mode === "stack") {
    return sized.map((it) => withSize({ id: it.id, x: padding, y: padding }));
  }

  // grid
  const naturalCols = Math.max(
    1,
    Math.floor((innerW + gap) / ((sized[0]?.w || 1) + gap)),
  );
  const cols = Math.max(1, Math.min(24, spec.columns ?? naturalCols));
  const cellW = spec.itemWidth ?? Math.max(1, (innerW - gap * (cols - 1)) / cols);
  const cellH = spec.itemHeight ?? Math.max(...sized.map((it) => it.h), 1);
  const usedW = cols * cellW + gap * (cols - 1);
  const rows = Math.ceil(sized.length / cols);
  const usedH = rows * cellH + rowGap * (rows - 1);
  const offX = padding + alignOffset(align, innerW - usedW);
  const offY = padding + alignOffset(align, innerH - usedH);
  return sized.map((it, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return withSize({
      id: it.id,
      x: Math.round(offX + col * (cellW + gap)),
      y: Math.round(offY + row * (cellH + rowGap)),
    });
  });
}

/** One axis on which the computed placement leaves the container box. */
export interface LayoutOverflow {
  axis: "x" | "y";
  /** Furthest child edge in px (right edge for x, bottom edge for y). */
  edge: number;
  /** Container width (x) / height (y). */
  limit: number;
  overBy: number;
  itemIds: string[];
}

export interface LayoutOverflowReport {
  overflow: LayoutOverflow[];
  warnings: Array<{ code: string; detail: string }>;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Honesty guard for layout (architecture Phase 6 / P1-2).
 *
 * `computeLayout` deliberately never clamps: a deterministic coordinate
 * calculation that silently squeezes items would make the editor and the
 * published HTML disagree about the spec. But `row`/`column` happily walks the
 * cursor past the container when the children are wider than the box, and the
 * old executor reported `warnings: []` while doing so. Detect that after the
 * fact so an external agent is told the truth before it applies the plan.
 *
 * Pure function: same spec + box + items + placements → same report.
 */
export function detectLayoutOverflow(
  box: { width: number; height: number },
  items: LayoutItem[],
  placements: LayoutPlacement[],
): LayoutOverflowReport {
  const empty: LayoutOverflowReport = { overflow: [], warnings: [] };
  if (placements.length === 0) return empty;
  const byId = new Map(items.map((it) => [it.id, it]));
  const overX: Array<{ id: string; edge: number }> = [];
  const overY: Array<{ id: string; edge: number }> = [];
  for (const p of placements) {
    const it = byId.get(p.id);
    const w = p.width ?? it?.width ?? 0;
    const h = p.height ?? it?.height ?? 0;
    const right = p.x + w;
    const bottom = p.y + h;
    if (right > box.width + 0.5) overX.push({ id: p.id, edge: right });
    if (bottom > box.height + 0.5) overY.push({ id: p.id, edge: bottom });
  }
  const report: LayoutOverflowReport = { overflow: [], warnings: [] };
  if (overX.length > 0) {
    const edge = Math.max(...overX.map((o) => o.edge));
    const overBy = round2(edge - box.width);
    report.overflow.push({
      axis: "x", edge: round2(edge), limit: box.width, overBy,
      itemIds: overX.map((o) => o.id),
    });
    report.warnings.push({
      code: "layout-overflow-x",
      detail: i18n.t(`editor:layoutModel.t_6`, { p0: round2(edge), p1: box.width, p2: overBy, p3: overX.length }),
    });
  }
  if (overY.length > 0) {
    const edge = Math.max(...overY.map((o) => o.edge));
    const overBy = round2(edge - box.height);
    report.overflow.push({
      axis: "y", edge: round2(edge), limit: box.height, overBy,
      itemIds: overY.map((o) => o.id),
    });
    report.warnings.push({
      code: "layout-overflow-y",
      detail: i18n.t(`editor:layoutModel.t_7`, { p0: round2(edge), p1: box.height, p2: overBy, p3: overY.length }),
    });
  }
  return report;
}
