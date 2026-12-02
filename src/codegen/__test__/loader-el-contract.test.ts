// @ts-nocheck
// @vitest-environment jsdom
/**
 * dataLoaderScript 容器契约回归（2026-10-25）
 *
 * 模板第二行是 `if (!el) return;` —— 所有调用方的 container 必须声明 `el`。
 * 曾有四处误传其他变量名（tree-transfer `var root=`、media 视频 `var v=`、
 * media 音频 `var au=`、embed `var fr=`）→ ReferenceError → loader IIFE 第 2 行即死，
 * 接口模式请求从未发出。⚠️ 静态结构断言（toContain("__wc_http.request")）查不出本类坑——
 * 产物里 fetch( 字面量照样在，但脚本根本跑不到 —— 必须 boot 实测。
 *
 * 本文件锁：接口模式 boot 无异常、fetch 真的被调用。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerTableComponents();
});

const render = (type: string, config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type, name: type,
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config,
  };
  return getCodegen(type)!(comp, sink as never) ?? "";
};

const bootErrors: string[] = [];
function boot(html: string) {
  document.documentElement.innerHTML = html;
  window.onerror = (m) => { bootErrors.push(String(m)); };
  for (const s of Array.from(document.querySelectorAll("script"))) {
    try { eval(s.textContent || ""); }
    catch (e) { bootErrors.push(e?.message ?? String(e)); }
  }
}

afterEach(() => {
  document.documentElement.innerHTML = "";
  window.onerror = null;
  bootErrors.length = 0;
  delete (globalThis as any).fetch;
});

describe("dataLoaderScript 容器契约：接口模式 boot 后请求必须真的发出", () => {
  const cases: [string, Record<string, unknown>][] = [
    ["video", { dataMode: "api", apiUrl: "https://api.example.com/v.mp4" }],
    ["audio", { dataMode: "api", apiUrl: "https://api.example.com/a.mp3" }],
    ["iframe", { dataMode: "api", apiUrl: "https://api.example.com/page" }],
    ["tree-transfer", { data: "[]", dataMode: "api", apiUrl: "https://api.example.com/tree" }],
  ];
  for (const [type, cfg] of cases) {
    test(`${type}：boot 无异常且 fetch 被调用`, () => {
      const calls: string[] = [];
      (globalThis as any).fetch = (url: string) => {
        calls.push(String(url));
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ url: "https://x/y" }) });
      };
      boot(render(type, cfg));
      expect(bootErrors, bootErrors.join("; ")).toEqual([]);
      expect(calls.length, `${type} 接口模式应发出请求（容器变量名非 el 时请求从未发出）`).toBe(1);
    });
  }
});
