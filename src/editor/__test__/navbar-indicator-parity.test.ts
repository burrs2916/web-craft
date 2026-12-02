// @vitest-environment jsdom
/**
 * 编辑区 ↔ 发布端 **导航指示条同形锁**
 *
 * 两端必须用同一套机制画下划线（伪元素 ::after + 渐变背景 + scaleX 过渡），
 * 且激活项判定同源（route 模式 = 指向当前视图的那一项）：
 *   - 发布端：src/codegen/__test__/navbar-indicator.test.ts（锁 HTML 产物）
 *   - 编辑区：本文件（锁 MUI/emotion 真实渲染结果）
 * 两端任一端改口径而另一端没跟上 → 本文件与发布端锁同时红。
 */
import { describe, test, expect, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

const GRADIENT = "linear-gradient(90deg, rgb(252, 211, 77), rgb(239, 159, 39))";

/** 假 store：只提供 renderer 用到的 activeViewId / switchView */
let CURRENT_VIEW = "view_home";
vi.mock("../../store/editorStore", () => {
  const api = {
    getState: () => ({ activeViewId: CURRENT_VIEW, switchView: () => {} }),
    getInitialState: () => ({ activeViewId: CURRENT_VIEW, switchView: () => {} }),
    setState: () => {},
    subscribe: () => () => {},
  };
  const useEditorStore = (sel?: (s: Record<string, unknown>) => unknown) =>
    sel ? sel(api.getInitialState()) : api.getInitialState();
  (useEditorStore as unknown as Record<string, unknown>).getState = api.getState;
  return { useEditorStore };
});

const { NavbarHorizontalRenderer } = await import("../renderers/NavbarHorizontalRenderer");

const NAV_CONFIG: Record<string, unknown> = {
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
};

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(config: Record<string, unknown> = {}): string {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(NavbarHorizontalRenderer, {
        config: { ...NAV_CONFIG, ...config } as never,
        mode: "preview",
      } as never),
    );
  });
  const html = container.innerHTML;
  act(() => root.unmount());
  container.remove();
  return html;
}

/** 收集 emotion 注入的规则：class 名 → 规则文本（累积，跨多次渲染共用） */
const RULE_MAP = new Map<string, string>();
function collectRules(): Map<string, string> {
  const styles = document.head.querySelectorAll("style");
  for (const st of Array.from(styles)) {
    const body = st.textContent ?? "";
    const ruleRe = /\.([A-Za-z0-9_-]+)(::after)?\{([^}]*)\}/g;
    let r: RegExpExecArray | null;
    while ((r = ruleRe.exec(body))) {
      const key = r[1] + (r[2] ?? "");
      const val = r[3];
      RULE_MAP.set(key, (RULE_MAP.get(key) ?? "") + " " + val);
    }
  }
  return RULE_MAP;
}

/** 取每个菜单项：文本 + 其承载元素的 class（带 color / ::after 的那一层） */
function menuItems(html: string): Array<{ text: string; classes: string[] }> {
  const out: Array<{ text: string; classes: string[] }> = [];
  const re = /<div class="([^"]*)"><div class="[^"]*"><p[^>]*>([^<]*)<\/p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    out.push({ text: m[2].trim(), classes: m[1].split(/\s+/) });
  }
  return out;
}

/** 某一项的 emotion 规则（合并它所有 class 的规则文本） */
function rulesOf(item: { classes: string[] }, rules: Map<string, string>): string {
  let out = "";
  for (const c of item.classes) {
    out += (rules.get(c) ?? "") + " " + (rules.get(c + "::after") ?? "");
  }
  return out;
}

describe("编辑区 · 导航指示条（与发布端同形）", () => {
  test("指示条走伪元素 ::after：渐变背景 + scaleX 过渡 + 1px 圆角", () => {
    const html = render();
    const rules = collectRules();
    const afterRules = [...rules.entries()].filter(([k]) => k.endsWith("::after"));
    expect(afterRules.length, "编辑区未生成 ::after 指示条规则").toBeGreaterThan(0);
    const afterText = afterRules.map(([, v]) => v).join(" ");
    expect(afterText).toContain("content:");
    expect(afterText).toContain(GRADIENT);
    expect(afterText).toContain("transition:transform 0.3s ease");
    expect(afterText).toContain("border-radius:1px");
    // 旧的 border-bottom 纯色实现不应再出现
    expect(html).not.toMatch(/border-bottom:\s*2px solid/);
  });

  test("route 模式：激活项跟随当前视图（不是写死的 activeKey）", () => {
    CURRENT_VIEW = "view_home";
    const home = render();
    const homeRules = collectRules();
    const activeHome = menuItems(home).find((it) => rulesOf(it, homeRules).includes("#ef9f27"));
    expect(activeHome?.text, "view_home 页激活的应是 Home").toBe("Home");

    CURRENT_VIEW = "view_projects";
    const projects = render();
    const projRules = collectRules();
    const activeProj = menuItems(projects).find((it) => rulesOf(it, projRules).includes("#ef9f27"));
    expect(activeProj?.text, "view_projects 页激活的应是 Projects").toBe("Projects");
  });

  test("缺 activeMode 但菜单含 page 链接 → 自动按路由高亮（两端同形）", () => {
    CURRENT_VIEW = "view_projects";
    const html = render({ activeMode: undefined });
    const rules = collectRules();
    const active = menuItems(html).find((it) => rulesOf(it, rules).includes("#ef9f27"));
    expect(active?.text, "view_projects 页激活的应是 Projects").toBe("Projects");
  });

  test("菜单全是外部 url → 缺 activeMode 仍按 static（老行为不变）", () => {
    CURRENT_VIEW = "view_projects";
    const allUrl = JSON.stringify([
      { label: "Home", linkType: "url", href: "https://example.com" },
      { label: "Projects", linkType: "url", href: "https://example.com/p" },
    ]);
    const html = render({ activeMode: undefined, menuItems: allUrl });
    const rules = collectRules();
    const active = menuItems(html).find((it) => rulesOf(it, rules).includes("#ef9f27"));
    expect(active?.text).toBe("Home");
  });

  test("静态模式仍按 activeKey 高亮（老行为不变）", () => {
    CURRENT_VIEW = "view_projects";
    const html = render({ activeMode: "static" });
    const rules = collectRules();
    const active = menuItems(html).find((it) => rulesOf(it, rules).includes("#ef9f27"));
    expect(active?.text).toBe("Home");
  });
});
