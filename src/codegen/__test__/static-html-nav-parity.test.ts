/**
 * S3-B 回归锁（2026-11-16 云端 404 事故）。
 *
 * 事故：static-html 脚手架把子页写进 `pages/` 子目录（自己拼 `pages/${fileName}.html`），
 * 而导航链接由 `viewPageHref` 烘成根级 `zh-projects.html` —— 链接指向的文件不存在，
 * 部署到 Nginx 后点导航必 404。本地 preview.html 是 hash 切视图的单页，掩盖了断链。
 *
 * 功能层修复（不是把前缀改过来了事）：
 *   - 页面文件路径改消费 `shared/viewFile.ts::viewHtmlFile`，与链接端（`viewPageHref`）
 *     **同一把尺**，`ViewScaffold.path` 由 scene.views 参数化透传；
 *   - 布局收敛为根级平铺 —— 所有页面同目录，相对链接对每个宿主页一致成立；
 *   - 视图改名 / 改 path → 文件名与导航 href 同步联动（本文件锁死这条联动）。
 *
 * 锁四件事：
 *   ① 导航 href ↔ scaffold 文件清单一一对应（每个站内链接都有真实文件）；
 *   ② 子页面内部导航同样成立（平铺后相对路径天然正确）；
 *   ③ 视图改 path → 文件名与链接同步变（参数化派生，不写死）；
 *   ④ 无 path 的中文视图走 legacy 同尺（`首页.html`，与 engine 发布链一致）。
 */
import { describe, expect, it, beforeAll } from "vitest";

import { generateProjectScaffold } from "../scaffold";
import { initBuiltinCodegens } from "../components";
import { registerBuiltinComponents } from "../../editor/registry";
import type { SceneDSL, SceneView } from "../../types/scene";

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

function textComponent(id: string, content: string) {
  return {
    id, type: "text", name: id,
    transform: { x: 100, y: 200, width: 400, height: 60, rotation: 0, scale: { x: 1, y: 1 } },
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config: { content },
  };
}

function sceneOf(views: Array<{ id: string; name: string; path?: string }>): SceneDSL {
  const menus: Array<Record<string, unknown>> = [
    { label: "首页", linkType: "page", href: views[0].id },
    ...(views.length > 1 ? [{ label: "子页", linkType: "page", href: views[1].id }] : []),
    { label: "下载", linkType: "url", href: STORE_URL, newTab: true },
  ];
  const layer = {
    id: "l1", name: "Layer", type: "layer" as const, parentId: null, isDefault: true,
    children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
  };
  const build = (v: { id: string; name: string; path?: string }, i: number): SceneView => ({
    id: v.id, name: v.name, path: v.path,
    layers: [layer],
    components: [
      navComponent(menus),
      textComponent(`t${i}`, `${v.name} 内容`),
    ],
  } as SceneView);
  return {
    id: "nav-parity", name: "NavParity", status: "draft", tags: [], metadata: {},
    createdAt: 0, updatedAt: 0,
    canvasConfig: { width: 1200, height: 800, background: { type: "solid", color: "#101018" }, fontFamily: "system-ui" },
    views: views.map(build),
  } as unknown as SceneDSL;
}

function scaffoldFiles(scene: SceneDSL) {
  return generateProjectScaffold(scene, "static-html");
}

/** 站内链接 = 带 data-menu-item 的 <a> 的 href（属性顺序无关），排除外链与锚点 */
function navHrefs(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => tag.includes("data-menu-item"))
    .map((tag) => (tag.match(/href="([^"]+)"/) ?? [])[1])
    .filter((h): h is string => !!h)
    .filter((h) => !/^https?:/.test(h) && !h.startsWith("#"));
}

describe("S3-B · static-html 导航链接 ↔ 页面文件 同尺联动", () => {
  it("① 每个 data-menu-item 站内 href 都有真实文件，且子页不再进 pages/ 目录", () => {
    const scene = sceneOf([
      { id: "view_home", name: "首页" },
      { id: "view_projects", name: "项目", path: "/zh/projects" },
    ]);
    const files = scaffoldFiles(scene);
    const paths = new Set(files.map((f) => f.path));
    const pages = files.filter((f) => f.path.endsWith(".html") && f.path !== "index.html");

    expect(pages.map((p) => p.path)).toEqual(["zh-projects.html"]);

    for (const f of files.filter((x) => x.path.endsWith(".html"))) {
      for (const href of navHrefs(f.content)) {
        expect(paths.has(href), `文件 ${f.path} 的导航链接 ${href} 没有对应产物文件`).toBe(true);
      }
    }
    // 外链照常保留
    expect(files.find((f) => f.path === "index.html")!.content).toContain(`href="${STORE_URL}"`);
  });

  it("② 子页面内部导航同样成立（平铺后相对路径对每个宿主页一致）", () => {
    const scene = sceneOf([
      { id: "view_home", name: "首页" },
      { id: "view_about", name: "关于", path: "/zh/about" },
    ]);
    const files = scaffoldFiles(scene);
    const paths = new Set(files.map((f) => f.path));
    const sub = files.find((f) => f.path === "zh-about.html")!;
    expect(sub).toBeTruthy();
    for (const href of navHrefs(sub.content)) {
      expect(paths.has(href), `子页内导航 ${href} 没有对应文件`).toBe(true);
    }
    // 子页引用的 CSS/JS 全部存在且不再是 ../ 升级路径
    const refs = [...sub.content.matchAll(/(?:href|src)="((?:assets)[^"]+)"/g)].map((m) => m[1]);
    for (const r of refs) {
      expect(paths.has(r), `子页引用 ${r} 不在文件清单`).toBe(true);
    }
    expect(sub.content).not.toContain('"../');
  });

  it("③ 视图改 path → 文件名与导航 href 同步联动（参数化派生，不写死）", () => {
    const before = sceneOf([
      { id: "view_home", name: "首页" },
      { id: "view_projects", name: "项目", path: "/zh/projects" },
    ]);
    const filesA = scaffoldFiles(before);
    expect(filesA.some((f) => f.path === "zh-projects.html")).toBe(true);

    const after = sceneOf([
      { id: "view_home", name: "首页" },
      { id: "view_projects", name: "项目", path: "/en/portfolio" },
    ]);
    const filesB = scaffoldFiles(after);
    expect(filesB.some((f) => f.path === "zh-projects.html")).toBe(false);
    expect(filesB.some((f) => f.path === "en-portfolio.html")).toBe(true);
    // 导航链接跟着同一个 slug 走
    const indexPage = filesB.find((f) => f.path === "index.html")!;
    expect(navHrefs(indexPage.content)).toContain("en-portfolio.html");
  });

  it("④ 无 path 中文视图走 legacy 同尺：文件名 = 导航 href = engine 发布链口径", () => {
    const scene = sceneOf([
      { id: "view_home", name: "首页" },
      { id: "view_intro", name: "产品介绍" },
    ]);
    const files = scaffoldFiles(scene);
    const paths = new Set(files.map((f) => f.path));
    expect(paths.has("产品介绍.html")).toBe(true);
    const indexPage = files.find((f) => f.path === "index.html")!;
    expect(navHrefs(indexPage.content)).toContain("产品介绍.html");
  });
});
