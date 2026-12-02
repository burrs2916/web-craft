/**
 * Stage 2 结构化组装测试 —— 用合成采集 JSON 验证确定性规则
 * （采集器真机产物冒烟见账本十三节风险清单，属另一层验证）
 */
import { describe, expect, test } from "vitest";
import type {
  CapturedComputedJson,
  CapturedDomJson,
  CapturedDomNode,
  CapturedMeta,
} from "../structure/buildSiteIr";
import { buildIrPage, buildSiteIr, buildSiteMap } from "../structure/buildSiteIr";
import { mapIrPageToProposals } from "../mapper/roleRules";
import type { IrBlock, IrContent, IrSource } from "../siteIr";
import type { StyleSample } from "../types";

// ───────── 合成采集器输出的小工具（字段形状 = collector_script.rs） ─────────

class Fixture {
  nodes: CapturedDomNode[] = [];
  private seq = 0;

  meta(patch: Partial<CapturedMeta> = {}): CapturedMeta {
    return {
      title: "T",
      description: "",
      favicon: "",
      url: "https://example.com/",
      contentWidth: 1440,
      contentHeight: 3000,
      dpr: 1,
      viewport: 1440,
      links: [],
      images: [],
      stylesheets: [],
      ...patch,
    };
  }

  add(
    p: number,
    tag: string,
    opts: {
      rect?: [number, number, number, number];
      id?: string;
      cls?: string;
      disp?: string;
      vis?: string;
      op?: number;
      txt?: string;
      attrs?: Record<string, unknown>;
    } = {},
  ): number {
    const i = this.seq++;
    this.nodes.push({
      i,
      p,
      tag,
      sel: p < 0 ? "body" : `body > ${tag}:nth-child(${i})`,
      rect: opts.rect ?? [0, 0, 100, 20],
      id: opts.id,
      cls: opts.cls,
      disp: opts.disp ?? "block",
      vis: opts.vis,
      op: opts.op,
      attrs: opts.attrs ?? {},
      txt: opts.txt,
    });
    return i;
  }

  dom(metaPatch: Partial<CapturedMeta> = {}): CapturedDomJson {
    return { meta: this.meta(metaPatch), nodes: this.nodes };
  }
}

function findBlock(b: IrBlock, pred: (x: IrBlock) => boolean): IrBlock | null {
  if (pred(b)) return b;
  for (const k of b.children) {
    const f = findBlock(k, pred);
    if (f) return f;
  }
  return null;
}

function roles(root: IrBlock): string[] {
  return root.children.map((c) => c.role);
}

// ───────────────────────── 用例 ─────────────────────────

describe("buildIrPage · 标签与 aria 事实角色", () => {
  test("header/nav/footer/form/table 直接承接", () => {
    const f = new Fixture();
    const body = f.add(-1, "body");
    f.add(body, "header", { rect: [0, 0, 1440, 80] });
    f.add(body, "nav", { rect: [0, 80, 1440, 60] });
    f.add(body, "form", { rect: [100, 400, 600, 200] });
    f.add(body, "table", { rect: [100, 700, 1200, 300] });
    f.add(body, "footer", { rect: [0, 2800, 1440, 200] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(roles(page.root)).toEqual(["header", "nav", "form", "table", "footer"]);
  });

  test("role=banner / role=contentinfo 的 div 也判 header/footer", () => {
    const f = new Fixture();
    const body = f.add(-1, "body");
    f.add(body, "div", { attrs: { ariaRole: "banner" }, rect: [0, 0, 1440, 80] });
    f.add(body, "div", { attrs: { ariaRole: "contentinfo" }, rect: [0, 2900, 1440, 100] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(roles(page.root)).toEqual(["header", "footer"]);
  });
});

describe("buildIrPage · 重复归并铁律", () => {
  test("4 个同构卡片 → 1 个 items 区块（feature-grid），children 清空", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    const wrap = f.add(body, "div", { cls: "features", rect: [0, 900, 1440, 500] });
    for (let c = 0; c < 4; c++) {
      const card = f.add(wrap, "div", { cls: "feature-card", rect: [c * 300, 0, 280, 200] });
      f.add(card, "img", { attrs: { src: `https://example.com/i${c}.png` }, rect: [0, 0, 64, 64] });
      f.add(card, "h3", { txt: `标题${c}`, rect: [0, 70, 280, 24] });
      f.add(card, "p", { txt: `描述${c}`, rect: [0, 100, 280, 60] });
    }
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    const grid = findBlock(page.root, (b) => !!b.items);
    expect(grid).not.toBeNull();
    expect(grid!.items!.length).toBe(4);
    expect(grid!.children.length).toBe(0);
    // 归并组 rect = 全体成员包围盒（此前继承首项 rect，三列网格塌成 312px 首列）
    expect(grid!.provenance.sourceRect).toEqual({ x: 0, y: 0, width: 1180, height: 200 });
    expect(grid!.repeatOf).toEqual({ count: 4, fingerprint: expect.any(String), arrangement: "row" });
    // 类名 features 命中 feature-grid 提示（items 分支优先于几何）
    const feature = findBlock(page.root, (b) => b.role === "feature-grid");
    expect(feature).not.toBeNull();
  });

  test("纵向同构列表 → arrangement=column；包围盒覆盖全成员", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    const wrap = f.add(body, "div", { cls: "feature-list", rect: [0, 900, 1440, 450] });
    for (let r = 0; r < 3; r++) {
      const row = f.add(wrap, "div", { rect: [0, r * 150, 1440, 140] });
      f.add(row, "h3", { txt: `行标题${r}`, rect: [0, 0, 1440, 24] });
      f.add(row, "p", { txt: `行描述${r}`, rect: [0, 30, 1440, 60] });
    }
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    const merged = findBlock(page.root, (b) => !!b.items);
    expect(merged).not.toBeNull();
    expect(merged!.repeatOf?.arrangement).toBe("column");
    expect(merged!.provenance.sourceRect).toEqual({ x: 0, y: 0, width: 1440, height: 440 });
  });

  test("pricing 类名容器 + 内部 3 张卡：外层 pricing，内层归并", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    const sec = f.add(body, "section", { cls: "pricing-plans", rect: [0, 1200, 1440, 600] });
    const grid = f.add(sec, "div", { rect: [120, 80, 1200, 400] });
    for (let c = 0; c < 3; c++) {
      const card = f.add(grid, "div", { rect: [c * 400, 0, 380, 400] });
      f.add(card, "h3", { txt: `套餐${c}`, rect: [0, 0, 380, 24] });
      f.add(card, "p", { txt: `¥${c * 100}`, rect: [0, 30, 380, 40] });
    }
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    const pricing = findBlock(page.root, (b) => b.role === "pricing");
    expect(pricing).not.toBeNull();
    const merged = findBlock(page.root, (b) => !!b.items);
    expect(merged!.items!.length).toBe(3);
  });

  test("2 个同构兄弟不归并（<3 阈值），保持逐项", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    const wrap = f.add(body, "div", { rect: [0, 900, 1440, 300] });
    for (let c = 0; c < 2; c++) {
      const card = f.add(wrap, "div", { rect: [c * 300, 0, 280, 200] });
      f.add(card, "h3", { txt: `t${c}`, rect: [0, 0, 280, 24] });
    }
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(findBlock(page.root, (b) => !!b.items)).toBeNull();
  });
});

describe("buildIrPage · hero 与内容角色", () => {
  test("类名 hero 命中", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    f.add(body, "section", { cls: "site-hero", rect: [0, 0, 1440, 600] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(roles(page.root)).toContain("hero");
  });

  test("几何 hero：顶部通栏 + h1，仅首个浅层区块命中", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    const hero = f.add(body, "section", { rect: [0, 0, 1440, 600] });
    f.add(hero, "h1", { txt: "让网站可运维", rect: [100, 100, 800, 64] });
    const other = f.add(body, "section", { rect: [0, 700, 1440, 600] });
    f.add(other, "h2", { txt: "其他区块", rect: [100, 0, 800, 40] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(page.root.children[0].role).toBe("hero");
    expect(page.root.children[1].role).toBe("section");
  });

  test("纯文本叶子 → text；图片叶子 → media；链接串 → list", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    f.add(body, "p", { txt: "一段正文", rect: [100, 100, 800, 40] });
    f.add(body, "img", { attrs: { src: "https://example.com/a.png" }, rect: [100, 200, 300, 200] });
    const ul = f.add(body, "ul", { rect: [100, 500, 400, 120] });
    for (let c = 0; c < 3; c++) {
      const li = f.add(ul, "li", { rect: [0, c * 40, 400, 36] });
      f.add(li, "a", { attrs: { href: `https://other.com/${c}` }, txt: `链接${c}`, rect: [0, 0, 100, 20] });
    }
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    const r = roles(page.root);
    expect(r).toContain("text");
    expect(r).toContain("media");
    // ul 的 3 个同构 li（折叠后为 a 叶）→ 归并成 items 区块；
    // ul 本身作为透明单子壳保持 section，归并块在其子层（Mapper 下钻可达）
    const linkGroup = findBlock(page.root, (b) => !!b.items);
    expect(linkGroup).not.toBeNull();
    expect(["list", "feature-grid", "gallery"]).toContain(linkGroup!.role);
    expect(linkGroup!.items!.length).toBe(3);
  });
});

describe("buildIrPage · 噪声与可见性", () => {
  test("顶层 cookie 条剔除并留 unresolved 审计", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    f.add(body, "div", { cls: "cookie-consent-bar", rect: [0, 2900, 1440, 100] });
    f.add(body, "p", { txt: "正文", rect: [100, 100, 800, 40] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(page.root.children.length).toBe(1);
    expect(page.unresolved.some((u) => u.reason === "noise-removed")).toBe(true);
  });

  test("display:none 子树静默移除；零面积节点移除但表单件保留", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    const hidden = f.add(body, "div", { disp: "none", rect: [0, 0, 100, 100] });
    f.add(hidden, "p", { txt: "看不见的", rect: [0, 0, 100, 20] });
    const form = f.add(body, "form", { rect: [100, 100, 400, 200] });
    f.add(form, "input", { attrs: { type: "email", name: "e", required: true }, rect: [0, 0, 0, 0] });
    f.add(form, "button", { attrs: { type: "submit" }, txt: "订阅", rect: [0, 50, 100, 30] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(page.root.children.length).toBe(1);
    expect(page.root.children[0].role).toBe("form");
    const formContent = page.root.children[0].content.find((c) => c.kind === "form");
    expect(formContent).toBeDefined();
    if (formContent?.kind === "form") {
      expect(formContent.fields.length).toBe(1);
      expect(formContent.fields[0]).toMatchObject({ type: "email", name: "e", required: true });
      expect(formContent.submitText).toBe("订阅");
    }
  });
});

describe("buildIrPage · 匿名壳折叠", () => {
  test("透明单子壳链折叠后子区块升为顶层（hero 判定不再被壳挡在深层）", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    const d1 = f.add(body, "div", { rect: [0, 0, 1440, 3000] });
    const d2 = f.add(d1, "div", { rect: [0, 0, 1440, 3000] });
    const hero = f.add(d2, "section", { rect: [0, 0, 1440, 600] });
    f.add(hero, "h1", { txt: "标题", rect: [0, 100, 800, 64] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(page.root.children.length).toBe(1);
    expect(page.root.children[0].role).toBe("hero");
    expect(page.root.children[0].tag).toBe("section"); // 壳被折叠，section 顶上来
  });

  test("有类名语义提示的壳不折叠（hero class 保留原节点）", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    const d1 = f.add(body, "div", { cls: "hero-wrapper", rect: [0, 0, 1440, 600] });
    const inner = f.add(d1, "div", { rect: [0, 0, 1440, 600] });
    f.add(inner, "h1", { txt: "标题", rect: [0, 100, 800, 64] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(page.root.children[0].role).toBe("hero");
    // IrBlock 无 cls 字段：类名语义以 roleSignals 留痕（schema 不外扩）
    expect((page.root.children[0].roleSignals ?? []).some((s) => s.startsWith("hint=hero"))).toBe(true);
  });
});

describe("buildSiteMap / buildSiteIr · 对账与统计", () => {
  const mk = (url: string, links: CapturedMeta["links"]): CapturedDomJson => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 2000] });
    f.add(body, "p", { txt: "x", rect: [0, 0, 100, 20] });
    return f.dom({ url, links });
  };

  test("已采页 captured + 同源未采链接 skipped + entryIndex 正确", () => {
    const home = mk("https://example.com/", [
      { href: "https://example.com/pricing", text: "价格", sameOrigin: true, anchor: false },
      { href: "https://example.com/#top", text: "锚", sameOrigin: true, anchor: true },
      { href: "https://other.com/x", text: "外", sameOrigin: false, anchor: false },
    ]);
    const pricing = mk("https://example.com/pricing", []);
    const pages = [
      buildIrPage({ pageSlug: "home", dom: home }),
      buildIrPage({ pageSlug: "pricing", dom: pricing }),
    ];
    const map = buildSiteMap(pages, "home", [home, pricing]);
    expect(map.entryIndex).toBe(0);
    expect(map.pages.filter((p) => p.status === "captured").length).toBe(2);
    // /pricing 已采 → 不再产生 skipped 重复项；锚点与外链忽略
    expect(map.pages.filter((p) => p.status === "skipped").length).toBe(0);
  });

  test("buildSiteIr：stats 完整、主题在样本存在时推导", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 2000] });
    f.add(body, "h1", { txt: "标题", rect: [0, 0, 800, 64] });
    const samples: StyleSample[] = [
      { weight: 50000, role: "background", color: "#ffffff" },
      { weight: 40000, role: "text", color: "#1c2430" },
      { weight: 12000, role: "button", color: "#2f6bf6" },
      { weight: 9000, role: "link", color: "#2f6bf6" },
    ];
    const computed: CapturedComputedJson = { nodeStyles: [], samples };
    const source: IrSource = { kind: "url", entryUrl: "https://example.com/", capturedAt: 1, viewports: [1440] };
    const ir = buildSiteIr({
      jobId: "job1",
      source,
      entryPageSlug: "home",
      pages: [{ pageSlug: "home", dom: f.dom(), computed }],
    });
    expect(ir.version).toBe(1);
    expect(ir.stats.pageCount).toBe(1);
    expect(ir.stats.blockCount).toBeGreaterThanOrEqual(2);
    expect(ir.theme).toBeDefined();
    expect(ir.theme!.brand.primary.toLowerCase()).toContain("2f");
  });

  test("脏输入不抛异常：无节点 / meta 缺失", () => {
    const page = buildIrPage({
      pageSlug: "broken",
      dom: { meta: undefined as unknown as CapturedMeta, nodes: [] },
    });
    expect(page.unresolved.some((u) => u.reason === "capture-empty")).toBe(true);
    expect(page.root.children.length).toBe(0);
  });
});

/** 深度优先收集整棵 IR 的内容事实，用来证明「可见子树没被连坐剪掉」 */
function allContent(b: IrBlock): IrContent[] {
  return [...b.content, ...b.children.flatMap(allContent)];
}

describe("buildIrPage · display:contents 布局壳（反推空草稿回归）", () => {
  test("零面积壳下的整棵可见子树必须保留：标题/链接/图片/正文一个不丢", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 1608] });
    // SvelteKit 的 <div style="display: contents">：不产生盒子，但全站 DOM 挂在它下面
    const shell = f.add(body, "div", { disp: "contents", rect: [0, 0, 0, 0] });
    const app = f.add(shell, "div", { cls: "app", rect: [0, 0, 1440, 1608] });
    const main = f.add(app, "main", { rect: [0, 64, 1440, 1400] });
    f.add(main, "h1", { txt: "Biosphere", rect: [510, 176, 900, 110] });
    f.add(main, "a", {
      txt: "项目",
      attrs: { href: "https://example.com/zh/projects" },
      rect: [100, 40, 80, 24],
    });
    f.add(main, "img", {
      attrs: { src: "https://example.com/logo.svg", alt: "Biosphere" },
      rect: [16, 12, 40, 40],
    });
    f.add(main, "p", { txt: "独立开发者的项目集合", rect: [410, 356, 1100, 60] });

    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(page.root.children.length).toBeGreaterThan(0);
    const contents = allContent(page.root);
    expect(contents.some((c) => c.kind === "text" && c.text === "Biosphere")).toBe(true);
    expect(contents.some((c) => c.kind === "text" && c.text === "独立开发者的项目集合")).toBe(true);
    expect(contents.some((c) => c.kind === "link" && c.href.includes("/zh/projects"))).toBe(true);
    expect(contents.some((c) => c.kind === "image" && c.src.includes("logo.svg"))).toBe(true);
    expect(page.root.content).toEqual([]); // 壳本身不该凭空造内容
  });

  test("上提不等于放过噪声：不可见/零面积叶子仍按原判据剪掉", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 900] });
    const shell = f.add(body, "div", { disp: "contents", rect: [0, 0, 0, 0] });
    f.add(shell, "script", { disp: "none", rect: [0, 0, 0, 0] });
    f.add(shell, "span", { rect: [0, 0, 0, 0] });
    f.add(body, "h1", { txt: "真内容", rect: [0, 0, 800, 64] });

    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(page.root.children.length).toBe(1);
    expect(allContent(page.root).some((c) => c.kind === "text" && c.text === "真内容")).toBe(true);
    expect(findBlock(page.root, (b) => b.tag === "script")).toBeNull();
    expect(findBlock(page.root, (b) => b.tag === "span")).toBeNull();
  });

  test("root 自身零面积时兄弟不丢（上提不截断多根）", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 0, 0] });
    const shell = f.add(body, "div", { disp: "contents", rect: [0, 0, 0, 0] });
    f.add(shell, "header", { rect: [0, 0, 1440, 64] });
    f.add(shell, "footer", { rect: [0, 800, 1440, 100] });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    expect(roles(page.root)).toEqual(["header", "footer"]);
  });
});

describe("buildIrPage · 原生 select 下拉重建（P2 回归）", () => {
  test("独立 <select> 带 options → role=select 且 attrs 透传，映射为 form-select", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    f.add(body, "select", {
      rect: [100, 100, 200, 40],
      attrs: { options: ["中文", "English", "日本語"] },
    });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });

    // Stage 2 契约：classify 把原生 select 判为 role=select，且采集端提出的 options 必须透传到 IrBlock.attrs
    const sel = findBlock(page.root, (b) => b.tag === "select");
    expect(sel).not.toBeNull();
    expect(sel!.role).toBe("select");
    expect(Array.isArray(sel!.attrs?.options)).toBe(true);
    expect(sel!.attrs!.options).toEqual(["中文", "English", "日本語"]);

    // 映射端：select 叶 → form-select 提案，items 与候选项逐字一致（之前因 role=unknown-empty 被丢弃）
    const proposals = mapIrPageToProposals(page);
    const selProposal = proposals.find((p) => p.componentType === "form-select");
    expect(selProposal).toBeDefined();
    expect(selProposal!.config.items).toEqual(["中文", "English", "日本語"]);
  });

  test("无 options 的 select 不污染 IrBlock.attrs（默认不落盘）", () => {
    const f = new Fixture();
    const body = f.add(-1, "body", { rect: [0, 0, 1440, 3000] });
    f.add(body, "select", { rect: [100, 100, 200, 40], attrs: {} });
    const page = buildIrPage({ pageSlug: "home", dom: f.dom() });
    const sel = findBlock(page.root, (b) => b.tag === "select");
    expect(sel).not.toBeNull();
    expect(sel!.attrs).toBeUndefined();
  });
});
