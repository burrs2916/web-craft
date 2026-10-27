import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// ── 极简 DOM 桩：只满足发布端键盘导航脚本所需的最小 API ──
// ⚠️ toggle 必须支持双参（force）：键盘运行里的 mtSetVisible 用 classList.toggle(cls, open)
// 强制开/关，单参 toggle 在「状态已等于目标值」时会反向，桩上语义会失真。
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
  contains(el: FakeEl): boolean {
    if (this === el) return true;
    return this.children.some((c) => c.contains(el));
  }
  fireKey(key: string) {
    const ev = { key, preventDefault() {} };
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
      showSelectedCount: true,
      ...config,
    },
  };
  return getCodegen(type)!(comp, sink as never);
};

/** 跑发布端交互脚本，返回 { root, labels, uid } */
const runInteract = (html: string) => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const interact = scripts.find((s) => s.includes("document.getElementById"));
  const script: string = interact!;
  const uid = script.match(/getElementById\("([^"]+)"\)/)![1];

  const mkLbl = (key: string, branch: boolean) => {
    const l = new FakeEl("div");
    l.setAttribute("class", `${uid}-lbl`);
    l.setAttribute("id", `${uid}-node-${key}`);
    l.setAttribute("data-key", key);
    if (branch) l.setAttribute("data-branch", "1");
    return l;
  };
  const labels = [mkLbl("0", true), mkLbl("1", true)];

  const root = new FakeEl("div");
  root.children = labels;
  root.querySelectorAll = (sel: string) => (sel.includes("lbl") ? labels : []);
  root.querySelector = () => null;
  root.contains = (el: FakeEl) => labels.includes(el);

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
  return { root, labels, uid };
};

describe("多选树 发布端 键盘导航实证（2026-10-14 补）", () => {
  test("① 方向键只移焦点（aria-activedescendant），不附带选中", () => {
    const { root, labels, uid } = runInteract(render("tree-multiple", {}));
    root.fireKey("ArrowDown");
    expect(root.getAttribute("aria-activedescendant"), "焦点应落在第一个可见节点").toBe(`${uid}-node-0`);
    expect(labels[0].classList.contains("is-sel"), "移焦点不应选中（焦点/选中分离）").toBe(false);
    root.fireKey("ArrowDown");
    expect(root.getAttribute("aria-activedescendant"), "再按一次应落到第二个节点").toBe(`${uid}-node-1`);
  });

  test("② Enter toggle 选中：两个节点可并存 is-sel（真多选，不互斥）", () => {
    const { root, labels } = runInteract(render("tree-multiple", {}));
    root.fireKey("ArrowDown"); // 焦点 → 节点0
    root.fireKey("Enter");
    expect(labels[0].classList.contains("is-sel"), "Enter 应 toggle 选中焦点节点").toBe(true);
    expect(labels[0].getAttribute("aria-selected"), "aria-selected 应同步").toBe("true");
    root.fireKey("ArrowDown"); // 焦点 → 节点1（节点0 保持选中）
    expect(labels[0].classList.contains("is-sel"), "焦点移走不应清掉已选").toBe(true);
    root.fireKey("Enter");
    expect(labels[1].classList.contains("is-sel"), "第二个节点也应可选中").toBe(true);
    expect(labels[0].classList.contains("is-sel"), "多选不互斥：两个都应保持 is-sel").toBe(true);
  });

  test("③ 空格与 Enter 同权", () => {
    const { root, labels } = runInteract(render("tree-multiple", {}));
    root.fireKey("ArrowDown");
    root.fireKey(" ");
    expect(labels[0].classList.contains("is-sel"), "空格应等价 Enter").toBe(true);
  });

  test("④ 重复 bind 哨兵：脚本重跑（模拟 poll）后一次方向键仍只跳一格", () => {
    const html = render("tree-multiple", {});
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const script: string = scripts.find((s) => s.includes("document.getElementById"))!;
    const uid = script.match(/getElementById\("([^"]+)"\)/)![1];
    const mkLbl = (key: string) => {
      const l = new FakeEl("div");
      l.setAttribute("class", `${uid}-lbl`);
      l.setAttribute("id", `${uid}-node-${key}`);
      l.setAttribute("data-key", key);
      l.setAttribute("data-branch", "1");
      return l;
    };
    const labels = [mkLbl("0"), mkLbl("1")];
    const root = new FakeEl("div");
    root.children = labels;
    root.querySelectorAll = (sel: string) => (sel.includes("lbl") ? labels : []);
    root.querySelector = () => null;
    root.contains = (el: FakeEl) => labels.includes(el);
    const sandbox: any = {
      document: {
        getElementById: () => root,
        createEvent: () => ({ initCustomEvent() {} }),
        CustomEvent: class { constructor(_t: string, _o?: any) {} },
      },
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
    const { root, labels } = runInteract(render("tree-multiple", {}));
    root.fireKey("ArrowDown"); // 焦点 → 分支节点0
    root.fireKey("ArrowRight");
    expect(labels[0].classList.contains("is-open"), "右键应展开分支").toBe(true);
    expect(labels[0].getAttribute("aria-expanded"), "aria-expanded 应同步为 true").toBe("true");
    root.fireKey("ArrowLeft");
    expect(labels[0].classList.contains("is-open"), "左键应折叠分支").toBe(false);
    expect(labels[0].getAttribute("aria-expanded"), "aria-expanded 应同步为 false").toBe("false");
  });
});
