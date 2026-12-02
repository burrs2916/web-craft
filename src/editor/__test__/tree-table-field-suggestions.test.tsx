// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树表格列编辑器「数据感知字段名」（2026-10-21 方案 A）
 *
 * 三层契约：
 *  1. registry 级：tree-table 的 columns.itemFields[field] 挂了 suggestionsOf/onPickSuggestion；
 *  2. 纯函数级：候选 = 树数据推断业务字段 ∪ 已配列字段（排除结构/节点元字段，去重，
 *     空数据回落 DEFAULT_TREE_DATA 推断为空 → 不出鬼字段）；点选回填只覆盖
 *     「未配类型（空/text）或与推断一致」的条目，手动选过的类型不踩；
 *  3. 控件级：ItemFieldControl 配了 suggestionsOf+config → freeSolo Autocomplete
 *     （手打回写 onChange；点选候选 → onChange + onItemPatch 联动回填）；
 *     未配置 → 原 TextField（零回归）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { componentRegistry, registerBuiltinComponents } from "../registry";
import type { ConfigField } from "../../types/editor";

const TREE_DATA = JSON.stringify([
  { label: "src", size: 1024, url: "https://ex.com/src", status: "active", href: "https://ex.com", children: [
    { label: "a.ts", size: 512, url: "https://ex.com/a", status: "error" },
  ] },
  { label: "docs", size: 64, url: "https://ex.com/docs", status: "done" },
]);

let fieldItem: ConfigField | undefined;

beforeAll(() => {
  registerBuiltinComponents();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const schema = componentRegistry.get("tree-table")?.configSchema ?? [];
  const cols = schema.find((f) => f.key === "columns");
  fieldItem = cols?.itemFields?.find((f) => f.key === "field");
});

// ── 1/2：registry 级 + 纯函数契约 ─────────────────────────────────

describe("tree-table 列字段名数据感知（registry + 纯函数，方案 A）", () => {
  test("schema 挂载 suggestionsOf / onPickSuggestion", () => {
    expect(fieldItem, "columns.itemFields 缺少 field 字段").toBeTruthy();
    expect(typeof fieldItem!.suggestionsOf).toBe("function");
    expect(typeof fieldItem!.onPickSuggestion).toBe("function");
  });

  test("候选 = 树数据业务字段，排除结构/节点元字段（label/children/href）", () => {
    const config = { data: TREE_DATA };
    const got = fieldItem!.suggestionsOf({ item: {}, config });
    expect(got).toEqual(expect.arrayContaining(["size", "url", "status"]));
    expect(got).not.toContain("label");
    expect(got).not.toContain("children");
    expect(got).not.toContain("href");
  });

  test("候选并入已配列字段（数据里没有的 owner 也在），去重", () => {
    const config = {
      data: TREE_DATA,
      columns: JSON.stringify([{ field: "owner", header: "负责人" }, { field: "size", header: "大小" }]),
    };
    const got = fieldItem!.suggestionsOf({ item: {}, config });
    expect(got).toContain("owner");
    expect(got.filter((s) => s === "size"), "去重：size 只出现一次").toHaveLength(1);
  });

  test("空数据 + 空列 → 候选为空数组（DEFAULT_TREE_DATA 回落只有 label/children）", () => {
    const got = fieldItem!.suggestionsOf({ item: {}, config: {} });
    expect(got).toEqual([]);
  });

  test("onPickSuggestion：点选 url（推断 link）→ 未配类型条目回填 type=link", () => {
    const config = { data: TREE_DATA };
    const patch = fieldItem!.onPickSuggestion!("url", { item: { type: "text" }, config });
    expect(patch.type).toBe("link");
  });

  test("onPickSuggestion：手动选过 type=status → 不踩（patch 空）", () => {
    const config = { data: TREE_DATA };
    const patch = fieldItem!.onPickSuggestion!("url", { item: { type: "status" }, config });
    expect(patch.type).toBeUndefined();
  });

  test("onPickSuggestion：点选 size（推断 number）→ type=number + align=right 一起带出", () => {
    const config = { data: TREE_DATA };
    const patch = fieldItem!.onPickSuggestion!("size", { item: {}, config });
    expect(patch.type).toBe("number");
    expect(patch.align).toBe("right");
  });

  test("onPickSuggestion：纯文本字段 → 不回填 type（text 是缺省，不写冗余键）", () => {
    const config = { data: TREE_DATA };
    const patch = fieldItem!.onPickSuggestion!("status", { item: {}, config });
    expect(patch.type).toBeUndefined();
    expect(patch.align).toBeUndefined();
  });

  test("onPickSuggestion：数据里没有的字段（手打后点不了，防御）→ patch 空", () => {
    const config = { data: TREE_DATA };
    const patch = fieldItem!.onPickSuggestion!("ghost", { item: {}, config });
    expect(patch).toEqual({});
  });
});

// ── 3：ItemFieldControl 控件级（freeSolo 挂载 / 手打回写 / 点选回填）──

let currentRoot: any = null;

afterEach(() => {
  if (currentRoot) { act(() => currentRoot.unmount()); currentRoot = null; }
  document.body.innerHTML = "";
});

function mountControl(props: {
  f: ConfigField; val?: unknown; item?: Record<string, unknown>; config?: Record<string, unknown>;
  onChange?: (v: unknown) => void; onItemPatch?: (p: Record<string, unknown>) => void;
}) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  const changes: unknown[] = [];
  const patches: Record<string, unknown>[] = [];
  act(() => {
    currentRoot.render(
      React.createElement(ItemFieldControl, {
        f: props.f,
        val: props.val,
        item: props.item ?? {},
        config: props.config,
        onChange: props.onChange ?? ((v) => changes.push(v)),
        onItemPatch: props.onItemPatch ?? ((p) => patches.push(p)),
      }),
    );
  });
  return { host, changes, patches };
}

// ItemFieldControl 在 beforeAll 动态 import 后赋值（冷加载 MUI barrel 吃 hookTimeout）。
// 2026-11-09 全量实测：单 worker 跑满 26 分钟、import 累计 833s，原先写死的 30s
// 仍被冷加载打穿（330 文件 329 passed / 1 failed；单跑本文件 13/13 绿 = 环境假红）。
// 放宽到 120s；这里显式写死的值优先于 CLI --hookTimeout，改全局参数救不了它。
let ItemFieldControl: any = (props: any) => null;

describe("ItemFieldControl freeSolo 数据感知（控件级，方案 A）", () => {
  beforeAll(async () => {
    ItemFieldControl = (await import("../components/ObjectListEditor")).ItemFieldControl;
  }, 120_000);

  test("配置了 suggestionsOf + config → 渲染 Autocomplete（freeSolo）", () => {
    const config = { data: TREE_DATA };
    const { host } = mountControl({ f: fieldItem!, config });
    expect(host.querySelector(".MuiAutocomplete-root"), "应渲染 freeSolo 下拉").toBeTruthy();
  });

  test("未配置 config → 原 TextField（零回归）", () => {
    const { host } = mountControl({ f: fieldItem! });
    expect(host.querySelector(".MuiAutocomplete-root")).toBeNull();
    expect(host.querySelector(".MuiTextField-root")).toBeTruthy();
  });

  test("手打候选外的自定义字段 → onChange 回写（freeSolo 不限制输入）", () => {
    const config = { data: TREE_DATA };
    const { host, changes } = mountControl({ f: fieldItem!, config });
    const input = host.querySelector(".MuiAutocomplete-root input") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "custom_field");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(changes, "手打应实时回写").toContain("custom_field");
  });

  test("点选候选 → onChange + onItemPatch 联动回填 type/align", async () => {
    const config = { data: TREE_DATA };
    const { host, changes, patches } = mountControl({ f: fieldItem!, config });
    const input = host.querySelector(".MuiAutocomplete-root input") as HTMLInputElement;
    // 打开下拉（MUI 在 input 的 mousedown 打开 popup，portal 到 body）
    act(() => { input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const options = Array.from(document.querySelectorAll(".MuiAutocomplete-option")) as HTMLElement[];
    expect(options.length, "下拉应出现候选").toBeGreaterThan(0);
    const urlOpt = options.find((o) => o.textContent?.trim() === "url");
    expect(urlOpt, "候选里应有 url").toBeTruthy();
    act(() => { urlOpt!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(changes).toContain("url");
    const patch = patches.at(-1);
    expect(patch?.type, "点选 url 应联动回填 type=link").toBe("link");
  });
});
