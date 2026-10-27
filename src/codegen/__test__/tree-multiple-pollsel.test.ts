import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// ── 极简 DOM 桩：innerHTML setter 按字符串重建 labels，桥接「重建 DOM」语义 ──
class FakeClassList {
  private set = new Set<string>();
  constructor(seed?: string) {
    if (seed) seed.split(/\s+/).filter(Boolean).forEach((c) => this.set.add(c));
  }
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
  labels: FakeEl[] = [];
  _html = "";
  __mtSel?: Record<string, boolean>;
  __mtkb?: boolean;
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
    if (k === "class") this.classList = new FakeClassList(v);
  }
  getAttribute(k: string) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(t: string, fn: (e: any) => void) { (this.listeners[t] ||= []).push(fn); }
  dispatchEvent(_ev: any) { /* no-op */ }
  contains(el: FakeEl): boolean { return this === el || this.labels.includes(el); }
  querySelector(_sel: string): FakeEl | null { return null; }
  querySelectorAll(sel: string): FakeEl[] { return sel.includes("lbl") ? this.labels : []; }
  /** 真实语义：innerHTML 重建 → 新一套 label 元素（class/is-sel 由 buildNode 烘焙） */
  set innerHTML(html: string) {
    this._html = html;
    this.labels = [];
    const opens = html.match(/<div [^>]*-lbl[^>]*>/g) ?? [];
    for (const open of opens) {
      const cls = /class="([^"]*)"/.exec(open)?.[1] ?? "";
      const key = /data-key="([^"]*)"/.exec(open)?.[1] ?? "";
      const id = /id="([^"]*)"/.exec(open)?.[1] ?? "";
      const l = new FakeEl("div");
      l.setAttribute("class", cls);
      l.setAttribute("data-key", key);
      l.setAttribute("id", id);
      if (/data-branch="1"/.test(open)) l.setAttribute("data-branch", "1");
      this.labels.push(l);
    }
  }
  get innerHTML(): string { return this._html; }
  fireClick(i: number) {
    const lbl = this.labels[i];
    (lbl.listeners["click"] || []).forEach((fn) => fn({}));
  }
  fireKey(key: string) {
    (this.listeners["keydown"] || []).forEach((fn) => fn({ key, preventDefault() {} }));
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

/** 从 API 产物提取 renderBody，包成可重复调用的 render(el, data) —— 模拟 dataLoader 的多次 poll */
const makePollableRender = (html: string) => {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    .find((s) => s.includes("function render(data, json)"))!;
  const head = "function render(data, json) {\n    ";
  const i = script.indexOf(head) + head.length;
  const j = script.indexOf("\n  }\n\n  function doFetch() {", i);
  expect(j, "应能定位 renderBody 结束边界").toBeGreaterThan(i);
  const body = script.slice(i, j);
  return new Function("el", "data", "escapeHtml", body) as
    (el: FakeEl, data: unknown[], esc: (s: string) => string) => void;
};

const TREE = [
  { label: "root0", children: [{ label: "a" }, { label: "b" }] },
  { label: "root1", children: [{ label: "c" }] },
];
const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

describe("多选树 发布端 API 轮询存续实证（2026-10-14 修：selectedSet 跨 poll 驻留）", () => {
  test("① 点击选中两个节点 → 模拟 poll 重跑 render → 已选不丢", () => {
    const html = render("tree-multiple", { apiUrl: "/api/t", dataMode: "api" });
    const poll = makePollableRender(html);
    const el = new FakeEl("div");

    poll(el, TREE, esc); // 首次取数
    expect(el.labels.length, "应有 5 个 label（2 根 + 3 叶）").toBe(5);
    el.fireClick(0); // 选 root0（key "0"）
    el.fireClick(3); // 选 root1（全展开下 labels[3]，key "1"）
    expect(el.labels[0].classList.contains("is-sel"), "点击后 root0 应选中").toBe(true);
    expect(el.labels[3].classList.contains("is-sel"), "点击后 root1 应选中").toBe(true);

    poll(el, TREE, esc); // ── 模拟 poll：旧写法这里 selectedSet 重置，已选全丢 ──
    expect(el.labels[0].classList.contains("is-sel"), "poll 后 root0 已选应保留").toBe(true);
    expect(el.labels[3].classList.contains("is-sel"), "poll 后 root1 已选应保留").toBe(true);
    expect(el.labels[2].classList.contains("is-sel"), "未点过的子节点不应被选中").toBe(false);
    expect(Object.keys(el.__mtSel ?? {}).sort(), "驻留集合应恰为两个已选键").toEqual(["0", "1"]);
  });

  test("② 键盘 Enter 选中同样跨 poll 保留", () => {
    const html = render("tree-multiple", { apiUrl: "/api/t", dataMode: "api" });
    const poll = makePollableRender(html);
    const el = new FakeEl("div");

    poll(el, TREE, esc);
    el.fireKey("ArrowDown"); // 焦点 → root0
    el.fireKey("Enter"); // toggle 选中
    expect(el.labels[0].classList.contains("is-sel"), "Enter 应选中焦点节点").toBe(true);

    poll(el, TREE, esc); // poll 重跑
    expect(el.labels[0].classList.contains("is-sel"), "poll 后键盘选中应保留").toBe(true);
  });

  test("③ 取消选中也跨 poll 保留（toggle 关闭后不复活）", () => {
    const html = render("tree-multiple", { apiUrl: "/api/t", dataMode: "api" });
    const poll = makePollableRender(html);
    const el = new FakeEl("div");

    poll(el, TREE, esc);
    el.fireClick(0);
    expect(el.labels[0].classList.contains("is-sel")).toBe(true);
    el.fireClick(0); // 再点一次 = 取消
    expect(el.labels[0].classList.contains("is-sel"), "二次点击应取消选中").toBe(false);

    poll(el, TREE, esc); // poll 不得让已取消的选中复活
    expect(el.labels[0].classList.contains("is-sel"), "poll 后不应复活").toBe(false);
    expect(el.__mtSel?.["0"], "驻留集合应已删除该键").toBeUndefined();
  });

  test("④ defaultSelected 只首次播种（不覆盖用户后续操作）", () => {
    const html = render("tree-multiple", { apiUrl: "/api/t", dataMode: "api", defaultSelectedKeys: "0-1" });
    const poll = makePollableRender(html);
    const el = new FakeEl("div");

    poll(el, TREE, esc);
    expect(el.labels[2].classList.contains("is-sel"), "默认选中键应生效").toBe(true);
    el.fireClick(2); // 用户取消默认选中
    poll(el, TREE, esc); // poll 不得用 defaultSelected 覆盖用户操作
    expect(el.labels[2].classList.contains("is-sel"), "用户取消后 poll 不应复活").toBe(false);
  });

  test("⑤ 静态模式无驻留概念（不配 apiUrl 时产物不含 __mtSel/syncSel）", () => {
    const html = render("tree-multiple", {});
    expect(html, "静态模式不应有轮询驻留钩子").not.toContain("__mtSel");
    expect(html, "静态模式不应有 syncSel").not.toContain("syncSel");
  });

  test("⑥ 源码级契约：驻留本尊 + 两处点击同步 + 键盘 persist", () => {
    const api = render("tree-multiple", { apiUrl: "/api/t", dataMode: "api" });
    expect(api, "应有驻留本尊 el.__mtSel").toContain("el.__mtSel");
    expect(api, "驻留集合只首次播种").toContain("if (!selectedSet) { selectedSet = el.__mtSel = {};");
    // 未配 lazyUrl → 仅非 lazy 点击分支(1) + 键盘 persist(1) = 2 处同步（静态模式除外）
    const n = (api.match(/syncSel\(lbl\);/g) ?? []).length;
    expect(n, "非 lazy 点击分支 + 键盘 Enter 两处都应同步").toBe(2);
    expect(api, "键盘 helper 应带 persist 依赖").toContain("syncSel(lbl);");
  });
});
