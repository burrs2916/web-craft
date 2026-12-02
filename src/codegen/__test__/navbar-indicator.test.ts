/**
 * navbar 指示条契约锁（渐变下划线 + 路由感知激活 + 滑动过渡）
 *
 * 背景：参考站 biosphere-static 的导航激活态是
 *   `.nav-link.active::after { background: linear-gradient(90deg,#fcd34d,#ef9f27); height:2px; border-radius:1px }`
 * 且激活项由路由决定。反推时这条装饰信号只存在于**伪元素**上，
 * 只采元素自身 computed style 会整段丢失（"下划线不见了"）。
 *
 * 本锁锁住发布端三件事：
 *   ① 渐变指示条真的以伪元素渲出来（不是 border-bottom 纯色）；
 *   ② activeMode:"route" 时激活项跟随**当前视图**，不是写死的 activeKey；
 *   ③ 指示条带 scaleX 过渡 —— 激活项切换时是"滑"过去的，不是瞬切。
 */
import { describe, expect, it } from "vitest";
import { generateHTML } from "../engine";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

const GRADIENT = "linear-gradient(90deg, rgb(252, 211, 77), rgb(239, 159, 39))";

function sceneWith(navConfig: Record<string, unknown>, views: Array<{ id: string; path?: string }>): SceneDSL {
  const canvasConfig = { ...DEFAULT_CANVAS_CONFIG, width: 1200, height: 600 };
  return {
    id: "nav-ind",
    name: "导航指示条",
    status: "draft",
    tags: [],
    metadata: {},
    canvasConfig,
    views: views.map((v) => ({
      id: v.id,
      name: v.id,
      ...(v.path ? { path: v.path } : {}),
      components: [
        {
          id: "c1",
          type: "navbar-horizontal",
          name: "导航",
          transform: createDefaultTransform({ x: 0, y: 0, width: 1200, height: 56 }),
          config: {
            menuItems: JSON.stringify([
              { label: "Home", linkType: "page", href: "view_home" },
              { label: "Projects", linkType: "page", href: "view_projects" },
            ]),
            menuColor: "#9ca3af",
            menuActiveColor: "#ef9f27",
            indicatorEnabled: true,
            indicatorWidth: 2,
            indicatorGradientEnabled: true,
            indicatorGradient: GRADIENT,
            activeKey: "0",
            activeMode: "route",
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

describe("navbar · 渐变指示条 + 路由感知激活", () => {
  it("指示条以伪元素渲染（渐变背景 + 过渡），不是 border-bottom 纯色", () => {
    const html = htmlOf(sceneWith({}, [{ id: "view_home" }]), "view_home");
    expect(html).toContain(".wc-nav-item::after");
    expect(html).toContain("background:var(--ind-bg");
    expect(html).toContain("transition:transform .3s ease");
    expect(html).toContain("border-radius:1px");
    // 旧的 border-bottom 实现不应再出现
    expect(html).not.toMatch(/border-bottom:\s*2px solid/);
  });

  it("渐变与粗细按 config 落到 CSS 变量上", () => {
    const html = htmlOf(sceneWith({}, [{ id: "view_home" }]), "view_home");
    expect(html).toContain(`--ind-bg:${GRADIENT}`);
    expect(html).toContain("--ind-w:2px");
  });

  it("route 模式：激活项跟随当前视图，而不是写死的 activeKey", () => {
    const scene = sceneWith({}, [{ id: "view_home" }, { id: "view_projects" }]);
    const home = htmlOf(scene, "view_home");
    const projects = htmlOf(scene, "view_projects");
    // activeKey 恒为 "0"，但 route 模式下激活项必须随视图变
    expect(home).toContain('class="wc-nav-item wc-nav-active"');
    expect(projects).toContain('class="wc-nav-item wc-nav-active"');
    // 两页各只有一个激活项（只数 class 属性，CSS 规则里也含 wc-nav-active 字样）
    for (const html of [home, projects]) {
      expect((html.match(/class="wc-nav-item wc-nav-active"/g) ?? []).length).toBe(1);
    }
    // view_projects 页激活的是第二项（Projects），不是第一项
    const items = [...projects.matchAll(/<a[^>]*data-menu-item[^>]*>/g)].map((m) => m[0]);
    expect(items.length).toBe(2);
    expect(items[0]).not.toContain("wc-nav-active");
    expect(items[1]).toContain("wc-nav-active");
  });

  it("缺 activeMode 但菜单含站内 page 链接 → 自动按路由高亮（老数据不再钉死首页）", () => {
    const scene = sceneWith({ activeMode: undefined }, [{ id: "view_home" }, { id: "view_projects" }]);
    const projects = htmlOf(scene, "view_projects");
    const items = [...projects.matchAll(/<a[^>]*data-menu-item[^>]*>/g)].map((m) => m[0]);
    expect(items.length).toBe(2);
    expect(items[0]).not.toContain("wc-nav-active");
    expect(items[1]).toContain("wc-nav-active");
  });

  it("菜单全是外部 url → 缺 activeMode 仍按 static（零回归）", () => {
    const allUrl = JSON.stringify([
      { label: "Home", linkType: "url", href: "https://example.com" },
      { label: "Projects", linkType: "url", href: "https://example.com/p" },
    ]);
    const scene = sceneWith({ activeMode: undefined, menuItems: allUrl }, [
      { id: "view_home" }, { id: "view_projects" },
    ]);
    const projects = htmlOf(scene, "view_projects");
    const items = [...projects.matchAll(/<a[^>]*data-menu-item[^>]*>/g)].map((m) => m[0]);
    expect(items[0]).toContain("wc-nav-active");
    expect(items[1]).not.toContain("wc-nav-active");
  });

  it("静态模式仍按 activeKey 高亮（老行为不变）", () => {
    const scene = sceneWith({ activeMode: "static" }, [{ id: "view_home" }, { id: "view_projects" }]);
    const projects = htmlOf(scene, "view_projects");
    const items = [...projects.matchAll(/<a[^>]*data-menu-item[^>]*>/g)].map((m) => m[0]);
    expect(items[0]).toContain("wc-nav-active");
    expect(items[1]).not.toContain("wc-nav-active");
  });

  it("关闭下划线时不注入指示条结构（老行为不变）", () => {
    const html = htmlOf(sceneWith({ indicatorEnabled: false }, [{ id: "view_home" }]), "view_home");
    expect(html).not.toContain("wc-nav-item::after{");
    expect(html).not.toContain("--ind-bg:");
  });
});

describe("navbar · 单页反推时站内 page 链接不产生死链", () => {
  const menu = JSON.stringify([
    { label: "Home", linkType: "page", href: "view_home" },
    { label: "Projects", linkType: "page", href: "view_projects", sourceUrl: "/projects" },
    { label: "About", linkType: "page", href: "view_about", sourceUrl: "/about" },
  ]);

  it("目标视图缺失 → 回退源站真实 URL + data-wc-missing-view 标记", () => {
    const html = htmlOf(sceneWith({ menuItems: menu, activeMode: "static" }, [{ id: "view_home" }]), "view_home");
    expect(html).toContain('href="/projects"');
    expect(html).toContain('data-wc-missing-view="view_projects"');
    expect(html).toContain('href="/about"');
    const items = [...html.matchAll(/<a[^>]*data-menu-item[^>]*>/g)].map((m) => m[0]);
    expect(items.filter((a) => a.includes('href="#"')).length).toBe(0);
  });

  it("目标视图已生成 → 按视图文件名出码，回退与标记都不介入", () => {
    const scene = sceneWith({ menuItems: menu, activeMode: "static" }, [
      { id: "view_home" }, { id: "view_projects" }, { id: "view_about" },
    ]);
    const html = htmlOf(scene, "view_home");
    expect(html).toContain(".html");
    expect(html).not.toContain("data-wc-missing-view");
    expect(html).not.toContain('href="/projects"');
  });
});
