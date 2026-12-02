/**
 * 预览窗口刷新契约锁（2026-11-16，用户：「我编辑区改了，点预览还是旧的东西」）。
 *
 * 活体缺陷：Tauri v2 的 `WebviewWindow` 没有 `navigate` / `setUrl` 方法（那是 v1 API，
 * v2 的导航在 Rust 侧 `webview.navigate()`）。旧代码在复用预览窗口时写：
 *   `(existing as ... & { navigate? }).navigate?.(url)`
 * 类型断言骗过 tsc，但运行时 `navigate` 为 undefined，可选链 `?.` 静默 no-op ——
 * 复用窗口永远停在首次打开的 preview.html。表现：codegen 已重新出码、URL 已带新
 * 时间戳，用户点预览看到的仍是旧产物；「每个模板不一样」是各窗口停在不同时刻的旧快照。
 *
 * 修法：openPreviewWindow 复用分支显式 `existing.destroy()`，落到新建逻辑用最新 url 加载。
 * 本测试锁三件事，缺一即红：
 *  1. 复用分支不得再出现 navigate / setUrl 这类 v1 API；
 *  2. 复用分支必须调用 destroy() 释放旧窗口；
 *  3. url 仍带 ?v= 时间戳（refreshUrl），双保险绕开 WebView/HTTP 缓存。
 */
import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SERVICE = resolve(__dirname, "../core/services/window.service.ts");
const SRC = readFileSync(SERVICE, "utf8");

/** 截取 openPreviewWindow 函数体（到下一个 export 为止） */
function previewWindowBody(src: string): string {
  const start = src.indexOf("export async function openPreviewWindow");
  if (start < 0) return "";
  const nextExport = src.indexOf("\nexport ", start + 10);
  return src.slice(start, nextExport < 0 ? src.length : nextExport);
}

/** 剥离 // 与 /* *\/ 注释，避免注释里提到 navigate 被静态锁误伤 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

describe("预览窗口每次都重新加载最新产物（Tauri v2 无 navigate API）", () => {
  const body = previewWindowBody(SRC);
  const codeOnly = stripComments(body);

  test("能定位 openPreviewWindow 函数体（防扫描失效假绿）", () => {
    expect(body.length).toBeGreaterThan(200);
    expect(body).toContain("reuseOrRecreate(key)");
  });

  test("复用分支不得调用 Tauri v1 的 navigate/setUrl（可选链 no-op 是陈旧根因）", () => {
    expect(codeOnly, "navigate 在 Tauri v2 不存在，调用必为 no-op").not.toMatch(/\.navigate\b/);
    expect(codeOnly, "setUrl 在 Tauri v2 不存在").not.toMatch(/\.setUrl\b/);
  });

  test("复用分支必须 destroy 旧窗口后重建（复用=停旧产物）", () => {
    expect(codeOnly, "复用分支必须显式销毁旧窗口").toMatch(/if \(existing\)[\s\S]*?\.destroy\(\)/);
  });

  test("refreshUrl 仍带 v= 时间戳，绕开 WebView/HTTP 缓存", () => {
    expect(stripComments(SRC), "refreshUrl 用 Date.now() 做破缓存参数").toMatch(
      /function refreshUrl[\s\S]*?v=\$\{Date\.now\(\)\}/,
    );
    expect(codeOnly).toContain("refreshUrl(opts.url)");
  });
});
