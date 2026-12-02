import { describe, it, expect } from "vitest";
import { generateHTML } from "../engine";
import { generateProjectScaffold } from "../scaffold";
import { deriveViews } from "../scaffold/utils";
import type { SceneDSL, SceneView } from "../../types/scene";
import { createDefaultTransform } from "../../types/editor";

/**
 * S3 产物级验证：视图带 `path` 后，静态文件名 / 菜单烘链 / 脚手架文件名 / SPA 路由
 * 必须落在同一个 slug 上；视图不带 `path` 时四者各自保持原有产物（字节零变化）。
 *
 * 这是"反推导入的多页站点导航不断链"的地基锁（决策 3：同源多页 + 导航重建）。
 */

const HOME = "v-home";
const PRICING = "v-pricing";
const ABOUT = "v-about";

function blankView(id: string, name: string, path?: string): SceneView {
  return {
    id,
    name,
    ...(path === undefined ? {} : { path }),
    components: [],
    layers: [],
  };
}

/** 首页放一个水平导航栏，两项分别指向另外两个 view（linkType: 'page'） */
function navBarComponent(): SceneView["components"][number] {
  return {
    id: "nav1",
    type: "navbar-horizontal",
    name: "主导航",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1200, height: 64 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: {
      menuItems: JSON.stringify([
        { label: "价格", linkType: "page", href: PRICING },
        { label: "关于", linkType: "page", href: ABOUT },
      ]),
    },
  };
}

function makeScene(withPath: boolean): SceneDSL {
  const mk = (id: string, name: string, path?: string) => blankView(id, name, withPath ? path : undefined);
  const home = mk(HOME, "首页", "/");
  home.components = [navBarComponent()];
  return {
    id: "scene-view-path",
    name: "多页站",
    status: "draft",
    tags: [],
    metadata: {},
    createdAt: 0,
    updatedAt: 0,
    views: [home, mk(PRICING, "价格方案", "/pricing"), mk(ABOUT, "关于我们", "/about")],
    activeViewId: HOME,
  };
}

describe("S3 ①：视图带 path → 四链同名（反推导入形态）", () => {
  const scene = makeScene(true);

  it("静态发布文件名来自 path 而非中文页名", () => {
    const pages = generateHTML(scene, { framework: "static-html", preview: false });
    expect(pages.map((p) => p.filename)).toEqual(["index.html", "pricing.html", "about.html"]);
  });

  it("首页导航烘出的 href 指向真实存在的产物文件", () => {
    const pages = generateHTML(scene, { framework: "static-html", preview: false });
    const files = new Set(pages.map((p) => p.filename));
    const homeHtml = pages[0].html;
    expect(homeHtml).toContain('href="pricing.html"');
    expect(homeHtml).toContain('href="about.html"');
    // 反向对账：产物里不存在中文文件名（中文页名进不了文件名体系）
    for (const f of files) expect(f).not.toContain("价格");
  });

  it("__WC_NAV_MAP（事件 switchView 查表）与静态文件名同源", () => {
    const pages = generateHTML(scene, { framework: "static-html", preview: false });
    const mapMatch = pages[0].html.match(/window\.__WC_NAV_MAP=(\{.*?\});/);
    expect(mapMatch, "首页应注入导航映射").toBeTruthy();
    const map = JSON.parse(mapMatch![1]);
    expect(map.views).toEqual({
      [HOME]: "index.html",
      [PRICING]: "pricing.html",
      [ABOUT]: "about.html",
    });
  });

  it("vue 脚手架：页面组件名与路由都用同一 slug", () => {
    const views = deriveViews(scene);
    expect(views.map((v) => v.componentName)).toEqual(["Home", "Pricing", "About"]);
    expect(views.map((v) => v.routePath)).toEqual(["/", "/pricing", "/about"]);

    const files = generateProjectScaffold(scene, "vue", {}).map((f) => f.path);
    expect(files).toContain("src/pages/Pricing.vue");
    expect(files).toContain("src/pages/About.vue");
    expect(files.some((p) => p.includes("价格"))).toBe(false);
  });

  it("react 脚手架同步跟上游命名（四框架共用 deriveViews）", () => {
    const files = generateProjectScaffold(scene, "react", {}).map((f) => f.path);
    expect(files).toContain("src/pages/Pricing.tsx");
  });
});

describe("S3 ②：视图无 path → 产物逐字节保持（存量零影响）", () => {
  const legacy = makeScene(false);
  const current = makeScene(true);

  it("静态文件名回到 engine 的 legacy slugify（中文保留）", () => {
    expect(generateHTML(legacy, { framework: "static-html", preview: false }).map((p) => p.filename)).toEqual([
      "index.html",
      "价格方案.html",
      "关于我们.html",
    ]);
  });

  it("vue 脚手架回到 Page{N}/page-{N}", () => {
    const views = deriveViews(legacy);
    // 首页中文名同样落 Page1（legacy 对 index 0 无特殊处理），只有 routePath 特判 "/"
    expect(views.map((v) => v.componentName)).toEqual(["Page1", "Page2", "Page3"]);
    expect(views.map((v) => v.routePath)).toEqual(["/", "/page-2", "/page-3"]);
    const files = generateProjectScaffold(legacy, "vue", {}).map((f) => f.path);
    expect(files).toContain("src/pages/Page2.vue");
  });

  it("两套规则的历史分歧仍然存在（本刀不擅自统一存量，只新增 path 通道）", () => {
    const legacyStatic = generateHTML(legacy, { framework: "static-html", preview: false })[1].filename;
    const legacyScaffold = deriveViews(legacy)[1].fileName;
    expect(legacyStatic).toBe("价格方案.html");
    expect(legacyScaffold).toBe("page-2");
    // 有 path 后两者一致 —— 这正是 S3 提供的解法
    const fixedStatic = generateHTML(current, { framework: "static-html", preview: false })[1].filename;
    const fixedScaffold = `${deriveViews(current)[1].fileName}.html`;
    expect(fixedStatic).toBe(fixedScaffold);
  });
});
