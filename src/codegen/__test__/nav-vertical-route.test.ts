/**
 * navbar（垂直）/ sidebar-menu 路由感知激活锁（P2-1）
 *
 * 背景：navbarHorizontal 已有 activeMode route 高亮（navbar-indicator.test.ts），
 * 但 navbar（垂直）与 sidebar-menu 的激活判定仍只有 static activeIndex/activeKey
 * —— 反推多页站发布后每一页都把「首页」钉死高亮。本锁锁住：
 *   ① 菜单含站内 page 链接 → 自动 route 模式，激活项跟随当前视图；
 *   ② 显式 activeMode:"static" 零回归（老行为不变）；
 *   ③ 菜单全外部 url → static 零回归。
 */
import { describe, expect, it } from "vitest";
import { generateHTML } from "../engine";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

const PAGES_MENU = JSON.stringify([
  { label: "Home", linkType: "page", href: "view_home" },
  { label: "Projects", linkType: "page", href: "view_projects" },
]);
const URL_MENU = JSON.stringify([
  { label: "Home", linkType: "url", href: "https://example.com" },
  { label: "Projects", linkType: "url", href: "https://example.com/p" },
]);

const MENU_ACTIVE_COLOR = "#ef9f27";

function sceneWith(compType: string, navConfig: Record<string, unknown>, views: string[]): SceneDSL {
  const canvasConfig = { ...DEFAULT_CANVAS_CONFIG, width: 1200, height: 600 };
  return {
    id: "nav-vertical-route",
    name: "导航路由激活",
    status: "draft",
    tags: [],
    metadata: {},
    canvasConfig,
    views: views.map((id) => ({
      id,
      name: id,
      components: [
        {
          id: "c1",
          type: compType,
          name: "导航",
          transform: createDefaultTransform({ x: 0, y: 0, width: 240, height: 600 }),
          config: {
            menuItems: PAGES_MENU,
            menuColor: "#9ca3af",
            menuActiveColor: MENU_ACTIVE_COLOR,
            ...navConfig,
          },
          children: [],
          layerId: "L1",
          zIndex: 1,
          locked: false,
          visible: true,
        },
      ],
      layers: [],
      canvasConfig,
    })),
    createdAt: 0,
    updatedAt: 0,
  };
}

function htmlOf(scene: SceneDSL, viewId: string): string {
  const page = generateHTML(scene, { framework: "static-html", preview: false }).find((p) => p.viewId === viewId);
  expect(page, `未生成视图 ${viewId}`).toBeDefined();
  return page!.html;
}

// navbar 的 <a> 不带 data-menu-item（只有 sidebar 带）；场景页只有导航组件，按全部 <a> 锚点匹配
function menuAnchors(html: string): string[] {
  return [...html.matchAll(/<a [^>]*href="[^"]*"[^>]*>/g)].map((m) => m[0]);
}
function isActiveAnchor(tag: string): boolean {
  return tag.includes(`color: ${MENU_ACTIVE_COLOR}`) || tag.includes(`color:${MENU_ACTIVE_COLOR}`);
}
function activeAnchors(html: string): string[] {
  return menuAnchors(html).filter(isActiveAnchor);
}

describe.each(["navbar", "sidebar-menu"] as const)("导航路由激活 · %s", (compType) => {
  it("缺 activeMode 但菜单含站内 page 链接 → 自动 route，激活项跟随当前视图", () => {
    const scene = sceneWith(compType, {}, ["view_home", "view_projects"]);
    const home = htmlOf(scene, "view_home");
    const projects = htmlOf(scene, "view_projects");
    // 每页恰一个激活项
    expect(activeAnchors(home).length).toBe(1);
    expect(activeAnchors(projects).length).toBe(1);
    // view_projects 页激活的是 Projects，不是 Home（activeIndex 默认 0 的老 bug）
    const items = menuAnchors(projects);
    expect(items.length).toBe(2);
    expect(isActiveAnchor(items[0])).toBe(false);
    expect(isActiveAnchor(items[1])).toBe(true);
  });

  it("显式 activeMode:static 零回归：仍按 activeIndex 高亮", () => {
    const scene = sceneWith(compType, { activeMode: "static" }, ["view_home", "view_projects"]);
    const projects = htmlOf(scene, "view_projects");
    const items = menuAnchors(projects);
    expect(isActiveAnchor(items[0])).toBe(true);
    expect(isActiveAnchor(items[1])).toBe(false);
  });

  it("菜单全外部 url → static 零回归", () => {
    const scene = sceneWith(compType, { menuItems: URL_MENU }, ["view_home", "view_projects"]);
    const projects = htmlOf(scene, "view_projects");
    const items = menuAnchors(projects);
    expect(isActiveAnchor(items[0])).toBe(true);
    expect(isActiveAnchor(items[1])).toBe(false);
  });
});
