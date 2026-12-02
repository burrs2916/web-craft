/**
 * 字段 help ⓘ 全量下线锁（2026-11-16 用户定调）。
 *
 * 演进（全部来自用户实测，不是猜的）：
 * - 2026-10-13 number 行尾 +/- 步进钮被 ⓘ 压住 → number 删；
 * - 2026-10-14 带 placeholder 的 text 被 ⓘ 压住浮动标签、toggle 被压住 Switch → 都删；
 * - 2026-10-16 复合编辑器（map-editor / tree-editor / cascader-options / ...）的 ⓘ
 *   只有 hover tooltip、没实际操作价值，还压住节点行 hover 操作钮 → 全删；
 * - 2026-11-16 用户对仅剩的「简单内联控件」保留面（text 无 placeholder / select / color）
 *   也不认可：「每个输入框最右边/右上角都有这个小图标，没用就全部清理掉」→ **全量下线**。
 *   实测证据：customBg(color) 的 help「留空用风格预设底」渲染为右上角 InfoOutlined。
 *
 * 现在锁三件事：
 * 1. ConfigFieldRenderer 源码里没有 showHelp 白名单、没有 InfoOutlined import/渲染（源码级）；
 * 2. 真实面板渲染下，任何字段的 ⓘ 都不在 DOM（含原保留面 select / color / 无 placeholder text）；
 * 3. 例外：table-editor / json-data / static-data 的 help 走 props 由编辑器内部 caption 呈现，
 *    这条信息通道保留，不能当成 ⓘ 一起误删。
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
  // not.toContain 会假绿），让每个字段类型都真的走到渲染路径、不靠分组折叠兜底。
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

describe("契约锁：help ⓘ 已全量下线（2026-11-16）", () => {
  const src = readFileSync(join(process.cwd(), "src/editor/panels/EditorPropertyPanel/ConfigFieldRenderer.tsx"), "utf8");

  test("ConfigFieldRenderer 无 showHelp 白名单、无 InfoOutlined import/渲染", () => {
    expect(src).not.toContain("showHelp");
    expect(src).not.toContain("InfoOutlined");
    expect(src).not.toContain("titleAccess={field.help}");
    // 不许回退成旧形态：只查 SchemaFieldRow 段（文件其它功能合法使用绝对定位，别误伤）
    const rowSrc = src.slice(
      src.indexOf("export function SchemaFieldRow"),
      src.indexOf("export function ConfigFieldRenderer"),
    );
    expect(rowSrc).not.toContain("position: 'absolute'");
    expect(rowSrc).not.toContain("field.type === 'color')");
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

  test("原保留面也不渲染：select「默认选中路径」/ 无 placeholder 的 text「路径分隔符」", () => {
    const html = renderSelected("form-cascader", { showPath: true });
    expect(html).not.toContain("各级提交值用 / 分隔");
    expect(html).not.toContain("既用于触发器上的路径显示");
  });
});

describe("组件级：SchemaFieldRow 全类型不渲染 help ⓘ（每个类型都真上判据，不靠分组折叠兜底）", () => {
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

  test("原保留面也不渲染：无 placeholder 的 text / select / color（2026-11-16 全量下线）", () => {
    for (const field of [
      { key: "t", label: "路径分隔符", type: "text" as const, help: HELP },
      { key: "v", label: "提交值", type: "select" as const, options: [{ label: "a", value: "a" }], help: HELP },
      { key: "c", label: "选中背景色", type: "color" as const, help: HELP },
    ]) {
      const html = renderFieldRow(field);
      expect(html, `${field.type} 不该渲染 ⓘ`).not.toContain("InfoOutlined");
      expect(html, `${field.type} 的 help 文案不该在 DOM`).not.toContain(HELP);
    }
  });
});

describe("契约锁：help ⓘ 全量下线（2026-11-16 扩到原保留面）", () => {
  test("带 placeholder 的 text 字段不渲染 help ⓘ（多选树「默认选中」说明不在 DOM）", () => {
    const html = renderSelected("tree-multiple");
    expect(html).not.toContain("逗号分隔的节点键路径；留空 = 不预选");
  });

  test("无 placeholder 的 text 字段也不渲染 help ⓘ（级联「路径分隔符」说明不在 DOM）", () => {
    const html = renderSelected("form-cascader", { showPath: true });
    expect(html).not.toContain("既用于触发器上的路径显示");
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
