import { describe, test, expect } from "vitest";
import { virtualSliceHeights } from "../../editor/data/tableData";

import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// ── 极简 DOM 桩（tree-multiple-clickprobe 同款） ──
class FakeClassList {
  private set = new Set<string>();
  add(c: string) { this.set.add(c); }
  remove(c: string) { this.set.delete(c); }
  toggle(c: string): boolean {
    if (this.set.has(c)) { this.set.delete(c); return false; }
    this.set.add(c); return true;
  }
  contains(c: string) { return this.set.has(c); }
}
class FakeEl {
  attrs: Record<string, string> = {};
  classList = new FakeClassList();
  listeners: Record<string, Array<(e: any) => void>> = {};
  children: FakeEl[] = [];
  style: Record<string, string> = {};
  html = "";
  scrollTop = 0;
  clientHeight = 200;
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  getAttribute(k: string) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k: string) { delete this.attrs[k]; }
  addEventListener(t: string, fn: (e: any) => void) { (this.listeners[t] ||= []).push(fn); }
  appendChild(el: FakeEl) { this.children.push(el); }
  set innerHTML(v: string) { this.html = v; this.children = []; }
  get innerHTML() { return this.html; }
  querySelector(_sel: string): FakeEl | null { return null; }
  querySelectorAll(_sel: string): FakeEl[] { return []; }
  contains(el: FakeEl): boolean {
    if (this === el) return true;
    return this.children.some((c) => c.contains(el));
  }
}

const render = (type: string, config: Record<string, unknown>): string => {
  const sink: any = { pageScripts: [], pageStyles: [] };
  const comp: any = {
    id: "c1", type, name: "t",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "root0", children: [{ label: "a" }, { label: "b" }] },
        { label: "root1", children: [{ label: "c" }] },
      ]),
      ...config,
    },
  };
  return getCodegen(type)!(comp, sink as never);
};

const evalScript = (html: string, root: FakeEl, extraDoc: Record<string, unknown> = {}) => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const script = scripts.find((s) => s.includes("document.getElementById"));
  expect(script, "应存在交互脚本").toBeTruthy();
  const doc: any = {
    getElementById: () => root,
    createElement: (t: string) => new FakeEl(t),
    createEvent: () => ({ initCustomEvent() {} }),
    CustomEvent: class { constructor(_t: string, _o?: any) {} },
    addEventListener() {},
    ...extraDoc,
  };
  const win: any = { open() {}, location: { href: "" }, requestAnimationFrame: (f: () => void) => f(), addEventListener() {} };
  new Function("document", "window", script!)(doc, win);
  return script!;
};

describe("虚拟滚动全变体铺开·扁平/视觉组（icon/badge/rich/menu/select，2026-10-19 Round C）", () => {
  test("① tree-icon 虚拟产物：内核标记齐备 + eval 首渲出窗口", () => {
    const html = render("tree-icon", { virtual: true, virtualRowHeight: 30, overscan: 4 });
    expect(html).toContain("var ROW_H = 30");
    expect(html).toContain("var OVERSCAN = 4");
    expect(html).toContain("__wMeasure");
    expect(html).toContain("paintRows");
    expect(html).toContain("__focusKey"); // 键盘导航（CUR_ROWS 模型）
    expect(html).toContain("__padTop"); // 占位守恒
    const root = new FakeEl("div");
    evalScript(html, root);
    expect(root.innerHTML, "首渲应产出窗口行（含占位与 data-key）").toContain('data-key="0"');
    expect(root.innerHTML).toContain("height:");
  });

  test("② tree-rich 虚拟产物：__hOf 变高块 + desc 行高锁定", () => {
    const html = render("tree-rich", { virtual: true, descGap: 4, descColumns: true });
    expect(html).toContain("function __hOf");
    expect(html).toContain("RICH_COLS = true");
    expect(html).toContain("RICH_GAP = 4");
    expect(html).toContain("-desc{height:18px;line-height:18px");
    const root = new FakeEl("div");
    evalScript(html, root);
    expect(root.innerHTML).toContain('data-key="0"');
  });

  test("③ tree-menu 虚拟产物：旧键盘换 CUR_ROWS 模型 + renderNow 窗口化", () => {
    const html = render("tree-menu", { virtual: true });
    expect(html).toContain("__flattenM");
    expect(html).toContain("buildRowM");
    expect(html).toContain("__focusKey");
    expect(html, "旧键盘（可见项模型）应被门控掉").not.toContain("items[clamp(n)]");
    expect(html, "itemHeight 应成为 ROW_H").toContain("var ROW_H = 36");
    const root = new FakeEl("div");
    evalScript(html, root);
    expect(root.innerHTML, "renderNow 窗口化首渲").toContain('data-key="0"');
    // 非虚拟：旧键盘保留、无虚拟内核
    const nv = render("tree-menu", {});
    expect(nv).toContain("items[clamp(n)]");
    expect(nv).not.toContain("__flattenM");
  });

  test("④ tree-select 虚拟产物：OB 滚动容器 + 委托 + 延迟挂监听", () => {
    const html = render("tree-select", { virtual: true, virtualRowHeight: 32 });
    // 2026-10-22 预览态 bug 2 修复：OB 滚动容器加 overscroll-behavior:contain（滚到边界
    // 切断 wheel 向页面的链条，否则页面滚动 → scroll 监听关浮层 → 闪退）——有意产物变化，
    // 显式登记为新形状。与 table 虚拟滚动容器、.uid-panel 同款约定。
    // 2026-10-23 滚动条隐藏（用户实测右侧滑条碍眼）：OB 追加 scrollbar-width:none（可滚但隐轨道）。
    expect(html).toContain("-ob{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;");
    expect(html, "OB 应隐藏 WebKit 滚动条").toContain("-ob::-webkit-scrollbar{display:none;}");
    expect(html).toContain("-opt{height:32px");
    expect(html).toContain("function __wAttach");
    expect(html).toContain("var OB = null");
    // 2026-10-21 方案 A：OKB 声明公共化（虚拟/非虚拟共用确定按钮常驻结构），虚拟段不再单独声明；
    // 2026-10-21 P0-4 键盘导航：CUR_ROWS（可见行导航模型）一并进公共声明 —— 有意产物变化，显式登记
    expect(html).toContain("var OPTS = null, OKB = null, CUR_ROWS = [];");
    const root = new FakeEl("div");
    evalScript(html, root); // 初始只 refreshLabel，浮层未开不触 paintRows
    // 非虚拟：无 OB 结构
    const nv = render("tree-select", {});
    expect(nv).not.toContain("-ob{overflow-y:auto}");
    expect(nv, "非虚拟不得产 __wAttach（内核整段门控）").not.toContain("__wAttach");
  });

  test("⑤ 五类型非虚拟产物不得含虚拟内核定义（门控零泄漏；render 内死分支调用点无害）", () => {
    for (const t of ["tree-icon", "tree-badge", "tree-rich", "tree-menu", "tree-select"]) {
      const nv = render(t, {});
      expect(nv, `${t} 非虚拟不应有窗口化内核定义`).not.toContain("function __wMeasure");
      expect(nv, `${t} 非虚拟不应有 paintRows 定义`).not.toContain("function paintRows");
      expect(nv, `${t} 非虚拟不应有 __wAttach`).not.toContain("__wAttach");
    }
  });
});

describe("两端切片数学一致性（virtualSliceHeights ↔ 发布端 treeWindowRuntime 同口径）", () => {
  test("变高切片：padTop + 窗口 + padBottom = totalH（占位守恒）", () => {
    const heights = [28, 28, 60, 28, 90, 28];
    const rows = heights.map((_, i) => i);
    for (const st of [0, 30, 90, 200, 500]) {
      const sl = virtualSliceHeights(rows, heights, st, 120, 2);
      expect(sl.padTop + (heights.slice(sl.start, sl.end).reduce((a, b) => a + b, 0)) + sl.padBottom).toBe(sl.totalH);
      expect(sl.start).toBeGreaterThanOrEqual(0);
      expect(sl.end).toBeLessThanOrEqual(rows.length);
    }
  });
  test("scrollTop=0 应从第 0 行开始（探针曾踩 undefined scrollTop 取尾段）", () => {
    const sl = virtualSliceHeights([0, 1, 2], [28, 28, 28], 0, 200, 2);
    expect(sl.start).toBe(0);
    expect(sl.padTop).toBe(0);
  });
});
