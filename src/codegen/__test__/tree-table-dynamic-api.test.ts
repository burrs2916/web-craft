// @vitest-environment jsdom
/**
 * 树形表格动态列（P2）：接口模式列跟随数据 + 运行时表头重建。
 * 范式：eval 真实产物 + stub global.fetch（loader → normalize → __renderAll 全链路）。
 *
 * 关键契约：
 *  ① 接口数据到达 → 表头自动出现推断业务字段列（panel 之外的新字段），单元格渲染 API 值；
 *  ② 面板列属性保留（header 改名生效 / visible:false 隐藏列不复活）；
 *  ③ 推断 link 列渲染 <a>（richOn/linkEnabled 门控放宽到接口模式，与编辑端 P1 同口径）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const API_TREE = [
  { label: "src", size: 1024, kind: "dir", url: "https://ex.com/src", children: [
    { label: "a.ts", size: 512, kind: "file", url: "https://ex.com/a" },
  ] },
  { label: "public", size: 64, kind: "dir", url: "https://ex.com/pub" },
];

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { defaultExpandLevel: 99, virtual: false, apiUrl: "/api/tree", dataMode: "api", ...config },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

let realFetch: any = null;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => {
  document.documentElement.innerHTML = "";
  if (realFetch) { (globalThis as any).fetch = realFetch; realFetch = null; }
});

function boot(html: string) {
  document.documentElement.innerHTML = html;
  for (const s of Array.from(document.querySelectorAll("script"))) eval(s.textContent || "");
}

/** 等 loader fetch → normalize → __renderAll → 表头重建完成 */
async function flush(tries = 40) {
  for (let i = 0; i < tries; i++) {
    await new Promise((r) => setTimeout(r, 5));
    if (document.querySelectorAll("[data-field]").length > 0) return;
  }
}

const headerFields = () =>
  Array.from(document.querySelectorAll("[data-field]")).map((e) => e.getAttribute("data-field"));
const headerTexts = () =>
  Array.from(document.querySelectorAll("[data-field]")).map((e) => e.textContent ?? "");
const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];

describe("tree-table 动态列（发布端 API 模式，P2）", () => {
  test("① 接口数据到达 → 表头自动出现推断业务字段；单元格渲染 API 值", async () => {
    realFetch = (globalThis as any).fetch;
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, statusText: "OK", json: async () => API_TREE });
    boot(render({ columns: JSON.stringify([{ field: "size", header: "大小", type: "number" }]) }));
    await flush();
    expect(headerFields(), "推断字段 kind/url 应出现在表头")
      .toEqual(expect.arrayContaining(["size", "kind", "url"]));
    // 单元格渲染 API 值（首行 src：kind=dir）
    const cells = Array.from(rowEls()[0].querySelectorAll('[class$="-cell"]')) as HTMLElement[];
    expect(cells.some((c) => c.textContent === "dir"), "kind 列应渲染 dir").toBe(true);
  });

  test("② 面板列属性保留：header 改名生效 + visible:false 不复活", async () => {
    realFetch = (globalThis as any).fetch;
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, statusText: "OK", json: async () => API_TREE });
    boot(render({
      columns: JSON.stringify([
        { field: "kind", header: "种类", visible: false },
        { field: "size", header: "体积", type: "number" },
      ]),
    }));
    await flush();
    expect(headerFields(), "面板隐藏列不得出现在表头").not.toContain("kind");
    expect(headerFields(), "可见列照常").toContain("size");
    expect(headerTexts().some((t) => t.includes("体积")), "面板列改名应保留").toBe(true);
  });

  test("③ 推断 link 列渲染 <a>（richOn 门控放宽到接口模式）", async () => {
    realFetch = (globalThis as any).fetch;
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, statusText: "OK", json: async () => API_TREE });
    boot(render({ columns: "[]" }));
    await flush();
    const link = rowEls()[0]?.querySelector("a") as HTMLElement;
    expect(link, "推断 url 列（https）应渲染为链接").toBeTruthy();
    expect(link.getAttribute("href")).toBe("https://ex.com/src");
  });
});
