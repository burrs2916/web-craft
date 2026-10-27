// @ts-nocheck
// @vitest-environment jsdom
/**
 * 树形表格动态列：编辑区 API 模式列跟随接口数据（P1，2026-10-21）
 *
 * 验证 TreeTableRenderer 在接口/绑定源模式下，列自动跟随接口数据出现
 * （inferTreeColumnDefs 全树业务字段 + mergeColumnDefs「panel 优先」），
 * 与发布端 P2 同口径；静态模式仍只用面板列（零变化，反向断言）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { TreeTableRenderer } from "../renderers/TreeTableRenderer";

const API_TREE = [
  {
    label: "src", size: 1024, kind: "dir", url: "https://ex.com/src", children: [
      { label: "a.ts", size: 512, kind: "file", url: "https://ex.com/a" },
    ],
  },
  { label: "public", size: 64, kind: "dir", url: "https://ex.com/pub" },
];

const STATIC_TREE = JSON.stringify([
  { label: "src", size: 1280, url: "https://ex.com/src", status: "active", children: [
    { label: "a.ts", size: 512, url: "https://ex.com/a", status: "error" },
  ] },
  { label: "docs", size: 64, url: "https://ex.com/docs", status: "done" },
]);

let currentRoot: any = null;
let realFetch: any = null;

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => {
  if (currentRoot) { act(() => currentRoot.unmount()); currentRoot = null; }
  document.body.innerHTML = "";
  if (realFetch) { (globalThis as any).fetch = realFetch; realFetch = null; }
});

function mount(config: Record<string, unknown>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  act(() => {
    currentRoot.render(
      React.createElement(TreeTableRenderer, {
        config, componentId: "c1", mode: "edit", width: 600, height: 400,
      } as any),
    );
  });
  return host;
}

const headerFieldsOf = (host: HTMLElement) =>
  Array.from(host.querySelectorAll("[data-field]")).map((e) => e.getAttribute("data-field"));

const headerTextsOf = (host: HTMLElement) =>
  Array.from(host.querySelectorAll("[data-field]")).map((e) => e.textContent ?? "");

async function waitFor(predicate: () => boolean, tries = 60) {
  for (let i = 0; i < tries; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    if (predicate()) return true;
  }
  return false;
}

describe("树形表格动态列（编辑区 API 模式，P1）", () => {
  test("接口数据自动出列：infer 全树业务字段，表头出现 size/kind/url", async () => {
    realFetch = (globalThis as any).fetch;
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, statusText: "OK", json: async () => API_TREE });
    const host = mount({
      dataMode: "api", apiUrl: "https://api.test/tree", defaultExpandLevel: 99, virtual: false,
      columns: JSON.stringify([{ field: "size", header: "大小", type: "number", visible: true }]),
    });
    const ok = await waitFor(() => headerFieldsOf(host).includes("kind"));
    expect(ok, "接口新增字段 kind 应自动出现在表头").toBe(true);
    expect(headerFieldsOf(host)).toEqual(expect.arrayContaining(["size", "kind", "url"]));
  });

  test("面板列属性（header 改名）在动态列中保留（panel 优先）", async () => {
    realFetch = (globalThis as any).fetch;
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, statusText: "OK", json: async () => API_TREE });
    const host = mount({
      dataMode: "api", apiUrl: "https://api.test/tree", defaultExpandLevel: 99, virtual: false,
      columns: JSON.stringify([{ field: "size", header: "体积", type: "number", visible: true }]),
    });
    const ok = await waitFor(() => headerTextsOf(host).some((t) => t.includes("体积")));
    expect(ok, "面板列 header 改名应保留").toBe(true);
  });

  test("静态模式：只用面板列，不推断接口字段（零变化）", () => {
    const host = mount({
      data: STATIC_TREE, defaultExpandLevel: 99, virtual: false,
      columns: JSON.stringify([{ field: "size", header: "大小", type: "number", visible: true }]),
    });
    // 静态树含 url/status 字段，但不应被推断成列（isApi=false）
    expect(headerFieldsOf(host)).toEqual(["size"]);
  });
});
