/**
 * 无样式采集防线测试（Stage 2 前置闸 · 2026-11-14）。
 *
 * 病根：采集姿势错误（serve 裸 pages，CSS 404）→ computed 全 UA 默认 → 产物视觉全崩。
 * 锁三件事：三信号投票判据、字体判据只认 Times New Roman（不误杀 Georgia 真字栈）、
 * report RED 段置顶渲染。
 */
import { describe, expect, it } from "vitest";
import { detectStylelessCapture, type StylelessReport } from "../structure/styleless";
import { renderReportMd } from "../pipeline/renderReport";
import type { CapturedPageInput } from "../structure/buildSiteIr";

type NodeStyle = CapturedPageInput["computed"] extends undefined ? never : { sel: string; viewport: number; style: Record<string, unknown> };

function page(pageSlug: string, nodeStyles: NodeStyle[], cssVars?: Record<string, string>): CapturedPageInput {
  return {
    pageSlug,
    dom: { meta: {}, nodes: [] } as never,
    computed: { nodeStyles, samples: [], ...(cssVars ? { cssVars } : {}) } as never,
  };
}

function ns(sel: string, style: Record<string, unknown>, viewport = 1440): NodeStyle {
  return { sel, viewport, style };
}

const REAL_FONT = '-apple-system, "system-ui", "Segoe UI", Roboto, sans-serif';
const UA_FONT = '"Times New Roman", Times, serif';

describe("detectStylelessCapture · 三信号投票", () => {
  it("正常采集（真实字体栈 + cssVars + 品牌链接色）→ clean", () => {
    const r = detectStylelessCapture([
      page("home", [
        ns("body", { fontFamily: REAL_FONT, color: "rgb(229, 231, 235)" }),
        ns("a", { fontFamily: REAL_FONT, color: "#ef9f27" }),
        ns("h1", { fontFamily: REAL_FONT, color: "rgb(0, 0, 238)" }), // 单次链接蓝不构票
        ns("p", { fontFamily: REAL_FONT, color: "#9ca3af" }),
        ns("div", { fontFamily: REAL_FONT, color: "#e5e7eb" }),
        ns("span", { fontFamily: REAL_FONT, color: "#6b7280" }),
      ], { "--primary": "#ef9f27" }),
    ]);
    expect(r.verdict).toBe("clean");
    expect(r.pages[0].votes).toEqual([]);
    expect(r.pages[0].hasCssVars).toBe(true);
  });

  it("无样式采集（UA 字体 + UA 链接蓝 + 无 cssVars）→ suspect 三票", () => {
    const styles: NodeStyle[] = [
      ns("body", { fontFamily: UA_FONT, color: "rgb(0, 0, 0)" }),
      ns("a", { fontFamily: UA_FONT, color: "rgb(0, 0, 238)" }),
      ns("a", { fontFamily: UA_FONT, color: "rgb(0, 0, 238)" }),
      ns("a", { fontFamily: UA_FONT, color: "rgb(0, 0, 238)" }),
      ns("h1", { fontFamily: UA_FONT, color: "rgb(0, 0, 0)" }),
      ns("p", { fontFamily: UA_FONT, color: "rgb(0, 0, 0)" }),
    ];
    const r = detectStylelessCapture([page("home", styles)]);
    expect(r.verdict).toBe("suspect");
    expect(r.pages[0].votes).toEqual(["font", "link", "vars"]);
    expect(r.pages[0].fontRatio).toBe(1);
  });

  it("两票即疑似（UA 字体 + 无 cssVars，链接色正常）", () => {
    const styles: NodeStyle[] = [
      ns("body", { fontFamily: UA_FONT, color: "#111" }),
      ns("a", { fontFamily: UA_FONT, color: "#ef9f27" }),
      ns("h1", { fontFamily: UA_FONT, color: "#222" }),
      ns("p", { fontFamily: UA_FONT, color: "#333" }),
      ns("div", { fontFamily: UA_FONT, color: "#444" }),
    ];
    const r = detectStylelessCapture([page("home", styles)]);
    expect(r.verdict).toBe("suspect");
    expect(r.pages[0].votes).toEqual(["font", "vars"]);
  });

  it("单票不判疑似（cssVars 缺失但字体真实）——不误杀", () => {
    const styles: NodeStyle[] = [
      ns("body", { fontFamily: REAL_FONT, color: "#111" }),
      ns("a", { fontFamily: REAL_FONT, color: "#ef9f27" }),
      ns("h1", { fontFamily: REAL_FONT, color: "#222" }),
      ns("p", { fontFamily: REAL_FONT, color: "#333" }),
      ns("div", { fontFamily: REAL_FONT, color: "#444" }),
    ];
    const r = detectStylelessCapture([page("home", styles)]);
    expect(r.verdict).toBe("clean");
    expect(r.pages[0].votes).toEqual(["vars"]);
  });

  it("字体样本 < 5 不投字体票（不构成统计）", () => {
    const styles: NodeStyle[] = [
      ns("body", { fontFamily: UA_FONT, color: "#111" }),
      ns("a", { fontFamily: UA_FONT, color: "#222" }),
    ];
    const r = detectStylelessCapture([page("home", styles)]);
    expect(r.pages[0].votes).toEqual(["vars"]);
    expect(r.verdict).toBe("clean");
  });

  it("Georgia 正文站不被误杀（字体判据只认 Times New Roman）", () => {
    const styles: NodeStyle[] = [
      ns("body", { fontFamily: "Georgia, serif", color: "#111" }),
      ns("a", { fontFamily: "Georgia, serif", color: "#ef9f27" }),
      ns("h1", { fontFamily: "Georgia, serif", color: "#222" }),
      ns("p", { fontFamily: "Georgia, serif", color: "#333" }),
      ns("div", { fontFamily: "Georgia, serif", color: "#444" }),
      ns("span", { fontFamily: "Georgia, serif", color: "#555" }),
    ];
    const real = detectStylelessCapture([page("home", styles, { "--x": "#fff" })]);
    expect(real.verdict).toBe("clean");
    expect(real.pages[0].votes).toEqual([]);
  });

  it("computed 缺失的页跳过（不产出证据、不影响 verdict）", () => {
    const r = detectStylelessCapture([{ pageSlug: "legacy", dom: { meta: {}, nodes: [] } as never }]);
    expect(r.verdict).toBe("clean");
    expect(r.pages).toEqual([]);
  });
});

describe("renderReportMd · RED 段", () => {
  const ir = { source: { kind: "url", viewports: [1440] }, stats: { pageCount: 1, blockCount: 1, mergedGroups: 0 }, siteMap: { pages: [] }, theme: null } as never;
  const validation = { stats: { total: 1, accepted: 1, degraded: 0, droppedKeys: 0, rejected: 0 }, rejected: [] } as never;
  const report = { jobId: "j1", caveats: ["c1"], totalComponents: 3, needsReviewTotal: 0, views: [] } as never;

  it("suspect → RED 段置顶（在 caveats 之前），点名页与信号", () => {
    const styleless: StylelessReport = {
      verdict: "suspect",
      pages: [{ pageSlug: "home", viewport: 1440, votes: ["font", "link", "vars"], fontRatio: 1, linkColorHits: 5, hasCssVars: false }],
    };
    const md = renderReportMd(ir, validation, report, { styleless });
    const redIdx = md.indexOf("RED · 采集疑似无样式");
    const caveatIdx = md.indexOf("> c1");
    expect(redIdx).toBeGreaterThan(-1);
    expect(redIdx).toBeLessThan(caveatIdx);
    expect(md).toContain("`home@1440` 命中 font + link + vars");
    expect(md).toContain("完整站点根");
  });

  it("clean / 缺省 → 不渲染 RED 段（产物字节零漂移）", () => {
    const md1 = renderReportMd(ir, validation, report, {});
    const md2 = renderReportMd(ir, validation, report, { styleless: { verdict: "clean", pages: [] } });
    expect(md1).not.toContain("RED");
    expect(md2).not.toContain("RED");
  });
});
