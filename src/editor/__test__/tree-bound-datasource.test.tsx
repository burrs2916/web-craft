// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树家族「绑定全局数据源」编辑区契约（P0-1 修复锁，2026-10-20）
 *
 * 与发布端 tree-bound-datasource.test.ts 互为两端：编辑区 useTreeLazyLoad
 * 此前也传裸 config 给 resolveTreeData → 绑定静态源时画布渲染组件自带数据。
 * 修复后 origin 走覆盖后的 eff + bound 标记（静态空源 = 空态，不回退）。
 *
 * 锁四条：① 绑定静态源 → 画布渲源数据；② 空静态源 → 空态；
 * ③ 未绑定 → 组件自带数据；④ 绑定接口源 → fetch 源的地址并渲染返回。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeTableRenderer } from "../renderers/TreeTableRenderer";
import { useEditorStore } from "../../store/editorStore";

const OWN_DATA = JSON.stringify([{ label: "组件自带甲", type: "目录", size: 1 }]);
const SRC_DATA = JSON.stringify([{ label: "全局源乙", type: "目录", size: 2 }]);
const COLS = JSON.stringify([{ field: "type", header: "类型", width: "100px" }]);

let currentRoot: any = null;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
}, 30_000);

afterEach(() => {
  if (currentRoot) {
    act(() => currentRoot.unmount());
    currentRoot = null;
  }
  document.body.innerHTML = "";
  useEditorStore.setState({ dataSources: [] });
});

function mount(config: Record<string, unknown>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  act(() => {
    currentRoot.render(
      React.createElement(TreeTableRenderer, {
        config, componentId: "c1", mode: "edit", width: 520, height: 320,
      } as any),
    );
  });
  return host;
}

describe("树形表格绑定全局数据源（编辑区，P0-1）", () => {
  test("① 绑定静态源 → 画布渲染源数据，不渲染组件自带数据", () => {
    useEditorStore.setState({
      dataSources: [{ id: "ds1", dataMode: "static", staticData: SRC_DATA } as any],
    });
    const host = mount({ data: OWN_DATA, columns: COLS, dataSourceId: "ds1", dataMode: "static" });
    expect(host.textContent, "应渲染全局源数据").toContain("全局源乙");
    expect(host.textContent, "不应渲染组件自带数据").not.toContain("组件自带甲");
  });

  test("② 绑定空静态源 → 空态（不回退组件自带数据）", () => {
    useEditorStore.setState({
      dataSources: [{ id: "ds2", dataMode: "static", staticData: "[]" } as any],
    });
    const host = mount({ data: OWN_DATA, columns: COLS, dataSourceId: "ds2", dataMode: "static" });
    expect(host.textContent, "不应回退组件自带数据").not.toContain("组件自带甲");
    expect(host.textContent, "应显示空态").toContain("暂无数据");
  });

  test("③ 未绑定 → 渲染组件自带数据", () => {
    useEditorStore.setState({
      dataSources: [{ id: "ds1", dataMode: "static", staticData: SRC_DATA } as any],
    });
    const host = mount({ data: OWN_DATA, columns: COLS, dataMode: "static" });
    expect(host.textContent, "未绑定应渲染组件自带数据").toContain("组件自带甲");
    expect(host.textContent, "未绑定不应渲染源数据").not.toContain("全局源乙");
  });

  test("④ 绑定接口源 → fetch 源的地址并渲染返回数据", async () => {
    const calls: string[] = [];
    (globalThis as any).fetch = async (url: string) => {
      calls.push(url);
      return { ok: true, json: async () => JSON.parse(SRC_DATA) } as any;
    };
    useEditorStore.setState({
      dataSources: [{ id: "ds3", dataMode: "api", apiUrl: "/api/from-source" } as any],
    });
    const host = mount({
      data: OWN_DATA, columns: COLS, dataSourceId: "ds3", apiUrl: "/api/own", dataMode: "static",
    });
    // useApiDataFetch 的 effect 是异步的：flush 微任务 + 一次 act
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(calls.some((u) => u.includes("/api/from-source")), "应请求源的地址").toBe(true);
    expect(calls.some((u) => u.includes("/api/own")), "不应请求组件自带地址").toBe(false);
    expect(host.textContent, "应渲染接口返回数据").toContain("全局源乙");
    expect(host.textContent, "不应渲染组件自带数据").not.toContain("组件自带甲");
    delete (globalThis as any).fetch;
  });
});
