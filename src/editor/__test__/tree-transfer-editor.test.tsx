// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-transfer 编辑区（TreeTransferRenderer）行为契约（2026-10-24 P3 + 中钮改版）
 *
 * 与发布端 tree-transfer-runtime.test.ts 互为两端。锁：
 *   - 每栏搜索框 + 全选/清空按钮渲染
 *   - 搜索过滤：命中项 + 父链保留、无关剪枝、原 key 不漂移
 *   - 全选/清空某栏勾选
 *   - 键盘方向键导航（roving tabindex）
 *   - 中钮四钮：› 选中右移 / » 全部右移 / « 全部左移 / ‹ 选中左移
 *   - 接口模式：fetch 到达后双栏渲染 + defaultRight（与发布端 runtime ⑪ 互为两端）
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeTransferRenderer } from "../renderers/TreeTransferRenderer";

const DATA = JSON.stringify([
  { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
  { label: "public" },
]);

let currentRoot: any = null;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => {
  if (currentRoot) { act(() => currentRoot.unmount()); currentRoot = null; }
  document.body.innerHTML = "";
});

function mount(config: Record<string, unknown> = {}) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  act(() => {
    currentRoot.render(
      React.createElement(TreeTransferRenderer, {
        config: { data: DATA, ...config },
        componentId: "c1", mode: "edit", width: 460, height: 300,
      } as any),
    );
  });
  return host;
}
const rowByKey = (host: HTMLElement, side: string, key: string) =>
  host.querySelector(`[data-side="${side}"][data-key="${key}"]`) as HTMLElement | null;
const cbText = (row: HTMLElement | null) => row?.querySelector("span")?.textContent ?? "";
const searchInputs = (host: HTMLElement) =>
  Array.from(host.querySelectorAll('input[placeholder="搜索"]')) as HTMLInputElement[];
function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const click = (host: HTMLElement, selector: string, index = 0) => {
  const el = host.querySelectorAll(selector)[index] as HTMLElement | undefined;
  if (!el) throw new Error(`未找到 ${selector}[${index}]`);
  act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
};

describe("tree-transfer 编辑区 P3 契约（2026-10-24）", () => {
  test("① 每栏搜索框 + 全选/清空按钮渲染", () => {
    const host = mount();
    expect(searchInputs(host).length, "左右各一个搜索框").toBe(2);
    expect(host.querySelectorAll('[title="全选"]').length, "左右各一个全选").toBe(2);
    expect(host.querySelectorAll('[title="清空"]').length, "左右各一个清空").toBe(2);
  });

  test("② 搜索过滤：命中 + 父链保留 + 无关剪枝 + 原 key 不漂移", () => {
    const host = mount();
    setInput(searchInputs(host)[0], "public");
    expect(rowByKey(host, "l", "1"), "public 应以原 key 1 出现（非重算）").toBeTruthy();
    expect(rowByKey(host, "l", "0"), "src 应被剪枝").toBeNull();
    // 切到 a.ts：父链 src 保留 + 命中子可见
    setInput(searchInputs(host)[0], "a.ts");
    expect(rowByKey(host, "l", "0"), "父链 src 应保留").toBeTruthy();
    expect(rowByKey(host, "l", "0-0"), "命中子 a.ts 应可见").toBeTruthy();
  });

  test("③ 全选 → 整栏勾选；清空 → 取消", () => {
    const host = mount();
    click(host, '[title="全选"]', 0);
    expect(cbText(rowByKey(host, "l", "0")), "全选后 src 复选框应 ✓").toBe("✓");
    expect(cbText(rowByKey(host, "l", "0-0")), "全选后叶子也应 ✓").toBe("✓");
    click(host, '[title="清空"]', 0);
    expect(cbText(rowByKey(host, "l", "0")), "清空后 src 复选框应空").toBe("");
  });

  test("④ 键盘方向键：↓ 移动焦点（roving tabindex）", () => {
    const host = mount();
    const list = host.querySelector('[data-list="l"]') as HTMLElement;
    act(() => { list.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); });
    expect(rowByKey(host, "l", "0")?.getAttribute("tabindex"), "首次 ↓ 焦点落在首行（tabindex=0）").toBe("0");
  });

  test("⑤ disabled：全选/清空按钮不生效", () => {
    const host = mount({ disabled: true });
    click(host, '[title="全选"]', 0);
    expect(cbText(rowByKey(host, "l", "0")), "只读态全选不应勾选").toBe("");
  });

  test("⑥ 移入右栏 ›：勾左栏 → 点 › → 右栏出现该节点", () => {
    const host = mount();
    // 勾左栏叶子 public（key 1）
    act(() => { rowByKey(host, "l", "1")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(cbText(rowByKey(host, "l", "1")), "点击后 public 应被勾选").toBe("✓");
    click(host, '[title="将勾选的节点移入右栏"]', 0);
    expect(rowByKey(host, "r", "0"), "移入后右栏应有 public（右栏首个 key=0）").toBeTruthy();
    expect(rowByKey(host, "l", "1"), "移入后左栏不应再有 public").toBeNull();
  });

  test("⑦ 移出到左栏 ‹：勾右栏 → 点 ‹ → 左栏出现该节点", () => {
    const host = mount();
    // 先勾左栏 public 移入右栏
    act(() => { rowByKey(host, "l", "1")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    click(host, '[title="将勾选的节点移入右栏"]', 0);
    // 再勾右栏 public（右栏 key 0）
    act(() => { rowByKey(host, "r", "0")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    click(host, '[title="将勾选的节点移回左栏"]', 0);
    expect(rowByKey(host, "l", "1"), "移出后左栏应恢复 public（原 key 1）").toBeTruthy();
    expect(rowByKey(host, "r", "0"), "移出后右栏不应再有 public").toBeNull();
  });

  test("⑧ »/« 全部移动：整栏互搬 + 子树完整（2026-10-24 中钮改版）", () => {
    const host = mount({ defaultRight: "1" });
    // 每栏独立 key 空间：defaultRight 把 public 移入右栏后，右栏 key 重排在 0
    expect(rowByKey(host, "r", "0"), "初始右栏应有 public（右栏 key 重排在 0）").toBeTruthy();
    // «：右栏整栏搬回左栏
    click(host, '[title="将右栏全部移回左栏"]', 0);
    expect(rowByKey(host, "r", "0"), "全部左移后右栏应空").toBeNull();
    expect(rowByKey(host, "l", "1"), "全部左移后 public 回左栏（原 key 1）").toBeTruthy();
    // »：左栏整栏搬去右栏（src 子树随整棵搬，自动展开）
    click(host, '[title="将左栏全部移入右栏"]', 0);
    expect(rowByKey(host, "l", "0"), "全部右移后左栏应空").toBeNull();
    expect(rowByKey(host, "r", "0"), "全部右移后右栏应有 src").toBeTruthy();
    expect(rowByKey(host, "r", "1"), "全部右移后右栏应有 public").toBeTruthy();
    expect(rowByKey(host, "r", "0-0"), "全部右移 src 子树随父整棵搬（a.ts）").toBeTruthy();
    expect(rowByKey(host, "r", "0-1"), "全部右移 src 子树随父整棵搬（b.ts）").toBeTruthy();
  });

  test("⑨ 接口模式：fetch 到达后双栏渲染 + defaultRight（与发布端 runtime ⑪ 互为两端）", async () => {
    const calls: string[] = [];
    (globalThis as any).fetch = async (url: string) => {
      calls.push(url);
      return {
        ok: true,
        json: async () => [
          { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
          { label: "public" },
        ],
      } as any;
    };
    const host = mount({ dataMode: "api", apiUrl: "/api/tree", defaultRight: "1" });
    // useApiDataFetch 的 effect 是异步的：flush 微任务 + act（与 tree-bound-datasource 同范式）
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(calls.some((u) => u.includes("/api/tree")), "应请求组件配置的接口地址").toBe(true);
    expect(rowByKey(host, "l", "0"), "接口数据到达后左栏应有 src").toBeTruthy();
    expect(rowByKey(host, "l", "0-0"), "接口数据子树应随父渲染（a.ts）").toBeTruthy();
    expect(rowByKey(host, "r", "0"), "defaultRight=1 → public 应进右栏（与发布端同口径）").toBeTruthy();
    delete (globalThis as any).fetch;
  });
});
