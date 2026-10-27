// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-menu 展开/折叠子树滑入滑出动画（2026-10-24 十五轮，用户要求对齐 ExtJS 手感）
 *
 * 机制：activate 对「静态子树」分支点击不再整树 renderNow，而是就地插删 + 临时容器高度过渡，
 *      过渡结束（240ms 兜底）拆包还原平铺结构。懒加载展开 / 虚拟滚动仍走旧 renderNow 路径。
 *
 * 本文件锁（真实 click 事件驱动 activate 闭包）：
 * ① 折叠：动画期间三行仍在 DOM（临时容器包裹）→ 结束后子行移除、aria/is-open 同步；
 * ② 展开：动画期间子行已就位 → 结束后拆包还原平铺、aria/is-open 同步；
 * ③ 动画路径终态 == 整树重建终态（__renderMenu 全量重渲后 data-key 序列不变）；
 * ④ rapid 连点（展开动画中再点折叠）：finishAnim 先同步结清上一段，不残留临时容器、终态正确。
 */
import { describe, test, expect, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const DATA = [
  { label: "A", icon: "dashboard", children: [{ label: "A-1" }] },
  { label: "B" },
];

const render = (): string => {
  const sink: any = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-menu", name: "mn",
    transform: createDefaultTransform({ x: 0, y: 0, width: 220, height: 400 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: JSON.stringify(DATA), showIcon: true },
  };
  return getCodegen("tree-menu")!(comp, sink as never);
};

const bootErrors: string[] = [];
function boot(html: string) {
  document.documentElement.innerHTML = html;
  window.onerror = (m: any) => { bootErrors.push(String(m)); };
  for (const s of Array.from(document.querySelectorAll("script"))) {
    try { eval(s.textContent || ""); }
    catch (e: any) { bootErrors.push(e?.message ?? String(e)); }
  }
}
const root = () => document.querySelector('[role="tree"]') as HTMLElement | null;
const rowKeys = () =>
  Array.from((root() as HTMLElement).querySelectorAll("[data-key]")).map((e) => e.getAttribute("data-key"));
const row0 = () => (root() as HTMLElement).querySelector('[data-key="0"]') as HTMLElement;
const holder = () => (root() as HTMLElement).querySelector('[class$="-anim"]') as HTMLElement | null;
const click = (el: HTMLElement) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  document.documentElement.innerHTML = "";
  window.onerror = null;
  bootErrors.length = 0;
});

describe("tree-menu 展开/折叠子树滑入滑出动画（2026-10-24 十五轮）", () => {
  test("① 折叠：动画期间行仍在（临时容器），结束后移除 + aria/is-open 同步", async () => {
    boot(render());
    expect(bootErrors, "boot 不应抛错").toHaveLength(0);
    // 默认 expandLevel=99 → A("0") 种子展开
    expect(rowKeys()).toEqual(["0", "0-0", "1"]);
    click(row0());
    expect(bootErrors, "折叠不应抛错").toHaveLength(0);
    // 动画进行中：子行仍挂在临时容器里（结构未瞬移）
    expect(rowKeys(), "折叠动画期间子行应在临时容器中保留").toEqual(["0", "0-0", "1"]);
    expect(holder(), "折叠动画期间应存在临时动画容器").not.toBeNull();
    expect(row0().getAttribute("aria-expanded"), "折叠后 aria-expanded=false").toBe("false");
    expect(row0().classList.contains("is-open"), "折叠后应移除 is-open").toBe(false);
    await wait(320);
    expect(rowKeys(), "折叠动画结束后子行应移除").toEqual(["0", "1"]);
    expect(holder(), "动画结束后临时容器应拆包移除").toBeNull();
  });

  test("② 展开：动画期间子行已就位，结束后拆包还原平铺 + aria/is-open 同步", async () => {
    boot(render());
    click(row0()); // 先折叠
    await wait(320);
    expect(rowKeys()).toEqual(["0", "1"]);
    click(row0()); // 再展开
    expect(bootErrors, "展开不应抛错").toHaveLength(0);
    expect(rowKeys(), "展开动画期间子行应已构建就位").toEqual(["0", "0-0", "1"]);
    expect(holder(), "展开动画期间应存在临时动画容器").not.toBeNull();
    expect(row0().getAttribute("aria-expanded"), "展开后 aria-expanded=true").toBe("true");
    expect(row0().classList.contains("is-open"), "展开后应加 is-open（箭头 CSS 过渡旋转）").toBe(true);
    await wait(320);
    expect(rowKeys(), "展开动画结束后应拆包还原平铺结构").toEqual(["0", "0-0", "1"]);
    expect(holder(), "动画结束后临时容器应拆包移除").toBeNull();
  });

  test("③ 动画路径终态 == 整树重建终态（同源无漂移）", async () => {
    boot(render());
    click(row0()); await wait(320);   // 折叠
    click(row0()); await wait(320);   // 再展开
    const keysAfterAnim = rowKeys();
    // 整树重建（__renderMenu 同源 buildItemJs）后序列必须一致
    (root() as any).__renderMenu(JSON.parse(JSON.stringify(DATA)));
    expect(rowKeys(), "动画路径终态应与整树重建逐行一致").toEqual(keysAfterAnim);
    expect(holder(), "整树重建前应结清动画（无残留容器）").toBeNull();
  });

  test("④ rapid 连点（展开动画中再点折叠）：先结清上一段，终态正确、无残留", async () => {
    boot(render());
    click(row0()); await wait(320);          // 折叠到 ["0","1"]
    click(row0());                            // 展开动画进行中…
    expect(rowKeys()).toEqual(["0", "0-0", "1"]);
    click(row0());                            // 立刻再点折叠 → finishAnim 结清 + 折叠动画
    expect(bootErrors, "连点不应抛错").toHaveLength(0);
    expect(rowKeys(), "连点后子行应进入第二段动画容器").toEqual(["0", "0-0", "1"]);
    await wait(320);
    expect(rowKeys(), "连点终态应为折叠态").toEqual(["0", "1"]);
    expect(holder(), "连点终态不应残留临时容器").toBeNull();
    expect(row0().getAttribute("aria-expanded")).toBe("false");
  });
});
