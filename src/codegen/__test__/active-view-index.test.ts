import { describe, it, expect } from "vitest";
import { generateHTML } from "../engine";
import type { SceneDSL, SceneView } from "../../types/scene";
import { createDefaultTransform } from "../../types/editor";

/**
 * P0 契约：入口/活动视图恒发布成 index.html（viewFile.ts「首位恒 index.html」语义）。
 *
 * 背景（暗盒反推实跑发现）：反推管线产出的 scene.views 按 slug 字母序
 * [about, home, projects]，而 activeViewId=view_home 不在首位 → 旧实现把 about
 * 发布成 index.html，打开根 URL 看到的是 About 而不是 Home。
 *
 * 本测试锁三件事：
 *  1. activeViewId 指向的视图发布成 index.html（首页语义正确）；
 *  2. 全链路同源：__WC_NAV_MAP / navbar·link-button 的 page 链接 href 都指向真实产物文件，
 *     不能因为重排了文件名、下游还读旧顺序而断链；
 *  3. 零回归：active 已在首位 / 无 activeViewId 时，产物逐字节不变（存量建站零影响）。
 */
const ABOUT = "view_about";
const HOME = "view_home";
const PROJECTS = "view_projects";

function blankView(id: string, name: string, path: string): SceneView {
  return { id, name, path, components: [], layers: [] };
}

/** 模拟反推导入：views 按字母序，activeViewId 指向中间的 home */
function makeScene(opts: { activeId?: string; order?: SceneView[] } = {}): SceneDSL {
  const about = blankView(ABOUT, "About", "/en/about/");
  const home = blankView(HOME, "Biosphere", "/en/");
  const projects = blankView(PROJECTS, "Projects", "/en/projects/");
  // home 带一个水平导航，三项 page 链接分别指向三个 view（校验 href 同源）
  home.components = [
    {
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
          { label: "Home", linkType: "page", href: HOME },
          { label: "Projects", linkType: "page", href: PROJECTS },
          { label: "About", linkType: "page", href: ABOUT },
        ]),
      },
    },
  ];
  const views = opts.order ?? [about, home, projects];
  return {
    id: "scene-active-view",
    name: "反推多页站",
    status: "draft",
    tags: [],
    metadata: {},
    createdAt: 0,
    updatedAt: 0,
    views,
    ...(opts.activeId !== undefined ? { activeViewId: opts.activeId } : {}),
  };
}

function navMapOf(html: string): { views: Record<string, string>; current: string } {
  const m = html.match(/window\.__WC_NAV_MAP=(\{.*?\});/);
  expect(m, "页面应注入 __WC_NAV_MAP").toBeTruthy();
  return JSON.parse(m![1]);
}

describe("P0：activeViewId 决定 index.html（入口页不错页）", () => {
  it("active 视图不在首位时，仍发布成 index.html", () => {
    const scene = makeScene({ activeId: HOME });
    const pages = generateHTML(scene, { framework: "static-html", preview: false });
    const indexPage = pages.find((p) => p.filename === "index.html");
    expect(indexPage, "应存在 index.html").toBeTruthy();
    expect(indexPage!.viewId, "index.html 必须对应 activeViewId 指向的 home").toBe(HOME);
    expect(pages[0]!.filename).toBe("index.html");
    expect(pages[0]!.viewId).toBe(HOME);
    // __WC_NAV_MAP.current 也必须是 home
    expect(navMapOf(indexPage!.html).current).toBe(HOME);
  });

  it("全链路同源：文件名 / __WC_NAV_MAP / navbar page href 三方对得上", () => {
    const scene = makeScene({ activeId: HOME });
    const pages = generateHTML(scene, { framework: "static-html", preview: false });
    const files = new Set(pages.map((p) => p.filename));
    const indexHtml = pages.find((p) => p.filename === "index.html")!.html;

    // 1) NAV_MAP 里每个 view 都指向真实存在的产物文件
    const nav = navMapOf(indexHtml);
    for (const [viewId, file] of Object.entries(nav.views)) {
      expect(files.has(file), `NAV_MAP[${viewId}]=${file} 应落在真实产物文件里`).toBe(true);
    }
    expect(nav.views[HOME]).toBe("index.html");

    // 2) navbar 烘出的站内 page href 全部指向真实文件（重排后不能断链）
    const hrefs = [...indexHtml.matchAll(/href="([^"]+\.html)"/g)].map((m) => m[1]);
    expect(hrefs.length, "home 的 navbar 应烘出 page 链接").toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(files.has(href), `navbar href=${href} 应指向真实产物文件`).toBe(true);
    }
    // 指向 home 的那一项必须烘成 index.html（不是按旧顺序派生的 en.html）
    expect(hrefs).toContain("index.html");
  });

  it("零回归：active 已在首位时，产物与无 activeViewId 逐字节一致", () => {
    const home = makeScene({ activeId: HOME, order: undefined }).views!.find((v) => v.id === HOME)!;
    const about = blankView(ABOUT, "About", "/en/about/");
    const projects = blankView(PROJECTS, "Projects", "/en/projects/");
    const homeFirst = [home, about, projects];

    const withActive = generateHTML(
      makeScene({ activeId: HOME, order: homeFirst }),
      { framework: "static-html", preview: false },
    );
    const withoutActive = generateHTML(
      makeScene({ order: homeFirst }),
      { framework: "static-html", preview: false },
    );
    expect(withActive.map((p) => p.filename)).toEqual(["index.html", "en-about.html", "en-projects.html"]);
    // 首页（含 NAV_MAP）逐字节一致：active 在首位不引入任何差异
    expect(withActive[0]!.html).toBe(withoutActive[0]!.html);
    expect(withoutActive[0]!.viewId).toBe(HOME);
  });

  it("确定性：active 不在首位时重排稳定（两次调用逐字节一致）", () => {
    const scene = makeScene({ activeId: HOME });
    const a = generateHTML(scene, { framework: "static-html", preview: false });
    const b = generateHTML(scene, { framework: "static-html", preview: false });
    expect(a.map((p) => `${p.filename}:${p.viewId}`)).toEqual(b.map((p) => `${p.filename}:${p.viewId}`));
    expect(a.map((p) => p.html)).toEqual(b.map((p) => p.html));
  });

  it("不改传入的 scene：重排只发生在 generateHTML 内部", () => {
    const scene = makeScene({ activeId: HOME });
    const before = scene.views!.map((v) => v.id);
    generateHTML(scene, { framework: "static-html", preview: false });
    expect(scene.views!.map((v) => v.id)).toEqual(before);
    expect(before).toEqual([ABOUT, HOME, PROJECTS]);
  });
});
