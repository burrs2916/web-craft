/**
 * tree-virtual 发布端真实渲染回归（2026-10-22 补）
 *
 * 背景：tree-virtual 的 render() 曾写 `var scroll = root.querySelector('.${uid}-scroll')`，
 * 但 bodyHTML 把 id 与 scroll 类烘在同一个 div 上 —— root 自身即滚动容器，
 * querySelector 只匹配后代、不匹配自身 → 真实浏览器里 scroll 恒为 null → render 提前
 * return → 整棵树永不渲染（预览/发布空白，编辑器画布因走 React 渲染器而正常）。
 *
 * 旧冒烟测试桩的 querySelector 永远返回非空元素，故漏掉；本测试用 jsdom（querySelector
 * 行为与浏览器一致）真实复现：把 codegen 产物塞进 DOM、手动执行脚本，断言滚动容器内
 * 确实渲染出了行（含 -lbl 类）。修复前此测试必败，修复后必过。
 */
// @vitest-environment jsdom
import { describe, test, expect, vi } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown> = {}): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree", name: "v",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
        { label: "public" },
      ]),
      virtual: true,
      ...config,
    },
  };
  return getCodegen("tree")!(comp, sink as never);
};

/** 抽取产物里全部 <script> 段的内联 JS */
const scriptsOf = (html: string): string[] => {
  const out: string[] = [];
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
};

/** 把静态 HTML 段（style + body，去掉 script）插入 DOM */
const mountBody = (html: string): { uid: string } => {
  const idMatch = html.match(/id="(tree-vt-[a-z0-9]+)"/);
  const uid = idMatch ? idMatch[1] : "";
  const nonScript = html.replace(/<script>[\s\S]*?<\/script>/g, "");
  const host = document.createElement("div");
  host.setAttribute("style", "position:absolute;left:0;top:0;width:260px;height:300px;");
  host.innerHTML = nonScript;
  document.body.appendChild(host);
  return { uid };
};

/** 在 jsdom 全局下执行一段脚本（document/window 等由 jsdom 提供） */
const runJs = (js: string): void => {
  // eslint-disable-next-line no-new-func
  new Function(js)();
};

describe("tree-virtual 发布端真实渲染（防 querySelector 误判致整树不渲染）", () => {
  test("① 静态模式：滚动容器内真实渲染出树行", () => {
    const html = render({ defaultExpandLevel: 99 });
    const { uid } = mountBody(html);
    for (const js of scriptsOf(html)) runJs(js);
    const box = document.getElementById(uid);
    expect(box, "滚动容器应存在").toBeTruthy();
    expect(box!.innerHTML.length, "innerHTML 不应为空（修复前为空白）").toBeGreaterThan(0);
    // 关键：至少渲染出一个可见行（带 -lbl 类）
    expect(box!.querySelectorAll(`.${uid}-lbl`).length, "应渲染出可见行").toBeGreaterThan(0);
    expect(box!.textContent || "", "应出现节点文本").toMatch(/src|public|a\.ts|b\.ts/);
  });

  test("② 折叠态也至少渲染出顶层行", () => {
    const html = render({ defaultExpandLevel: 0 });
    const { uid } = mountBody(html);
    for (const js of scriptsOf(html)) runJs(js);
    const box = document.getElementById(uid);
    expect(box!.querySelectorAll(`.${uid}-lbl`).length, "折叠态应渲染顶层行").toBeGreaterThan(0);
  });

  test("③ 接口模式：数据挂上后 boot 渲染出树行", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {})); // 桩掉取数，避免 loader 抛错
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    const { uid } = mountBody(html);
    const el = document.getElementById(uid)!;
    // 模拟 loader 归一后把数据挂到容器（el.__tree）
    (el as any).__tree = [
      { label: "A", value: "a", children: [{ label: "A1", value: "a1" }] },
      { label: "B", value: "b" },
    ];
    for (const js of scriptsOf(html)) runJs(js);
    expect(el.querySelectorAll(`.${uid}-lbl`).length, "接口模式应渲染出树行").toBeGreaterThan(0);
    expect(el.textContent || "", "接口模式应出现节点文本").toMatch(/A|B|A1/);
  });

  test("④ 键盘 ArrowDown 移动选中（行为级，jsdom 真实事件）", () => {
    const html = render({ defaultExpandLevel: 0 }); // 折叠态：可见行 = src / public
    const { uid } = mountBody(html);
    for (const js of scriptsOf(html)) runJs(js);
    const box = document.getElementById(uid)!;
    expect(box.querySelectorAll(`.${uid}-lbl.is-sel`).length, "初始应无选中").toBe(0);
    const kd = (key: string) =>
      box.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    kd("ArrowDown");
    expect(box.querySelectorAll(`.${uid}-lbl`)[0].classList.contains("is-sel"), "第一次↓选中第 1 行").toBe(true);
    kd("ArrowDown");
    expect(box.querySelectorAll(`.${uid}-lbl`)[1].classList.contains("is-sel"), "第二次↓选中第 2 行").toBe(true);
    kd("ArrowUp");
    expect(box.querySelectorAll(`.${uid}-lbl`)[0].classList.contains("is-sel"), "↑回到第 1 行").toBe(true);
    kd("Home");
    expect(box.querySelectorAll(`.${uid}-lbl`)[0].classList.contains("is-sel"), "Home 回首行").toBe(true);
    kd("End");
    const rows = box.querySelectorAll(`.${uid}-lbl`);
    expect(rows[rows.length - 1].classList.contains("is-sel"), "End 到末行").toBe(true);
  });

  test("⑤ 键盘 Enter 激活分支（展开子树，行数增长）", () => {
    const html = render({ defaultExpandLevel: 0 }); // 折叠态 2 行
    const { uid } = mountBody(html);
    for (const js of scriptsOf(html)) runJs(js);
    const box = document.getElementById(uid)!;
    const kd = (key: string) =>
      box.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    kd("ArrowDown"); // 聚焦第 1 行（src 分支）
    kd("Enter");     // 激活 → 展开 src
    const n = box.querySelectorAll(`.${uid}-lbl`).length;
    expect(n, "展开 src 后应渲染出 src/a.ts/b.ts/public 共 4 行").toBe(4);
    expect(box.textContent || "", "应出现子节点文本").toContain("a.ts");
  });
});
