/**
 * 物化器（materialize）结构锁测试
 *
 * 锁的是"反推草稿能不能被编辑器接住"的地基性质：
 * - 顶层区块纵向堆叠（width-fill 承载下的可运维坐标）；
 * - 容器子件用源实测相对偏移、父子关系正确；
 * - 归并组/nav 终态不下钻（结构即内容，不重复落件）；
 * - 表单字段确定性展开（IR 的 form.fields → 真实控件件）；
 * - provenance 进组件 metadata（修复回路的锚点）；
 * - canvasConfig 内容高 + fitMode=width-fill + 主题背景/字体；
 * - 确定性重放（同输入字节级同输出 —— LEDGER 续跑的物质前提）。
 */
import { describe, expect, it } from "vitest";
import type { IrBlock, IrPage, SiteIR } from "../siteIr";
import type { ThemeSpec } from "../types";
import { SITE_IR_VERSION } from "../siteIr";
import { buildRuleBlocksMap } from "../mapper/roleRules";
import { validateBlocksMap, type ComponentSpecSource } from "../mapper/validateProposal";
import { assembleSceneDraft, type ComponentDefaultsSource } from "../mapper/materialize";

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const text = (t: string, headingLevel?: 1 | 2 | 3) => (headingLevel ? { kind: "text" as const, text: t, headingLevel } : { kind: "text" as const, text: t });
const link = (t: string, href: string) => ({ kind: "link" as const, text: t, href, sameOrigin: true });

function blk(id: string, role: string, opts: { r?: ReturnType<typeof rect>; content?: unknown[]; children?: IrBlock[]; items?: unknown[]; style?: Record<string, unknown>; tag?: string } = {}): IrBlock {
  return {
    id,
    role: role as IrBlock["role"],
    tag: opts.tag ?? "div",
    provenance: { sourcePageUrl: "https://example.com/", sourceSelector: `.${id}`, sourceRect: opts.r ?? rect(0, 0, 1440, 100) },
    content: (opts.content ?? []) as IrBlock["content"],
    children: opts.children ?? [],
    ...(opts.items ? { items: opts.items as IrBlock["items"] } : {}),
    ...(opts.style ? { style: opts.style as IrBlock["style"] } : {}),
  } as IrBlock;
}

const SPEC_KEYS: Record<string, string[]> = {
  container: ["paddingX", "paddingY", "backgroundEnabled", "backgroundColor"],
  text: ["content", "textAlign", "verticalAlign", "fontWeight", "fontSize", "color", "lineHeight"],
  "navbar-horizontal": ["menuItems", "backgroundColor"],
  list: ["items", "showIcon", "showDivider"],
  accordion: ["items", "accordionMode"],
  "form-container": ["submitMethod", "submitUrl"],
  image: ["source", "alt"],
};
const fakeSpec: ComponentSpecSource = {
  has: (t) => t in SPEC_KEYS,
  configKeys: (t) => (t in SPEC_KEYS ? new Set(SPEC_KEYS[t]) : null),
};
const fakeDefaults: ComponentDefaultsSource = {
  defaults: (type) => ({ __def: type, paddingX: 16, paddingY: 16 }),
};

function homePage(): IrPage {
  const nav = blk("n1", "nav", { r: rect(0, 0, 1440, 64), content: [link("首页", "/"), link("定价", "/pricing")] });
  const hero = blk("n2", "hero", {
    r: rect(0, 64, 1440, 400),
    children: [
      blk("n3", "text", { tag: "h1", r: rect(320, 120, 800, 56), content: [text("让建站回归简单", 1)] }),
      blk("n4", "text", { tag: "p", r: rect(320, 200, 800, 48), content: [text("一小时上线")] }),
    ],
  });
  const faq = blk("n5", "faq", {
    r: rect(0, 464, 1440, 300),
    items: [
      { selector: ".q1", content: [text("问题一"), text("答案一")] },
      { selector: ".q2", content: [text("问题二"), text("答案二")] },
      { selector: ".q3", content: [text("问题三"), text("答案三")] },
    ],
  });
  const form = blk("n6", "form", {
    r: rect(0, 764, 1440, 320),
    content: [{ kind: "form", action: "https://example.com/api", method: "POST", fields: [
      { type: "text", label: "姓名", placeholder: "请输入" },
      { type: "checkbox", options: ["同意A", "同意B"] },
      { type: "select", label: "方案", options: ["基础", "专业"] },
      { type: "file", label: "附件" },
      { type: "submit", label: "发送" },
    ] }],
  });
  const blank = blk("n7", "unknown", { r: rect(0, 1084, 1440, 0) });
  return { viewSlug: "home", url: "https://example.com/", viewport: { width: 1440, height: 900 }, root: blk("root", "section", { children: [nav, hero, faq, form, blank] }), unresolved: [{ selector: ".broken", reason: "menu-link-404" }], meta: { title: "Home" } };
}

function pricingPage(): IrPage {
  const shell = blk("s1", "section", {
    r: rect(0, 0, 1440, 420),
    children: [blk("s2", "unknown", { tag: "img", r: rect(0, 0, 1440, 420), content: [{ kind: "image", src: "https://cdn.example.com/hero.jpg", alt: "主视觉" }] })],
  });
  return { viewSlug: "pricing", url: "https://example.com/pricing", viewport: { width: 1440, height: 900 }, root: blk("root", "section", { children: [shell] }), unresolved: [], meta: { title: "Pricing" } };
}

function fakeTheme(): ThemeSpec {
  const base = { v: 1 } as unknown as Record<string, unknown>;
  return {
    scheme: "light",
    brand: { primary: "#2563eb", primaryHover: "", primaryActive: "", onPrimary: "#ffffff", secondary: "", accent: "", link: "#2563eb" },
    surface: { background: "#f7f8fa", surface: "#ffffff", surfaceAlt: "#eef0f4", border: "#e2e8f0", borderStrong: "#cbd5e1" },
    text: { heading: "#0f172a", body: "#334155", muted: "#64748b", inverse: "#ffffff" },
    shape: { radiusSm: 4, radiusMd: 8, radiusLg: 16, radiusPill: 999, shadow1: "", shadow2: "", shadow3: "", space: [4, 8, 16, 24, 32] },
    type: { fontSans: "Noto Sans SC", fontDisplay: "Noto Sans SC", fontSize: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36, "5xl": 48 }, lineHeightTight: 1.2, lineHeightNormal: 1.5, lineHeightRelaxed: 1.75 },
    raw: { brand: base as never, surface: base as never, text: base as never },
    provenance: { "brand.primary": { selector: ".btn" } },
    changes: [],
    stats: { sampleCount: 10, distinctColors: 5, brandCoverage: 0.6 },
  } as ThemeSpec;
}

function miniIr(theme?: ThemeSpec): SiteIR {
  return {
    version: SITE_IR_VERSION,
    jobId: "job1",
    source: { kind: "url", entryUrl: "https://example.com/", capturedAt: 0, viewports: [1440] },
    siteMap: {
      pages: [
        { url: "https://example.com/", viewSlug: "home", isEntry: true, reachedVia: "entry", status: "captured" },
        { url: "https://example.com/pricing", viewSlug: "pricing", isEntry: false, reachedVia: "nav", status: "captured" },
      ],
      entryIndex: 0,
    },
    ...(theme ? { theme } : {}),
    pages: [homePage(), pricingPage()],
    stats: { pageCount: 2, blockCount: 0, mergedGroups: 0, unresolvedCount: 0 },
  };
}

function run(theme?: ThemeSpec) {
  const ir = miniIr(theme);
  const validation = validateBlocksMap(buildRuleBlocksMap(ir), fakeSpec);
  const result = assembleSceneDraft(ir, validation, { defaults: fakeDefaults, now: () => 1730000000 });
  return { ir, validation, result };
}

describe("materialize 统一画布宽（画布宽全站一致）", () => {
  function narrowIr(): SiteIR {
    // pricing 页采集视口是 768（次视口退化数据）：宽度必须被统一为 1440。
    const ir = miniIr();
    ir.pages[1].viewport.width = 768;
    return ir;
  }

  it("unifiedViewportWidth 覆盖每页各自的采集视口宽（排版宽 + canvasConfig.width 同源）", () => {
    const ir = narrowIr();
    const validation = validateBlocksMap(buildRuleBlocksMap(ir), fakeSpec);
    const { scene } = assembleSceneDraft(ir, validation, {
      defaults: fakeDefaults, now: () => 1730000000, unifiedViewportWidth: 1440,
    });
    expect(scene.views!.map((v) => v.canvasConfig!.width)).toEqual([1440, 1440]);
    // 顶层区块排版宽也吃统一宽（transform 与 canvasConfig 同源，不出现 768 排版进 1440 画布）
    const pricingNavTop = scene.views![1].components[0];
    expect(pricingNavTop.transform.width).toBe(1440);
  });

  it("不传 unifiedViewportWidth 时保持旧行为（每页按采集视口宽）", () => {
    const ir = narrowIr();
    const validation = validateBlocksMap(buildRuleBlocksMap(ir), fakeSpec);
    const { scene } = assembleSceneDraft(ir, validation, { defaults: fakeDefaults, now: () => 1730000000 });
    expect(scene.views!.map((v) => v.canvasConfig!.width)).toEqual([1440, 768]);
  });

  it("占位视图（skipped 页）宽同样吃统一宽，不跟随 views[0] 漂移", () => {
    const ir = narrowIr();
    ir.siteMap.pages[1].status = "skipped" as never;
    ir.pages = [ir.pages[0]]; // pricing 未采集 → 无实际物化页
    const validation = validateBlocksMap(buildRuleBlocksMap(ir), fakeSpec);
    const { scene } = assembleSceneDraft(ir, validation, {
      defaults: fakeDefaults, now: () => 1730000000, unifiedViewportWidth: 1440,
    });
    expect(scene.views!.map((v) => v.id)).toEqual(["view_home", "view_pricing"]);
    expect(scene.views![1].canvasConfig!.width).toBe(1440);
  });
});

describe("materialize 视图与画布", () => {
  it("views/activeView/path/命名全部就位", () => {
    const { result } = run();
    const { scene } = result;
    expect(scene.views?.map((v) => v.id)).toEqual(["view_home", "view_pricing"]);
    expect(scene.activeViewId).toBe("view_home");
    expect(scene.views?.[1].path).toBe("/pricing");
    expect(scene.views?.[0].name).toBe("Home");
    expect(scene.id).toBe("scene_rev_job1");
    expect(scene.status).toBe("draft");
    expect((scene.metadata.reverse as { jobId: string }).jobId).toBe("job1");
  });

  it("顶层区块纵向堆叠：游标=上一区块高度，宽度铺满，画布高=内容高", () => {
    const { scene } = run().result;
    const home = scene.views![0];
    const byId = new Map(home.components.map((c) => [c.id, c]));
    const nav = home.components.find((c) => c.type === "navbar-horizontal")!;
    const hero = byId.get("rev_home_n2")!;
    const faq = byId.get("rev_home_n5")!;
    expect(nav.transform).toMatchObject({ x: 0, y: 0, width: 1440, height: 64 });
    expect(hero.transform.y).toBe(64);
    expect(faq.transform.y).toBe(64 + 400);
    expect(home.canvasConfig!.width).toBe(1440);
    expect(home.canvasConfig!.fitMode).toBe("width-fill");
    // 64+400+300+320+120(空叶占位，留给 needs-review 人工补件)
    expect(home.canvasConfig!.height).toBe(1204);
  });

  it("容器子件相对父 rect；父子关系与 layer 只挂顶层", () => {
    const { scene } = run().result;
    const home = scene.views![0];
    const hero = home.components.find((c) => c.id === "rev_home_n2")!;
    const h1 = home.components.find((c) => c.id === "rev_home_n3")!;
    expect(h1.parentId).toBe(hero.id);
    expect(h1.transform.x).toBe(320);
    expect(h1.transform.y).toBe(120 - 64); // 子源 y − 父源 y
    expect(hero.children).toEqual([h1.id, "rev_home_n4"]);
    const layer = home.layers[0];
    expect(layer.isDefault).toBe(true);
    expect(layer.children).toContain(hero.id);
    expect(layer.children).not.toContain(h1.id); // 嵌套件不进图层顶层
  });

  it("items 组与 nav 是终态：不重复落子件", () => {
    const { scene } = run().result;
    const home = scene.views![0];
    const faq = home.components.find((c) => c.id === "rev_home_n5")!;
    expect(faq.type).toBe("accordion");
    expect((faq.config.items as { title: string }[]).map((i) => i.title)).toEqual(["问题一", "问题二", "问题三"]);
    expect(faq.children).toBeUndefined();
    const nav = home.components.find((c) => c.type === "navbar-horizontal")!;
    expect(nav.children).toBeUndefined();
    // 总数：nav+hero+2子+faq+form+5控件 = 11（空白 unknown 不落件，file 字段只记账不落件）
    expect(home.components.length).toBe(11);
  });

  it("form 字段确定性展开：checkbox 摊平、file 跳过并记 needs-review、父子链完整", () => {
    const { result } = run();
    const scene = result.scene;
    const home = scene.views![0];
    const form = home.components.find((c) => c.id === "rev_home_n6")!;
    expect(form.type).toBe("form-container");
    const controls = (form.children ?? []).map((cid) => home.components.find((c) => c.id === cid)!);
    expect(controls.map((c) => c.type)).toEqual(["form-input", "form-checkbox", "form-checkbox", "form-select", "form-button"]);
    expect(controls[0].transform).toMatchObject({ x: 16, width: 1408 });
    expect(controls[1].transform.y).toBeGreaterThan(controls[0].transform.y);
    expect(controls.every((c) => c.parentId === form.id)).toBe(true);
    expect(controls[0].config).toMatchObject({ __def: "form-input", label: "姓名", inputType: "text" });
    expect(controls[0].config.value).toBeUndefined(); // undefined 键不得盖掉默认值（这里根本没有该键）
    const review = result.report.views[0].needsReview.join("\n");
    expect(review).toContain("form-field-skipped");
  });

  it("provenance 落进每个组件 metadata（修复回路锚点）", () => {
    const { scene } = run().result;
    const hero = scene.views![0].components.find((c) => c.id === "rev_home_n2")!;
    const prov = (hero.metadata as { provenance: Record<string, unknown> }).provenance;
    expect(prov.jobId).toBe("job1");
    // 命名空间块 id：repair 回流（「这块反推不对」→ 单块重问）的输入键
    expect(prov.blockId).toBe("home#n2");
    expect(prov.sourceSelector).toBe(".n2");
    expect(prov.sourceRect).toMatchObject({ x: 0, y: 64, width: 1440, height: 400 });
    expect(typeof prov.confidence).toBe("number");
  });

  it("needs-review 汇总：闸门有损项 + 未识别块 + IR 断链全在清单里；导航不再丢跳转", () => {
    const { result } = run();
    const review = result.report.views[0].needsReview.join("\n");
    expect(review).not.toContain("nav-links-flattened"); // 修复后导航不再丢跳转目标
    expect(review).toContain("unmapped-block");
    expect(review).toContain("[ir] .broken: menu-link-404");
    // 导航真实跳转已落进 navbar 组件（同源 / → view_home，/pricing → view_pricing）
    const nav = result.scene.views![0].components.find((c) => c.type === "navbar-horizontal")!;
    expect(JSON.parse(String(nav.config.menuItems))).toEqual([
      { label: "首页", linkType: "page", href: "view_home", sourceUrl: "/" },
      { label: "定价", linkType: "page", href: "view_pricing", sourceUrl: "/pricing" },
    ]);
    expect(result.report.caveats.join("\n")).toContain("不承诺 1:1 全自动");
  });

  it("theme：子集落 scene.theme，画布背景/字体跟随；无 theme 时不落键", () => {
    const { scene } = run(fakeTheme()).result;
    expect(scene.theme).toBeTruthy();
    expect(Object.keys(scene.theme!).sort()).toEqual(["brand", "scheme", "shape", "surface", "text", "type"]); // raw/审计族不进场景
    expect(scene.views![0].canvasConfig!.background.color).toBe("#f7f8fa");
    expect(scene.views![0].canvasConfig!.fontFamily).toBe("Noto Sans SC");
    const bare = run().result.scene;
    expect(bare.theme).toBeUndefined();
    expect(bare.views![0].canvasConfig!.background.color).not.toBe("#f7f8fa");
  });

  it("确定性重放：同输入两次 assemble 字节级相同", () => {
    const a = JSON.stringify(run(fakeTheme()).result.scene);
    const b = JSON.stringify(run(fakeTheme()).result.scene);
    expect(a).toBe(b);
  });

  it("单子空壳合并 + 内容高不足 minHeight 的页：高度/组件数正确", () => {
    const { scene } = run().result;
    const pricing = scene.views![1];
    expect(pricing.components.length).toBe(1);
    expect(pricing.components[0].type).toBe("image");
    expect(pricing.components[0].transform).toMatchObject({ x: 0, y: 0, width: 1440, height: 420 });
    expect(pricing.canvasConfig!.height).toBe(420);
    expect(pricing.canvasConfig!.minHeight).toBe(420); // min(768, 420)
  });

  it("提案默认值合并：defaultConfig 打底，提案覆盖", () => {
    const { scene } = run().result;
    const hero = scene.views![0].components.find((c) => c.id === "rev_home_n2")!;
    expect(hero.config.__def).toBe("container"); // 默认值进来了
    expect(hero.config.paddingX).toBe(0); // 提案覆盖了默认 16
  });
});

/**
 * 背景显式关闭时，物化层不再把 defaultConfig 的背景色/透明度回填进 config。
 *
 * 背景：反推遇到"源站透明底"会写 `backgroundEnabled: false`，
 * 但物化仍把组件默认的 `backgroundColor: rgba(255,255,255,0.05)` + `backgroundOpacity: 100`
 * 合并进草稿 —— 属性栏于是显示一个默认半透明白，用户把开关一开就是实白，
 * AI 读 config 也会误判"这个件有底色"。背景已关，颜色就是死键。
 */
describe("materialize：skipped 页占位视图（P0-2 死链治理）", () => {
  it("skipped 页生成占位视图：page 链接有落点、诚实标注、主题色承接", () => {
    const ir = miniIr(fakeTheme());
    ir.siteMap.pages.push({
      url: "https://example.com/about",
      viewSlug: "about",
      isEntry: false,
      reachedVia: "nav",
      status: "skipped",
    });
    const validation = validateBlocksMap(buildRuleBlocksMap(ir), fakeSpec);
    const { scene, report } = assembleSceneDraft(ir, validation, { defaults: fakeDefaults, now: () => 1730000000 });
    const ph = scene.views?.find((v) => v.id === "view_about");
    expect(ph).toBeDefined();
    expect(ph!.path).toBe("/about");
    expect(ph!.components).toHaveLength(1);
    const c = ph!.components[0];
    expect(c.type).toBe("empty-state");
    expect(String(c.config.description)).toContain("未能采集");
    // 主题背景承接（与已采视图同口径）
    expect(ph!.canvasConfig!.background.color).toBe("#f7f8fa");
    // report 诚实入账
    const rep = report.views.find((r) => r.viewSlug === "about");
    expect(rep?.needsReview[0]).toContain("skipped");
    // 视图顺序：已采视图在前，占位在后
    expect(scene.views?.map((v) => v.id)).toEqual(["view_home", "view_pricing", "view_about"]);
  });

  it("siteMap 无 skipped 页时 views 不变（零回归）", () => {
    const { scene } = run().result;
    expect(scene.views?.map((v) => v.id)).toEqual(["view_home", "view_pricing"]);
  });
});

describe("materialize：背景显式关闭 → 不回填默认背景色", () => {  const DEFAULTED: ComponentDefaultsSource = {
    defaults: (type) =>
      type === "container"
        ? { __def: type, paddingX: 0, paddingY: 0, backgroundEnabled: true, backgroundColor: "rgba(255,255,255,0.05)", backgroundOpacity: 100 }
        : { __def: type },
  };

  it("提案写了 backgroundEnabled:false → 草稿 config 里没有背景色/透明度", () => {
    const page = homePage();
    const ir: SiteIR = {
      version: SITE_IR_VERSION,
      jobId: "j1",
      source: { kind: "url", entryUrl: "https://example.com/", capturedAt: 0, viewports: [1440] },
      siteMap: { pages: [{ url: page.url, viewSlug: page.viewSlug, isEntry: true, reachedVia: "entry", status: "captured" }], entryIndex: 0 },
      pages: [page],
      stats: { pageCount: 1, blockCount: 0, mergedGroups: 0, unresolvedCount: 0 },
    };
    const map = buildRuleBlocksMap(ir);
    // 手动把某个容器提案改成"显式关背景"（模拟反推遇到透明底）
    for (const p of map.proposals) {
      if (p.componentType === "container") {
        p.config.backgroundEnabled = false;
        p.config.backgroundColor = "rgba(0, 0, 0, 0)";
      }
    }
    const roles: Record<string, string> = {};
    for (const p of map.proposals) roles[p.blockId] = p.componentType;
    const validated = validateBlocksMap(map, fakeSpec, roles as never);
    const result = assembleSceneDraft(ir, validated, { defaults: DEFAULTED, now: () => 1730000000 });
    const containers = result.scene.views![0].components!.filter((c) => c.type === "container");
    expect(containers.length).toBeGreaterThan(0);
    for (const c of containers) {
      expect(c.config.backgroundEnabled).toBe(false);
      expect(c.config).not.toHaveProperty("backgroundColor");
      expect(c.config).not.toHaveProperty("backgroundOpacity");
    }
  });
});
