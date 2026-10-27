// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-select 发布端**运行时行为契约**（2026-10-21 方案 A 修复定版）
 *
 * 此前 tree-select-parity.test.ts 全是静态字符串断言，没有一项真的 boot 产物点过——
 * 用户实测「几乎无法使用」，探针诊断出 3 个 P0：本文件 boot 产物逐项锁行为：
 *   P0-1 labelOf 根节点 bug（选根节点触发器显示占位符）→ ③④⑥
 *   P0-2 renderPanel 整体重绘清掉常驻搜索框（搜索不可用）→ ⑦⑧⑪
 *   P0-3 箭头/行交互拆分（点箭头=纯展开；点行=选中）→ ⑨⑩
 * 静态结构契约仍由 tree-select-parity.test.ts 锁，两端互不替代。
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
    id: "c1", type: "tree-select", name: "sl",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 40 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
        { label: "public" },
      ]),
      ...config,
    },
  };
  return getCodegen("tree-select")!(comp, sink as never);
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

const trigger = () => document.querySelector('[role="combobox"]') as HTMLElement | null;
const panel = () => document.querySelector("[data-wcsel-panel]") as HTMLElement | null;
const opts = () => Array.from(document.querySelectorAll('[role="option"]')) as HTMLElement[];
const label = () => document.querySelector('[role="combobox"] span')?.textContent ?? "";
const searchBox = () => panel()?.querySelector("input") as HTMLInputElement | null;
const optByKey = (key: string) => opts().find((o) => o.getAttribute("data-key") === key);

afterEach(() => {
  document.documentElement.innerHTML = "";
  window.onerror = null;
});

describe("tree-select 发布端运行时行为（方案 A 修复定版）", () => {
  test("① boot 无崩（IIFE 同步执行零异常）", () => {
    boot(render({}));
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("② 点击触发器 → 浮层出现 + 选项渲染", () => {
    boot(render({}));
    trigger()!.click();
    expect(panel(), "浮层应创建并显示").toBeTruthy();
    expect(panel()!.style.display).toBe("block");
    expect(opts().map((o) => o.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining("src"), expect.stringContaining("public")]),
    );
  });

  test("③ P0-1：单选点根节点 → 触发器显示根标签（修复前永远显示占位符）", () => {
    boot(render({}));
    trigger()!.click();
    opts().find((o) => o.textContent === "public")!.click();
    expect(label(), "根节点选中应显示自身标签").toBe("public");
    expect(panel()!.style.display, "单选应关浮层").toBe("none");
  });

  test("④ P0-1：单选点深层节点 0-0 → 显示 a.ts", () => {
    boot(render({}));
    trigger()!.click();
    opts().find((o) => o.textContent === "a.ts")!.click();
    expect(label()).toBe("a.ts");
  });

  test("⑤ defaultValue 预选 → 初始显示 + is-sel 高亮", () => {
    boot(render({ defaultValue: "0-0" }));
    expect(label(), "预选 0-0 应显示 a.ts").toBe("a.ts");
    trigger()!.click();
    expect(optByKey("0-0")!.className, "应带 is-sel").toContain("is-sel");
  });

  test("⑥ 多选：根 + 叶子 → 触发器两值（P0-1 根值不丢）+ 确定按钮关闭", () => {
    boot(render({ multiple: true }));
    trigger()!.click();
    opts().find((o) => o.textContent === "public")!.click();
    opts().find((o) => o.textContent === "a.ts")!.click();
    expect(label(), "多选触发器应显示两值").toBe("public、a.ts");
    const ok = document.querySelector("[data-ok]") as HTMLElement | null;
    expect(ok, "确定按钮应出现").toBeTruthy();
    expect(ok!.style.display).toBe("block");
    expect(ok!.textContent).toContain("已选 2 项");
    ok!.click();
    expect(panel()!.style.display).toBe("none");
  });

  test("⑦ P0-2：搜索过滤命中 → 未命中剪枝 + 搜索框仍在", () => {
    boot(render({}));
    trigger()!.click();
    const sb = searchBox();
    expect(sb, "搜索框应渲染").toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    sb!.focus();
    setter.call(sb!, "a.ts");
    sb!.dispatchEvent(new Event("input", { bubbles: true }));
    const texts = opts().map((o) => o.textContent);
    expect(texts, "应只剩命中项 a.ts（父 src 保留）").toEqual(
      expect.arrayContaining([expect.stringContaining("a.ts")]),
    );
    expect(texts.some((t) => t === "public"), "未命中的 public 应被剪枝").toBe(false);
    expect(searchBox(), "重绘后搜索框必须仍在（P0-2 修复前被 innerHTML 清掉）").toBeTruthy();
  });

  test("⑧ P0-2：搜索无结果空态 → 提示文案 + 搜索框仍在（可改词重搜）", () => {
    boot(render({}));
    trigger()!.click();
    const sb = searchBox()!;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    sb.focus();
    setter.call(sb, "zzz");
    sb.dispatchEvent(new Event("input", { bubbles: true }));
    expect(panel()!.textContent, "应显示无匹配提示").toContain("无匹配结果");
    expect(searchBox(), "空态重绘后搜索框必须仍在").toBeTruthy();
  });

  test("⑨ P0-3：点箭头 → 纯展开（不选中、不关浮层）", () => {
    boot(render({ defaultExpandLevel: 0 }));
    trigger()!.click();
    expect(opts().some((o) => o.textContent === "a.ts"), "折叠态不应见 a.ts").toBe(false);
    const arrow = opts().find((o) => o.textContent === "src")!
      .querySelector('[class$="-arrow"]') as HTMLElement;
    expect(arrow, "分支行应有展开箭头").toBeTruthy();
    arrow.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(opts().some((o) => o.textContent === "a.ts"), "点箭头应展开出 a.ts").toBe(true);
    expect(label(), "点箭头不应改变选中").toBe("请选择");
    expect(panel()!.style.display, "点箭头不应关浮层").toBe("block");
  });

  test("⑩ P0-3：点行（叶子）→ 选中并关浮层", () => {
    boot(render({ defaultExpandLevel: 0 }));
    trigger()!.click();
    const arrow = opts().find((o) => o.textContent === "src")!
      .querySelector('[class$="-arrow"]') as HTMLElement;
    arrow.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    opts().find((o) => o.textContent === "a.ts")!.click();
    expect(label(), "点行应选中").toBe("a.ts");
    expect(panel()!.style.display, "单选点行应关浮层").toBe("none");
  });

  /* ── 2026-10-23 用户选定「先展开再选中」：折叠分支行第一击 = 只展开（不选中不关浮层），
      已展开分支行再击 = 选中；箭头交互不变。浏览深层不必逐次重开浮层。 ── */
  test("⑩-b 点折叠分支行 = 只展开；再击同一行 = 选中并关浮层", () => {
    boot(render({ defaultExpandLevel: 0 }));
    trigger()!.click();
    opts().find((o) => o.textContent === "src")!.click(); // 折叠分支行第一击
    expect(opts().some((o) => o.textContent === "a.ts"), "第一击应只展开出子行").toBe(true);
    expect(label(), "第一击不应选中").toBe("请选择");
    expect(panel()!.style.display, "第一击不应关浮层").toBe("block");
    opts().find((o) => o.textContent === "src")!.click(); // 已展开再击
    expect(label(), "再击应选中").toBe("src");
    expect(panel()!.style.display, "单选再击应关浮层").toBe("none");
  });

  test("⑪ P0-2：浮层常驻结构——开→关→开，搜索框与选项完整", () => {
    boot(render({}));
    trigger()!.click();
    trigger()!.click(); // 关
    expect(panel()!.style.display).toBe("none");
    trigger()!.click(); // 再开
    expect(searchBox(), "复用浮层后搜索框应仍在").toBeTruthy();
    expect(opts().length, "复用浮层后选项应重渲染").toBeGreaterThan(0);
    expect(bootErrors).toEqual([]);
  });

  test("⑫ 虚拟模式：点箭头展开 + 点行选中（OB 委托走同一 optClick）", () => {
    boot(render({ virtual: true, virtualRowHeight: 32, defaultExpandLevel: 0 }));
    trigger()!.click();
    expect(panel()!.style.display).toBe("block");
    const arrow = opts().find((o) => o.textContent === "src")!
      .querySelector('[class$="-arrow"]') as HTMLElement;
    expect(arrow, "虚拟模式分支行应有箭头").toBeTruthy();
    arrow.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(opts().some((o) => o.textContent === "a.ts"), "点箭头应展开出 a.ts").toBe(true);
    expect(label(), "点箭头不改变选中").toBe("请选择");
    opts().find((o) => o.textContent === "a.ts")!.click();
    expect(label(), "点行应选中").toBe("a.ts");
    expect(panel()!.style.display, "单选点行应关浮层").toBe("none");
  });

  /* ── P0-4 键盘导航（2026-10-21）：打开后 ↑↓ 移动高亮、→← 展开折叠/回父、Enter 选中 ── */
  const key = (k: string) =>
    trigger()!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

  test("⑬ P0-4：打开 → Enter 展开（先展开再选中）→ 再 Enter 选中（单选关浮层）", () => {
    boot(render({ defaultExpandLevel: 0 }));
    key("ArrowDown"); // 未打开 → 打开（ACT=0 src，本数据集里 src 是分支行）
    expect(panel()!.style.display).toBe("block");
    expect(
      trigger()!.getAttribute("aria-activedescendant") ?? "",
      "combobox 应挂 aria-activedescendant",
    ).toContain("-oa-0");
    // 2026-10-23「先展开再选中」：折叠分支行 Enter = 只展开；再击 = 选中
    key("Enter");
    expect(opts().some((o) => o.textContent === "a.ts"), "折叠分支行 Enter 应只展开").toBe(true);
    expect(label(), "展开不应改变选中").toBe("请选择");
    expect(panel()!.style.display, "展开不应关浮层").toBe("block");
    key("Enter"); // 已展开 → 选中
    expect(label(), "Enter 应落选中").toBe("src");
    expect(panel()!.style.display, "单选 Enter 应关浮层").toBe("none");
    expect(trigger()!.getAttribute("aria-activedescendant"), "关闭应清理 aria").toBeNull();
  });

  test("⑭ P0-4：→ 展开分支（高亮不动）→ ↓ 进入子行 → Enter 选中", () => {
    boot(render({ defaultExpandLevel: 0 }));
    key("ArrowDown"); // 打开，ACT=0(src)
    key("ArrowRight"); // 展开 src
    expect(opts().some((o) => o.textContent === "a.ts"), "→ 应展开出子行").toBe(true);
    expect(optByKey("0")!.className, "展开后高亮应留在分支行").toContain("is-act");
    key("ArrowDown"); // 进入第一个子行 0-0
    expect(optByKey("0-0")!.className).toContain("is-act");
    key("Enter");
    expect(label(), "Enter 选中子行").toBe("a.ts");
  });

  test("⑮ P0-4：← 折叠/回父；多选 Enter toggle + 确定计数", () => {
    boot(render({ defaultExpandLevel: 0 }));
    key("ArrowDown"); // ACT=0(src)
    key("ArrowRight"); // 展开
    key("ArrowDown"); // ACT=0-0(a.ts)
    key("ArrowLeft"); // 回父 → ACT=0
    expect(optByKey("0")!.className, "← 应回父高亮").toContain("is-act");
    key("ArrowLeft"); // 折叠 src
    expect(opts().some((o) => o.textContent === "a.ts"), "← 应折叠子树").toBe(false);
    // 2026-10-23「先展开再选中」：折叠分支行 Enter = 只展开；再击 = 选中
    key("Enter");
    expect(opts().some((o) => o.textContent === "a.ts"), "折叠分支行 Enter 应只展开").toBe(true);
    expect(label(), "展开不应选中").toBe("请选择");
    key("Enter");
    expect(label()).toBe("src");
  });

  test("⑯ P0-4：多选 Enter toggle 不关浮层 + 确定按钮计数", () => {
    boot(render({ multiple: true, defaultExpandLevel: 0 }));
    key("ArrowDown"); // 打开，ACT=0(src)
    // 2026-10-23「先展开再选中」：折叠分支行 Enter = 只展开（不勾选）；已展开再 Enter = toggle 选中
    key("Enter");
    expect(label(), "折叠分支行 Enter 应只展开不勾选").toBe("请选择");
    expect(opts().some((o) => o.textContent === "a.ts"), "Enter 应展开子树").toBe(true);
    key("Enter"); // 已展开 → 选中 src
    expect(label(), "src 应被勾选").toBe("src");
    key("ArrowDown"); // ACT=0-0(a.ts，展开后第一子行)
    key("Enter"); // toggle a.ts
    expect(label(), "应有两项").toBe("src、a.ts");
    expect(panel()!.style.display, "多选 Enter 不应关浮层").toBe("block");
    const ok = document.querySelector("[data-ok]") as HTMLElement;
    expect(ok!.style.display).toBe("block");
    expect(ok!.textContent).toContain("已选 2 项");
  });

  test("⑰ P0-4：Home/End 首末项 + Esc 关闭", () => {
    boot(render({ defaultExpandLevel: 0 }));
    key("ArrowDown"); // 打开 ACT=0
    key("End");
    expect(optByKey("1")!.className, "End 应高亮末项").toContain("is-act");
    key("Home");
    expect(optByKey("0")!.className, "Home 应高亮首项").toContain("is-act");
    key("Escape");
    expect(panel()!.style.display).toBe("none");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("⑱ P0-4：虚拟模式键盘导航（高亮 + Enter 选中）", () => {
    boot(render({ virtual: true, virtualRowHeight: 32, defaultExpandLevel: 0 }));
    key("ArrowDown"); // ACT=0(src)
    key("ArrowRight"); // 展开
    expect(opts().some((o) => o.textContent === "a.ts"), "虚拟态 → 应展开").toBe(true);
    key("ArrowDown");
    key("Enter");
    expect(label(), "虚拟态 Enter 应选中").toBe("a.ts");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  /* ── P1-1 复选框模式（2026-10-21）：多选行首勾框 + 父子级联 + 半选派生 ── */
  const CB = { multiple: true, checkboxMode: true, defaultExpandLevel: 99 };
  // ⚠️ 勾框带状态类（is-on/is-half）→ 必须用**包含**匹配；$= 结尾匹配在选中态失配
  const boxOf = (key: string) =>
    optByKey(key)?.querySelector('[class*="-box"]') as HTMLElement | null;

  test("⑲ P1-1：勾父 → 后代全勾 + 叶子值显示 + 确定计数；再勾父取消 → 全清", () => {
    boot(render(CB));
    trigger()!.click();
    expect(boxOf("0"), "checkbox 模式行首应有勾框").toBeTruthy();
    opts().find((o) => o.textContent === "src")!.click();
    // 选中值 = 叶子键（父子不重复计数，树选择器事实标准）；父标签由叶子推出
    expect(label(), "勾父应级联铺满后代，值为全部叶子").toBe("a.ts、b.ts");
    expect(boxOf("0-0")!.className, "子行应级联全勾").toContain("is-on");
    expect(boxOf("0-1")!.className).toContain("is-on");
    const ok = document.querySelector("[data-ok]") as HTMLElement;
    expect(ok!.textContent, "确定按钮应计叶子键").toContain("已选 2 项");
    expect(panel()!.style.display, "checkbox 模式点行不关浮层").toBe("block");
    opts().find((o) => o.textContent === "src")!.click(); // 再点父 = 取消
    expect(label(), "取消父应清空全部后代").toBe("请选择");
    expect(boxOf("0-0")!.className, "子行应级联清勾").not.toContain("is-on");
  });

  test("⑳ P1-1：只勾子 → 父行半选（is-half）；点父 → 铺满后代", () => {
    boot(render(CB));
    trigger()!.click();
    opts().find((o) => o.textContent === "a.ts")!.click();
    expect(boxOf("0")!.className, "部分子勾 → 父行半选").toContain("is-half");
    expect(label(), "半选父不占选中值").toBe("a.ts");
    opts().find((o) => o.textContent === "src")!.click(); // 点半选父 = 铺满
    expect(boxOf("0-0")!.className, "点父应铺满后代").toContain("is-on");
    expect(boxOf("0-1")!.className).toContain("is-on");
    expect(label(), "应含全部叶子").toBe("a.ts、b.ts");
  });

  test("㉑ P1-1：点箭头 = 纯展开（不勾选）；单选忽略 checkboxMode（回落高亮模式）", () => {
    boot(render(CB));
    trigger()!.click();
    const arrow = opts().find((o) => o.textContent === "public")!;
    expect(arrow.querySelector('[class*="-box"]'), "叶子行也有勾框（可勾选叶子）").toBeTruthy();
    const single = render({ checkboxMode: true }); // 单选 + checkboxMode
    expect(single, "单选不得注入勾框规则").not.toContain("-box{");
    expect(single, "单选不得注入勾选集合").not.toContain("var CHECKED");
    expect(single, "单选 optClick 回落老路径").toContain("SEL = [key];");
    boot(single);
    trigger()!.click();
    opts().find((o) => o.textContent === "public")!.click();
    expect(label(), "单选仍点行即关").toBe("public");
    expect(panel()!.style.display).toBe("none");
  });

  test("㉒ P1-1：checkbox 键盘 Enter toggle + defaultValue 级联初始化", () => {
    boot(render({ multiple: true, checkboxMode: true, defaultValue: "0" }));
    expect(label(), "默认勾父应级联初始化（值为叶子）").toBe("a.ts、b.ts");
    trigger()!.click();
    expect(boxOf("0")!.className).toContain("is-on");
    // 打开时 ACT 初值 = validSel()[0]（叶子键口径）= 0-0(a.ts)
    key("ArrowDown"); // ACT: 0-0(a.ts) → 0-1(b.ts)
    key("Enter"); // toggle b.ts = 取消
    expect(label(), "键盘 Enter 应级联取消").toBe("a.ts");
    key("Enter"); // 再 toggle = 勾上
    expect(label()).toBe("a.ts、b.ts");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  /* ── P1-2 连接线（2026-10-22）：扁平行结构纯 CSS 几何 ── */
  test("㉓ P1-2：连接线类挂载（展开后子行 is-sub/is-last + 父行 is-open + stub）", () => {
    boot(render({ showLine: true, defaultExpandLevel: 0 }));
    trigger()!.click();
    // 折叠态：只有根行（level 0）→ 无 is-sub
    expect(opts().every((o) => !o.className.includes("is-sub")), "根行不应有连接线").toBe(true);
    expect(opts()[0].querySelector('[class*="-stub"]'), "根行应有 stub 元素（隐藏态）").toBeTruthy();
    const arrow = opts().find((o) => o.textContent === "src")!
      .querySelector('[class$="-arrow"]') as HTMLElement;
    arrow.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const sub = opts().filter((o) => o.className.includes("is-sub"));
    expect(sub.length, "展开后子行应挂 is-sub").toBe(2);
    expect(optByKey("0-0")!.className, "a.ts 非末行 → 竖段贯穿").not.toContain("is-last");
    expect(optByKey("0-1")!.className, "b.ts 是末行 → 竖段收行心").toContain("is-last");
    expect(opts().find((o) => o.getAttribute("data-key") === "0")!.className, "展开的父行应带 is-open").toContain("is-open");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  /* ── P2 表单回写 + 变更事件（2026-10-22）── */
  test("㉔ P2：单选节点 → 隐藏 input 值更新 + 派发 wc:tree-select-change（detail 带 name/value/keys/labels）", () => {
    boot(render({}));
    const events: any[] = [];
    document.addEventListener("wc:tree-select-change", (e) => events.push((e as CustomEvent).detail));
    // 初始化不应派发事件（refreshLabel(true) 为 silent）
    expect(events.length, "初始化不应派发变更事件").toBe(0);
    trigger()!.click();
    opts().find((o) => o.textContent?.trim() === "public")!.click(); // 根节点 key="1"
    expect(events.length, "选中应派发一次变更事件").toBe(1);
    const d = events[0];
    expect(d.name).toBe("tree-select");
    expect(d.value).toBe("1");
    expect(d.keys).toEqual(["1"]);
    expect(d.labels).toEqual(["public"]);
    // 隐藏 input 值应同步
    const hidden = document.querySelector('input[type="hidden"]') as HTMLInputElement | null;
    expect(hidden, "应存在隐藏 input").toBeTruthy();
    expect(hidden!.value).toBe("1");
    expect(hidden!.name).toBe("tree-select");
    // 重新打开并清空 → 事件再派发、值清空
    trigger()!.click();
    const clr = document.querySelector('[class$="-clr"]') as HTMLElement | null;
    expect(clr, "可清空实例应有清空键").toBeTruthy();
    clr!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(events.length, "清空应再派发一次变更事件").toBe(2);
    expect((document.querySelector('input[type="hidden"]') as HTMLInputElement).value).toBe("");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  /* ── 2026-10-22 预览态双 bug 修复（用户实测，CDP 真实事件驱动实锤；jsdom 侧锁行为判据）── */
  test("㉕ 预览态 bug 2：面板内滚动不关浮层（目标判据）；外部滚动仍关（监听未失效）", () => {
    boot(render({}));
    trigger()!.click();
    expect(panel()!.style.display).toBe("block");
    /* 真实 Chrome 中 scroll 不冒泡但捕获照走 window（CDP 实测 wheel:DIV → scroll:DIV）——
       修复前这条监听无目标判据，浮层内滚一下列表面就闪退。jsdom dispatch 同样走捕获路径。 */
    panel()!.dispatchEvent(new Event("scroll"));
    expect(panel()!.style.display, "面板内滚动不得关浮层").toBe("block");
    // 判据必须有区分度：页面级滚动（body/documentElement，在面板之外）照关
    // （fixed 坐标会失效，必须关——原语义保留）
    document.body.dispatchEvent(new Event("scroll"));
    expect(panel()!.style.display, "页面滚动应关浮层").toBe("none");
  });

  test("㉖ 预览态 bug 2：虚拟态 OB 内滚动不关浮层", () => {
    boot(render({ virtual: true, virtualRowHeight: 32 }));
    trigger()!.click();
    expect(panel()!.style.display).toBe("block");
    const ob = panel()!.querySelector('[class$="-ob"]') as HTMLElement | null;
    expect(ob, "虚拟态应有选项滚动容器 OB").toBeTruthy();
    ob!.dispatchEvent(new Event("scroll"));
    expect(panel()!.style.display, "OB 内滚动不得关浮层（OB 在 panel 内）").toBe("block");
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("㉗ 预览态 bug 2：wheel 链条切断——不可滚方向 preventDefault；可滚未到底不拦", () => {
    boot(render({}));
    trigger()!.click();
    const p = panel()!;
    const fire = (deltaY: number) => {
      const e = new WheelEvent("wheel", { deltaY, cancelable: true, bubbles: true });
      p.dispatchEvent(e);
      return e.defaultPrevented;
    };
    /* jsdom 无布局：scrollHeight/clientHeight 恒 0 → 两方向均「不可滚」→ 都应被拦。
       对应真实场景「内容不溢出压根滚不动」时 wheel 链条不传导到页面。 */
    expect(fire(100), "内容不溢出（几何 0）：向下滚应被拦").toBe(true);
    expect(fire(-100), "内容不溢出（几何 0）：向上滚应被拦").toBe(true);
    // 遮蔽几何：可滚但未到底 → 不拦（用户仍能正常滚列表）
    Object.defineProperty(p, "scrollHeight", { value: 1000, configurable: true });
    Object.defineProperty(p, "clientHeight", { value: 400, configurable: true });
    Object.defineProperty(p, "scrollTop", { value: 0, writable: true, configurable: true });
    expect(fire(100), "可滚未到底：向下滚不应被拦").toBe(false);
    p.scrollTop = 600; // max = 600
    expect(fire(100), "滚到底：应切断 wheel 链条").toBe(true);
    p.scrollTop = 300;
    expect(fire(-100), "未滚到顶：向上滚不应被拦").toBe(false);
    p.scrollTop = 0;
    expect(fire(-100), "滚到顶：应切断 wheel 链条").toBe(true);
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });
});

describe("缩进回归：深层节点 margin-left 必须 = level*indent（2026-10-22 修复 flatten 缺 level 参）", () => {
  const DEEP = JSON.stringify([
    { label: "L0-A", children: [
      { label: "L1-A", children: [
        { label: "L2-A", children: [ { label: "L3-A" } ] },
        { label: "L2-B" },
      ]},
      { label: "L1-B" },
    ]},
    { label: "L0-B" },
  ]);
  const ml = (key: string) => {
    const o = opts().find((x) => x.getAttribute("data-key") === key)!;
    return o.style.marginLeft;
  };
  const px = (v: string) => Number(v.replace("px", ""));

  test("indent=2：0 / 2 / 4 / 6 均匀，无字符串拼接式爆量", () => {
    boot(render({ indent: 2, data: DEEP, defaultValue: "0" }));
    trigger()!.click();
    expect(px(ml("0")), "L0").toBe(0);
    expect(px(ml("0-0")), "L1").toBe(2);
    expect(px(ml("0-0-0")), "L2").toBe(4);
    expect(px(ml("0-0-0-0")), "L3（此前爆成 11*2=22）").toBe(6);
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });

  test("indent=18：0 / 18 / 36 / 54 均匀（此前 L2 爆成 198）", () => {
    boot(render({ indent: 18, data: DEEP, defaultValue: "0" }));
    trigger()!.click();
    expect(px(ml("0")), "L0").toBe(0);
    expect(px(ml("0-0")), "L1").toBe(18);
    expect(px(ml("0-0-0")), "L2").toBe(36);
    expect(px(ml("0-0-0-0")), "L3").toBe(54);
  });
});

describe("自定义图标发布端修复（2026-10-23）：ctx.iconData 烘 CUST_ICONS → 运行时渲 <img>", () => {
  const ICON_DATA = JSON.stringify([
    { label: "根", icon: "custom-ico1", children: [{ label: "子" }] },
    { label: "无图标的根" },
  ]);
  const iconData = { "custom-ico1": "data:image/png;base64,AAA" };

  test("㊱ 传 iconData：打开浮层 → custom 节点行内含 <img src=data:...>", () => {
    boot(render({ data: ICON_DATA }, iconData));
    trigger()!.click();
    const row = optByKey("0")!;
    expect(row, "行应存在").toBeTruthy();
    const img = row.querySelector('img[src^="data:image/png;base64,AAA"]');
    expect(img, "custom 图标应渲染为 <img>（修复前恒空串）").toBeTruthy();
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
    // 无图标的节点不产 img
    expect(optByKey("1")!.querySelector("img"), "无 icon 数据不渲染图标").toBeNull();
  });

  test("㊲ 不传 iconData：零注入（无 CUST_ICONS）+ custom 节点图标回落空串", () => {
    const html = render({ data: ICON_DATA });
    expect(html, "无 iconData 不烘 CUST_ICONS").not.toContain("CUST_ICONS");
    boot(html);
    trigger()!.click();
    expect(optByKey("0")!.querySelector("img"), "custom 图标静默不渲染（旧行为）").toBeNull();
    expect(bootErrors, bootErrors.join("; ")).toEqual([]);
  });
});
