/**
 * 回归对照内核与编排的锁（M12）。
 * 核心承诺：确定性（同输入字节级同输出）、severity 裁决分档、
 * 错误语义可自纠（缺哪侧 IR 报哪侧）、产物只写回归侧。
 */
import { describe, expect, it } from "vitest";
import type { IrBlock, IrListItem, SiteIR } from "../siteIr";
import { diffSiteIr, flattenPageBlocks, flattenTheme, REGRESSION_MD_MAX_CHANGES, renderRegressionMd } from "../structure/diffIr";
import { parseSiteIrForDiff, runRegressionFiles, REGRESSION_JSON_REL, REGRESSION_MD_REL } from "../pipeline/regression";
import type { ThemeSpec } from "../types";

// ───────────────────────── fixtures ─────────────────────────

function block(partial: Partial<IrBlock> & { id: string; selector: string }): IrBlock {
  return {
    role: "section",
    tag: "div",
    provenance: {
      sourcePageUrl: "https://src.example/",
      sourceSelector: partial.selector,
      sourceRect: { x: 0, y: 0, width: 100, height: 40 },
    },
    text: "",
    content: [],
    children: [],
    ...partial,
  } as IrBlock;
}

function page(viewSlug: string, children: IrBlock[]): SiteIR["pages"][number] {
  return {
    viewSlug,
    url: `https://src.example/${viewSlug === "home" ? "" : viewSlug}`,
    viewport: { width: 1440, height: 900 },
    root: block({ id: `${viewSlug}-root`, selector: "body", role: "section", children }),
    unresolved: [],
  };
}

function ir(jobId: string, pages: SiteIR["pages"], theme?: ThemeSpec): SiteIR {
  return {
    version: 1,
    jobId,
    source: { kind: "url", entryUrl: "https://src.example/", capturedAt: 1000, viewports: [1440] },
    siteMap: { pages: pages.map((p) => ({ url: p.url, viewSlug: p.viewSlug, isEntry: p.viewSlug === "home", reachedVia: "entry", status: "captured" })), entryIndex: 0 },
    theme,
    pages,
    stats: { pageCount: pages.length, blockCount: 0, mergedGroups: 0, unresolvedCount: 0 },
  };
}

function theme(primary: string, baseFont = 16): ThemeSpec {
  const t = {
    scheme: "light",
    brand: { primary, primaryHover: primary, primaryActive: primary, onPrimary: "#fff", secondary: "#111", accent: "#222", link: primary },
    surface: { background: "#fff", surface: "#fafafa", surfaceAlt: "#f5f5f5", border: "#eee", borderStrong: "#ddd" },
    text: { heading: "#111", body: "#333", muted: "#777", inverse: "#fff" },
    shape: { radiusSm: 4, radiusMd: 8, radiusLg: 16, radiusPill: 999, shadow1: "none", shadow2: "none", shadow3: "none", space: [4, 8, 16] },
    type: { fontSans: "Inter", fontDisplay: "Inter", fontSize: { xs: 12, sm: 14, base: baseFont, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36, "5xl": 48 }, lineHeightTight: 1.2, lineHeightNormal: 1.5, lineHeightRelaxed: 1.75 },
    raw: { brand: {}, surface: {}, text: {} },
    provenance: {},
    changes: [],
    stats: { sampleCount: 0, distinctColors: 0, brandCoverage: 0 },
  };
  return t as unknown as ThemeSpec;
}

// ───────────────────────── 内核 ─────────────────────────

describe("diffSiteIr", () => {
  it("同一份 IR 自反Diff：same、零变更、字节级确定", () => {
    const a = ir("j1", [page("home", [block({ id: "b1", selector: ".hero", role: "hero", text: "Hi" })])], theme("#f00"));
    const r1 = diffSiteIr(a, JSON.parse(JSON.stringify(a)));
    expect(r1.severity).toBe("same");
    expect(r1.changes).toEqual([]);
    expect(r1.theme).toEqual([]);
    const r2 = diffSiteIr(a, JSON.parse(JSON.stringify(a)));
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
  });

  it("页面增删 → structural 并计入统计", () => {
    const base = ir("j1", [page("home", []), page("pricing", [])]);
    const cur = ir("j2", [page("home", []), page("about", [])]);
    const r = diffSiteIr(base, cur);
    expect(r.severity).toBe("structural");
    expect(r.stats.pagesAdded).toBe(1);
    expect(r.stats.pagesRemoved).toBe(1);
    expect(r.pages.map((p) => `${p.viewSlug}:${p.status}`)).toEqual(["about:added", "home:same", "pricing:removed"]);
  });

  it("同 selector 的文案/角色变化 → content；文本空白差异归一不算变化", () => {
    const base = ir("j1", [page("home", [block({ id: "b1", selector: ".hero", role: "hero", text: "Hello   world" })])]);
    const cur = ir("j2", [page("home", [block({ id: "b1", selector: ".hero", role: "cta", text: "Hello world!" })])]);
    const r = diffSiteIr(base, cur);
    expect(r.severity).toBe("content");
    expect(r.changes.map((c) => c.kind).sort()).toEqual(["role-changed", "text-changed"]);
    expect(r.pages[0].status).toBe("changed");
  });

  it("文本仅空白差异不算 text-changed（归一化生效）", () => {
    const base = ir("j1", [page("home", [block({ id: "b1", selector: ".t", text: "a  b" })])]);
    const cur = ir("j2", [page("home", [block({ id: "b1", selector: ".t", text: "a b " })])]);
    expect(diffSiteIr(base, cur).severity).toBe("same");
  });

  it("区块增删 → structural，且 before/after 摘要可见", () => {
    const base = ir("j1", [page("home", [block({ id: "b1", selector: ".a" }), block({ id: "b2", selector: ".gone" })])]);
    const cur = ir("j2", [page("home", [block({ id: "b1", selector: ".a" }), block({ id: "b3", selector: ".new", role: "cta" })])]);
    const r = diffSiteIr(base, cur);
    expect(r.severity).toBe("structural");
    const added = r.changes.find((c) => c.kind === "block-added");
    const removed = r.changes.find((c) => c.kind === "block-removed");
    expect(added?.selector).toBe(".new");
    expect(added?.after).toContain("cta");
    expect(removed?.selector).toBe(".gone");
  });

  it("归并项数变化 → items-changed 且判 structural", () => {
    const mkItems = (n: number): IrListItem[] =>
      Array.from({ length: n }, (_, i) => ({ selector: `.card:nth-child(${i + 1})`, content: [] }));
    const base = ir("j1", [page("home", [block({ id: "g", selector: ".grid", role: "feature-grid", items: mkItems(3) })])]);
    const cur = ir("j2", [page("home", [block({ id: "g", selector: ".grid", role: "feature-grid", items: mkItems(4) })])]);
    const r = diffSiteIr(base, cur);
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0].kind).toBe("items-changed");
    expect(r.changes[0].before).toBe("3");
    expect(r.changes[0].after).toBe("4");
    expect(r.severity).toBe("structural");
  });

  it("只有主题漂移 → cosmetic；一侧缺主题不猜", () => {
    const base = ir("j1", [page("home", [])], theme("#ff0000"));
    const cur = ir("j2", [page("home", [])], theme("#0000ff"));
    const r = diffSiteIr(base, cur);
    expect(r.severity).toBe("cosmetic");
    expect(r.theme.some((t) => t.path === "brand.primary")).toBe(true);
    expect(r.stats.themeChanged).toBeGreaterThan(0);
    expect(diffSiteIr(ir("j1", [page("home", [])]), cur).theme).toEqual([]);
  });

  it("同 selector 撞车的实例带 #n 后缀配对，不误报增删", () => {
    const dup = (id: string): IrBlock => block({ id, selector: ".card", text: id });
    const base = ir("j1", [page("home", [dup("a"), dup("b")])]);
    const cur = ir("j2", [page("home", [dup("a"), dup("b")])]);
    const r = diffSiteIr(base, cur);
    expect(r.severity).toBe("same");
    const flats = flattenPageBlocks(cur.pages[0].root).map((f) => f.selector);
    expect(flats).toEqual([".card", ".card#2"]);
  });

  it("flattenTheme 展平点路径含 fontSize 档位", () => {
    const m = flattenTheme(theme("#f00", 17));
    expect(m.get("brand.primary")).toBe("#f00");
    expect(m.get("type.fontSize.base")).toBe(17);
    expect(m.get("shape.space[1]")).toBe(8);
  });
});

describe("renderRegressionMd", () => {
  it("变更超上限时明示截断并指向 regression.json", () => {
    const many = Array.from({ length: REGRESSION_MD_MAX_CHANGES + 5 }, (_, i) =>
      block({ id: `x${i}`, selector: `.b${String(i).padStart(4, "0")}` }),
    );
    const base = ir("j1", [page("home", [])]);
    const cur = ir("j2", [page("home", many)]);
    const md = renderRegressionMd(diffSiteIr(base, cur));
    expect(md).toContain(`其余 5 条见 regression.json`);
    expect(md).toContain("structural");
  });

  it("同 diff 两次渲染字节级一致（报告无时间戳）", () => {
    const base = ir("j1", [page("home", [block({ id: "a", selector: ".a", text: "old" })])]);
    const cur = ir("j2", [page("home", [block({ id: "a", selector: ".a", text: "new" })])]);
    const r = () => renderRegressionMd(diffSiteIr(JSON.parse(JSON.stringify(base)), JSON.parse(JSON.stringify(cur))));
    expect(r()).toBe(r());
  });
});

// ───────────────────────── 编排 ─────────────────────────

function memFs(files: Record<string, string>) {
  const store = new Map(Object.entries(files));
  return { store, read: (k: string) => Promise.resolve(store.get(k) ?? null), writes: [] as Array<{ rel: string; content: string }> };
}

describe("runRegressionFiles", () => {
  it("读两侧 IR、写 regression.json + regression.md（只写回归侧）", async () => {
    const base = ir("j1", [page("home", [block({ id: "a", selector: ".a", text: "old" })])]);
    const cur = ir("j2", [page("home", [block({ id: "a", selector: ".a", text: "new" })])]);
    const fs1 = memFs({});
    const reg = await runRegressionFiles({
      readBaselineIr: async () => JSON.stringify(base),
      readCurrentIr: async () => JSON.stringify(cur),
      write: async (rel: string, content: string) => void fs1.writes.push({ rel, content }),
    });
    expect(reg.severity).toBe("content");
    expect(fs1.writes.map((w) => w.rel)).toEqual([REGRESSION_JSON_REL, REGRESSION_MD_REL]);
    expect(JSON.parse(fs1.writes[0].content).current.jobId).toBe("j2");
  });

  it("缺基线 IR / 缺回归 IR / 坏 JSON 各自报明确错误码", async () => {
    await expect(runRegressionFiles({ readBaselineIr: async () => null, readCurrentIr: async () => "{}", write: async () => {} })).rejects.toThrow(/WC_REVERSE_NO_IR.*基线/);
    await expect(runRegressionFiles({ readBaselineIr: async () => "{}", readCurrentIr: async () => null, write: async () => {} })).rejects.toThrow(/WC_REVERSE_NO_IR.*回归/);
    expect(() => parseSiteIrForDiff("{oops", "x")).toThrow(/WC_REVERSE_IR_PARSE/);
    expect(() => parseSiteIrForDiff(JSON.stringify({ version: 99, pages: [], source: {} }), "x")).toThrow(/WC_REVERSE_IR_VERSION/);
  });
});
