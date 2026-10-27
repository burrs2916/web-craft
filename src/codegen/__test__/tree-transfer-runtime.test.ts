// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-transfer 发布端**运行时行为契约**（2026-10-24 完善：搬运保图标 + 勾选级联 + disabled 守卫）
 *
 * 静态结构契约仍由 tree-transfer-parity.test.ts 锁；本文件 boot 产物逐项锁行为。
 */
import { describe, test, expect, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>, iconData?: Record<string, string>): string => {
  const sink: any = { pageScripts: [] as string[], pageStyles: [] as string[] };
  if (iconData) sink.iconData = iconData;
  const comp: any = {
    id: "c1", type: "tree-transfer", name: "tr",
    transform: createDefaultTransform({ x: 0, y: 0, width: 460, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "src", icon: "custom-ico1", children: [{ label: "a.ts" }, { label: "b.ts" }] },
        { label: "public" },
      ]),
      ...config,
    },
  };
  return getCodegen("tree-transfer")!(comp, sink as never);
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

const rows = (side: "l" | "r") =>
  Array.from(document.querySelectorAll(`[data-side="${side}"]`)) as HTMLElement[];
const rowByKey = (side: "l" | "r", key: string) =>
  rows(side).find((o) => o.getAttribute("data-key") === key);
const btn = (act: string) => document.querySelector(`[data-act="${act}"]`) as HTMLElement | null;
const listOf = (side: "l" | "r") => document.querySelector(`[data-list="${side}"]`) as HTMLElement;
const inputOf = (side: "l" | "r") => document.querySelector(`input[data-side="${side}"]`) as HTMLInputElement;
const mini = (side: "l" | "r", act: string) =>
  document.querySelector(`[data-act="${act}"][data-side="${side}"]`) as HTMLElement | null;
const fireInput = (el: HTMLInputElement) => el.dispatchEvent(new Event("input", { bubbles: true }));
const keydown = (side: "l" | "r", key: string) =>
  listOf(side).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

afterEach(() => {
  document.documentElement.innerHTML = "";
  window.onerror = null;
});

describe("tree-transfer 发布端运行时行为（2026-10-24 完善定版）", () => {
  test("① boot 无崩（IIFE 同步执行零异常）", () => {
    boot(render({}));
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("② 初始：左栏渲染、带自定义图标的节点渲 <img>", () => {
    boot(render({}, { "custom-ico1": "data:image/png;base64,AAA" }));
    expect(rowByKey("l", "0"), "左栏应有 src 行").toBeTruthy();
    const img = rowByKey("l", "0")!.querySelector('img[src^="data:image/png;base64,AAA"]');
    expect(img, "自定义图标应渲染为 <img>（编辑端可见、发布端不丢）").toBeTruthy();
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("③ P0 + 级联：勾选 src 分支 → 父 is-checked + 整棵子树搬到右栏 + 图标仍保留", () => {
    boot(render({}, { "custom-ico1": "data:image/png;base64,AAA" }));
    // 勾选 src（级联勾选整棵子树）
    rowByKey("l", "0")!.click();
    expect(rowByKey("l", "0")!.className, "父应 is-checked").toContain("is-checked");
    btn("toRight")!.click();
    const moved = rowByKey("r", "0");
    expect(moved, "移入后右栏应有 src 行").toBeTruthy();
    const img = moved!.querySelector('img[src^="data:image/png;base64,AAA"]');
    expect(img, "搬运后图标必须仍在（2026-10-24 修复漂移植）").toBeTruthy();
    // 同时子节点 a.ts/b.ts 也随子树搬到右栏（级联正确性）
    expect(rowByKey("r", "0-0"), "子树随父搬到右栏").toBeTruthy();
    expect(rowByKey("r", "0-1"), "子树随父搬到右栏").toBeTruthy();
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("④ 半选：只勾一个子 → 子 is-checked、父 is-half（非全选）", () => {
    boot(render({}));
    rowByKey("l", "0-0")!.click();
    expect(rowByKey("l", "0-0")!.className, "被勾子应 is-checked").toContain("is-checked");
    expect(rowByKey("l", "0")!.className, "父应 is-half").toContain("is-half");
    expect(rowByKey("l", "0")!.className, "父非全选").not.toContain("is-checked");
    // 再勾另一个子 → 整棵子树全选 → 父升级为 is-checked
    rowByKey("l", "0-1")!.click();
    expect(rowByKey("l", "0")!.className, "两子都勾 → 父全选").toContain("is-checked");
    expect(rowByKey("l", "0")!.className, "不应再是半选").not.toContain("is-half");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("⑤ disabled 只读：行点击不响应勾选", () => {
    boot(render({ disabled: true }));
    rowByKey("l", "0")!.click();
    expect(rowByKey("l", "0")!.className, "只读态点击不应勾选").not.toContain("is-checked");
    expect(rowByKey("l", "0-0")!.className, "只读态不应出现级联勾选").not.toContain("is-checked");
    expect(btn("toRight")!.className, "只读态中钮应禁用").toContain("is-off");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("⑥ P3 搜索：关键字过滤命中项 + 强制展开父链 + 无关剪枝", () => {
    boot(render({}));
    const input = inputOf("l");
    input.value = "a.ts";
    fireInput(input);
    expect(rowByKey("l", "0"), "命中父链 src 应保留").toBeTruthy();
    expect(rowByKey("l", "0-0"), "命中项 a.ts 应可见（强制展开）").toBeTruthy();
    expect(rowByKey("l", "1"), "未命中且无命中子的 public 应被剪枝").toBeUndefined();
    // 勾选态映射不因过滤漂移：过滤态勾 a.ts 后清空仍 is-checked
    rowByKey("l", "0-0")!.click();
    input.value = "";
    fireInput(input);
    expect(rowByKey("l", "1"), "清空后 public 恢复").toBeTruthy();
    expect(rowByKey("l", "0-0")!.className, "清空后勾选态应保留（key 路径未漂移）").toContain("is-checked");
    // key 保留铁证：过滤 "public"（剪掉首节点 src）→ public 仍以原 key 1 出现，不被重算成 0
    input.value = "public";
    fireInput(input);
    expect(rowByKey("l", "1"), "public 应以原 key 1 出现（非重算 key）").toBeTruthy();
    expect(rowByKey("l", "0"), "src 应被剪枝").toBeUndefined();
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("⑦ P3 全选/清空：勾选整栏 / 一键清空", () => {
    boot(render({}));
    mini("l", "selAll")!.click();
    expect(rowByKey("l", "0")!.className, "全选后 src 应勾选").toContain("is-checked");
    expect(rowByKey("l", "0-0")!.className, "全选后叶子也应勾选").toContain("is-checked");
    mini("l", "clear")!.click();
    expect(rowByKey("l", "0")!.className, "清空后 src 应取消").not.toContain("is-checked");
    expect(rowByKey("l", "0-0")!.className, "清空后叶子应取消").not.toContain("is-checked");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("⑧ P3 键盘导航：方向键移动焦点 + Enter 勾选当前行", () => {
    boot(render({}));
    keydown("l", "ArrowDown");
    expect(rowByKey("l", "0")!.className, "首次 ↓ 焦点落在首行").toContain("is-focus");
    keydown("l", "ArrowDown");
    expect(rowByKey("l", "0-0")!.className, "再次 ↓ 焦点下移到子行").toContain("is-focus");
    keydown("l", "Enter");
    expect(rowByKey("l", "0-0")!.className, "Enter 勾选当前焦点行").toContain("is-checked");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("⑨ P3 虚拟 variant：boot + 搬移 + 搜索同口径", () => {
    boot(render({ virtual: true }));
    expect(rowByKey("l", "0"), "虚拟：左栏应渲染 src").toBeTruthy();
    rowByKey("l", "0")!.click();
    btn("toRight")!.click();
    expect(rowByKey("r", "0"), "虚拟：搬移后右栏应有 src").toBeTruthy();
    const input = inputOf("r");
    input.value = "src";
    fireInput(input);
    expect(rowByKey("r", "0"), "虚拟：右栏搜索命中 src").toBeTruthy();
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("⑩ »/« 全部移动：整栏互搬 + 空栏置灰（2026-10-24 中钮改版）", () => {
    boot(render({}));
    expect(btn("toRightAll")!.className, "初始左栏非空 » 不应置灰").not.toContain("is-off");
    expect(btn("toLeftAll")!.className, "初始右栏空 « 应置灰").toContain("is-off");
    // »：左栏整栏（src 子树 + public）搬去右栏
    btn("toRightAll")!.click();
    expect(rowByKey("l", "0"), "全部右移后左栏应空").toBeUndefined();
    expect(rowByKey("r", "0"), "全部右移后右栏应有 src").toBeTruthy();
    expect(rowByKey("r", "1"), "全部右移后右栏应有 public").toBeTruthy();
    expect(rowByKey("r", "0-0"), "全部右移子树随父整棵搬（a.ts）").toBeTruthy();
    expect(rowByKey("r", "0-1"), "全部右移子树随父整棵搬（b.ts）").toBeTruthy();
    expect(btn("toRightAll")!.className, "左栏空后 » 应置灰").toContain("is-off");
    expect(btn("toLeftAll")!.className, "右栏非空 « 应可点").not.toContain("is-off");
    // «：右栏整栏搬回左栏
    btn("toLeftAll")!.click();
    expect(rowByKey("r", "0"), "全部左移后右栏应空").toBeUndefined();
    expect(rowByKey("l", "0"), "全部左移后左栏恢复 src").toBeTruthy();
    expect(rowByKey("l", "1"), "全部左移后左栏恢复 public").toBeTruthy();
    expect(rowByKey("l", "0-0"), "全部左移子树随父整棵回（a.ts）").toBeTruthy();
    expect(btn("toLeftAll")!.className, "右栏空后 « 应置灰").toContain("is-off");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("⑪ 接口模式：fetch 到达后双栏渲染 + defaultRight + 可搬运", async () => {
    const origFetch = (globalThis as any).fetch;
    const calls: string[] = [];
    (globalThis as any).fetch = (url: string) => {
      calls.push(String(url));
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve([
          { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
          { label: "public" },
        ]),
      });
    };
    try {
      boot(render({ dataMode: "api", apiUrl: "https://api.example.com/tree", defaultRight: "1" }));
      expect(calls.length, "boot 后应发起一次接口请求（loader 变量名错误时请求根本发不出）").toBe(1);
      expect(bootErrors, bootErrors.join("; ")).toEqual([]);
      // 等 fetch 微链（res.json().then）走完
      await new Promise((r) => setTimeout(r, 0));
      expect(bootErrors, bootErrors.join("; ")).toEqual([]);
      // 数据到达后：左栏渲染 src 整树；defaultRight "1" → public 进右栏（与编辑端同口径）
      expect(rowByKey("l", "0"), "接口数据到达后左栏应有 src").toBeTruthy();
      expect(rowByKey("l", "0-0"), "接口数据子树应随父渲染（a.ts）").toBeTruthy();
      expect(rowByKey("r", "0"), "defaultRight=1 → public 应进右栏").toBeTruthy();
      expect(rowByKey("l", "1"), "public 不应再留在左栏").toBeUndefined();
      // 接口数据同样可搬运：勾 src → » 全部右移
      rowByKey("l", "0")!.click();
      btn("toRightAll")!.click();
      expect(rowByKey("l", "0"), "全部右移后左栏应空").toBeUndefined();
      expect(rowByKey("r", "1"), "全部右移后右栏应有 src（public 占 0）").toBeTruthy();
      expect(bootErrors, bootErrors.join("; ")).toEqual([]);
    } finally {
      (globalThis as any).fetch = origFetch;
    }
  });
});
