/**
 * 路线 C · materialize 规则多列网格容器检测（2026-11-13）。
 *
 * 锁的是「反推把卡片按采集像素绝对定位、不响应式」的根因修复入口：
 * - 规则多列网格容器（products-grid 类：子件等宽等高、≥2 列、整齐吸附、非负间距）
 *   ⇒ 落 layout:"grid" + gridMinColWidth/gridRowHeight/gap（参数从采集 rect 推导）。
 * - 单列堆叠（英雄区式）、子件不等宽/不等高、子件重叠 ⇒ 不标 grid（保持绝对定位，零漂移）。
 * - 确定性：同输入两次 assemble 字节级相同。
 *
 * 这里只验证物化层的「检测 + 落 config」契约；发布端/编辑区同形见 codegen 与画布测试。
 */
import { describe, expect, it } from "vitest";
import type { IrBlock, IrPage, SiteIR } from "../siteIr";
import { SITE_IR_VERSION } from "../siteIr";
import { buildRuleBlocksMap } from "../mapper/roleRules";
import { validateBlocksMap, type ComponentSpecSource } from "../mapper/validateProposal";
import { assembleSceneDraft, type ComponentDefaultsSource } from "../mapper/materialize";

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, width: w, height: h });
const text = (t: string) => ({ kind: "text" as const, text: t });
function blk(id: string, role: string, opts: { r?: ReturnType<typeof rect>; content?: unknown[]; children?: IrBlock[] } = {}): IrBlock {
  return {
    id,
    role: role as IrBlock["role"],
    tag: "div",
    provenance: { sourcePageUrl: "https://example.com/", sourceSelector: `.${id}`, sourceRect: opts.r ?? rect(0, 0, 1440, 100) },
    content: (opts.content ?? []) as IrBlock["content"],
    children: opts.children ?? [],
  } as IrBlock;
}

// 测试用最小 spec：仅放行容器/text 的已知键。grid 相关键由 materialize 在验证后写入，
// 不进提案 config，故无需在此放行（写侧闸门也不会见到它们）。
const SPEC_KEYS: Record<string, string[]> = {
  container: ["paddingX", "paddingY", "backgroundEnabled", "backgroundColor"],
  text: ["content", "textAlign", "verticalAlign", "fontWeight", "fontSize", "color", "lineHeight"],
};
const fakeSpec: ComponentSpecSource = {
  has: (t) => t in SPEC_KEYS,
  configKeys: (t) => (t in SPEC_KEYS ? new Set(SPEC_KEYS[t]) : null),
};
const fakeDefaults: ComponentDefaultsSource = {
  defaults: (type) => ({ __def: type, layout: "absolute", paddingX: 16, paddingY: 16 }),
};

function gridIr(cards: { x: number; y: number; w: number; h: number }[]): SiteIR {
  const childBlocks = cards.map((c, i) => blk(`card${i}`, "text", { r: rect(c.x, c.y, c.w, c.h), content: [text(`卡片${i}`)] }));
  const grid = blk("g1", "section", { r: rect(0, 0, 1440, Math.max(...cards.map((c) => c.y + c.h))), children: childBlocks });
  const page: IrPage = {
    viewSlug: "home",
    url: "https://example.com/",
    viewport: { width: 1440, height: 900 },
    root: blk("root", "section", { children: [grid] }),
    unresolved: [],
    meta: { title: "Home" },
  };
  return {
    version: SITE_IR_VERSION,
    jobId: "job1",
    source: { kind: "url", entryUrl: "https://example.com/", capturedAt: 0, viewports: [1440] },
    siteMap: {
      pages: [{ url: page.url, viewSlug: page.viewSlug, isEntry: true, reachedVia: "entry", status: "captured" }],
      entryIndex: 0,
    },
    pages: [page],
    stats: { pageCount: 1, blockCount: 0, mergedGroups: 0, unresolvedCount: 0 },
  };
}

function materializeGrid(ir: SiteIR) {
  const validation = validateBlocksMap(buildRuleBlocksMap(ir), fakeSpec);
  return assembleSceneDraft(ir, validation, { defaults: fakeDefaults, now: () => 1730000000 });
}

function gridComp(scene: ReturnType<typeof materializeGrid>["scene"]) {
  return scene.views![0].components.find((c) => c.id === "rev_home_g1")!;
}

describe("materialize 路线 C · 规则多列网格检测", () => {
  it("2 卡并排等宽等高 ⇒ 标 grid + 推导 minColWidth/rowHeight/gap", () => {
    const { scene } = materializeGrid(gridIr([{ x: 0, y: 0, w: 360, h: 300 }, { x: 400, y: 0, w: 360, h: 300 }]));
    const g = gridComp(scene);
    expect(g.type).toBe("container");
    expect(g.config.layout).toBe("grid");
    expect(g.config.gridMinColWidth).toBe(360);
    expect(g.config.gridRowHeight).toBe(300);
    expect(g.config.gridGap).toBe(40); // 400 - 0 - 360
    // 栅格化不改父子关系：子件仍在，只是发布/编辑端排布方式变了
    expect(g.children?.length).toBe(2);
  });

  it("单列堆叠（英雄区式）⇒ 不标 grid（保持绝对定位，避免宽屏拆成多列）", () => {
    const { scene } = materializeGrid(gridIr([{ x: 320, y: 120, w: 800, h: 56 }, { x: 320, y: 200, w: 800, h: 48 }]));
    const g = gridComp(scene);
    expect(g.config.layout).not.toBe("grid");
  });

  it("子件不等宽 ⇒ 不标 grid（避免误判非网格布局）", () => {
    const { scene } = materializeGrid(gridIr([{ x: 0, y: 0, w: 360, h: 300 }, { x: 400, y: 0, w: 500, h: 300 }]));
    const g = gridComp(scene);
    expect(g.config.layout).not.toBe("grid");
  });

  it("子件重叠（负间距）⇒ 不标 grid", () => {
    const { scene } = materializeGrid(gridIr([{ x: 0, y: 0, w: 360, h: 300 }, { x: 300, y: 0, w: 360, h: 300 }]));
    const g = gridComp(scene);
    expect(g.config.layout).not.toBe("grid");
  });

  it("2×2 规整网格 ⇒ 命中且 gap 取行列均值", () => {
    const { scene } = materializeGrid(gridIr([
      { x: 0, y: 0, w: 360, h: 300 },
      { x: 400, y: 0, w: 360, h: 300 },
      { x: 0, y: 340, w: 360, h: 300 },
      { x: 400, y: 340, w: 360, h: 300 },
    ]));
    const g = gridComp(scene);
    expect(g.config.layout).toBe("grid");
    expect(g.config.gridMinColWidth).toBe(360);
    expect(g.config.gridRowHeight).toBe(300);
    expect(g.config.gridGap).toBe(40); // 行/列间距都是 40
    expect(g.children?.length).toBe(4);
  });

  it("确定性重放：grid 参数随输入稳定（字节级相同）", () => {
    const ir = gridIr([{ x: 0, y: 0, w: 360, h: 300 }, { x: 400, y: 0, w: 360, h: 300 }]);
    const a = JSON.stringify(materializeGrid(ir).scene);
    const b = JSON.stringify(materializeGrid(ir).scene);
    expect(a).toBe(b);
  });
});
