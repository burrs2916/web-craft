import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// ── 极简 DOM 桩：只满足发布端键盘导航 + 级联勾选脚本所需的最小 API ──
class FakeClassList {
  private set = new Set<string>();
  add(c: string) { this.set.add(c); }
  remove(c: string) { this.set.delete(c); }
  toggle(c: string, force?: boolean): boolean {
    const next = force === undefined ? !this.set.has(c) : force;
    if (next) this.set.add(c); else this.set.delete(c);
    return next;
  }
  contains(c: string) { return this.set.has(c); }
}
class FakeEl {
  attrs: Record<string, string> = {};
  classList = new FakeClassList();
  listeners: Record<string, Array<(e: any) => void>> = {};
  children: FakeEl[] = [];
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
    if (k === "class") this.classList = new FakeClassList();
  }
  getAttribute(k: string) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(t: string, fn: (e: any) => void) { (this.listeners[t] ||= []).push(fn); }
  dispatchEvent(_ev: any) { /* no-op */ }
  querySelector(_sel: string): FakeEl | null { return null; }
  querySelectorAll(_sel: string): FakeEl[] { return []; }
  closest(_sel: string): FakeEl | null { return null; }
  contains(_el: FakeEl): boolean { return false; }
  fireKey(key: string) {
    const ev = { key, preventDefault() {}, stopPropagation() {} };
    (this.listeners["keydown"] || []).forEach((fn) => fn(ev));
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

/** 跑复选框树发布端交互脚本。键盘容器是外层 root（复选框树无搜索框，整棵即树）。 */
const runInteract = (html: string) => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const script: string = scripts.find((s) => s.includes("document.getElementById"))!;
  const uid = script.match(/getElementById\("([^"]+)"\)/)![1];

  const mkLbl = (key: string, branch: boolean) => {
    const l = new FakeEl("div");
    l.setAttribute("class", `${uid}-lbl`);
    l.setAttribute("id", `${uid}-node-${key}`);
    l.setAttribute("data-key", key);
    if (branch) l.setAttribute("data-branch", "1");
    const box = new FakeEl("span");
    box.setAttribute("class", `${uid}-box`);
    l.children = [box];
    l.querySelector = (sel: string) => (sel.includes("-box") ? box : null);
    box.closest = (sel: string) => (sel.includes("-lbl") ? l : null);
    return { l, box };
  };
  const r0 = mkLbl("0", true);
  const r1 = mkLbl("1", true);
  const labels = [r0.l, r1.l];
  const boxes = [r0.box, r1.box];

  const root = new FakeEl("div");
  root.setAttribute("id", uid);
  root.children = labels;
  root.querySelectorAll = (sel: string) =>
    sel.includes("kids") ? [] : sel.includes("lbl") ? labels : [];
  root.querySelector = (sel: string) => {
    if (sel.includes(`lbl[data-key="0"]`)) return r0.l;
    if (sel.includes(`lbl[data-key="1"]`)) return r1.l;
    return null;
  };
  root.contains = (el: FakeEl) => labels.includes(el) || boxes.includes(el);

  const sandbox: any = {
    document: {
      getElementById: () => root,
      createEvent: () => ({ initCustomEvent() {} }),
      CustomEvent: class { constructor(_t: string, _o?: any) {} },
    },
    window: { open() {}, location: { href: "" } },
  };
  const fn = new Function("document", "window", script);
  fn(sandbox.document, sandbox.window);
  return { root, labels, boxes, uid };
};

describe("复选框树 发布端 键盘导航实证（2026-10-14 补）", () => {
  test("① 方向键只移焦点（aria-activedescendant），不附带勾选", () => {
    const { root, boxes, uid } = runInteract(render("tree-checkbox", {}));
    root.fireKey("ArrowDown");
    expect(root.getAttribute("aria-activedescendant"), "焦点应落在第一个可见节点").toBe(`${uid}-node-0`);
    expect(boxes[0].classList.contains("is-checked"), "移焦点不应勾选（焦点/勾选分离）").toBe(false);
    root.fireKey("ArrowDown");
    expect(root.getAttribute("aria-activedescendant"), "再按一次应落到第二个节点").toBe(`${uid}-node-1`);
  });

  test("② Enter 级联勾选：焦点节点 box + lbl 标 is-checked，且不影响其他节点", () => {
    const { root, labels, boxes } = runInteract(render("tree-checkbox", {}));
    root.fireKey("ArrowDown"); // 焦点 → 节点0
    root.fireKey("Enter");
    expect(boxes[0].classList.contains("is-checked"), "Enter 应级联勾选焦点节点 box").toBe(true);
    expect(labels[0].classList.contains("is-checked"), "lbl 也应 is-checked").toBe(true);
    expect(boxes[1].classList.contains("is-checked"), "未操作的节点不应被勾选").toBe(false);
  });

  test("③ 空格与 Enter 同权（级联勾选）", () => {
    const { root, boxes } = runInteract(render("tree-checkbox", {}));
    root.fireKey("ArrowDown");
    root.fireKey(" ");
    expect(boxes[0].classList.contains("is-checked"), "空格应等价 Enter 级联勾选").toBe(true);
  });

  test("④ 重复 bind 哨兵：脚本重跑（模拟 poll）后一次方向键仍只跳一格", () => {
    const html = render("tree-checkbox", {});
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const script: string = scripts.find((s) => s.includes("document.getElementById"))!;
    const uid = script.match(/getElementById\("([^"]+)"\)/)![1];
    const mkLbl = (key: string) => {
      const l = new FakeEl("div");
      l.setAttribute("class", `${uid}-lbl`);
      l.setAttribute("id", `${uid}-node-${key}`);
      l.setAttribute("data-key", key);
      l.setAttribute("data-branch", "1");
      const box = new FakeEl("span");
      box.setAttribute("class", `${uid}-box`);
      l.children = [box];
      l.querySelector = (sel: string) => (sel.includes("-box") ? box : null);
      box.closest = (sel: string) => (sel.includes("-lbl") ? l : null);
      return { l, box };
    };
    const r0 = mkLbl("0");
    const r1 = mkLbl("1");
    const labels = [r0.l, r1.l];
    const boxes = [r0.box, r1.box];
    const root = new FakeEl("div");
    root.setAttribute("id", uid);
    root.children = labels;
    root.querySelectorAll = (sel: string) => (sel.includes("kids") ? [] : sel.includes("lbl") ? labels : []);
    root.querySelector = () => null;
    root.contains = (el: FakeEl) => labels.includes(el) || boxes.includes(el);
    const sandbox: any = {
      document: { getElementById: () => root, createEvent: () => ({ initCustomEvent() {} }), CustomEvent: class { constructor(_t: string, _o?: any) {} } },
      window: { open() {}, location: { href: "" } },
    };
    const fn = new Function("document", "window", script);
    fn(sandbox.document, sandbox.window); // bind #1
    fn(sandbox.document, sandbox.window); // bind #2（poll 重跑 renderBody）
    root.fireKey("ArrowDown");
    expect(
      root.getAttribute("aria-activedescendant"),
      "哨兵应阻止重复挂载：一次方向键只跳一格",
    ).toBe(`${uid}-node-0`);
  });

  test("⑤ 左右键展开/折叠分支节点（aria-expanded + is-open 同步）", () => {
    const { root, labels } = runInteract(render("tree-checkbox", {}));
    root.fireKey("ArrowDown"); // 焦点 → 分支节点0
    root.fireKey("ArrowRight");
    expect(labels[0].classList.contains("is-open"), "右键应展开分支").toBe(true);
    expect(labels[0].getAttribute("aria-expanded"), "aria-expanded 应同步为 true").toBe("true");
    root.fireKey("ArrowLeft");
    expect(labels[0].classList.contains("is-open"), "左键应折叠分支").toBe(false);
    expect(labels[0].getAttribute("aria-expanded"), "aria-expanded 应同步为 false").toBe("false");
  });
});
