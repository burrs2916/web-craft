import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// ── 极简 DOM 桩：只满足发布端键盘导航脚本所需的最小 API ──
// ⚠️ toggle 必须支持双参（force）：键盘运行里的 tsSetVisible 用 classList.toggle(cls, open)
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
  contains(_el: FakeEl): boolean { return false; }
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
      ...config,
    },
  };
  return getCodegen(type)!(comp, sink as never);
};

/**
 * 跑搜索树发布端交互脚本。
 * ⚠️ 搜索树键盘容器是 `.${uid}-root`（tree 变量），刻意不用外层 root —— 外层含搜索框，
 * 打字时方向键/空格会误触树导航。故脚本里 document.getElementById 返回外层 root，
 * root.querySelector('.-root') 返回 tree，keyboard 绑在 tree 上。
 */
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
    return l;
  };
  const labels = [mkLbl("0", true), mkLbl("1", true)];

  const tree = new FakeEl("div");
  tree.children = labels;
  tree.querySelectorAll = (sel: string) => (sel.includes("lbl") ? labels : []);
  tree.querySelector = () => null;
  tree.contains = (el: FakeEl) => labels.includes(el);

  const input = new FakeEl("input");
  const root = new FakeEl("div");
  root.setAttribute("id", uid);
  root.querySelector = (sel: string) =>
    sel.includes("-box") ? input : sel.includes("-root") ? tree : null;
  root.contains = (el: FakeEl) => el === tree || labels.includes(el);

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
  return { tree, labels, uid };
};

describe("搜索树 发布端 键盘导航实证（2026-10-14 补）", () => {
  test("① 方向键只移焦点（aria-activedescendant 落在 tree 容器），不附带选中", () => {
    const { tree, labels, uid } = runInteract(render("tree-search", {}));
    tree.fireKey("ArrowDown");
    expect(tree.getAttribute("aria-activedescendant"), "焦点应落在第一个可见节点").toBe(`${uid}-node-0`);
    expect(labels[0].classList.contains("is-sel"), "移焦点不应选中（焦点/选中分离）").toBe(false);
    tree.fireKey("ArrowDown");
    expect(tree.getAttribute("aria-activedescendant"), "再按一次应落到第二个节点").toBe(`${uid}-node-1`);
  });

  test("② Enter 单选高亮：选中当前并清掉他人 is-sel（搜索树单选语义）", () => {
    const { tree, labels } = runInteract(render("tree-search", {}));
    tree.fireKey("ArrowDown"); // 焦点 → 节点0
    tree.fireKey("Enter");
    expect(labels[0].classList.contains("is-sel"), "Enter 应高亮焦点节点").toBe(true);
    expect(labels[0].getAttribute("aria-selected"), "aria-selected 应同步").toBe("true");
    tree.fireKey("ArrowDown"); // 焦点 → 节点1
    tree.fireKey("Enter");
    expect(labels[1].classList.contains("is-sel"), "第二个节点应高亮").toBe(true);
    expect(labels[0].classList.contains("is-sel"), "单选：应清掉前一个 is-sel").toBe(false);
  });

  test("③ 空格与 Enter 同权", () => {
    const { tree, labels } = runInteract(render("tree-search", {}));
    tree.fireKey("ArrowDown");
    tree.fireKey(" ");
    expect(labels[0].classList.contains("is-sel"), "空格应等价 Enter").toBe(true);
  });

  test("④ 重复 bind 哨兵：脚本重跑（模拟 poll）后一次方向键仍只跳一格", () => {
    const html = render("tree-search", {});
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
    const tree = new FakeEl("div");
    tree.children = labels;
    tree.querySelectorAll = (sel: string) => (sel.includes("lbl") ? labels : []);
    tree.querySelector = () => null;
    tree.contains = (el: FakeEl) => labels.includes(el);
    const input = new FakeEl("input");
    const root = new FakeEl("div");
    root.setAttribute("id", uid);
    root.querySelector = (sel: string) => (sel.includes("-box") ? input : sel.includes("-root") ? tree : null);
    root.contains = (el: FakeEl) => el === tree || labels.includes(el);
    const sandbox: any = {
      document: { getElementById: () => root, createEvent: () => ({ initCustomEvent() {} }), CustomEvent: class { constructor(_t: string, _o?: any) {} } },
      window: { open() {}, location: { href: "" } },
    };
    const fn = new Function("document", "window", script);
    fn(sandbox.document, sandbox.window); // bind #1
    fn(sandbox.document, sandbox.window); // bind #2（poll 重跑 renderBody；tree 是新元素，哨兵仅防同元素重复）
    tree.fireKey("ArrowDown");
    expect(
      tree.getAttribute("aria-activedescendant"),
      "哨兵应阻止同元素重复挂载：一次方向键只跳一格",
    ).toBe(`${uid}-node-0`);
  });

  test("⑤ 左右键展开/折叠分支节点（aria-expanded + is-open 同步）", () => {
    const { tree, labels } = runInteract(render("tree-search", {}));
    tree.fireKey("ArrowDown"); // 焦点 → 分支节点0
    tree.fireKey("ArrowRight");
    expect(labels[0].classList.contains("is-open"), "右键应展开分支").toBe(true);
    expect(labels[0].getAttribute("aria-expanded"), "aria-expanded 应同步为 true").toBe("true");
    tree.fireKey("ArrowLeft");
    expect(labels[0].classList.contains("is-open"), "左键应折叠分支").toBe(false);
    expect(labels[0].getAttribute("aria-expanded"), "aria-expanded 应同步为 false").toBe("false");
  });
});
