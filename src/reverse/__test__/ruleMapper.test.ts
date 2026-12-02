/**
 * 规则版 Mapper（roleRules）测试
 *
 * 两把锁：
 * 1. 自洽锁（假 spec source）：规则表产出的 type/config 键必须全部通过闸门 —— 规则表
 *    声明的词表与闸门校验的键集互为镜像，两边同时改错才会漏，改一边必红。
 * 2. 真实注册表一致性锁：对着 registerBuiltinComponents() 的真实注册表跑闸门，
 *    0 降级 0 丢键。这条锁的意义是"规则表与 157 个组件的契约不漂移"：
 *    任何一次组件改名/字段改名，都会在反推功能上线前把这里打红，而不是在
 *    用户导入网站之后产出一堆假组件。
 */
import { describe, expect, it, beforeAll } from "vitest";
import type { BlockRole, IrBlock, IrContent, IrListItem, IrPage, IrStyleSummary, SiteIR } from "../siteIr";
import { SITE_IR_VERSION } from "../siteIr";
import { buildRuleBlocksMap, mapIrPageToProposals, namespacedBlockId } from "../mapper/roleRules";
import { validateBlocksMap, registrySpecSource, type ComponentSpecSource } from "../mapper/validateProposal";
import { parseColor } from "../theme/deriveTheme";
import { componentRegistry, registerBuiltinComponents } from "../../editor/registry";

// ── fixtures ──

function rect(x: number, y: number, width: number, height: number) {
  return { x, y, width, height };
}

function text(t: string, headingLevel?: 1 | 2 | 3): IrContent {
  return headingLevel ? { kind: "text", text: t, headingLevel } : { kind: "text", text: t };
}
function link(t: string, href: string, sameOrigin = true): IrContent {
  return { kind: "link", text: t, href, sameOrigin };
}
function img(src: string, alt?: string): IrContent {
  return { kind: "image", src, alt };
}
function item(id: string, contents: IrContent[]): IrListItem {
  return { selector: `.item-${id}`, content: contents };
}

function blk(
  id: string,
  role: BlockRole,
  opts: Partial<Omit<IrBlock, "id" | "role">> & { r?: ReturnType<typeof rect> } = {},
): IrBlock {
  return {
    id,
    role,
    tag: opts.tag ?? "div",
    provenance:
      opts.provenance ?? {
        sourcePageUrl: "https://example.com/",
        sourceSelector: `.${id}`,
        sourceRect: opts.r ?? rect(0, 0, 1440, 100),
      },
    content: opts.content ?? [],
    children: opts.children ?? [],
    ...(opts.attrs ? { attrs: opts.attrs } : {}),
    ...(opts.items ? { items: opts.items } : {}),
    ...(opts.style ? { style: opts.style } : {}),
    ...(opts.text !== undefined ? { text: opts.text } : {}),
    ...(opts.repeatOf ? { repeatOf: opts.repeatOf } : {}),
  };
}

/** 一个有代表性的营销首页（各 role 全覆盖 + 一个不认的空白叶） */
function marketingPage(): IrPage {
  const nav = blk("n1", "nav", {
    r: rect(0, 0, 1440, 64),
    content: [link("首页", "/"), link("定价", "/pricing")],
    style: { backgroundColor: "rgba(15, 23, 42, 1)" },
  });
  const hero = blk("n2", "hero", {
    r: rect(0, 64, 1440, 400),
    children: [
      blk("n3", "text", { tag: "h1", r: rect(320, 120, 800, 56), content: [text("让建站回归简单", 1)] }),
      blk("n4", "text", { tag: "p", r: rect(320, 200, 800, 48), content: [text("一小时上线一个可运维官网")], style: { color: "#475569", fontSize: 18, lineHeightPx: 27 } }),
    ],
  });
  const faq = blk("n5", "faq", {
    r: rect(0, 464, 1440, 300),
    items: [item("a", [text("如何导出？"), text("一键发布为静态站。")]), item("b", [text("支持域名吗？"), text("支持。")]), item("c", [text("能改吗？"), text("每个区块都是组件。")])],
  });
  const steps = blk("n6", "steps", {
    r: rect(0, 764, 1440, 200),
    style: { flexDirection: "column" },
    items: [item("s1", [text("采集"), text("输入网址")]), item("s2", [text("结构化")]), item("s3", [text("导入")])],
  });
  const gallery = blk("n7", "gallery", {
    r: rect(0, 964, 1440, 360),
    items: [item("g1", [img("https://cdn.example.com/1.jpg")]), item("g2", [img("https://cdn.example.com/2.jpg")]), item("g3", [img("https://cdn.example.com/3.jpg")])],
  });
  const pricing = blk("n8", "pricing", {
    r: rect(0, 1324, 1440, 320),
    items: [item("p1", [text("基础版"), text("¥0/月"), text("3 个页面")]), item("p2", [text("专业版"), text("¥99/月"), text("无限页面")]), item("p3", [text("企业版"), text("联系销售")])],
  });
  const grid = blk("n9", "feature-grid", {
    r: rect(0, 1644, 1440, 260),
    items: [item("f1", [text("可视化编辑", 3), text("拖拽即所得")]), item("f2", [text("双端同构"), text("所见即所发")]), item("f3", [text("AI 助手"), text("一句话导入")])],
  });
  const tbl = blk("n10", "table", {
    r: rect(0, 1904, 1440, 180),
    items: [item("t1", [text("方案"), text("价格")]), item("t2", [text("基础"), text("0")]), item("t3", [text("专业"), text("99")])],
  });
  const form = blk("n11", "form", {
    r: rect(0, 2084, 1440, 320),
    content: [{ kind: "form", action: "/api/lead", method: "post", submitText: "发送", fields: [{ type: "text", label: "姓名" }, { type: "submit", label: "发送" }] }],
  });
  const blank = blk("n12", "unknown", { r: rect(0, 2404, 1440, 0) });
  return {
    viewSlug: "home",
    url: "https://example.com/",
    viewport: { width: 1440, height: 900 },
    root: blk("root", "section", { children: [nav, hero, faq, steps, gallery, pricing, grid, tbl, form, blank] }),
    unresolved: [],
    meta: { title: "Home" },
  };
}

/** 第二页（用于验证多页站内跳转映射：导航链接命中已抓取页 → view_<slug>） */
function pricingPage(): IrPage {
  return {
    viewSlug: "pricing",
    url: "https://example.com/pricing",
    viewport: { width: 1440, height: 900 },
    root: blk("root", "section", { children: [blk("p1", "text", { content: [text("定价页")] })] }),
    unresolved: [],
    meta: { title: "Pricing" },
  };
}

/** 单图假壳页（section 壳里只包一张图 → 应合并成外层 image 提案） */
function shellPage(): IrPage {
  const shell = blk("s1", "section", { r: rect(0, 0, 1440, 420), children: [blk("s2", "unknown", { tag: "img", r: rect(0, 0, 1440, 420), content: [img("https://cdn.example.com/hero.jpg", "主视觉")] })] });
  return {
    viewSlug: "pricing",
    url: "https://example.com/pricing",
    viewport: { width: 1440, height: 900 },
    root: blk("root", "section", { children: [shell] }),
    unresolved: [],
    meta: { title: "Pricing" },
  };
}

/** 假注册表（键集 = 规则表声明的契约镜像） */
const SPEC_KEYS: Record<string, string[]> = {
  container: [
    "paddingX", "paddingY", "backgroundEnabled", "backgroundColor", "backgroundOpacity",
    "borderEnabled", "borderColor", "borderWidth", "borderRadius",
    "link", "linkType", "sourceUrl",
  ],
  text: [
    "content", "textAlign", "verticalAlign", "fontWeight", "fontSize", "color", "lineHeight", "padding",
    "gradientEnabled", "gradientFrom", "gradientTo", "gradientMid", "gradientDirection",
    "backgroundEnabled", "backgroundColor", "backgroundOpacity", "borderRadius",
  ],
  "navbar-horizontal": [
    "menuItems",
    "backgroundColor",
    "backgroundOpacity",
    "menuColor",
    "menuGap",
    "menuActiveColor",
    "menuFontSize",
    "menuFontWeight",
    "menuActiveWeight",
    "activeKey",
    "activeMode",
    "indicatorEnabled",
    "indicatorColor",
    "indicatorWidth",
    "indicatorGradientEnabled",
    "indicatorGradient",
  ],
  list: ["items", "showIcon", "showDivider"],
  image: ["source", "alt", "fit", "borderRadius", "bgColor", "boxShadow", "emptyText"],
  "link-button": [
    "text", "link", "linkType", "linkTarget", "sourceUrl", "variant", "customBg", "customColor",
    "gradientEnabled", "gradientFrom", "gradientTo", "gradientDirection",
    "borderColor", "borderWidth", "radius", "paddingX", "paddingY",
    "fontSize", "fontWeight", "hoverEffect", "hoverBgColor", "hoverBorderColor", "hoverTextColor",
  ],
  "form-select": [
    "items", "label", "labelPlacement", "bgColor", "textColor",
    "borderColor", "borderWidth", "borderRadius", "fontSize", "fontWeight", "contentPaddingX",
  ],
  accordion: ["items", "accordionMode"],
  steps: ["steps", "showDescription"],
  "steps-vertical": ["steps", "showDescription"],
  carousel: ["slides"],
  table: ["tableData"],
  "form-container": ["submitMethod", "submitUrl"],
  video: ["source"],
  "feature-cards": ["items", "title", "lead", "columnMode", "columns", "cardBg", "cardRadius", "cardBorderWidth", "cardBorderColor"],
};
const fakeSpec: ComponentSpecSource = {
  has: (t) => t in SPEC_KEYS,
  configKeys: (t) => (t in SPEC_KEYS ? new Set(SPEC_KEYS[t]) : null),
};

function rolesFor(page: IrPage, prefix = ""): Record<string, BlockRole> {
  const out: Record<string, BlockRole> = {};
  const walk = (b: IrBlock) => {
    out[`${prefix}${b.id}`] = b.role;
    b.children.forEach(walk);
  };
  walk(page.root);
  return out;
}

function miniIr(pages: IrPage[]): SiteIR {
  return {
    version: SITE_IR_VERSION,
    jobId: "job1",
    source: { kind: "url", entryUrl: "https://example.com/", capturedAt: 0, viewports: [1440] },
    siteMap: {
      pages: pages.map((p, i) => ({ url: p.url, viewSlug: p.viewSlug, isEntry: i === 0, reachedVia: "entry" as const, status: "captured" as const })),
      entryIndex: 0,
    },
    pages,
    stats: { pageCount: pages.length, blockCount: 0, mergedGroups: 0, unresolvedCount: 0 },
  };
}

// ── 1. 规则命中 ──

describe("roleRules 规则命中", () => {
  const proposals = mapIrPageToProposals(marketingPage());
  const byBlock = new Map(proposals.map((p) => [p.blockId, p]));

  it("nav → navbar-horizontal，menuItems 是 JSON 串且保留跳转（单页无站点地图 → url 兜底）", () => {
    const p = byBlock.get("n1");
    expect(p?.componentType).toBe("navbar-horizontal");
    expect(JSON.parse(String(p?.config.menuItems))).toEqual([
      { label: "首页", linkType: "url", href: "/" },
      { label: "定价", linkType: "url", href: "/pricing" },
    ]);
    expect(p?.config.backgroundColor).toBe("rgba(15, 23, 42, 1)");
    expect(p?.unresolved.some((u) => u.startsWith("nav-links-no-sitemap"))).toBe(true);
  });

  it("多页反推导入：同源导航链接接站内 page（href=view_<slug>）", () => {
    const ir = miniIr([marketingPage(), shellPage()]);
    const map = buildRuleBlocksMap(ir);
    const nav = map.proposals.find((p) => p.blockId === "home#n1");
    expect(nav?.componentType).toBe("navbar-horizontal");
    expect(JSON.parse(String(nav?.config.menuItems))).toEqual([
      { label: "首页", linkType: "page", href: "view_home", sourceUrl: "/" },
      { label: "定价", linkType: "page", href: "view_pricing", sourceUrl: "/pricing" },
    ]);
  });

  it("hero 是容器壳，子文本各自成件；h1 走字阶、p 用实测字号+行高比", () => {
    expect(byBlock.get("n2")?.componentType).toBe("container");
    const h1 = byBlock.get("n3");
    expect(h1?.config.content).toBe("让建站回归简单");
    expect(h1?.config.fontWeight).toBe("bold");
    expect(h1?.config.fontSize).toBe(40);
    const p2 = byBlock.get("n4");
    expect(p2?.config.fontSize).toBe(18);
    expect(p2?.config.lineHeight).toBe(1.5); // 27/18
    expect(p2?.config.color).toBe("#475569"); // 采集色原样透传
  });

  it("items 组按语义落单项组件：faq→accordion / steps(列)→steps-vertical / gallery→carousel / table→table", () => {
    expect(byBlock.get("n5")?.componentType).toBe("accordion");
    expect((byBlock.get("n5")?.config.items as { title: string }[])[0].title).toBe("如何导出？");
    expect(byBlock.get("n6")?.componentType).toBe("steps-vertical");
    expect((byBlock.get("n6")?.config.steps as { title: string }[]).map((s) => s.title)).toEqual(["采集", "结构化", "导入"]);
    expect(byBlock.get("n7")?.componentType).toBe("carousel");
    expect((byBlock.get("n7")?.config.slides as { imageUrl: string }[])[1].imageUrl).toBe("https://cdn.example.com/2.jpg");
    const tbl = byBlock.get("n10");
    expect(tbl?.componentType).toBe("table");
    const td = tbl?.config.tableData as { columns: { field: string; header: string }[]; rows: Record<string, string>[] };
    expect(td.columns.map((c) => c.header)).toEqual(["方案", "价格"]);
    expect(td.rows).toEqual([
      { col1: "基础", col2: "0" },
      { col1: "专业", col2: "99" },
    ]);
  });

  it("feature-grid 落 feature-cards（heading 标题 + 长文本描述）；pricing 落 list 明记列布局退化", () => {
    const grid = byBlock.get("n9");
    expect(grid?.componentType).toBe("feature-cards");
    expect((grid?.config.items as { title: string; desc: string; icon: string }[])[0]).toEqual({
      icon: "",
      title: "可视化编辑",
      desc: "拖拽即所得",
      link: "",
      linkType: "url",
      linkTarget: "_self",
      sourceUrl: "",
    });
    const pr = byBlock.get("n8");
    expect(pr?.componentType).toBe("list");
    expect(pr?.unresolved.some((u) => u.startsWith("pricing-column-layout-degraded"))).toBe(true);
  });

  it("feature-cards 行排布证据：repeatOf.arrangement=row → 定列 + emoji 图标槽 + 卡片样式承接", () => {
    const grid = blk("g1", "feature-grid", {
      r: rect(216, 1185, 1000, 306),
      repeatOf: { count: 3, fingerprint: "div(...)", arrangement: "row" },
      items: [
        { selector: ".item-v1", content: [text("🎯"), text("Focused", 3), text("One tool, one job, done right. No bloat.")], style: { backgroundColor: "rgba(255,255,255,0.03)", borderRadiusPx: 12, borderTopWidthPx: 1, borderColor: "rgba(255,255,255,0.08)" } },
        item("v2", [text("⚡"), text("Effortless", 3), text("Fast and natural like a built-in app.")]),
        item("v3", [text("🔒"), text("Privacy-first", 3), text("Processing stays on your device.")]),
      ],
    });
    const ps = mapIrPageToProposals({
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [grid] }),
      unresolved: [],
      meta: { title: "Home" },
    });
    const p = ps.find((x) => x.blockId === "g1");
    expect(p?.componentType).toBe("feature-cards");
    expect(p?.config.columnMode).toBe("fixed");
    expect(p?.config.columns).toBe(3);
    // 诚实性：title/lead 槽显式清空，不吃出厂中文占位（区块标题是独立 text 组件）
    expect(p?.config.title).toBe("");
    expect(p?.config.lead).toBe("");
    // 卡片样式 = 首项 computed 事实（半透明底原样、圆角/描边承接）
    expect(p?.config.cardBg).toBe("rgba(255,255,255,0.03)");
    expect(p?.config.cardRadius).toBe(12);
    expect(p?.config.cardBorderWidth).toBe(1);
    expect(p?.config.cardBorderColor).toBe("rgba(255,255,255,0.08)");
    const first = (p?.config.items as { icon: string; title: string; desc: string }[])[0];
    expect(first.icon).toBe("🎯");
    expect(first.title).toBe("Focused");
    expect(first.desc).toBe("One tool, one job, done right. No bloat.");
  });

  it("feature-cards 形状不齐（无文本项）→ 退化 list 一条不丢", () => {
    const grid = blk("g2", "feature-grid", {
      items: [item("e1", [text("标题", 3), text("描述")]), item("e2", [img("https://cdn.example.com/x.png")]), item("e3", [text("标题3", 3), text("描述3")])],
    });
    const ps = mapIrPageToProposals({
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [grid] }),
      unresolved: [],
      meta: { title: "Home" },
    });
    const p = ps.find((x) => x.blockId === "g2");
    expect(p?.componentType).toBe("list");
    expect(p?.unresolved.some((u) => u.startsWith("feature-cards-shape-unmet"))).toBe(true);
  });

  it("form 落 form-container（提交语义透传），字段展开归物化层", () => {
    const p = byBlock.get("n11");
    expect(p?.componentType).toBe("form-container");
    expect(p?.config.submitMethod).toBe("POST");
    expect(p?.config.submitUrl).toBe("/api/lead");
    expect(p?.config.fields).toBeUndefined(); // 不把 IR 字段数组塞进不存在的 config 键
  });

  it("空白 unknown 叶不出提案（空组件比缺组件更糟，needs-review 归物化层记）", () => {
    expect(byBlock.has("n12")).toBe(false);
    expect(proposals.some((p) => p.blockId === "n12")).toBe(false);
  });

  it("单子空壳合并：提案挂外层、image 一对一", () => {
    const ps = mapIrPageToProposals(shellPage());
    const shell = ps.find((p) => p.blockId === "s1");
    expect(shell?.componentType).toBe("image");
    expect(shell?.config.source).toBe("https://cdn.example.com/hero.jpg");
    expect(ps.some((p) => p.blockId === "s2")).toBe(false);
  });

  it("确定性：两次跑逐字节相同", () => {
    expect(JSON.stringify(mapIrPageToProposals(marketingPage()))).toBe(JSON.stringify(mapIrPageToProposals(marketingPage())));
  });
});

// ── 2. 闸门自洽 ──

describe("roleRules 与校验闸门自洽", () => {
  it("假 spec 闸门：0 降级 0 丢键 0 拒绝", () => {
    const ir = miniIr([marketingPage(), shellPage()]);
    const roles = { ...rolesFor(marketingPage(), "home#"), ...rolesFor(shellPage(), "pricing#") };
    const result = validateBlocksMap(buildRuleBlocksMap(ir), fakeSpec, roles);
    expect(result.stats.rejected).toBe(0);
    expect(result.stats.degraded).toBe(0);
    // 丢键明细进断言消息：闸门丢键时能直接看出"哪个件的哪个键不在假注册表里"
    expect(
      result.accepted
        .filter((a) => a.droppedKeys.length > 0)
        .map((a) => `${a.blockId}:${a.requestedType}:${a.droppedKeys.join(",")}`),
    ).toEqual([]);
    expect(result.stats.droppedKeys).toBe(0);
    expect(result.accepted.length).toBe(result.stats.total);
  });

  it("跨页命名空间：两页同名 blockId 互不吞并", () => {
    const p1 = marketingPage();
    const p2 = marketingPage(); // 同结构 → 同页内 id
    p2.viewSlug = "pricing2";
    p2.url = "https://example.com/pricing2";
    const map = buildRuleBlocksMap(miniIr([p1, p2]));
    const ids = map.proposals.map((p) => p.blockId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(namespacedBlockId("home", "n1"));
    expect(ids).toContain(namespacedBlockId("pricing2", "n1"));
  });
});

// ── 3. 真实注册表一致性锁 ──

describe("roleRules ↔ 真实组件注册表", () => {
  beforeAll(() => {
    registerBuiltinComponents();
  });

  it("规则表用到的每个 type/config 键都在真实注册表存在（0 降级 0 丢键）", () => {
    const ir = miniIr([marketingPage(), shellPage()]);
    const roles = { ...rolesFor(marketingPage(), "home#"), ...rolesFor(shellPage(), "pricing#") };
    const result = validateBlocksMap(buildRuleBlocksMap(ir), registrySpecSource(componentRegistry), roles);
    const problems = result.accepted
      .filter((a) => a.degraded || a.droppedKeys.length > 0 || a.issues.some((i) => i.code === "schema-unknown"))
      .map((a) => `${a.blockId}: ${a.requestedType} degraded=${a.degraded} dropped=${a.droppedKeys.join(",")} issues=${a.issues.map((i) => i.code).join(",")}`);
    expect(problems).toEqual([]);
    expect(result.stats.rejected).toBe(0);
    expect(result.stats.total).toBeGreaterThan(10);
  });

  it("navbar-horizontal 真实注册表存在 menuColor（nav 配色提案不会被闸门丢键）", () => {
    const allowed = registrySpecSource(componentRegistry).configKeys("navbar-horizontal");
    expect(allowed).not.toBeNull();
    expect(allowed!.has("menuColor")).toBe(true);
  });
});

// ── 4. 整卡链接壳（2026-11-13）──

/** 真机 Projects 卡片形态：整卡是 <a href>，子件是文本/空壳，没有独立链接叶 */
function cardPage(): IrPage {
  const card = blk("card1", "section", {
    tag: "a",
    r: rect(0, 0, 560, 320),
    content: [link("Edge Conductor →", "/en/projects/terminal")],
    children: [
      blk("c1", "section", {
        r: rect(0, 0, 560, 48),
        children: [blk("c2", "text", { r: rect(0, 0, 400, 28), content: [text("Edge Conductor")] })],
      }),
      blk("c3", "text", { r: rect(0, 60, 520, 60), content: [text("A tiny edge runtime")] }),
      blk("c4", "text", { r: rect(0, 140, 40, 24), content: [text("→")] }),
    ],
  });
  return {
    viewSlug: "projects",
    url: "https://example.com/en/projects",
    viewport: { width: 1440, height: 900 },
    root: blk("root", "section", { children: [card] }),
    unresolved: [],
    meta: { title: "Projects" },
  };
}

function terminalPage(): IrPage {
  return {
    viewSlug: "en_projects_terminal",
    url: "https://example.com/en/projects/terminal",
    viewport: { width: 1440, height: 900 },
    root: blk("root", "section", { children: [] }),
    unresolved: [],
    meta: { title: "Terminal" },
  };
}

describe("整卡链接壳 — 源站 <a> 卡片不再落成不可点 container（2026-11-13）", () => {
  it("<a> 壳自身的 link 被承接为 container 的 page + sourceUrl（不硬造 link-button）", () => {
    const map = buildRuleBlocksMap(miniIr([cardPage(), terminalPage()]));
    const card = map.proposals.find((p) => p.blockId === "projects#card1");
    expect(card?.componentType).toBe("container");
    expect(card?.config).toMatchObject({
      link: "view_en_projects_terminal",
      linkType: "page",
      sourceUrl: "/en/projects/terminal",
    });
    expect(card?.unresolved.some((u) => u.startsWith("card-link-shell:"))).toBe(true);
    // 子件仍各自成件：卡片不是 CTA 图标钮，不能被 linkWithTextOnlyChildren 截胡
    expect(map.proposals.some((p) => p.componentType === "link-button" && p.blockId.startsWith("projects#card"))).toBe(false);
    expect(map.proposals.some((p) => p.blockId === "projects#c3" && p.componentType === "text")).toBe(true);
  });

  it("普通容器零漂移：没有自身 link 时不写任何链接键", () => {
    const hero = mapIrPageToProposals(marketingPage()).find((p) => p.blockId === "n2");
    expect(hero?.componentType).toBe("container");
    expect(hero?.config.link).toBeUndefined();
    expect(hero?.config.linkType).toBeUndefined();
    expect(hero?.config.sourceUrl).toBeUndefined();
    expect(hero?.unresolved.some((u) => u.startsWith("card-link-shell:"))).toBe(false);
  });

  it("外链整卡 → url；# 空 href 不承接", () => {
    const p = cardPage();
    const card = p.root.children[0];
    card.content = [link("External", "https://other.example.com/x", false)];
    const external = buildRuleBlocksMap(miniIr([p])).proposals.find((x) => x.blockId === "projects#card1");
    expect(external?.config).toMatchObject({ link: "https://other.example.com/x", linkType: "url" });
    expect(external?.config.sourceUrl).toBeUndefined();

    card.content = [link("empty", "#")];
    const empty = buildRuleBlocksMap(miniIr([p])).proposals.find((x) => x.blockId === "projects#card1");
    expect(empty?.config.link).toBeUndefined();
  });

  it("真注册表闸门：container 的 link/linkType/sourceUrl 三键 0 丢键", () => {
    registerBuiltinComponents();
    const ir = miniIr([cardPage(), terminalPage()]);
    const roles = { ...rolesFor(ir.pages[0], "projects#"), ...rolesFor(ir.pages[1], "en_projects_terminal#") };
    const result = validateBlocksMap(buildRuleBlocksMap(ir), registrySpecSource(componentRegistry), roles);
    const card = result.accepted.find((a) => a.blockId === "projects#card1");
    expect(card).toBeDefined();
    expect(card?.droppedKeys).toEqual([]);
    expect(result.stats.droppedKeys).toBe(0);
  });
});

// ── 4. 多页站内跳转映射（P1 多页续采的映射关 · 用户诉求：页面跳转经反推后须可正常调整）──
//
// 背景：参考站（biosphere-static）SvelteKit 的 Cloudflare 构建默认只预渲染入口页，
// 兄弟路由 SSR-only → local_serve 静态服务 404 → 续采拿不到兄弟页 → 导航同域链接回退裸 URL
// （nav-sameorigin-unmapped）。映射逻辑本身正确，只在「兄弟页被抓取进 siteMap」时才激活。
// 本组锁：①多页齐全时导航 → linkType:page + view_<slug>（站内跳转，Agent 可经 component_update 调整）；
//         ②单页（未抓兄弟页）时诚实回退裸 URL 并标记 needs-review（不假装成站内跳转）。

describe("roleRules · 多页站内跳转映射（导航 → view_<slug>）", () => {
  function navProposalOf(ir: SiteIR) {
    const map = buildRuleBlocksMap(ir);
    const nav = map.proposals.find((p) => p.componentType === "navbar-horizontal");
    expect(nav).toBeDefined();
    const menu = JSON.parse(nav!.config.menuItems as string) as Array<{ label: string; linkType: string; href: string }>;
    return { nav: nav!, menu };
  }

  it("同域链接命中已抓取页 → linkType:page + view_<slug>，不回退裸 URL", () => {
    const { nav, menu } = navProposalOf(miniIr([marketingPage(), pricingPage()]));
    const pricingItem = menu.find((m) => m.label === "定价");
    const homeItem = menu.find((m) => m.label === "首页");
    expect(pricingItem).toBeDefined();
    expect(pricingItem!.linkType).toBe("page");
    expect(pricingItem!.href).toBe("view_pricing");
    expect(homeItem!.linkType).toBe("page");
    expect(homeItem!.href).toBe("view_home");
    // 多页齐全 → 不应再报 sameorigin-unmapped（否则就是 P1 真 bug 回潮）
    expect(nav.unresolved.some((u) => u.includes("nav-sameorigin-unmapped"))).toBe(false);
  });

  it("单页模式（未抓取兄弟页）→ 同域链接诚实回退裸 URL 并标记 needs-review", () => {
    const { nav, menu } = navProposalOf(miniIr([marketingPage()]));
    const pricingItem = menu.find((m) => m.label === "定价");
    expect(pricingItem!.linkType).toBe("url");
    expect(pricingItem!.href).toBe("/pricing");
    expect(nav.unresolved.some((u) => u.includes("nav-sameorigin-unmapped"))).toBe(true);
  });
});

// ── 4.5 link-button 站内跳转归一（用户诉求：反推 CTA 按钮跳转正常）──
//
// 旧口径把同源链接原样写 `link`（已被 normalizeAssetUrl 折成 /path 相对路径），
// 发布态 `<a href="/path">` 全页跳转/404，编辑区也不切视图。
// 现与导航栏 mapLinkToMenuItem 同口径：命中已知页 → linkType:page + view_<slug>。

describe("roleRules · link-button 站内跳转归一（CTA 按钮 → view_<slug>）", () => {
  /** 一个纯链接 CTA 叶（`<a class="btn">查看定价</a>`） */
  function ctaPage(href: string, sameOrigin = true): IrPage {
    const cta = blk("cta1", "cta", {
      tag: "a",
      r: rect(320, 500, 200, 48),
      content: [link("查看定价", href, sameOrigin)],
    });
    return {
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [cta] }),
      unresolved: [],
    };
  }

  function linkButtonOf(pages: IrPage[]) {
    const map = buildRuleBlocksMap(miniIr(pages));
    const btn = map.proposals.find((p) => p.componentType === "link-button");
    expect(btn, "link-button 提案未落").toBeDefined();
    return btn!;
  }

  it("同源 CTA 命中已抓取页 → linkType:page + link:view_<slug>（与导航栏同口径，可切视图）", () => {
    const btn = linkButtonOf([ctaPage("/pricing"), pricingPage()]);
    expect(btn.config.linkType).toBe("page");
    expect(btn.config.link).toBe("view_pricing");
    expect(btn.unresolved.some((u) => u.includes("same-origin-link-unmapped"))).toBe(false);
  });

  it("同源 CTA 指向 skipped 页（siteMap 已知 slug）→ 仍标 page（与导航栏同判据）", () => {
    // siteMap 含 skipped 兄弟页：/pricing 在站点地图里（未抓取正文）→ slug 已知
    const ir = miniIr([ctaPage("/pricing")]);
    const skipped = { viewSlug: "pricing", url: "https://example.com/pricing", isEntry: false, status: "skipped" as const };
    const withSkipped = { ...ir, siteMap: { ...ir.siteMap, pages: [...ir.siteMap.pages, skipped] } };
    const map = buildRuleBlocksMap(withSkipped);
    const btn = map.proposals.find((p) => p.componentType === "link-button");
    expect(btn, "link-button 提案未落").toBeDefined();
    expect(btn!.config.linkType).toBe("page");
    expect(btn!.config.link).toBe("view_pricing");
    // #47 契约保留 page，但必须同时留下源站 URL 供发布端在目标视图缺失时回退
    expect(String(btn!.config.sourceUrl)).toContain("pricing");
  });

  it("单页且 siteMap 无兄弟页 → 诚实回退 url + 相对路径并标记 needs-review", () => {
    const btn = linkButtonOf([ctaPage("/pricing")]);
    expect(btn.config.linkType).toBe("url");
    expect(btn.config.link).toBe("/pricing");
    expect(btn.unresolved.some((u) => u.includes("same-origin-link-unmapped"))).toBe(true);
  });

  it("外链 CTA → linkType:url 原样（不误标 page）", () => {
    const btn = linkButtonOf([ctaPage("https://github.com/burrs2916", false)]);
    expect(btn.config.linkType).toBe("url");
    expect(btn.config.link).toBe("https://github.com/burrs2916");
  });

  it("无底色链接（breadcrumb 形态）→ customBg=transparent 压掉出厂蓝底（2026-11-17 详情页蓝横幅根因）", () => {
    // 源站 breadcrumb 是 inline 灰字链接（无背景/无描边），老口径不写 customBg
    // → link-button 回落 VARIANT_PRESET.primary 的 #3b82ff → 满宽蓝横幅
    const btn = linkButtonOf([ctaPage("/pricing"), pricingPage()]);
    expect(btn.config.customBg).toBe("transparent");
  });

  it("有底色 CTA（btn 形态）不写 transparent：customBg 只在源站无底色时出现", () => {
    const cta = blk("cta1", "cta", {
      tag: "a",
      r: rect(320, 500, 200, 48),
      content: [link("查看定价", "/pricing")],
      style: { backgroundColor: "rgb(168, 85, 247)", color: "rgb(255, 255, 255)", borderRadiusPx: 12 },
    });
    const page: IrPage = {
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [cta] }),
      unresolved: [],
    };
    const map = buildRuleBlocksMap(miniIr([page, pricingPage()]));
    const btn = map.proposals.find((p) => p.componentType === "link-button");
    expect(btn, "link-button 提案未落").toBeDefined();
    expect(btn!.config.customBg).toBe("#a855f7");
    expect(btn!.config.customBg).not.toBe("transparent");
  });

  it("textAlign=start → cfg.textAlign=left（行内链接不落出厂居中）", () => {
    const cta = blk("cta1", "cta", {
      tag: "a",
      r: rect(0, 500, 1440, 32),
      content: [link("← All Projects", "/projects")],
      style: { textAlign: "start", color: "rgb(156, 163, 175)" },
    });
    const page: IrPage = {
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [cta] }),
      unresolved: [],
    };
    const map = buildRuleBlocksMap(miniIr([page, pricingPage()]));
    const btn = map.proposals.find((p) => p.componentType === "link-button");
    expect(btn, "link-button 提案未落").toBeDefined();
    expect(btn!.config.textAlign).toBe("left");
    expect(btn!.config.customColor).toBe("#9ca3af");
    // 出厂 defaultConfig borderWidth:1 会在深色站漏细框 → 源站无描边必须显式清零
    expect(btn!.config.borderWidth).toBe(0);
    // borderEnabled 不是 link-button 的合法键（schema 只有 borderWidth/borderColor/
    // variant/radius）。曾产出 borderEnabled=false 被闸门当越界丢弃 → 5 条
    // key-not-in-schema needs-review（第二十八轮实测）。清零只需 borderWidth=0。
    expect(btn!.config).not.toHaveProperty("borderEnabled");
  });
});

// ── 4b. pill 徽章拦截（inline-flex 胶囊归并组 → 一行行内富文本，2026-11-17 详情页空壳根因）──

describe("roleRules · pill 徽章拦截（归并组胶囊不再拆成空 feature-cards）", () => {
  /** 源站 badge 形态：inline-flex 胶囊 + 3 个同构 span 子件被归并成 items */
  function pillPage(): IrPage {
    const pill = blk("pill1", "feature-grid", {
      r: rect(430, 130, 460, 44),
      style: {
        display: "inline-flex",
        borderRadiusPx: 32,
        backgroundColor: "rgba(168, 85, 247, 0.12)",
        borderColor: "rgba(168, 85, 247, 0.35)",
        borderTopWidthPx: 1,
        color: "rgb(168, 85, 247)",
        fontSize: 14.4,
        lineHeightPx: 23,
        paddingPx: [8, 16, 8, 16],
        textAlign: "center",
      },
      items: [
        { selector: ".pill-s1", content: [text("🚀")], style: { color: "rgb(168, 85, 247)" } },
        { selector: ".pill-s2", content: [text("AI-Powered Terminal")], style: { color: "rgb(168, 85, 247)" } },
        { selector: ".pill-s3", content: [text("Available")], style: { color: "rgb(74, 222, 128)" } },
      ],
    });
    return {
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [pill] }),
      unresolved: [],
    };
  }

  it("pill 形态 → 单个 text 组件（文字按序拼接，不再出 feature-cards 空卡）", () => {
    const map = buildRuleBlocksMap(miniIr([pillPage()]));
    const fc = map.proposals.find((p) => p.componentType === "feature-cards");
    expect(fc, "feature-cards 不应再产出").toBeUndefined();
    const txt = map.proposals.find((p) => p.componentType === "text");
    expect(txt, "text 提案未落").toBeDefined();
    expect(txt!.config.content).toBe("🚀 AI-Powered Terminal Available");
    expect(txt!.reason).toBe("rule:feature-grid→text");
  });

  it("胶囊样式如实承接：12% 紫底 + 透明度 12 + 32 圆角 + 1px 描边 + 单值 padding 均值", () => {
    const map = buildRuleBlocksMap(miniIr([pillPage()]));
    const txt = map.proposals.find((p) => p.componentType === "text")!;
    expect(txt.config.backgroundEnabled).toBe(true);
    expect(txt.config.backgroundColor).toBe("rgba(168, 85, 247, 0.12)");
    expect(txt.config.backgroundOpacity).toBe(12);
    expect(txt.config.borderRadius).toBe(32);
    expect(txt.config.borderEnabled).toBe(true);
    expect(txt.config.borderWidth).toBe(1);
    expect(txt.config.padding).toBe(16);
    expect(txt.config.fontSize).toBe(14.4);
    expect(txt.config.textAlign).toBe("center");
  });

  it("各项异色 → segments 逐段承接（不再降级为单色；容器字色仍写入）", () => {
    const map = buildRuleBlocksMap(miniIr([pillPage()]));
    const txt = map.proposals.find((p) => p.componentType === "text")!;
    expect(txt.config.color).toBe("rgb(168, 85, 247)");
    const segs = txt.config.segments as Array<Record<string, unknown>>;
    expect(Array.isArray(segs)).toBe(true);
    expect(segs).toHaveLength(3);
    // colorValue 把 rgb() 规范化为 hex（与容器字色 st.color 原样透传不同）
    expect(segs[0]).toMatchObject({ text: "🚀", color: "#a855f7" });
    expect(segs[2]).toMatchObject({ text: "Available", color: "#4ade80" });
    expect(txt.unresolved.some((u) => u.includes("badge-item-colors-flattened"))).toBe(false);
  });

  it("各项同色 → 不写 segments，content 单值路径逐字不变", () => {
    const sameColor = pillPage();
    const pill = sameColor.root.children[0];
    pill.items = pill.items!.map((it) => ({ ...it, style: { color: "rgb(168, 85, 247)" } }));
    const txt = buildRuleBlocksMap(miniIr([sameColor])).proposals.find((p) => p.componentType === "text")!;
    expect(txt.config.content).toBe("🚀 AI-Powered Terminal Available");
    expect(txt.config).not.toHaveProperty("segments");
  });

  it("异色项的独立背景/圆角/内边距写入 segment（逐项 pill 还原）", () => {
    const rich = pillPage();
    rich.root.children[0].items = [
      { selector: ".s1", content: [text("A")], style: {
        color: "rgb(255,255,255)", backgroundColor: "rgba(0,0,0,0.4)",
        borderRadiusPx: 12, paddingPx: [4, 10, 4, 10],
      } },
      { selector: ".s2", content: [text("B")], style: {
        color: "rgb(74,222,128)", backgroundColor: "transparent",
        borderRadiusPx: 12, paddingPx: [4, 10, 4, 10],
      } },
    ];
    const txt = buildRuleBlocksMap(miniIr([rich])).proposals.find((p) => p.componentType === "text")!;
    const segs = txt.config.segments as Array<Record<string, unknown>>;
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({
      text: "A", color: "#ffffff", backgroundColor: "rgba(0,0,0,0.4)",
      borderRadius: 12, paddingX: 10, paddingY: 4,
    });
    expect(segs[1].backgroundColor).toBeUndefined();
  });

  it("非 pill 的 inline-flex 圆角块（无底无描边）→ 不拦截，维持原通道", () => {
    const plain = blk("pf1", "feature-grid", {
      r: rect(0, 0, 1440, 200),
      style: { display: "inline-flex", borderRadiusPx: 20 },
      items: [item("a", [text("A")]), item("b", [text("B")]), item("c", [text("C")])],
    });
    const page: IrPage = {
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [plain] }),
      unresolved: [],
    };
    const map = buildRuleBlocksMap(miniIr([page]));
    const txt = map.proposals.find((p) => p.componentType === "text" && String(p.config.content).includes("A B C"));
    expect(txt, "无底无描边不应被 pill 拦截").toBeUndefined();
  });

  it("span 短词壳（pill 的透明子壳，2026-11-17 第二形态）→ 拦截落 text；div 同形不拦", () => {
    // 本轮真机形态：pill 样式在父级 div，归并组落在透明 span 壳（继承首项 tag=span）
    function wordGroupPage(tag: "span" | "div"): IrPage {
      const shell = blk("shell1", "feature-grid", {
        tag,
        r: rect(430, 130, 460, 44),
        items: [
          { selector: ".w1", content: [text("🚀")], style: { color: "rgb(168, 85, 247)" } },
          { selector: ".w2", content: [text("AI-Powered Terminal")], style: { color: "rgb(168, 85, 247)" } },
          { selector: ".w3", content: [text("Available")], style: { color: "rgb(34, 197, 94)" } },
        ],
      });
      return {
        viewSlug: "home",
        url: "https://example.com/",
        viewport: { width: 1440, height: 900 },
        root: blk("root", "section", { children: [shell] }),
        unresolved: [],
      };
    }
    const spanMap = buildRuleBlocksMap(miniIr([wordGroupPage("span")]));
    expect(spanMap.proposals.find((p) => p.componentType === "feature-cards")).toBeUndefined();
    const txt = spanMap.proposals.find((p) => p.componentType === "text");
    expect(txt, "span 短词壳应被拦截").toBeDefined();
    expect(txt!.config.content).toBe("🚀 AI-Powered Terminal Available");

    const divMap = buildRuleBlocksMap(miniIr([wordGroupPage("div")]));
    expect(
      divMap.proposals.find((p) => p.componentType === "feature-cards"),
      "div 壳维持 feature-grid 通道（不误伤短词卡网格）",
    ).toBeDefined();
  });
});

// ── 5. navbar 菜单文字色（采集端已把 nodeStyles 写进 IrBlock.style，这里锁 Mapper 消费）──

describe("roleRules · navbar 菜单文字色传播（实测真值 → menuColor）", () => {
  /** nav 子树带 <a> 实测色，复刻 buildSiteIr + groupRepeats 之后的 IR 形态 */
  function navColorPage(colors: Array<string | undefined>): IrPage {
    const labels = ["首页", "项目", "关于"];
    const anchors = colors.map((c, i) =>
      blk(`nc${i}`, "list", {
        tag: "a",
        content: [link(labels[i] ?? `菜单${i}`, `/p${i}`)],
        ...(c ? { style: { color: c } } : {}),
      }),
    );
    const nav = blk("n1", "nav", { r: rect(0, 0, 1440, 64), children: anchors });
    return {
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [nav] }),
      unresolved: [],
    };
  }

  function navOf(colors: Array<string | undefined>) {
    const p = mapIrPageToProposals(navColorPage(colors)).find((x) => x.componentType === "navbar-horizontal");
    expect(p).toBeDefined();
    return p!;
  }

  it("子树 <a> 的 computed color 众数 → hex 写入 menuColor，menuItems 不受影响", () => {
    const nav = navOf(["rgb(156, 163, 175)", "rgb(156, 163, 175)", "rgb(156, 163, 175)"]);
    expect(nav.config.menuColor).toBe("#9ca3af");
    const menu = JSON.parse(String(nav.config.menuItems)) as Array<{ label: string }>;
    expect(menu.map((m) => m.label)).toEqual(["首页", "项目", "关于"]);
  });

  it("无实测 color → 完全不写 menuColor（吃组件默认值，旧配置零字节漂移）", () => {
    expect(navOf([undefined, undefined, undefined]).config).not.toHaveProperty("menuColor");
  });

  it("众数抗单个异色链接；半透明原样透传不丢 alpha；透明色不写键", () => {
    expect(navOf(["rgb(156, 163, 175)", "rgb(156, 163, 175)", "#ef9f27"]).config.menuColor).toBe("#9ca3af");
    const translucent = "rgba(156, 163, 175, 0.6)";
    expect(navOf([translucent, translucent, translucent]).config.menuColor).toBe(translucent);
    expect(navOf(["transparent", "transparent", "transparent"]).config).not.toHaveProperty("menuColor");
  });

  it("active 色不被伪造：无 .active 真值时 menuActiveColor / indicatorColor 恒缺席", () => {
    const nav = navOf(["rgb(156, 163, 175)", "rgb(156, 163, 175)", "rgb(156, 163, 175)"]);
    expect(nav.config).not.toHaveProperty("menuActiveColor");
    expect(nav.config).not.toHaveProperty("indicatorColor");
  });
});

// ── 5. 导航装饰信号捕获（伪元素下划线 + 路由感知激活）──
//
// 背景：参考站 biosphere-static 的 `.nav-link.active::after` 是渐变下划线，
// 激活态由路由决定（class:active={page.url.pathname === ...}）。
// 装饰信号只存在于伪元素时，只采元素自身的 computed style 会整段丢失 ——
// 反推结果表现为"下划线没了 / 高亮不跟随 / 颜色不对"。
describe("roleRules · 导航伪元素指示条与路由激活", () => {
  const GRADIENT = "linear-gradient(90deg, rgb(252, 211, 77), rgb(239, 159, 39))";

  function navPseudoPage(): IrPage {
    const aBlock = (id: string, label: string, href: string, style?: IrStyleSummary) =>
      blk(id, "unknown", {
        tag: "a",
        r: rect(0, 0, 120, 40),
        content: [link(label, href)],
        ...(style ? { style } : {}),
      });
    const nav = blk("n1", "nav", {
      r: rect(0, 0, 1440, 64),
      provenance: {
        sourcePageUrl: "https://example.com/en",
        sourceSelector: ".nav",
        sourceRect: rect(0, 0, 1440, 64),
      },
      style: { gapPx: 32 },
      children: [
        aBlock("l1", "Home", "/en", {
          color: "rgb(239, 159, 39)",
          after: { content: '""', backgroundImage: GRADIENT, heightPx: 2, bottomPx: -8 },
        }),
        aBlock("l2", "Projects", "/en/projects", { color: "rgb(156, 163, 175)" }),
        aBlock("l3", "About", "/en/about", { color: "rgb(156, 163, 175)" }),
      ],
    });
    return {
      viewSlug: "en",
      url: "https://example.com/en",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [nav] }),
      unresolved: [],
      meta: { title: "Home" },
    };
  }

  function navOf(page: IrPage) {
    const nav = buildRuleBlocksMap(miniIr([page])).proposals.find((p) => p.componentType === "navbar-horizontal");
    expect(nav).toBeDefined();
    return nav!;
  }

  it("伪元素渐变下划线 → indicatorGradientEnabled + indicatorGradient + indicatorWidth", () => {
    const cfg = navOf(navPseudoPage()).config;
    expect(cfg.indicatorEnabled).toBe(true);
    expect(cfg.indicatorGradientEnabled).toBe(true);
    expect(cfg.indicatorGradient).toBe(GRADIENT);
    expect(cfg.indicatorWidth).toBe(2);
  });

  it("指向当前页的激活链接 → activeKey 命中该项 + activeMode=route", () => {
    const cfg = navOf(navPseudoPage()).config;
    expect(cfg.activeKey).toBe("0");
    expect(cfg.activeMode).toBe("route");
  });

  it("激活项文字色 → menuActiveColor（与常态色不同才写）", () => {
    const cfg = navOf(navPseudoPage()).config;
    expect(cfg.menuActiveColor).toBe("#ef9f27");
    expect(cfg.menuColor).toBe("#9ca3af");
  });

  it("导航实测间距 → menuGap", () => {
    expect(navOf(navPseudoPage()).config.menuGap).toBe(32);
  });

  it("无伪元素信号时若导航也不指向当前页 → 不猜激活态（不写 activeKey / indicator* / menuActiveColor）", () => {
    const page = navPseudoPage();
    const l1 = page.root.children[0].children[0];
    // 既没有 ::after 真值，链接也不再指向当前页 → 没有任何激活信号
    l1.style = { color: "rgb(156, 163, 175)" };
    l1.content = [link("Home", "/other-home")];
    const cfg = navOf(page).config;
    expect(cfg).not.toHaveProperty("activeKey");
    expect(cfg).not.toHaveProperty("indicatorEnabled");
    expect(cfg).not.toHaveProperty("menuActiveColor");
  });
});

// ── 6. 路由驱动的激活项 + 站点级指示条跨页补全 ──
//
// 真实站点（biosphere-static）把激活写成 `pathname === '/en'`，而实际 URL 是
// '/en/'（尾斜杠）→ 该页面上**没有任何** active 样式可采。但"激活项是谁"这件事
// 仍由路由说得清：导航里指向当前页的那一项就是它。这条锁覆盖该情形。
describe("roleRules · 路由驱动激活 + 跨页指示条补全", () => {
  function navPageOf(url: string, viewSlug: string, after?: IrStyleSummary["after"]): IrPage {
    const nav = blk("n1", "nav", {
      r: rect(0, 0, 1440, 64),
      provenance: { sourcePageUrl: url, sourceSelector: ".nav", sourceRect: rect(0, 0, 1440, 64) },
      children: [
        blk("l1", "unknown", {
          tag: "a",
          r: rect(0, 0, 120, 40),
          content: [link("Home", "/en")],
          style: { color: "rgb(156, 163, 175)", ...(after ? { after } : {}) },
        }),
        blk("l2", "unknown", {
          tag: "a",
          r: rect(140, 0, 120, 40),
          content: [link("Projects", "/en/projects")],
          style: { color: "rgb(156, 163, 175)" },
        }),
      ],
    });
    return {
      viewSlug,
      url,
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [nav] }),
      unresolved: [],
      meta: { title: viewSlug },
    };
  }

  it("页面上采不到 active 样式时，指向当前页的链接仍是激活项（路由驱动）", () => {
    // URL 带尾斜杠 → 站点 CSS 的 `pathname === '/en'` 不成立 → 无 ::after 真值
    const page = navPageOf("https://example.com/en/", "en");
    const nav = buildRuleBlocksMap(miniIr([page])).proposals.find((p) => p.componentType === "navbar-horizontal");
    expect(nav).toBeDefined();
    expect(nav!.config.activeKey).toBe("0");
    expect(nav!.config.activeMode).toBe("route");
    // 没有真值就不许伪造指示条样式
    expect(nav!.config).not.toHaveProperty("indicatorGradient");
    expect(nav!.config).not.toHaveProperty("menuActiveColor");
  });

  it("另一页采到的渐变指示条按菜单项一致判据补给缺样式的那页", () => {
    const home = navPageOf("https://example.com/en/", "en");
    const projects = navPageOf(
      "https://example.com/en/projects/",
      "projects",
      { content: '""', backgroundImage: "linear-gradient(90deg, rgb(252, 211, 77), rgb(239, 159, 39))", heightPx: 2 },
    );
    // projects 页的 Projects 链接带激活态 → 它自己就是激活项
    projects.root.children[0].children[1].style = {
      color: "rgb(239, 159, 39)",
      after: { content: '""', backgroundImage: "linear-gradient(90deg, rgb(252, 211, 77), rgb(239, 159, 39))", heightPx: 2 },
    };
    const proposals = buildRuleBlocksMap(miniIr([home, projects])).proposals;
    const homeNav = proposals.find((p) => p.componentType === "navbar-horizontal" && p.blockId.startsWith("en#"));
    expect(homeNav).toBeDefined();
    expect(homeNav!.config.indicatorGradientEnabled).toBe(true);
    expect(homeNav!.config.indicatorGradient).toContain("linear-gradient");
    expect(homeNav!.config.indicatorWidth).toBe(2);
  });
});

// ── 7. 半透明底色不被 opacity 滑杆拉成实色 ──
//
// 组件的 backgroundOpacity 滑杆在 codegen 里是**替换** alpha 的（applyOpacity），
// 滑杆默认 100 → 半透明底被拉成实色 → 反推产物整片"白底翻车"。
// 采集端明明量到了 alpha（rgba(255,255,255,0.05)），必须一并写进滑杆值。
describe("roleRules · 容器底色透明度保真", () => {
  function containerPage(bg?: string, extraStyle?: Partial<IrStyleSummary>): IrPage {
    const style: Partial<IrStyleSummary> = { ...(bg ? { backgroundColor: bg } : {}), ...extraStyle };
    const shell = blk("s1", "unknown", {
      r: rect(0, 0, 1440, 400),
      ...(Object.keys(style).length ? { style: style as IrStyleSummary } : {}),
      // 两个子件 → 不会被"单子空壳合并"吃掉，保留容器壳提案
      children: [
        blk("t1", "text", { r: rect(0, 0, 600, 40), content: [text("标题")] }),
        blk("t2", "text", { r: rect(0, 60, 600, 40), content: [text("正文")] }),
      ],
    });
    return {
      viewSlug: "home",
      url: "https://example.com/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [shell] }),
      unresolved: [],
      meta: { title: "Home" },
    };
  }

  function shellOf(page: IrPage) {
    const p = mapIrPageToProposals(page).find((x) => x.componentType === "container");
    expect(p).toBeDefined();
    return p!;
  }

  it("半透明底色 → backgroundOpacity 写成实测 alpha（5% 白仍是 5% 白，不是纯白）", () => {
    const cfg = shellOf(containerPage("rgba(255, 255, 255, 0.05)")).config;
    expect(cfg.backgroundEnabled).toBe(true);
    expect(cfg.backgroundColor).toBe("rgba(255, 255, 255, 0.05)");
    expect(cfg.backgroundOpacity).toBe(5);
  });

  it("不透明底色 → 不写 backgroundOpacity（保持滑杆默认，零多余键）", () => {
    const cfg = shellOf(containerPage("rgb(15, 12, 6)")).config;
    expect(cfg.backgroundColor).toBe("rgb(15, 12, 6)");
    expect(cfg).not.toHaveProperty("backgroundOpacity");
  });

  it("源站透明底 → 明确关掉背景，不吃组件默认的半透明白（会被拉成实色）", () => {
    const cfg = shellOf(containerPage("rgba(0, 0, 0, 0)")).config;
    expect(cfg.backgroundEnabled).toBe(false);
    expect(cfg).not.toHaveProperty("backgroundColor");
  });

  it("胶囊容器：实测 32px 圆角 + 1px 琥珀描边如实承接（不吃出厂 8px 直角）", () => {
    const cfg = shellOf(containerPage(
      "rgba(239, 159, 39, 0.1)",
      { borderRadiusPx: 32, borderTopWidthPx: 1, borderColor: "rgba(239, 159, 39, 0.3)" },
    )).config;
    // containerCodegen 把 borderRadius 当 CSS px 直写，不做 ×10 换算
    expect(cfg.borderRadius).toBe(32);
    expect(cfg.borderEnabled).toBe(true);
    expect(cfg.borderWidth).toBe(1);
    expect(cfg.borderColor).toBe("rgba(239, 159, 39, 0.3)");
  });

  it("源站无圆角无描边 → 显式写 0 / 关掉，出厂 #3a3a5c 描边不得漏出", () => {
    const cfg = shellOf(containerPage(undefined, { borderRadiusPx: 0, borderTopWidthPx: 0 })).config;
    expect(cfg.borderRadius).toBe(0);
    expect(cfg.borderEnabled).toBe(false);
    expect(cfg).not.toHaveProperty("borderColor");
  });
});

// ── 8. 结构归并后的导航仍能捕到激活态（真实站形态：3 个 <a> 被归并成 items 组）──
//
// 真实 IR 里导航的三个 <a> 是连续同构兄弟 → groupRepeats 把它们折成一个带 items 的块，
// 块上只留**首项**的样式。若 Mapper 只看"块"，组内唯一带 ::after 渐变的激活项
// （以及它的激活文字色）就彻底消失 → 产物"没有滑块、不高亮"。
// 这条锁锁的是"归并项自带样式 → Mapper 按项取样式"。
describe("roleRules · 归并组导航的激活态与指示条", () => {
  const GRADIENT = "linear-gradient(90deg, rgb(252, 211, 77), rgb(239, 159, 39))";

  /** 复刻真实 IR 形态：nav → 归并组（items[]，每项自带 style） */
  function mergedNavPage(url: string, viewSlug: string): IrPage {
    const group = blk("g1", "feature-grid", {
      tag: "a",
      r: rect(0, 0, 400, 40),
      items: [
        { selector: ".nav-link:nth-child(1)", content: [link("Home", "/en")], style: { color: "rgb(156, 163, 175)" } },
        {
          selector: ".nav-link:nth-child(2)",
          content: [link("Projects", "/en/projects")],
          style: { color: "rgb(239, 159, 39)", after: { content: '""', backgroundImage: GRADIENT, heightPx: 2 } },
        },
        { selector: ".nav-link:nth-child(3)", content: [link("About", "/en/about")], style: { color: "rgb(156, 163, 175)" } },
      ],
    });
    const nav = blk("n1", "nav", {
      r: rect(0, 0, 1440, 64),
      provenance: { sourcePageUrl: url, sourceSelector: ".nav", sourceRect: rect(0, 0, 1440, 64) },
      style: { gapPx: 32 },
      children: [group],
    });
    return {
      viewSlug,
      url,
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [nav] }),
      unresolved: [],
      meta: { title: viewSlug },
    };
  }

  it("归并项里的激活项仍被认出：activeKey 指向该项 + 渐变指示条 + 激活文字色", () => {
    const page = mergedNavPage("https://example.com/en/projects/", "projects");
    const nav = buildRuleBlocksMap(miniIr([page])).proposals.find((p) => p.componentType === "navbar-horizontal");
    expect(nav).toBeDefined();
    const cfg = nav!.config;
    // 激活项是第 2 项（Projects）——若只读块样式就只会拿到首项（Home）的样式
    expect(cfg.activeKey).toBe("1");
    expect(cfg.indicatorEnabled).toBe(true);
    expect(cfg.indicatorGradientEnabled).toBe(true);
    expect(cfg.indicatorGradient).toBe(GRADIENT);
    expect(cfg.indicatorWidth).toBe(2);
    expect(cfg.menuActiveColor).toBe("#ef9f27");
    // 常态色取众数（2 灰 1 橙）→ 灰
    expect(cfg.menuColor).toBe("#9ca3af");
  });

  it("归并组导航的菜单顺序 = items 顺序，activeKey 下标与菜单项一一对应", () => {
    const page = mergedNavPage("https://example.com/en/projects/", "projects");
    const nav = buildRuleBlocksMap(miniIr([page])).proposals.find((p) => p.componentType === "navbar-horizontal");
    const menu = JSON.parse(String(nav!.config.menuItems)) as Array<{ label: string }>;
    expect(menu.map((m) => m.label)).toEqual(["Home", "Projects", "About"]);
    expect(menu[Number(nav!.config.activeKey)].label).toBe("Projects");
  });

  it("激活项能接站内 page 跳转时切路由模式（activeMode=route）", () => {
    const home = mergedNavPage("https://example.com/en/", "en");
    const projects = mergedNavPage("https://example.com/en/projects/", "projects");
    const proposals = buildRuleBlocksMap(miniIr([home, projects])).proposals;
    const nav = proposals.find((p) => p.componentType === "navbar-horizontal" && p.blockId.startsWith("projects#"));
    expect(nav).toBeDefined();
    expect(nav!.config.activeMode).toBe("route");
    const menu = JSON.parse(String(nav!.config.menuItems)) as Array<{ label: string; linkType: string; href: string }>;
    expect(menu[1].linkType).toBe("page");
    expect(menu[1].href).toBe("view_projects");
  });
});

// ── 9. 导航底色/字号/字重如实承接（不吃组件默认值）──
//
// 组件默认：navbar 底色 rgba(20,20,40,0.95)（深蓝）、菜单字号 14、常态字重 normal、
// 激活字重 600。参考站真相：导航底**透明**（暖黑在 header 上）、菜单 16px/500、
// 激活也是 500（只换色不换字重）。不写这些键 → 产物蓝方块 + 字号偏小 + 激活偏粗。
describe("roleRules · 导航底色与字号字重如实承接", () => {
  function navPage(bg?: string, linkStyle?: IrStyleSummary): IrPage {
    const nav = blk("n1", "nav", {
      r: rect(0, 0, 1440, 64),
      provenance: { sourcePageUrl: "https://example.com/en/", sourceSelector: ".nav", sourceRect: rect(0, 0, 1440, 64) },
      ...(bg ? { style: { backgroundColor: bg } } : {}),
      children: [
        blk("l1", "unknown", { tag: "a", r: rect(0, 0, 120, 40), content: [link("Home", "/en")], style: linkStyle }),
        blk("l2", "unknown", { tag: "a", r: rect(140, 0, 120, 40), content: [link("Projects", "/en/projects")], style: linkStyle }),
        blk("l3", "unknown", { tag: "a", r: rect(280, 0, 120, 40), content: [link("About", "/en/about")], style: linkStyle }),
      ],
    });
    return {
      viewSlug: "en",
      url: "https://example.com/en/",
      viewport: { width: 1440, height: 900 },
      root: blk("root", "section", { children: [nav] }),
      unresolved: [],
    };
  }

  function navOf(page: IrPage) {
    const p = mapIrPageToProposals(page).find((x) => x.componentType === "navbar-horizontal");
    expect(p).toBeDefined();
    return p!;
  }

  it("源站导航底透明 → 显式关掉背景（不吃组件默认的深蓝底，留蓝方块）", () => {
    const cfg = navOf(navPage()).config;
    expect(cfg.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    // ⚠️ 必须同时写 0：codegen 的 applyOpacity 是替换 alpha，只写颜色会被滑杆 100 拉成实黑
    expect(cfg.backgroundOpacity).toBe(0);
  });

  it("导航底有实测色 → 写背景色（不写透明）", () => {
    const cfg = navOf(navPage("rgba(15, 12, 6, 0.95)")).config;
    expect(cfg.backgroundColor).toBe("rgba(15, 12, 6, 0.95)");
    expect(cfg.backgroundOpacity).toBe(95);
  });

  it("链接实测字号/字重 → menuFontSize / menuFontWeight / menuActiveWeight", () => {
    const cfg = navOf(navPage(undefined, { fontSize: 16, fontWeight: "500" })).config;
    expect(cfg.menuFontSize).toBe(16);
    expect(cfg.menuFontWeight).toBe("500");
    expect(cfg.menuActiveWeight).toBe("500");
  });

  it("无实测字号字重 → 不写这三个键（吃组件默认，零多余键）", () => {
    const cfg = navOf(navPage()).config;
    expect(cfg).not.toHaveProperty("menuFontSize");
    expect(cfg).not.toHaveProperty("menuFontWeight");
    expect(cfg).not.toHaveProperty("menuActiveWeight");
  });
});

// ── 10. 其余组件的保真承接（G3~G6）──
//
// 根因同款：采集端量到了真值，Mapper 没写进 config → 产物吃组件默认值，
// 于是 logo 图带 20px 圆角+白底、品牌字是纯色、GitHub 按钮是蓝色实心、
// 语言选择器写着"城市"。这组锁的是"实测值真的落进了 config"。
describe("roleRules · 图片/文字/按钮/下拉的样式如实承接", () => {
  // 跨层口径锁：反推侧不 import 编辑器（铁律），圆角基数必须人工对齐
  it("圆角基数与 editor/data/fieldStyle 的 SHAPE_RADIUS 一致（跨层锁）", async () => {
    const { SHAPE_RADIUS } = await import("../../editor/data/fieldStyle");
    // 产物里 borderRadius 面板值 × 10 = CSS px（与 mediaStyle.radiusCss 同口径）
    expect(SHAPE_RADIUS).toBe(10);
  });

  it("image：填充模式/圆角/底色/阴影/空态按实测写（不吃组件默认 20px 圆角+白底）", () => {
    const b = blk("i1", "list", {
      tag: "img",
      content: [img("https://cdn.example.com/logo.svg", "Biosphere")],
      style: {
        objectFit: "contain",
        borderRadiusPx: 0,
        backgroundColor: "rgba(0, 0, 0, 0)",
        boxShadow: undefined,
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "image",
    );
    expect(p).toBeDefined();
    expect(p!.config.fit).toBe("contain");
    expect(p!.config.borderRadius).toBe(0);
    expect(p!.config.bgColor).toBe("transparent");
    expect(p!.config.boxShadow).toBe(""); // 源站无阴影 → 显式清空，不吃默认 0 2px 12px
    expect(p!.config.emptyText).toBe(""); // 源站没有"未设置图片"占位 → 显式关闭空态层
  });

  it("image：圆角按面板口径换算（实测 8px → 面板 0.8）", () => {
    const b = blk("i2", "list", {
      tag: "img",
      content: [img("https://cdn.example.com/a.png")],
      style: { borderRadiusPx: 8, backgroundColor: "rgb(255, 255, 255)" },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "image",
    );
    expect(p!.config.borderRadius).toBe(0.8);
    expect(p!.config.bgColor).toBe("#ffffff");
  });

  it("text：渐变底 + 文字填充透明 → gradientEnabled + 起止色 + 方向", () => {
    const b = blk("t1", "list", {
      tag: "span",
      content: [text("Biosphere")],
      style: {
        backgroundImage: "linear-gradient(135deg, rgb(252, 211, 77), rgb(239, 159, 39))",
        textFillColor: "rgba(0, 0, 0, 0)",
        color: "rgb(229, 231, 235)",
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "text",
    );
    expect(p).toBeDefined();
    expect(p!.config.gradientEnabled).toBe(true);
    expect(p!.config.gradientFrom).toBe("#fcd34d");
    expect(p!.config.gradientTo).toBe("#ef9f27");
    // 方向按**目标组件的词表**落值：text 词表是 to-right 系六项，
    // 135deg（CSS = to bottom right = 左上→右下）→ to-right-bottom
    expect(p!.config.gradientDirection).toBe("to-right-bottom");
  });

  it("text：background-clip:text 也是渐变文字判据（textFillColor 缺失时的备份信号）", () => {
    const b = blk("t1b", "list", {
      tag: "span",
      content: [text("Biosphere")],
      style: {
        backgroundImage: "linear-gradient(135deg, rgb(252, 211, 77), rgb(239, 159, 39))",
        backgroundClip: "text",
        color: "rgb(229, 231, 235)",
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "text",
    );
    expect(p!.config.gradientEnabled).toBe(true);
    expect(p!.config.gradientDirection).toBe("to-right-bottom");
  });

  it("text：三停点渐变 → gradientFrom + gradientMid + gradientTo 三色齐落", () => {
    const b = blk("t1c", "list", {
      tag: "h1",
      content: [{ kind: "text", text: "Biosphere", headingLevel: 1 }],
      style: {
        backgroundImage: "linear-gradient(135deg, rgb(252, 211, 77), rgb(239, 159, 39), rgb(184, 110, 18))",
        backgroundClip: "text",
        color: "rgb(229, 231, 235)",
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "text",
    );
    expect(p!.config.gradientEnabled).toBe(true);
    expect(p!.config.gradientFrom).toBe("#fcd34d");
    expect(p!.config.gradientMid).toBe("#ef9f27");
    expect(p!.config.gradientTo).toBe("#b86e12");
    expect(p!.config.gradientDirection).toBe("to-right-bottom");
  });

  it("text：源站无内边距 → padding 显式写 0（不吃组件默认 8px 挤压文字）", () => {
    const b = blk("t1e", "list", {
      tag: "span",
      content: [text("Personal Project Collection")],
      style: { paddingPx: [0, 0, 0, 0], fontSize: 14.4 },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "text",
    );
    expect(p!.config.padding).toBe(0);
  });

  it("text：源站有左右内边距 → 按均值承接；缺采集 → 0（不猜）", () => {
    const page = (id: string, style?: Record<string, unknown>) =>
      mapIrPageToProposals({
        ...marketingPage(),
        root: blk("root", "section", {
          children: [blk(id, "list", { tag: "p", content: [text("内容")], style })],
        }),
      }).find((x) => x.componentType === "text");
    const p1 = page("p1", { paddingPx: [4, 12, 4, 8] })!;
    expect(p1.config.padding).toBe(10);
    expect(p1.config.paddingX).toBe(10);
    expect(p1.config.paddingY).toBe(4);
    const p2 = page("p2")!;
    expect(p2.config.padding).toBe(0);
    expect(p2.config.paddingX).toBeUndefined();
  });

  it("text：源站 textAlign=center → 如实承接（不再硬编码 left，首屏构图不偏）", () => {
    const b = blk("t1d", "list", {
      tag: "h1",
      content: [{ kind: "text", text: "Biosphere", headingLevel: 1 }],
      style: { textAlign: "center", fontSize: 88 },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "text",
    );
    expect(p!.config.textAlign).toBe("center");
  });

  it("text：start / right / 未采集 → 归一到词表或缺省 left（老行为零漂移）", () => {
    const page = (id: string, align?: string) =>
      mapIrPageToProposals({
        ...marketingPage(),
        root: blk("root", "section", {
          children: [blk(id, "list", { tag: "p", content: [text("内容")], style: align ? { textAlign: align } : {} })],
        }),
      }).find((x) => x.componentType === "text");
    expect(page("s1", "start")!.config.textAlign).toBe("left");
    expect(page("s2", "right")!.config.textAlign).toBe("right");
    expect(page("s3")!.config.textAlign).toBe("left");
  });

  it("link-button：渐变底 CTA → gradientEnabled + 起止色 + 方向（不再是蓝底预设）", () => {
    const b = blk("l1g", "cta", {
      tag: "a",
      content: [link("Browse Projects", "/en/projects")],
      style: {
        backgroundImage: "linear-gradient(135deg, rgb(251, 191, 36), rgb(239, 159, 39))",
        backgroundColor: "rgba(0, 0, 0, 0)",
        color: "rgb(26, 20, 6)",
        borderRadiusPx: 12,
        paddingPx: [16, 32, 16, 32],
        fontSize: 17.6,
        fontWeight: 600,
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "link-button",
    );
    expect(p).toBeDefined();
    expect(p!.config.gradientEnabled).toBe(true);
    expect(p!.config.gradientFrom).toBe("#fbbf24");
    expect(p!.config.gradientTo).toBe("#ef9f27");
    // link-button 的方向词表是 135deg 系（照组件 options 逐字）
    expect(p!.config.gradientDirection).toBe("135deg");
    // 琥珀渐变底上的深色文字
    expect(p!.config.customColor).toBe("#1a1406");
    // 渐变底优先：不再写 customBg（透明底吃预设蓝）
    expect(p!.config).not.toHaveProperty("customBg");
  });

  it("text：只有渐变底但文字填充不透明 → 不当渐变文字（那是普通渐变底）", () => {
    const b = blk("t2", "list", {
      tag: "span",
      content: [text("按钮")],
      style: {
        backgroundImage: "linear-gradient(90deg, rgb(252, 211, 77), rgb(239, 159, 39))",
        textFillColor: "rgb(255, 255, 255)",
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "text",
    );
    expect(p!.config).not.toHaveProperty("gradientEnabled");
  });

  it("link-button：琥珀 10% 底 + 描边 + 圆角 8 + 内边距 16/8 + 14.4px/500 全部如实写", () => {
    const b = blk("l1", "cta", {
      tag: "a",
      content: [link("⭐ GitHub", "https://github.com/burrs2916")],
      style: {
        backgroundColor: "rgba(239, 159, 39, 0.1)",
        borderColor: "rgba(239, 159, 39, 0.3)",
        borderTopWidthPx: 1,
        borderRadiusPx: 8,
        paddingPx: [8, 16, 8, 16],
        fontSize: 14.4,
        fontWeight: "500",
        color: "rgb(229, 231, 235)",
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "link-button",
    );
    expect(p).toBeDefined();
    expect(p!.config.customBg).toBe("rgba(239, 159, 39, 0.1)");
    expect(p!.config.customColor).toBe("#e5e7eb");
    expect(p!.config.borderColor).toBe("rgba(239, 159, 39, 0.3)");
    expect(p!.config.borderWidth).toBe(1);
    expect(p!.config.variant).toBe("outline");
    expect(p!.config.radius).toBe(8);
    expect(p!.config.paddingX).toBe(16);
    expect(p!.config.paddingY).toBe(8);
    expect(p!.config.fontSize).toBe(14.4);
    expect(p!.config.fontWeight).toBe("500");
    // 样式表未暴露 :hover 声明 → 落 hoverEffect:none（无位移无辉光）并如实记账；
    // 采集端已能读 CSSOM :hover 规则，拿到声明值时写三色键并免降级。
    expect(p!.config.hoverEffect).toBe("none");
    expect(p!.unresolved.some((u) => u.startsWith("link-hover-flattened"))).toBe(true);
  });

  it("link-button：采集到 :hover 声明 → 三色键写入，不再记 link-hover-flattened", () => {
    const b = blk("cta-hover", "cta", {
      tag: "a",
      r: rect(100, 100, 200, 48),
      content: [link("Buy", "https://example.com")],
      style: {
        backgroundColor: "rgba(239, 159, 39, 0.1)",
        hover: {
          color: "rgb(255,255,255)",
          backgroundColor: "rgb(239, 159, 39)",
          borderColor: "rgb(251, 191, 36)",
        },
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "link-button",
    );
    expect(p).toBeDefined();
    expect(p!.config.hoverEffect).toBe("none");
    expect(p!.config.hoverTextColor).toBe("#ffffff");
    expect(p!.config.hoverBgColor).toBe("#ef9f27");
    expect(p!.config.hoverBorderColor).toBe("#fbbf24");
    expect(p!.unresolved.some((u) => u.startsWith("link-hover-flattened"))).toBe(false);
  });

  it("form-select：源站没有标签 → 显式留空并关掉标签位（不吃默认「城市」）", () => {
    const b = blk("s1", "select", {
      tag: "select",
      content: [],
      attrs: { options: ["English", "中文"] },
      style: {
        backgroundColor: "rgba(239, 159, 39, 0.1)",
        borderColor: "rgba(239, 159, 39, 0.3)",
        borderTopWidthPx: 1,
        borderRadiusPx: 5,
        fontSize: 14.4,
        color: "rgb(229, 231, 235)",
      },
    });
    const p = mapIrPageToProposals({ ...marketingPage(), root: blk("root", "section", { children: [b] }) }).find(
      (x) => x.componentType === "form-select",
    );
    expect(p).toBeDefined();
    expect(p!.config.label).toBe("");
    expect(p!.config.labelPlacement).toBe("none");
    expect(p!.config.items).toEqual(["English", "中文"]);
    expect(p!.config.bgColor).toBe("rgba(239, 159, 39, 0.1)");
    expect(p!.config.textColor).toBe("#e5e7eb");
    expect(p!.config.borderColor).toBe("rgba(239, 159, 39, 0.3)");
    expect(p!.config.borderWidth).toBe(1);
    expect(p!.config.borderRadius).toBe(0.5); // 5px ÷ 10
    expect(p!.config.fontSize).toBe(14.4);
    // 源站 <select> 没有内容内边距 → 显式关成 0，不吃组件出厂 14px
    expect(p!.config.contentPaddingX).toBe(0);
  });

  it("form-select：paddingPx 有真值按左右均值承接，闸门不丢 contentPaddingX", () => {
    const build = (id: string, style: Record<string, unknown>) =>
      mapIrPageToProposals({
        ...marketingPage(),
        root: blk("root", "section", {
          children: [blk(id, "select", {
            tag: "select",
            content: [],
            attrs: { options: ["English", "中文"] },
            style,
          })],
        }),
      }).find((x) => x.componentType === "form-select");
    expect(build("s2", { paddingPx: [8, 12, 8, 8] })!.config.contentPaddingX).toBe(10);
    expect(build("s3", { paddingPx: [0, 0, 0, 0] })!.config.contentPaddingX).toBe(0);
    // 真实注册表已登记该键，反推提案过闸门时不会被当未知字段丢弃
    const allowed = registrySpecSource(componentRegistry).configKeys("form-select");
    expect(allowed?.has("contentPaddingX")).toBe(true);
    expect(allowed?.has("selectedIndex")).toBe(true);
  });

  it("form-select：采集的 selectedIndex 落进配置还原默认选中项（越界/负数不写）", () => {
    const build = (attrs: Record<string, unknown>) =>
      mapIrPageToProposals({
        ...marketingPage(),
        root: blk("root", "section", {
          children: [blk("sel", "select", { tag: "select", content: [], attrs })],
        }),
      }).find((x) => x.componentType === "form-select");
    // 合法索引：显式还原
    expect(build({ options: ["English", "中文"], selectedIndex: 1 })!.config.selectedIndex).toBe(1);
    // 索引 0 与出厂语义一致，显式写出也无害
    expect(build({ options: ["English", "中文"], selectedIndex: 0 })!.config.selectedIndex).toBe(0);
    // 负数（无选中）/越界：不写，交组件出厂默认
    expect(build({ options: ["English", "中文"], selectedIndex: -1 })!.config.selectedIndex).toBeUndefined();
    expect(build({ options: ["English", "中文"], selectedIndex: 5 })!.config.selectedIndex).toBeUndefined();
    // 未采集（旧数据）：不写
    expect(build({ options: ["English", "中文"] })!.config.selectedIndex).toBeUndefined();
  });
});

// ── 真机回归：参考站 Projects 卡片的装饰件（2026-11-13） ──
//
// 采集事实（WKWebView computed style）：
//   Available 胶囊 = rgba(34,197,94,0.2) + radius 16 + padding [4,12,4,12]
//   → CTA 条     = color(srgb 0.658824 0.333333 0.968627 / 0.12) + radius 12
//   图标圆底     = 外层 div color(srgb … / 0.18) + radius 16，内层 emoji 文本
// 三条曾经全丢：text 分支不承接背景/圆角、parseColor 不认 WebKit color()、
// 单子空壳合并把外层装饰一起丢掉。

describe("文字装饰承接（真机 Projects 卡片）", () => {
  const WEBKIT_PURPLE = "color(srgb 0.658824 0.333333 0.968627 / 0.12)";
  const pageWith = (...children: IrBlock[]): IrPage => ({
    ...marketingPage(),
    root: blk("root", "section", { children }),
  });

  it("parseColor 认 WebKit 的 color(srgb … / a)", () => {
    expect(parseColor(WEBKIT_PURPLE)).toEqual({ r: 168, g: 85, b: 247, a: 0.12 });
    expect(parseColor("color(srgb 0 0 0 / 0)")?.a).toBe(0);
    expect(parseColor("color(srgb 1 1 1)")?.a).toBe(1);
  });

  it("Available 胶囊：半透明绿底 + 16px 圆角显式承接，不吃出厂关背景", () => {
    const badge = blk("badge", "text", {
      tag: "span",
      content: [text("Available")],
      style: {
        backgroundColor: "rgba(34, 197, 94, 0.2)",
        borderRadiusPx: 16,
        paddingPx: [4, 12, 4, 12],
        color: "rgb(34, 197, 94)",
        fontSize: 12.8,
      },
    });
    const p = mapIrPageToProposals(pageWith(badge)).find((x) => x.blockId === "badge");
    expect(p?.componentType).toBe("text");
    expect(p?.config).toMatchObject({
      backgroundEnabled: true,
      backgroundColor: "rgba(34, 197, 94, 0.2)",
      backgroundOpacity: 20,
      borderRadius: 16,
      padding: 12,
    });
    // 上下/左右 padding 不等：分轴承接（X=左右 12、Y=上下 4），不再拍平降级
    expect(p?.config.paddingX).toBe(12);
    expect(p?.config.paddingY).toBe(4);
    expect(p?.unresolved.some((u) => u.startsWith("text-padding-axis-flattened"))).toBe(false);
  });

  it("→ CTA 条：WebKit color(srgb) 归一成 rgba，透明度滑杆同值承接", () => {
    const cta = blk("cta", "cta", {
      tag: "span",
      content: [text("→")],
      style: {
        backgroundColor: WEBKIT_PURPLE,
        borderRadiusPx: 12,
        paddingPx: [13.6, 13.6, 13.6, 13.6],
        color: "rgb(168, 85, 247)",
        textAlign: "center",
      },
    });
    const p = mapIrPageToProposals(pageWith(cta)).find((x) => x.blockId === "cta");
    expect(p?.componentType).toBe("text");
    expect(p?.config).toMatchObject({
      backgroundEnabled: true,
      backgroundColor: "rgba(168, 85, 247, 0.12)",
      backgroundOpacity: 12,
      borderRadius: 12,
    });
    // 归一后的 rgba 才是 codegen applyOpacity 认得的形态（color() 原样透传会失效）
    expect(String(p?.config.backgroundColor)).toMatch(/^rgba\(/);
  });

  it("图标圆底：单子空壳合并时继承外层底色与圆角，不再只剩裸 emoji", () => {
    const plate = blk("plate", "section", {
      r: rect(0, 0, 48, 48),
      style: {
        backgroundColor: "color(srgb 0.658824 0.333333 0.968627 / 0.18)",
        borderRadiusPx: 16,
      },
      children: [
        blk("emoji", "text", {
          tag: "span",
          content: [text("💻")],
          style: { backgroundColor: "rgba(0, 0, 0, 0)" },
        }),
      ],
    });
    const p = mapIrPageToProposals(pageWith(plate)).find((x) => x.blockId === "plate");
    expect(p?.componentType).toBe("text");
    expect(p?.config.content).toBe("💻");
    expect(p?.config).toMatchObject({
      backgroundEnabled: true,
      backgroundColor: "rgba(168, 85, 247, 0.18)",
      backgroundOpacity: 18,
      borderRadius: 16,
    });
  });

  it("源站没有底色 → 显式关背景（不靠出厂默认兜底）", () => {
    const plain = blk("plain", "text", {
      tag: "p",
      content: [text("普通正文")],
      style: { backgroundColor: "rgba(0, 0, 0, 0)" },
    });
    const p = mapIrPageToProposals(pageWith(plain)).find((x) => x.blockId === "plain");
    expect(p?.config.backgroundEnabled).toBe(false);
  });

  it("装饰页过真实注册表闸门：0 降级 0 丢键", () => {
    const badge = blk("badge", "text", {
      tag: "span", content: [text("Available")],
      style: { backgroundColor: "rgba(34, 197, 94, 0.2)", borderRadiusPx: 16, paddingPx: [4, 12, 4, 12] },
    });
    const cta = blk("cta", "cta", {
      tag: "span", content: [text("→")],
      style: { backgroundColor: WEBKIT_PURPLE, borderRadiusPx: 12 },
    });
    const page = pageWith(badge, cta);
    const ir = miniIr([page]);
    const result = validateBlocksMap(buildRuleBlocksMap(ir), registrySpecSource(componentRegistry), rolesFor(page, "home#"));
    expect(result.stats.degraded).toBe(0);
    expect(result.stats.droppedKeys).toBe(0);
    expect(result.accepted.find((a) => a.blockId === "home#badge")?.config).toMatchObject({
      backgroundEnabled: true, borderRadius: 16,
    });
  });
});
