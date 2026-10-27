// @ts-nocheck
// @vitest-environment jsdom
// 行为级回归：在真实 DOM 中真正执行发布端拖拽脚本并模拟 dragstart→dragover→drop，
// 锁住"拖了真的会重排 / 防环生效"，避免"产出含拖拽代码却运行时死链"的历史问题。
// jsdom 为可选依赖：未安装时本文件整体跳过，不阻塞 CI。
import { describe, test, expect, beforeEach, beforeAll } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

let JSDOM: any = null;

initBuiltinCodegens();
registerTableComponents();

const renderHtml = (config: Record<string, unknown>): string => {
  const sink: any = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-draggable", name: "d",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
        { label: "public" },
      ]),
      ...config,
    },
  };
  return getCodegen("tree-draggable")!(comp, sink as never);
};

const setup = (html: string) => {
  const dom = new JSDOM(`<!DOCTYPE html><html><body></body></html>`, { runScripts: "dangerously" });
  const { window } = dom;
  const doc = window.document;
  const scriptStart = html.indexOf("<script>");
  const styleEnd = html.indexOf("</style>");
  const staticHtml = html.slice(styleEnd + "</style>".length, scriptStart < 0 ? html.length : scriptStart).trim();
  const scriptJs = scriptStart >= 0 ? html.slice(scriptStart + "<script>".length, html.indexOf("</script>", scriptStart)) : "";
  doc.body.innerHTML = staticHtml;
  (window as any).Element.prototype.getBoundingClientRect = function () {
    return { top: 0, left: 0, width: 100, height: 24, bottom: 24, right: 100, x: 0, y: 0, toJSON() {} } as DOMRect;
  };
  if (scriptJs) {
    const s = doc.createElement("script");
    s.textContent = scriptJs;
    doc.body.appendChild(s);
  }
  return { window, doc };
};

const makeDT = () => {
  const store: Record<string, string> = {};
  return {
    setData: (t: string, v: string) => { store[t] = v; },
    getData: (t: string) => store[t] || "",
    effectAllowed: "move",
    dropEffect: "move",
  } as any;
};

const fire = (window: any, el: Element, type: string, dt: any, clientY: number) => {
  const ev = new window.Event(type, { bubbles: true, cancelable: true });
  (ev as any).dataTransfer = dt;
  (ev as any).clientY = clientY;
  el.dispatchEvent(ev);
  return ev;
};

describe("拖拽树 发布端 行为级（真实 DOM 执行，2026-10-17）", () => {
  let html: string;
  beforeAll(async () => {
    try {
      JSDOM = (await import("jsdom")).JSDOM;
    } catch {
      JSDOM = null;
    }
  });
  beforeEach(() => { html = renderHtml({}); });

  test("① 拖起源节点 + 释放到目标内部 → 源成为目标子节点（DOM 实际重排）", () => {
    if (!JSDOM) return; // jsdom 未安装则跳过
    const { window, doc } = setup(html);
    const dt = makeDT();
    const src = doc.querySelector('[data-key="0"]') as HTMLElement;
    const pub = doc.querySelector('[data-key="1"]') as HTMLElement;
    expect(src, "源节点应渲染").toBeTruthy();
    expect(pub, "目标节点应渲染").toBeTruthy();
    fire(window, src, "dragstart", dt, 12);   // ratio 12/24=0.5 → inside
    fire(window, pub, "dragover", dt, 12);
    fire(window, pub, "drop", dt, 12);
    fire(window, src, "dragend", dt, 12);
    const flex = doc.querySelector('[role="tree"] > div > div') as HTMLElement;
    const roots = flex.children;
    expect(roots.length, "根层应只剩 public 一个").toBe(1);
    expect(roots[0].textContent, "public 应包含 src 子树").toContain("src");
  });

  test("② 拖到目标之后 → 同层重排（DOM 实际重排）", () => {
    if (!JSDOM) return;
    const { window, doc } = setup(html);
    const dt = makeDT();
    const src = doc.querySelector('[data-key="0"]') as HTMLElement;
    const pub = doc.querySelector('[data-key="1"]') as HTMLElement;
    fire(window, src, "dragstart", dt, 12);
    fire(window, pub, "dragover", dt, 23);   // ratio 23/24≈0.96 → after
    fire(window, pub, "drop", dt, 23);
    fire(window, src, "dragend", dt, 23);
    const flex = doc.querySelector('[role="tree"] > div > div') as HTMLElement;
    const roots = flex.children;
    expect(roots.length, "根层仍两个根").toBe(2);
    expect(roots[0].textContent, "第一个根应为 public").toContain("public");
    expect(roots[1].textContent, "第二个根应为 src").toContain("src");
  });

  test("③ 防环：把父节点拖进自己后代被拒绝（DOM 不变）", () => {
    if (!JSDOM) return;
    const { window, doc } = setup(html);
    const dt = makeDT();
    const aTs = doc.querySelector('[data-key="0-0"]') as HTMLElement;  // a.ts（src 的后代）
    const src = doc.querySelector('[data-key="0"]') as HTMLElement;    // src（a.ts 的父）
    fire(window, src, "dragstart", dt, 12);
    fire(window, aTs, "dragover", dt, 12);   // 把 src 拖进 a.ts（自身后代）→ 防环拦截
    fire(window, aTs, "drop", dt, 12);
    fire(window, src, "dragend", dt, 12);
    const flex = doc.querySelector('[role="tree"] > div > div') as HTMLElement;
    expect(flex.children.length, "根层仍应为两个根").toBe(2);
    const aTsNode = aTs.parentElement as HTMLElement;
    expect(aTsNode.querySelector('[class*="kids"]')?.textContent ?? "", "a.ts 不应获得子节点（防环生效）").not.toContain("src");
  });
});
