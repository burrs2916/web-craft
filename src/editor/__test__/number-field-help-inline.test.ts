/**
 * 字段 help ⓘ 渲染规则锁（number / toggle / text / textarea / 复合编辑器）。
 *
 * 统一判据：help ⓘ 绝对定位在行右上（top:2; right:0）—— **简单内联控件**右上本就是空位、
 * 不压人，保留；**复合/dense 编辑器**右侧全是操作钮/触发器/内容，ⓘ 要么压住它们、
 * 要么只是个没人理的悬浮按钮，删。
 *
 * 事故链（全部来自用户实测）：
 * - number：行尾有 +/- 步进钮（inputs.tsx NumberConfigField endAdornment），help ⓘ 绝对定位
 *   压住步进钮（同类：icon-row-help-inline.test.tsx）→ 改行内落输入框下方又被判定别扭
 *   → 用户拍板（2026-10-13）：number 字段不渲染 help ⓘ。
 * - text / textarea **且有 placeholder**：口径已由占位文案说清，help 冗余，且 ⓘ 压在 MUI 浮动
 *   标签上观感突兀 → 用户扩（2026-10-14）：「多余的按钮不需要，这个 help 也不需要在这里放」。
 * - toggle：行是「label 左 + Switch 右」（space-between），ⓘ 正压住 Switch → 用户再报（2026-10-14，
 *   多选树「显示已选计数」）：toggle 字段也不渲染 help ⓘ。
 * - **复合编辑器一律不渲染**（2026-10-16 用户实测）：懒加载「请求头」(map-editor) 与树
 *   「节点结构」(tree-editor) 最右的 ⓘ 只有 hover tooltip、没有实际作用，还压住页面控件
 *   （树节点行 hover 展开的上移/下移/删除钮被它压住）→ 用户：「有类似问题的也删掉」。
 *   同期扩到：list-editor / cascader-options / table-editor / icon-picker / api-*-picker /
 *   row-filters / calendar-*-editor / menu-items / pane-editor / tab-editor / form-fields /
 *   file / tagMultiSelect / button-action / slider（ⓘ 压行尾数值显示）等全部复合类型。
 *   （table-editor / json-data 的 help 走 props 由编辑器内部呈现，不丢。）
 * - 保留面：text / textarea **无 placeholder** / select / color —— ⓘ 落在标签旁空位，
 *   不丢必要口径（form-cascader「路径分隔符」「默认选中路径」等）。
 *
 * 锁四件事：
 * 1. showHelp 是**白名单**（只列 text/textarea/select/color），text/textarea 另有 placeholder 排除（源码级）；
 * 2. 真实面板渲染下，被排除字段的 help 文案**不在** DOM 里（树「默认展开层级」/「轮询间隔」为
 *    number；多选树「显示已选计数」为 toggle；多选树「默认选中」为带 placeholder 的 text；
 *    树「请求头」为 map-editor、「节点结构」为 tree-editor；级联「选项数据」为 cascader-options）；
 * 3. 保留面（select / color / 无 placeholder 的 text）的 help ⓘ 维持绝对定位、照常渲染；
 * 4. 不许回退成「行内落输入框下方」的中间态（用户已判定别扭）。
 */
import { describe, test, expect, vi, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDefaultTransform } from "../../types/editor";
import type { ConfigField } from "../../types/editor";

vi.mock("../../store/editorStore", () => {
  const fake = { current: {} };
  const api = {
    getState: () => fake.current,
    getInitialState: () => fake.current,
    setState: (patch: Record<string, unknown>) => {
      Object.assign(fake.current, patch);
    },
    subscribe: () => () => {},
  };
  const useEditorStore = (sel?: (s: Record<string, unknown>) => unknown) =>
    sel ? sel(api.getInitialState()) : api.getInitialState();
  (useEditorStore as unknown as Record<string, unknown>).getState = api.getState;
  (useEditorStore as unknown as Record<string, unknown>).setState = api.setState;
  (useEditorStore as unknown as Record<string, unknown>).subscribe = api.subscribe;
  return { useEditorStore, useEditorActions: () => ({}) };
});

const TRANSFORM = { ...createDefaultTransform(), width: 280, height: 56 };

let renderSelected: (type: string, patch?: Record<string, unknown>) => string;
let renderFieldRow: (field: ConfigField, value?: unknown) => string;

beforeAll(async () => {
  const { registerFormComponents } = await import("../registerFormComponents");
  const { registerBasicComponents } = await import("../registerBasicComponents");
  const { componentRegistry } = await import("../registryCore");
  const { useEditorStore } = await import("../../store/editorStore");
  const { EditorPropertyPanelContent } = await import("../panels/EditorPropertyPanel");
  const { SchemaFieldRow } = await import("../panels/EditorPropertyPanel/ConfigFieldRenderer");
  registerFormComponents();
  registerBasicComponents();
  await import("../registerTableComponents").then((m) => m.registerTableComponents());

  renderSelected = (type, patch = {}) => {
    const def = componentRegistry.get(type);
    if (!def) throw new Error(`组件未注册：${type}`);
    const comp = {
      id: "c1",
      type,
      name: def.name,
      config: { ...(def.defaultConfig ?? {}), ...patch },
      transform: TRANSFORM,
      visible: true,
      locked: false,
      zIndex: 0,
      layerId: "l1",
      parentId: null,
    };
    useEditorStore.setState({
      components: [comp],
      layers: [
        { id: "l1", name: "图层", visible: true, locked: false, opacity: 1, parentId: null, children: ["c1"], order: 0, expanded: true, type: "layer" },
      ],
      selection: { selectedIds: ["c1"], hoveredId: null, isMultiSelect: false },
      activeBreakpoint: "desktop",
      maxHistory: 50,
    });
    return renderToStaticMarkup(React.createElement(EditorPropertyPanelContent));
  };

  // 组件级直测 SchemaFieldRow：绕开属性面板的分组折叠（CollapsibleSection 折叠时整个
  // 子树不渲染，「懒加载」组默认折叠 → 整面板渲染下 map-editor 行根本不出现，
  // not.toContain 会假绿），让每个字段类型都真的走上 showHelp 判据。
  // ⚠️ 先注入最小 store 状态：TreeListEditor 等复合编辑器会读 s.components /
  //   s.selectedTreeNodes，mock store 的 getInitialState() 是共享对象，不设就会读到
  //   上一个用例残留甚至 undefined。
  renderFieldRow = (field, value = "") => {
    useEditorStore.setState({
      components: [],
      eventBindings: [],
      selection: { selectedIds: [], hoveredId: null, isMultiSelect: false },
    });
    return renderToStaticMarkup(
      React.createElement(SchemaFieldRow, { field, value, onChange: () => {}, config: {} }),
    );
  };
}, 120_000);

describe("契约锁：help ⓘ 只渲染简单内联控件（白名单）", () => {
  const src = readFileSync(join(process.cwd(), "src/editor/panels/EditorPropertyPanel/ConfigFieldRenderer.tsx"), "utf8");

  test("showHelp 是白名单：只有 text/textarea/select/color 能过（2026-10-16 由排除列表反转）", () => {
    expect(src).toContain(
      "(field.type === 'text' || field.type === 'textarea' || field.type === 'select' || field.type === 'color')",
    );
    // text/textarea 有 placeholder 时仍排除（浮动标签升上沿，ⓘ 压标签）
    expect(src).toContain(
      "!((field.type === 'text' || field.type === 'textarea') && Boolean(field.placeholder))",
    );
    // 白名单化后不许残留旧排除名单的写法（回退成排除列表 = 新 type 漏一个撞一个）
    expect(src).not.toContain("field.type !== 'json-data'");
    expect(src).not.toContain("field.type !== 'toggle'");
    // 不许回退成「行内落输入框下方」的中间态（用户已判定别扭）
    expect(src).not.toContain("field.type === 'number' ? (");
  });

  test("保留面仍维持绝对定位 ⓘ（既有视觉不动）", () => {
    expect(src).toContain("position: 'absolute'");
    expect(src).toContain("top: 2");
    expect(src).toContain("titleAccess={field.help}");
  });
});

describe("真实面板：number 的 help 文案不再出现", () => {
  test("树组件：「默认展开层级」帮助文案不在 DOM", () => {
    const html = renderSelected("tree");
    expect(html).not.toContain("0 = 全部折叠；99 = 全部展开");
  });

  test("接口模式组件：「轮询间隔」帮助文案不在 DOM（同为 number）", () => {
    const html = renderSelected("tree", { dataMode: "api", apiUrl: "https://x/api" });
    expect(html).not.toContain("0 表示仅加载一次");
  });
});

describe("真实面板：复合编辑器不渲染 help ⓘ（2026-10-16 用户实测）", () => {
  test("树「节点结构」(tree-editor，内容组默认展开)：帮助文案不在 DOM（ⓘ 还压住节点行 hover 操作钮）", () => {
    const html = renderSelected("tree");
    expect(html).not.toContain("逐个添加节点：填名称 → 添加子节点 → 继续往下加");
  });

  test("级联「选项数据」(cascader-options)：帮助文案不在 DOM（同类复合编辑器，一并删）", () => {
    const html = renderSelected("form-cascader");
    expect(html).not.toContain("逐条编辑显示名与提交值");
  });

  test("保留面仍然渲染：select「默认选中路径」/ 无 placeholder 的 text「路径分隔符」", () => {
    const html = renderSelected("form-cascader", { showPath: true });
    expect(html).toContain("各级提交值用 / 分隔");
    expect(html).toContain("既用于触发器上的路径显示");
  });
});

describe("组件级：SchemaFieldRow 的 help ⓘ 白名单（每个类型都真上判据，不靠分组折叠兜底）", () => {
  const HELP = "唯一口径说明文字";

  test("map-editor「请求头」/ tree-editor「节点结构」：ⓘ 不渲染（2026-10-16 用户实测的两类）", () => {
    for (const type of ["map-editor", "tree-editor"] as const) {
      const html = renderFieldRow({ key: "x", label: "x", type, help: HELP }, type === "tree-editor" ? "[]" : "");
      expect(html, `${type} 不该渲染 ⓘ`).not.toContain("InfoOutlined");
      expect(html, `${type} 的 help 不该以任何形态出现（无内部呈现面）`).not.toContain(HELP);
    }
  });

  test("其余复合/dense 类型一律不渲染 ⓘ", () => {
    for (const type of [
      "list-editor",
      "icon-picker",
      "metric-icon-picker",
      "api-columns-picker",
      "api-field-picker",
      "row-filters",
      "cascader-options",
      "menu-items",
      "table-editor",
      "json-data",
      "file",
      "button-action",
      "tagMultiSelect",
      "date",
      "json",
    ] as const) {
      expect(
        renderFieldRow({ key: "x", label: "x", type, help: HELP }),
        `${type} 不该渲染 ⓘ`,
      ).not.toContain("InfoOutlined");
    }
  });

  test("table-editor / json-data 的 help 不丢：由编辑器内部 caption 呈现（props 传入，不是 ⓘ）", () => {
    expect(renderFieldRow({ key: "tableData", label: "表格数据", type: "table-editor", help: HELP })).toContain(HELP);
    expect(renderFieldRow({ key: "data", label: "静态数据", type: "json-data", help: HELP })).toContain(HELP);
  });

  test("number / toggle / slider / 带 placeholder 的 text：ⓘ 不渲染（历史口径 + slider 压行尾数值）", () => {
    expect(renderFieldRow({ key: "n", label: "缩进", type: "number", help: HELP })).not.toContain(HELP);
    expect(renderFieldRow({ key: "g", label: "只读", type: "toggle", help: HELP })).not.toContain(HELP);
    expect(renderFieldRow({ key: "s", label: "拖起时透明度", type: "slider", help: HELP })).not.toContain(HELP);
    expect(
      renderFieldRow({ key: "t", label: "x", type: "text", placeholder: "如 x", help: HELP }),
    ).not.toContain(HELP);
  });

  test("保留面：无 placeholder 的 text / select / color 照常渲染 ⓘ", () => {
    for (const field of [
      { key: "t", label: "路径分隔符", type: "text" as const, help: HELP },
      { key: "v", label: "提交值", type: "select" as const, options: [{ label: "a", value: "a" }], help: HELP },
      { key: "c", label: "选中背景色", type: "color" as const, help: HELP },
    ]) {
      const html = renderFieldRow(field);
      expect(html, `${field.type} 应渲染 ⓘ`).toContain("InfoOutlined");
      expect(html, `${field.type} 的 help 文案应在 DOM`).toContain(HELP);
    }
  });
});

describe("契约锁：help ⓘ 渲染规则（2026-10-14 扩）", () => {
  test("带 placeholder 的 text 字段不渲染 help ⓘ（多选树「默认选中」说明不在 DOM）", () => {
    const html = renderSelected("tree-multiple");
    expect(html).not.toContain("逗号分隔的节点键路径；留空 = 不预选");
  });

  test("无 placeholder 的 text 字段仍渲染 help ⓘ（级联「路径分隔符」说明在 DOM）", () => {
    const html = renderSelected("form-cascader", { showPath: true });
    expect(html).toContain("既用于触发器上的路径显示");
  });

  test("toggle 字段不渲染 help ⓘ（多选树「显示已选计数」说明不在 DOM，ⓘ 会压住 Switch）", () => {
    const html = renderSelected("tree-multiple");
    expect(html).not.toContain("底部显示「已选 N 项」，随点选实时更新");
  });

  test("评分组件「必填」说明同为 toggle，也不渲染 help ⓘ（反转 2026-10-14 前的「照常」）", () => {
    const html = renderSelected("form-rate");
    expect(html).not.toContain("0 分视为未评分");
  });
});
