import { describe, it, expect } from "vitest";
import { generateProjectScaffold } from "../scaffold";
import type { SceneDSL } from "../../types/scene";

/** 最小多视图场景（含 navbar：菜单链接与 NAV_MAP 必须同一把尺） */
function multiViewScene(): SceneDSL {
  return {
    id: "scene_nav",
    name: "导航测试站",
    views: [
      {
        id: "view_home",
        name: "首页",
        components: [
          {
            id: "nav1", type: "navbar-horizontal", name: "顶部导航",
            transform: { x: 0, y: 0, width: 1200, height: 64, rotation: 0, scale: { x: 1, y: 1 } },
            layerId: "l1", zIndex: 0, locked: false, visible: true,
            config: { menuItems: JSON.stringify([
              { label: "首页", linkType: "page", href: "view_home" },
              { label: "关于", linkType: "page", href: "view_about" },
            ]) },
          },
        ],
      },
      { id: "view_about", name: "关于", components: [] },
    ],
    activeViewId: "view_home",
    dataSources: [],
    apiConfig: { siteMode: "auto" },
    canvasConfig: { width: 1280, height: 800 },
  } as unknown as SceneDSL;
}

/**
 * 回归背景（2026-11-26 云端跳转事故）：switchView/navigateToScene/openDialog
 * 运行时查 window.__WC_NAV_MAP 后 location.href 跳转。静态多页产物（CDN 预览）
 * 由 engine.ts 注入文件名版 NAV_MAP 有效；但 React/Vue/Angular/Svelte 脚手架是
 * SPA，此前从不注入 → 查表落空静默降级 → 编辑区/预览正常、发布云端跳转全挂。
 */
describe("scaffold 根 index.html 注入 SPA 导航映射", () => {
  const scene = multiViewScene();

  const cases: Array<[string]> = [
    // React/Vue/Angular：routePath hash；Svelte：fileName hash（hashFor 各模板自带）
    ["react"],
    ["vue"],
    ["angular"],
    ["svelte"],
  ];

  for (const [framework] of cases) {
    it(`${framework}：根 index.html 注入 __WC_NAV_MAP，views 值为 hash 路由路径`, () => {
      const files = generateProjectScaffold(scene, framework as never);
      const html = files.find((f) => f.path.endsWith("index.html"))!.content;
      const m = html.match(/window\.__WC_NAV_MAP=(\{.*?\});<\/script>/);
      expect(m, `${framework} 根 html 应注入 __WC_NAV_MAP`).toBeTruthy();
      const map = JSON.parse(m![1]) as { views: Record<string, string>; scenes: Record<string, string>; current: string };
      // 全部视图目标都是 hash 路由形态，绝不出现静态文件名（xxx.html）：
      // React/Vue/Angular 用 routePath → "#/" 或 "#/routePath"；Svelte 手写 hash
      // 路由的键是 fileName → "#/page-xxx"（App.svelte readHash 剥 "#/?" 后匹配）
      const isSvelte = framework === "svelte";
      for (const target of Object.values(map.views)) {
        expect(target).toMatch(/^#/);
        expect(target).not.toMatch(/\.html$/);
        expect(target.startsWith("#/") || (isSvelte && /^#page-/.test(target))).toBe(true);
      }
      // scenes 统一 "#/"：Svelte 端不匹配任何路由键 → 回落 DEFAULT_PAGE（首页），语义一致
      expect(map.scenes.scene_nav).toBe("#/");
      expect(map.current).toBe("view_home");
    });
  }

  it("react：scenes 映射含场景 id → 首页（跨场景跳转落首页，与静态版语义一致）", () => {
    const files = generateProjectScaffold(scene, "react");
    const html = files.find((f) => f.path.endsWith("index.html"))!.content;
    expect(html).toContain(`"scenes":{"scene_nav":"#/"}`);
  });

  it("react：事件脚本 switchView 查的键与注入的 map 同源（viewId 全部在 views 表内）", () => {
    const files = generateProjectScaffold(scene, "react");
    const html = files.find((f) => f.path.endsWith("index.html"))!.content;
    const m = html.match(/window\.__WC_NAV_MAP=(\{.*?\});<\/script>/);
    expect(m).toBeTruthy();
    const map = JSON.parse(m![1]) as { views: Record<string, string> };
    expect(Object.keys(map.views).sort()).toEqual(["view_about", "view_home"]);
  });

  it.each(cases.map(([fw]) => [fw] as const))(
    "%s：navbar 站内 href 烘成 hash 形态，绝不出现 history 形态（回归：2026-11-26 云端导航点击整页刷新回首页）",
    (framework) => {
      const files = generateProjectScaffold(scene, framework as never);
      // 找一个含菜单链接的页面产物（图层模式或整视图 HTML 均可能含 <a href>）
      const pages = files.filter((f) => f.path.includes("pages/") || f.path.endsWith("index.html"));
      const hrefs = pages.flatMap((f) => [...f.content.matchAll(/(?<![\w-])href="([^"]+)"/g)].map((m) => m[1]!));
      // 静态文件名链接（xxx.html）必须全被重写；站内跳转目标必须是 hash 形态
      for (const href of hrefs) {
        if (href.endsWith(".html")) {
          expect.fail(`${framework} 产物残留静态文件名链接: href="${href}"`);
        }
      }
      // 若产物烘了 view-xxx.html 同源链接，其 hash 目标必须与 NAV_MAP views 值一致
      const html = files.find((f) => f.path.endsWith("index.html"))!.content;
      const m = html.match(/window\.__WC_NAV_MAP=(\{.*?\});<\/script>/);
      expect(m, `${framework} 根 html 应注入 __WC_NAV_MAP`).toBeTruthy();
      const map = JSON.parse(m![1]) as { views: Record<string, string> };
      const navTargets = Object.values(map.views);
      const siteLinks = hrefs.filter((h) => h.startsWith("#"));
      for (const link of siteLinks) {
        expect(navTargets, `${framework} href="${link}" 必须在 NAV_MAP views 表内`).toContain(link);
      }
    },
  );
});
