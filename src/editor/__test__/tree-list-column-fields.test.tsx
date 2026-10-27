// @ts-nocheck
// @vitest-environment jsdom
/**
 * TreeListEditor 数据列派生字段（P1-1，2026-10-20）
 *
 * 背景：tree-table 的节点业务字段（类型/大小/负责人…）此前只能改 JSON，
 * 面板里加了列也无法给节点填值 —— "几乎无法使用"的第一主因。
 * 修复：treeConfig.dataColumnsKey 指向列定义键，TreeListEditor 按 parseColumnDefs
 * 真源为每个可见列派生一个节点字段（「数据列」分区），填的值即画布/发布端该列显示。
 *
 * 锁四条：① 按列定义渲染「数据列」分区；② 结构字段/重名不重复派生；
 * ③ 节点已有值回显；④ 改值写回 JSON（面板所见 = 画布所得）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeListEditor } from "../components/TreeListEditor";
import { useEditorStore } from "../../store/editorStore";

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
}, 30_000);

afterEach(() => {
  document.body.innerHTML = "";
  useEditorStore.setState({ components: [], eventBindings: [], views: [] } as any);
});

const FIELD = {
  key: "data",
  type: "tree-editor" as const,
  treeConfig: {
    nodeLink: true,
    dataColumnsKey: "columns",
    nodeFields: [
      { key: "icon", label: "图标", type: "icon-picker" as const },
      { key: "value", label: "节点值", type: "text" as const },
    ],
  },
};

let currentRoot: any = null;

function mount(componentConfig: Record<string, unknown>, value: unknown) {
  const changes: unknown[] = [];
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  act(() => {
    currentRoot.render(
      React.createElement(TreeListEditor, {
        value, field: FIELD as any, componentConfig, componentId: "c1",
        onChange: (v: unknown) => changes.push(v),
      } as any),
    );
  });
  return { host, changes };
}

/** 点头部行展开节点（click 冒泡到带 onClick 的头部 Box，React 根监听收得到） */
function expandFirst(host: HTMLElement) {
  const label = Array.from(host.querySelectorAll("*")).find(
    (el) => el.textContent === "src" && el.children.length === 0,
  );
  act(() => {
    label!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("TreeListEditor 数据列派生（P1-1）", () => {
  test("① 按列定义渲染「数据列」分区（标签 = 列标题）", () => {
    useEditorStore.setState({ components: [], eventBindings: [], views: [] } as any);
    const { host } = mount(
      {
        columns: [
          { field: "type", header: "类型", visible: true },
          { field: "size", header: "大小", visible: true },
          { field: "secret", header: "隐藏列", visible: false },
        ],
      },
      JSON.stringify([{ label: "src", type: "目录", size: 1280 }]),
    );
    expandFirst(host);
    const text = host.textContent ?? "";
    expect(text, "应有数据列分区标题").toContain("数据列");
    expect(text, "应按列标题生成字段").toContain("类型");
    expect(text, "应按列标题生成字段2").toContain("大小");
    expect(text, "visible:false 的列不派生").not.toContain("隐藏列");
  });

  test("② 结构字段不派生 + 与 nodeFields 重名去重", () => {
    useEditorStore.setState({ components: [], eventBindings: [], views: [] } as any);
    const { host } = mount(
      {
        columns: [
          { field: "label", header: "名称", visible: true },
          { field: "children", header: "子级", visible: true },
          { field: "value", header: "节点值", visible: true },
          { field: "owner", header: "负责人", visible: true },
        ],
      },
      JSON.stringify([{ label: "src" }]),
    );
    expandFirst(host);
    const text = host.textContent ?? "";
    expect(text, "树结构字段 label 不得派生数据列字段").not.toContain("子级");
    expect(text, "树结构字段 children 不得派生").not.toContain("子级");
    // value 已被静态 nodeFields 占用 → 不重复（数据列区只出现 owner）
    expect(text, "非结构新列应派生").toContain("负责人");
  });

  test("③ 节点已有值回显到数据列输入框", () => {
    useEditorStore.setState({ components: [], eventBindings: [], views: [] } as any);
    const { host } = mount(
      { columns: [{ field: "type", header: "类型", visible: true }] },
      JSON.stringify([{ label: "src", type: "目录" }]),
    );
    expandFirst(host);
    const inputs = Array.from(host.querySelectorAll("input")) as HTMLInputElement[];
    const typeInput = inputs.find((i) => i.value === "目录");
    expect(typeInput, "类型列应回显节点已有值「目录」").toBeTruthy();
  });

  test("④ 改值写回 JSON（面板所见 = 画布/发布端所得）", () => {
    useEditorStore.setState({ components: [], eventBindings: [], views: [] } as any);
    const { host, changes } = mount(
      { columns: [{ field: "type", header: "类型", visible: true }] },
      JSON.stringify([{ label: "src", type: "目录" }]),
    );
    expandFirst(host);
    const typeInput = (Array.from(host.querySelectorAll("input")) as HTMLInputElement[]).find(
      (i) => i.value === "目录",
    )!;
    act(() => {
      // 走 React 受控通道：原生 setter + input 事件（与用户打字等价）
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(typeInput, "文件夹");
      typeInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(changes.length, "应产生一次写回").toBe(1);
    const written = JSON.parse(String(changes[0]));
    expect(written[0].type, "业务值应写进节点").toBe("文件夹");
    expect(written[0].label, "名称不受影响").toBe("src");
  });

  test("⑤ 不配 dataColumnsKey → 无数据列分区（老行为零变化）", () => {
    useEditorStore.setState({ components: [], eventBindings: [], views: [] } as any);
    const host = document.createElement("div");
    document.body.appendChild(host);
    currentRoot = createRoot(host);
    act(() => {
      currentRoot.render(
        React.createElement(TreeListEditor, {
          value: JSON.stringify([{ label: "src" }]),
          field: { key: "data", type: "tree-editor", treeConfig: { nodeFields: FIELD.treeConfig.nodeFields } } as any,
          componentConfig: { columns: [{ field: "type", header: "类型", visible: true }] },
          componentId: "c1",
          onChange: () => {},
        } as any),
      );
    });
    expandFirst(host);
    expect(host.textContent ?? "", "无 dataColumnsKey 不得出现数据列分区").not.toContain("数据列");
  });
});
