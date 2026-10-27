import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tableEmptyText } from "../data/tableData";

/**
 * 表格空态文案口径（编辑区两处空态：整表占位 + tbody 空态行）。
 *
 * 锁这两个东西：
 * 1. 三态顺序（错误 → 加载中 → 面板空态文案）—— 当初整表占位把接口模式的兜底写死成「加载中」，
 *    接口没配地址 / 被静态模式禁用 / 请求超时（loading 永远 true）时整表恒显「加载中…」。
 * 2. 源码里不许再出现写死的「接口模式恒等于加载中」写法（否则口径必漂移，跟 tbody 那处分家）。
 */

describe("tableEmptyText：空态三态", () => {
  test("静态模式：一律面板空态文案（与 loading 无关）", () => {
    expect(tableEmptyText({ isApi: false, loading: true, emptyText: "暂无数据" })).toBe("暂无数据");
    expect(tableEmptyText({ isApi: false, apiError: "不该出现", emptyText: "暂无内容" })).toBe("暂无内容");
  });
  test("接口模式下无错误时 loading 优先：走「加载中…」", () => {
    expect(tableEmptyText({ isApi: true, loading: true, apiError: "", emptyText: "暂无数据" })).toBe("加载中…");
  });
  test("接口模式加载结束但失败：走错误文案（不再伪装成加载中）", () => {
    expect(tableEmptyText({ isApi: true, loading: false, apiError: "未配置 API 地址", emptyText: "暂无数据" })).toBe(
      "未配置 API 地址",
    );
    expect(tableEmptyText({ isApi: true, loading: false, apiError: null, emptyText: "暂无数据" })).toBe("暂无数据");
    // loading 残留（如超时未复位）时，错误仍要压过「加载中…」——否则就是用户看到的永远加载中
    expect(tableEmptyText({ isApi: true, loading: true, apiError: "请求超时（10000ms 未响应）", emptyText: "x" })).toBe(
      "请求超时（10000ms 未响应）",
    );
  });
  test("接口模式空数组：走面板空态文案", () => {
    expect(tableEmptyText({ isApi: true, loading: false, apiError: "", emptyText: "暂无数据" })).toBe("暂无数据");
  });
});

describe("契约锁：TableRenderer 不得再写死「isApi ? 加载中」", () => {
  const src = readFileSync(join(process.cwd(), "src/editor/renderers/TableRenderer.tsx"), "utf8");
  test("两处空态都调 tableEmptyText", () => {
    expect(src).toContain("tableEmptyText(");
    // 整表占位与 tbody 空态行各一次引用
    expect(src.match(/emptyTdText/g)!.length).toBeGreaterThanOrEqual(2);
  });
  test("源码无旧写死写法", () => {
    // 先剥掉注释再判：本函数/本文件里有「旧写法长什么样」的说明文字，不算 offenders
    const code = src
      .split("\n")
      .filter((l) => !l.trimStart().startsWith("//") && !l.trimStart().startsWith("*"))
      .join("\n");
    expect(code).not.toMatch(/isApi\s*\?\s*"加载中/);
  });
});
