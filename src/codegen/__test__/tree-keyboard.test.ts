import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

/**
 * 发布端键盘/ARIA 契约（P2-⑤ 收尾）：
 * 编辑区模型（TreeRenderer/TreeMenuRenderer onTreeKeyDown）已验证，本组锁定发布端两棵
 * 「有完整运行时交互」的树（tree / tree-menu）同步落地：
 *   - 焦点恒在容器（role="tree" tabindex=0），aria-activedescendant 跟随选中；
 *   - ArrowDown/Up 在可见项中移动，ArrowRight 展开/进入，ArrowLeft 折叠/回父；
 *   - Enter/Space 与点击同判据（独占动作优先）。
 * 其余树变体（勾选/搜索/拖拽/虚拟/表格）点击语义被占用，逐个评估后再接。
 */
const render = (type: string, config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type, name: "n",
    transform: createDefaultTransform({ x: 0, y: 0, width: 240, height: 360 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "A", children: [{ label: "A-1" }] },
        { label: "B" },
      ]),
      ...config,
    },
  };
  return getCodegen(type)!(comp, sink as never);
};

describe("发布端键盘导航契约（tree / tree-menu）", () => {
  test("① tree 静态模式：keydown 挂容器 + 全键位 + 可见项推导", () => {
    const html = render("tree", {});
    expect(html, "容器应监听 keydown").toContain("addEventListener('keydown'");
    expect(html, "应支持上下移动").toContain("'ArrowDown'");
    expect(html, "应支持折叠/回父").toContain("'ArrowLeft'");
    expect(html, "方向键应阻断默认滚动").toContain("e.preventDefault()");
    // 可见项按「祖先 -kids 容器是否展开」推导（嵌套 DOM 特有；menu 是扁平结构不需要）
    expect(html, "应有可见项推导").toContain("function visibleItems");
    expect(html, "可见项过滤折叠容器").toContain("is-open");
  });

  test("② tree 静态模式：Enter/Space 与点击同判据（共用 activate）", () => {
    const html = render("tree", {});
    expect(html, "点击与键盘应共用 activate").toContain("function activate(");
    expect(html, "键盘 Enter/Space 走 activate").toContain("case 'Enter': case ' ':");
    expect(html, "activate 内独占动作优先").toContain("if (fire(lbl)) return;");
  });

  test("③ tree 静态模式：ARIA 跟随（is-sel ↔ aria-selected ↔ aria-activedescendant）", () => {
    const html = render("tree", {});
    expect(html, "选中应同步 aria-selected").toContain("setAttribute('aria-selected'");
    expect(html, "容器应维护 aria-activedescendant").toContain("aria-activedescendant");
    expect(html, "展开切换应同步 aria-expanded").toContain("setAttribute('aria-expanded'");
  });

  test("④ tree 接口模式：JS buildNode 补齐 ARIA + 链接透传（此前 normalize 丢 href/linkType/target）", () => {
    const api = render("tree", { apiUrl: "/api/tree", dataMode: "api" });
    expect(api, "API normalize 应保留 href").toContain("raw.href != null");
    expect(api, "API normalize 应保留 linkType").toContain("raw.linkType != null");
    expect(api, "API normalize 应保留 target").toContain("raw.target != null");
    expect(api, "JS buildNode 应有 treeitem 角色").toContain('role="treeitem"');
    expect(api, "JS buildNode 应有 aria-selected").toContain("aria-selected=");
    expect(api, "JS buildNode 应有节点 id（activedescendant 指向它）").toContain("'-node-'");
    expect(api, "API 链接折算应存在（已收口到共享 resolveNodeLink2）").toContain("function resolveNodeLink2(");
    expect(api, "API fire 应存在（动作可执行）").toContain("function fire(");
  });

  test("⑤ tree 接口模式：keydown 只绑一次（poll 重建不叠加监听）", () => {
    const api = render("tree", { apiUrl: "/api/tree", dataMode: "api" });
    expect(api, "应有绑定守卫").toContain("el.__kb");
    expect(api, "守卫内才 addEventListener").toContain("__kb = true");
  });

  test("⑥ tree-menu：keydown 挂容器 + activate 共用 + aria-activedescendant 跟随", () => {
    const html = render("tree-menu", {});
    expect(html, "容器应监听 keydown").toContain("addEventListener('keydown'");
    expect(html, "点击与键盘应共用 activate").toContain("function activate(");
    expect(html, "键盘 Enter/Space 走 activate").toContain("case 'Enter': case ' ':");
    expect(html, "aria-activedescendant 应跟随选中").toContain("'aria-activedescendant'");
    // menu 扁平结构：可见项 = 容器内全部 .it（折叠子项不在 DOM），不需要 visibleItems
    expect(html, "menu 不需要 visibleItems（扁平结构）").not.toContain("function visibleItems");
  });

  test("⑦ 禁用树不接键盘（与点击同一短路）", () => {
    const off = render("tree", { disabled: true });
    expect(off, "禁用应短路交互脚本").toContain("if (true) return;");
    const menuOff = render("tree-menu", { disabled: true });
    expect(menuOff, "menu 禁用应短路 keydown").toContain("if (DISABLED) return;");
  });
});
