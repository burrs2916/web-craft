import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// ── 极简 DOM 桩：满足发布端搜索过滤（apply）所需最小 API ──
// ⚠️ toggle 支持双参 force；innerHTML 存 tree 被赋值的 HTML 串（apply 用 innerHTML 重绘）。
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
  innerHTML = "";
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
  fireInput(value: string) {
    const ev = { target: { value } };
    (this.listeners["input"] || []).forEach((fn) => fn(ev));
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

/** 跑搜索树发布端交互脚本；input.fireInput 触发 apply 过滤 */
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
  return { tree, input, labels, uid };
};

describe("搜索树 发布端 搜索过滤端到端实证（2026-10-14 补：此前从未真正执行过 apply）", () => {
  test("① 输入命中关键词 → 无关分支剪枝 + 父链保留 + 命中高亮 span", () => {
    const { tree, input, uid } = runInteract(render("tree-search", {}));
    input.fireInput("a");
    const html = tree.innerHTML;
    expect(html.includes("root0"), "命中子节点 a 的父链 root0 应保留").toBe(true);
    expect(html.includes(`class="${uid}-hl"`), "命中文字 a 应包 -hl 高亮 span").toBe(true);
    expect(html.includes(">a<"), "命中子节点 a 应渲染").toBe(true);
    expect(html.includes("root1"), "无关分支 root1 应被剪掉").toBe(false);
    expect(html.includes(">b<"), "未命中子 b 应被剪掉").toBe(false);
    expect(html.includes(">c<"), "未命中子 c 应被剪掉").toBe(false);
  });

  test("② 无匹配关键词 → 显示无匹配提示", () => {
    const { tree, input } = runInteract(render("tree-search", {}));
    input.fireInput("zzz");
    expect(tree.innerHTML.includes("无匹配结果"), "无匹配应显示 noMatchText").toBe(true);
  });

  test("③ 清空关键词 → 还原全部节点", () => {
    const { tree, input } = runInteract(render("tree-search", {}));
    input.fireInput("a");
    input.fireInput("");
    const html = tree.innerHTML;
    expect(
      html.includes("root0") && html.includes("root1") && html.includes(">c<"),
      "清空应还原全部节点（root0/root1/c）",
    ).toBe(true);
  });
});
