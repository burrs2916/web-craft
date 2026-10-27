import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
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

describe("虚拟滚动（tree + virtual:true）契约（2026-10-07 定版，2026-10-19 下沉为通用属性）", () => {
  test("① 虚拟化三件套齐备（flatten / slice / 占位）", () => {
    const html = render({});
    expect(html, "应有扁平化 flatten").toContain("function flatten");
    expect(html, "应有渲染函数").toContain("function render");
    // 占位：上下各一个撑开滚动条
    expect(html, "应有顶部占位").toContain("height:' + padTop + 'px");
    expect(html, "应有底部占位").toContain("height:' + padBottom + 'px");
    expect(html, "容器总高应等于行数×行高").toContain("height:' + total + 'px");
  });

  test("② 只渲染可视窗口（切片而非全量）", () => {
    const html = render({});
    expect(html, "应按scrollTop 算起始行").toContain("Math.floor(st / h)");
    expect(html, "应钳制起始行不越界").toContain("Math.max(0, Math.min(Math.floor(st / h) - OVERSCAN");
    expect(html, "应只渲染切片").toContain("rows.slice(first, end).map(buildRow).join('')");
  });

  test("③ 占位高度守恒（滚动条长度与内容对得上）", () => {
    const html = render({});
    // padBottom = (总行数 - end) × 行高
    expect(html, "底部占位应按剩余行数算").toContain("(rows.length - end) * h");
    expect(html, "顶部占位应按 start ×行高算").toContain("first * h");
  });

  test("④ 滚动事件驱动重算", () => {
    const html = render({});
    expect(html, "应监听 scroll 重绘").toContain("addEventListener('scroll'");
  });

  test("⑤ 行高/缓冲行数可配且真实生效", () => {
    expect(render({ virtualRowHeight: 36 }), "行高应进产物").toContain("var ROW_H = 36");
    expect(render({ overscan: 8 }), "缓冲行数应进产物").toContain("var OVERSCAN = 8");
    // 默认值
    expect(render({})).toContain("var ROW_H = 28");
  });

  test("⑥ 展开/选中走类规则（不写 inline 状态）", () => {
    const html = render({});
    expect(html, "应有展开态类").toContain("is-open");
    expect(html, "应有选中态类").toContain("is-sel");
    // 状态类在 class 里，inline 只允许 height/margin-left 这类布局必需属性
    for (const st of html.match(/style="[^"]*"/g) ?? []) {
      expect(st).toMatch(/height:|margin-left|overflow|box-sizing|width:|padding/);
    }
  });

  test("⑦ 扁平化按展开集合（折叠子树整段跳过）", () => {
    // 折叠：展开集合为空
    const collapsed = render({ defaultExpandLevel: 0 });
    expect(collapsed, "折叠时 EXPAND 应为空数组").toContain("EXPAND = []");
    // 全展开：编译期把分支键收集好烘进产物
    // ⚠️ 产物里有**两处** EXPAND：脚本模板内的声明 `EXPAND = []`（运行时被覆盖）
    //    和真正注入的 `EXPAND = ["0", ...]`。断言必须匹配"含键"的那一处。
    const expanded = render({ defaultExpandLevel: 99 });
    const withKeys = (expanded.match(/EXPAND = \[[^\]]*\]/g) ?? []).find((s) => s.includes('"'));
    expect(withKeys, "全展开时应烘入含键的展开列表").toBeTruthy();
    expect(withKeys!, "应含 src 的键 0").toContain('"0"');
  });

  test("⑧ 空态不崩", () => {
    // 静态模式永远有默认树（回落），空态只在运行时兜底分支出现；
    // 这里锁"空数据时走 rows.length 判断"而不是崩。
    const html = render({});
    expect(html, "应有空列表兜底分支").toContain("if (!rows.length)");
    expect(html, "空态文案应进产物").toContain("暂无数据");
  });

  test("⑨ 接口模式：运行时归一 + 挂虚拟滚动", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "应产出运行时归一").toContain("function normalize");
    expect(html, "应把数据挂到容器供虚拟脚本读").toContain("__tree");
    expect(html, "虚拟滚动逻辑仍应在").toContain("function flatten");
  });

  test("⑩ 键盘导航 + 尺寸重绘契约（2026-10-17 P0+P1 基线）", () => {
    const html = render({});
    // P1 键盘导航：keydown 监听 + 方向键模型 + 焦点在容器
    expect(html, "应监听 keydown").toContain("addEventListener('keydown'");
    expect(html, "应用扁平化模型 CUR_ROWS 导航").toContain("var CUR_ROWS = []");
    expect(html, "应支持方向键/Home/End/Enter").toContain("'ArrowDown'");
    expect(html, "容器应可聚焦").toContain('role="tree"');
    expect(html).toContain('tabindex="0"');
    // P0 尺寸重绘：ResizeObserver（隐藏 tab / 缩放后 clientHeight 变化必须重绘）
    expect(html, "应有 ResizeObserver 重绘").toContain("ResizeObserver");
    // uid 必须烘焙进键盘激活的选择器（裸 `+ uid +` 会变 undefined 运行时变量 → ReferenceError）
    expect(html, "激活选择器应含烘焙的 uid 前缀").toMatch(/querySelector\('\.tree-vt-[a-z0-9]+-lbl\[data-key=/);
  });
});
