// @vitest-environment jsdom
/**
 * 树形表格 tree-table「树的基本形态」测试（2026-10-20 P2 视觉同构）
 *
 * 背景：用户实测反馈「树形表格最基本的树都没有、表格无法展开、前面的 logo 不见」。
 * 根因（产物级实证）：defaultConfig 的数据是 3 个**平级**节点
 *   → 0 个分支、0 个展开箭头、什么都不能展开（tree 家族 8 个变体一律用嵌套 DEFAULT_TREE_DATA）。
 *
 * 本文件锁住「树的基本形态」必须成立：
 *  - 默认配置渲染出来就得是一棵**有层级**的树（分支/箭头/图标齐备）；
 *  - 点击行可展开/折叠（树的定义性行为）；
 *  - 箭头 16×16 / 叶子圆点 6×6（tree 家族统一视觉，树表此前是 14×14 / 5×5）；
 *  - 选中行文字转 activeColor（tree.ts 同款规则）；
 *  - 只读行带 is-ro（禁手型光标与悬停底色的判据）；
 *  - showLine 连接线：子层级行带 is-sub + --rail 变量 + 对应 CSS。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { componentRegistry } from "../../editor/registry";

initBuiltinCodegens();
registerTableComponents();

const NESTED = JSON.stringify([
  { label: "src", icon: "folder", type: "目录", size: 1280, children: [
    { label: "a.ts", icon: "description", type: "文件", size: 512 },
    { label: "b.ts", icon: "description", type: "文件", size: 256 },
  ] },
  { label: "docs", icon: "folder", type: "目录", size: 64 },
]);
const COLS = JSON.stringify([{ field: "type", header: "类型" }]);

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: NESTED,
      columns: COLS,
      defaultExpandLevel: 0,
      virtual: false,
      ...config,
    },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

/** 用注册表里的 defaultConfig 渲染（= 用户把组件拖到画布上的初始状态） */
const renderRegisteredDefault = (): string => {
  const def = componentRegistry.get("tree-table")!;
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: JSON.parse(JSON.stringify(def.defaultConfig ?? {})),
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];
const rowLabels = () => rowEls().map((r) => (r.querySelector('[class$="-lbl"]')?.textContent ?? ""));
const rowByKey = (key: string) => rowEls().find((r) => r.getAttribute("data-key") === key) as HTMLElement | undefined;
const arrows = () => document.querySelectorAll('[class$="-arrow"]');
const leaves = () => document.querySelectorAll('[class$="-leaf"]');
const icons = () => document.querySelectorAll('[class$="-ico"]');
const click = (el: HTMLElement | undefined) => {
  if (!el) throw new Error("元素不存在");
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
}, 30_000);

afterEach(() => {
  document.documentElement.innerHTML = "";
});

function boot(html: string) {
  document.documentElement.innerHTML = html;
  for (const s of Array.from(document.querySelectorAll("script"))) {
    eval(s.textContent || "");
  }
}

describe("tree-table 树的基本形态（发布端）", () => {
  test("① 默认配置（拖到画布的初始状态）就得是一棵有层级的树", () => {
    boot(renderRegisteredDefault());
    const rows = rowEls();
    expect(rows.length, "默认数据应有多行").toBeGreaterThan(3);
    // 分支（有子节点）→ 必须有展开箭头
    const branch = rows.filter((r) => r.getAttribute("data-branch") === "1");
    expect(branch.length, "默认数据应含分支节点").toBeGreaterThan(0);
    expect(arrows().length, "分支节点应有展开箭头").toBe(branch.length);
    // 节点图标：默认数据配了 icon → 每个节点都应有图标
    expect(icons().length, "配了 icon 的节点应渲染图标").toBe(rows.length);
    // 箭头可展开：aria-expanded=true
    expect(branch[0].getAttribute("aria-expanded"), "展开态应为 true").toBe("true");
  });

  test("② 点击行 → 展开 / 折叠（树的定义性行为）", () => {
    boot(render({ defaultExpandLevel: 0 }));
    expect(rowLabels(), "默认全折叠").toEqual(["src", "docs"]);
    click(rowByKey("0"));
    expect(rowLabels(), "点击 src 应展开子层").toEqual(["src", "a.ts", "b.ts", "docs"]);
    expect(rowByKey("0")?.getAttribute("aria-expanded"), "展开态").toBe("true");
    click(rowByKey("0"));
    expect(rowLabels(), "再点应折叠").toEqual(["src", "docs"]);
  });

  test("③ 箭头 16×16 / 叶子圆点 6×6（tree 家族统一视觉）", () => {
    boot(render({ defaultExpandLevel: 99 }));
    const arrow = arrows()[0];
    expect(arrow?.innerHTML, "箭头应为 16×16").toContain('width="16" height="16"');
    const leaf = leaves()[0];
    expect(leaf?.innerHTML, "叶子圆点应为 6×6").toContain('width="6" height="6"');
    expect(leaf?.getAttribute("style"), "叶子圆点左外边距 5px（与箭头视觉等宽）").toContain("margin-left:5px");
  });

  test("④ 选中行文字转 activeColor（tree.ts 同款规则）", () => {
    const html = render({});
    expect(html, "应有选中行文字色规则").toMatch(/\.tree-tb-[a-z0-9]+-row\.is-sel \.tree-tb-[a-z0-9]+-lbl\{color:/);
    boot(html);
    click(rowByKey("0"));
    expect(rowByKey("0")?.className, "点击后应带 is-sel").toContain("is-sel");
  });

  test("⑤ 只读 → 行带 is-ro（禁手型光标与悬停底色的判据）", () => {
    boot(render({ disabled: true }));
    expect(rowByKey("0")?.className, "只读行应带 is-ro").toContain("is-ro");
    // 只读行不带 data-branch？→ 不，仍可展开（只读 = 不可交互，不是不可展开）
    const html = render({ disabled: true });
    expect(html, "只读产物应吐 is-ro").toContain("is-ro");
  });

  test("⑥ showLine → 子层级行带 is-sub + --rail 变量 + 连接线 CSS", () => {
    const html = render({ showLine: true, defaultExpandLevel: 99 });
    expect(html, "应有连接线 CSS").toMatch(/-tree\.is-sub::before\{/);
    expect(html, "应有横拐角 CSS").toMatch(/-tree\.is-sub::after\{/);
    expect(html, "树列应相对定位").toMatch(/-tree\{position:relative;\}/);
    boot(html);
    // 子层级行（level>0）带 is-sub；根层行不带
    expect(rowByKey("0-0")?.querySelector('[class*="-tree"]')?.className, "子行应带 is-sub").toContain("is-sub");
    expect(rowByKey("0")?.querySelector('[class*="-tree"]')?.className, "根行不应带 is-sub").not.toContain("is-sub");
    // --rail 变量挂在树列上（父导轨 x）
    const rail = rowByKey("0-0")?.querySelector('[class*="-tree"]')?.getAttribute("style") ?? "";
    expect(rail, "子行应带 --rail 变量").toContain("--rail:");
  });

  test("⑦ 老实例（无 showLine）→ 零连接线注入", () => {
    const html = render({});
    expect(html, "老实例不应有连接线 CSS").not.toContain("is-sub");
    expect(html, "老实例不应有 --rail 变量").not.toContain("--rail");
    expect(html, "老实例不应有 position:relative 规则").not.toContain("-tree{position:relative;}");
  });

  test("⑧ showIcon=false → 分支节点无任何标记（编辑端同口径，不得多画叶子圆点）", () => {
    const html = render({ showIcon: false, defaultExpandLevel: 99 });
    boot(html);
    // 分支节点（src）：箭头位什么都不画
    const branchTree = rowByKey("0")?.querySelector('[class*="-tree"]') as HTMLElement;
    expect(branchTree?.querySelector('[class$="-arrow"]'), "分支节点不应有箭头").toBeFalsy();
    expect(branchTree?.querySelector('[class$="-leaf"]'), "分支节点不应有叶子圆点").toBeFalsy();
    // 叶子节点（docs）：仍应有圆点
    const leafTree = rowByKey("1")?.querySelector('[class*="-tree"]') as HTMLElement;
    expect(leafTree?.querySelector('[class$="-leaf"]'), "叶子节点应有圆点").toBeTruthy();
  });

  test("⑨ 加载态文案进运行时（与编辑端同源，可配）", () => {
    const html = render({ lazyUrl: "https://x/y" });
    expect(html, "加载中文案应进运行时").toContain('var LAZY_LOADING_TEXT = "加载中…"');
    expect(html, "失败文案应进运行时").toContain('var LAZY_ERROR_TEXT = "加载失败，点击重试"');
    // 可配：改文案 → 运行时跟着变
    const custom = render({ lazyUrl: "https://x/y", loadingText: "拉取中", errorText: "出错了" });
    expect(custom, "自定义加载文案应进运行时").toContain('var LAZY_LOADING_TEXT = "拉取中"');
    expect(custom, "自定义失败文案应进运行时").toContain('var LAZY_ERROR_TEXT = "出错了"');
  });
});
