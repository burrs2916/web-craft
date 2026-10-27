import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// ── 极简 DOM 桩：只满足发布端交互脚本所需的最小 API ──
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
  fireClick() {
    const ev = { target: { closest: () => this } };
    (this.listeners["click"] || []).forEach((fn) => fn(ev));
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

describe("多选树 发布端 点击实证（2026-10-14 探查）", () => {
  test("① 模拟点击两个不同节点 → 两者都应 is-sel（真多选）", () => {
    const html = render("tree-multiple", {});
    // 提取交互脚本（含 var root = document.getElementById）
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const interact = scripts.find((s) => s.includes("document.getElementById"));
    expect(interact, "应存在交互脚本").toBeTruthy();
    const script: string = interact!;

    // 造两个 label 桩（节点 0 与节点 1 = 两个根）
    const lbl0 = new FakeEl("div");
    lbl0.setAttribute("class", "x-lbl");
    lbl0.setAttribute("data-key", "0");
    lbl0.setAttribute("data-branch", "1");
    const lbl1 = new FakeEl("div");
    lbl1.setAttribute("class", "x-lbl");
    lbl1.setAttribute("data-key", "1");
    lbl1.setAttribute("data-branch", "1");
    const labels = [lbl0, lbl1];

    const root = new FakeEl("div");
    root.children = labels;
    root.querySelectorAll = (sel: string) =>
      sel.includes("lbl") ? labels : [];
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

    // 模拟点击两个节点
    lbl0.fireClick();
    lbl1.fireClick();

    expect(lbl0.classList.contains("is-sel"), "节点0 应被选中").toBe(true);
    expect(lbl1.classList.contains("is-sel"), "节点1 应被选中").toBe(true);
  });
});
