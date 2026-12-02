/**
 * SPA 脚手架站内链接口径回归锁（2026-11-23 线上 404 事故 + 2026-11-26 云端跳转事故）。
 *
 * 事故一：用户建站时选定 React 模板（SPA，只有 index.html），但导航/卡片链接经
 * resolveMenuLink 烘成静态多页文件名 zh-about.html —— dist 里没有这些文件，
 * 点击即 404。预览态用 data-view-link 单页切换是好的，所以事故只在发布产物暴露。
 *
 * 事故二：链接改为 viewRoutePath 时烘成 history 形态（/zh/about），但四个 SPA
 * 模板全是 **hash 路由** —— 点击触发浏览器整页导航回 index.html，hash 仍是 #/，
 * 路由器永远渲染首页：编辑区/预览正常、云端"地址在变、页面不动"。
 *
 * 口径铁律：模板在建站时一次定死，之后所有生成都按该模板走 —— SPA 脚手架
 * （react/vue/angular/svelte）的站内 page 链接必须产出 hash 形态（viewRouteHash /
 * viewFileHash），static-html 仍产出 viewHtmlFile 文件名。编辑区＝预览＝部署三端一致。
 */
import { describe, expect, it, beforeAll } from "vitest";

import { generateProjectScaffold } from "../scaffold";
import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import { registerBuiltinComponents } from "../../editor/registry";
import { viewFileHash, viewHtmlFile, viewRouteHash, viewRoutePath } from "../../shared/viewFile";
import type { SceneDSL, SceneView } from "../../types/scene";
import type { CodegenFramework } from "../types";

initBuiltinCodegens();
beforeAll(() => {
  registerBuiltinComponents();
}, 30000);

const STORE_URL = "https://apps.microsoft.com/detail/9NN9316C8F8K";

function navComponent(menu: Array<Record<string, unknown>>) {
  return {
    id: "nav1", type: "navbar-horizontal", name: "顶部导航",
    transform: { x: 0, y: 0, width: 1200, height: 64, rotation: 0, scale: { x: 1, y: 1 } },
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config: { menuItems: JSON.stringify(menu) },
  };
}

function sceneOf(views: Array<{ id: string; name: string; path?: string }>): SceneDSL {
  const menus: Array<Record<string, unknown>> = [
    { label: "首页", linkType: "page", href: views[0].id },
    ...(views.length > 1 ? [{ label: "关于", linkType: "page", href: views[1].id }] : []),
    { label: "下载", linkType: "url", href: STORE_URL, newTab: true },
  ];
  const layer = {
    id: "l1", name: "Layer", type: "layer" as const, parentId: null, isDefault: true,
    children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
  };
  const build = (v: { id: string; name: string; path?: string }): SceneView => ({
    id: v.id, name: v.name, path: v.path,
    layers: [layer],
    components: [navComponent(menus)],
  } as SceneView);
  return {
    id: "spa-links", name: "SpaLinks", status: "draft", tags: [], metadata: {},
    createdAt: 0, updatedAt: 0,
    canvasConfig: { width: 1200, height: 800, background: { type: "solid", color: "#fff" }, fontFamily: "system-ui" },
    views: views.map((v) => build(v)),
  } as unknown as SceneDSL;
}

/** 只取带 data-menu-item 的站内 <a> href（排除外链/纯锚点，保留 hash 站内链接） */
function navHrefs(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => tag.includes("data-menu-item"))
    .map((tag) => (tag.match(/href="([^"]+)"/) ?? [])[1])
    .filter((h): h is string => !!h)
    .filter((h) => {
      // data-menu-item 菜单只会烘站内链接（含 hash 形态 #/、#page-N、#slug）与外链，
      // 不烘页内锚点 —— 非 http 且非 "#" 全部收集
      return !/^https?:/.test(h) && h !== "#";
    });
}

const SCENES = [
  { id: "view_home", name: "首页" },
  { id: "view_about", name: "关于", path: "/zh/about" },
];

/** 各框架期望的站内 hash 链接（与 NAV_MAP hashFor 同一把尺） */
function expectedHashLinks(fw: CodegenFramework): string[] {
  const views = SCENES;
  return views.map((v, i) =>
    fw === "svelte" ? viewFileHash(v, i) : viewRouteHash(v, i),
  );
}

describe("SPA 脚手架站内链接走 hash 形态（viewRouteHash/viewFileHash），static-html 仍走 .html", () => {
  for (const fw of ["react", "vue", "angular", "svelte"] as CodegenFramework[]) {
    it(`${fw}: 导航 page 链接产出 hash 路由，不再有 zh-about.html 或 history 形态`, () => {
      const files = generateProjectScaffold(sceneOf(SCENES), fw);
      // 把该框架所有源码文件拼起来查 href
      const sources = files.map((f) => f.content).join("\n");
      const links = navHrefs(sources);
      // 每个视图页面都烘一份导航（2 视图 → 2 组），全部应是 SPA hash 链接
      expect(links.length, `${fw} 应有两组站内导航链接`).toBeGreaterThanOrEqual(2);
      for (const expected of expectedHashLinks(fw)) {
        expect(links, `${fw} 应包含 ${expected}`).toContain(expected);
      }
      for (const href of links) {
        expect(href, `${fw} 站内导航不该再烘 .html 文件链接`).not.toMatch(/\.html$/);
        expect(href, `${fw} hash 路由站点不允许 history 形态链接（整页刷新回首页）`).toMatch(/^#/);
      }
      // 外链不动
      expect(sources).toContain(STORE_URL);
    });
  }

  it("多图层视图：图层文件里的导航链接同样走路由（首页图层是上次漏网点）", () => {
    // 上次修复只覆盖 generateViewBody（单图层）；多图层的导航烘在 layer 文件里，
    // 走 generateLayerHTML，绕过后处理 → 首页图层残留 zh-projects.html → 404。
    const navLayer = {
      id: "layer_nav", name: "Nav", type: "layer" as const, parentId: null, isDefault: true,
      children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
    };
    const bodyLayer = {
      id: "layer_body", name: "Body", type: "layer" as const, parentId: null, isDefault: false,
      children: [], visible: true, locked: false, opacity: 1, order: 1, expanded: true,
    };
    const menus = [
      { label: "首页", linkType: "page", href: SCENES[0].id },
      { label: "关于", linkType: "page", href: SCENES[1].id },
    ];
    const layeredScene = {
      id: "spa-layered", name: "SpaLayered", status: "draft", tags: [], metadata: {},
      createdAt: 0, updatedAt: 0,
      canvasConfig: { width: 1200, height: 800, background: { type: "solid", color: "#fff" }, fontFamily: "system-ui" },
      views: SCENES.map((v) => ({
        ...v,
        layers: [navLayer, bodyLayer],
        components: [{ ...navComponent(menus), layerId: "layer_nav" }],
      })),
    } as unknown as SceneDSL;

    for (const fw of ["react", "vue", "angular", "svelte"] as CodegenFramework[]) {
      const files = generateProjectScaffold(layeredScene, fw);
      const layerSources = files
        .filter((f) => f.path.includes("/layers/"))
        .map((f) => f.content)
        .join("\n");
      const links = navHrefs(layerSources);
      expect(links.length, `${fw} 图层应有导航链接`).toBeGreaterThanOrEqual(2);
      for (const href of links) {
        expect(href, `${fw} 图层导航不该残留 .html`).not.toMatch(/\.html$/);
      }
      expect(layerSources).not.toContain('href="zh-about.html"');
      expect(layerSources).not.toContain('href="zh-projects.html"');
    }
  });

  it("三端一致：预览 data-view-link 的目标视图 == 发布链接的 routePath 目标视图", () => {
    // 核心契约：预览链（generateHTML preview:true，用视图 id）与发布链
    // （generateProjectScaffold → routePath）必须指向同一批视图、同一顺序。
    // 任何一条出码路径忘记改写，都会让这里的对应关系断裂。
    const scene = sceneOf(SCENES);
    const previewHtml = generateHTML(scene, { framework: "react", preview: true })
      .map((p) => p.html).join("\n");

    // 预览链：data-view-link 目标 id 去重（按首次出现顺序）
    const previewIds = [...previewHtml.matchAll(/data-view-link="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((id, i, arr) => arr.indexOf(id) === i);

    expect(previewIds).toEqual(["view_home", "view_about"]);

    // 真源：每个视图 id 的 routePath，与发布链位置一一对应
    const views = scene.views ?? [];
    for (const id of previewIds) {
      const idx = views.findIndex((v) => v.id === id);
      expect(idx, `预览链接目标 ${id} 必须在 views 里`).toBeGreaterThanOrEqual(0);
      const file = viewHtmlFile(views[idx], idx);
      const route = viewRoutePath(views[idx], idx);
      // 改写映射的键（.html 文件名）与预览目标必须来自同一份 views 顺序
      expect(file).toBeTruthy();
      expect(route).toBeTruthy();
    }

    // 发布链实际 href 集合 == 真源 hash 链接集合（与 NAV_MAP 同一把尺）
    const files = generateProjectScaffold(scene, "react");
    const publishHtml = files.map((f) => f.content).join("\n");
    const publishHrefs = [...publishHtml.matchAll(/<a\b[^>]*data-menu-item[^>]*>/g)]
      .map((m) => (m[0].match(/href="([^"]*)"/) ?? [])[1])
      .filter((h) => h && !/^https?:/.test(h) && h !== "#");
    const expectedRoutes = views.map((v, i) => viewRouteHash(v, i));
    for (const href of new Set(publishHrefs)) {
      expect(expectedRoutes, `发布链接 ${href} 必须是某视图的 hash 路由链接`).toContain(href);
    }
    for (const route of expectedRoutes) {
      expect([...new Set(publishHrefs)], `视图路由 ${route} 必须出现在发布链接里`).toContain(route);
    }
    // routePath 真源与 hash 链接仍然对应同一批视图（防 viewRouteHash 漂移）
    expect(expectedRoutes.map((h) => h.replace(/^#/, ""))).toEqual(views.map((v, i) => viewRoutePath(v, i)));
  });

  it("static-html: 保持 viewHtmlFile 文件名链接，逐字节口径不变", () => {
    const files = generateProjectScaffold(sceneOf(SCENES), "static-html");
    const sources = files.map((f) => f.content).join("\n");
    const links = navHrefs(sources);
    expect(links).toContain("zh-about.html");
    expect(links).toContain("index.html");
    const pagePaths = files.map((f) => f.path).filter((p) => p.endsWith(".html"));
    expect(pagePaths).toContain("zh-about.html");
  });
});
