/**
 * Tauri WebviewWindow 拖拽守卫（2026-10-17，用户：「不要一而再再而三的出现这个问题」）
 *
 * 背景：发布/预览网站里的 HTML5 拖拽（树拖拽、列表拖排）在系统浏览器完全正常，
 * 在 App 的预览/发布窗口里全部失效。根因：Tauri v2 的 `dragDropEnabled` 默认 true，
 * Rust 层在 OS 层面接管 webview 的拖拽事件（为支持「拖文件进窗口」），前端
 * dragstart/dragover/drop 一个都收不到。主窗口（tauri.conf.json）早已关闭该选项，
 * 但运行时 `new WebviewWindow(...)` 创建的所有窗口没配 → 预览/发布窗口拖拽全死。
 *
 * 本 App 全栈不使用「拖文件进窗口」（主窗口 false + Rust 端零 DragDrop 监听），
 * 因此修法统一为：所有 WebviewWindow 显式 `dragDropEnabled: false`。
 *
 * 本测试锁：全仓每一处 `new WebviewWindow(` 的 options 都必须显式带
 * `dragDropEnabled: false` —— 新增窗口漏配即红，防止同类问题第三次出现。
 */
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(__dirname, "../..");

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "__test__") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("WebviewWindow 必须关闭 dragDropEnabled（HTML5 DnD 保命锁）", () => {
  // ⚠️ 单独跑约 200ms；全量跑时与其他 worker 竞争 IO 会慢数倍 → 显式放宽超时，
  //    但**不缩小扫描范围**（漏目录 = 漏锁，完整性优先）。
  test("全仓所有 new WebviewWindow( 的 options 都显式 dragDropEnabled: false", { timeout: 30000 }, () => {
    const bad: string[] = [];
    let checked = 0;
    for (const file of collectSourceFiles(SRC_ROOT)) {
      const src = fs.readFileSync(file, "utf8");
      const rel = path.relative(process.cwd(), file);
      // 匹配 new WebviewWindow(label, { ... }); 的 options 段（到同级的 ); 为止）
      const re = /new WebviewWindow\(([\s\S]*?)\);/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        checked++;
        if (!/dragDropEnabled:\s*false/.test(m[1])) {
          const line = src.slice(0, m.index).split("\n").length;
          bad.push(`${rel}:${line}`);
        }
      }
    }
    expect(checked, "一处 WebviewWindow 都没扫到 → 正则失效，本锁已形同虚设").toBeGreaterThan(5);
    expect(
      bad,
      "这些 WebviewWindow 没关 dragDropEnabled → 窗口内 HTML5 拖拽会被 Rust 层吃掉（拖拽树等全死）",
    ).toEqual([]);
  });

  test("主窗口 tauri.conf.json 同样关闭 dragDropEnabled（与运行时窗口口径一致）", () => {
    const confPath = path.resolve(REPO_ROOT, "src-tauri/tauri.conf.json");
    const conf = JSON.parse(fs.readFileSync(confPath, "utf8")) as {
      app?: { windows?: Array<Record<string, unknown>> };
    };
    const windows = conf.app?.windows ?? [];
    expect(windows.length, "主窗口配置不应为空").toBeGreaterThan(0);
    for (const w of windows) {
      expect(w.dragDropEnabled, `主窗口 ${String(w.label ?? "?")} 未关闭 dragDropEnabled`).toBe(false);
    }
  });
});
