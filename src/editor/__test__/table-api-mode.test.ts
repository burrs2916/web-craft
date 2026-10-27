import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isApiActive, describeDataMode } from "../data/apiMode";

/**
 * 表格「接口模式」判定两端同源锁。
 *
 * 锁三件事：
 * 1. `isApiActive` 的行为（dataMode === "api" 但没配地址 ⇒ 仍算静态，面板数据照常渲染）。
 * 2. 编辑区 `TableRenderer` 与发布端 `codegen/components/table/index.ts` **都调用它**，
 *    而不是各自抄 `dataMode === "api"` / `apiUrl || apiPath` 这类字面量 —— 两端判法一旦分家，
 *    就是「预览有数据、编辑区盖一行『未配置 API 地址』」这种用户可见分裂。
 * 3. 源码里不再残留旧的两套局部判定。
 */

describe("isApiActive：接口模式判据", () => {
  test("静态模式一律不算接口", () => {
    expect(isApiActive({ dataMode: "static", apiUrl: "https://x/api" })).toBe(false);
    expect(isApiActive({ dataMode: "datasource", apiUrl: "https://x/api" })).toBe(false);
    expect(isApiActive({})).toBe(false);
    expect(isApiActive(null)).toBe(false);
    expect(isApiActive(undefined)).toBe(false);
  });
  test("接口模式 + 有地址/路径 ⇒ 接口", () => {
    expect(isApiActive({ dataMode: "api", apiUrl: "https://x/api" })).toBe(true);
    expect(isApiActive({ dataMode: "api", apiUrl: "" , apiPath: "/a/b" })).toBe(true);
  });
  test("接口模式但地址没配 ⇒ 仍是静态（面板数据要照常渲染）", () => {
    expect(isApiActive({ dataMode: "api" })).toBe(false);
    expect(isApiActive({ dataMode: "api", apiUrl: "" })).toBe(false);
    // 空白串是面板清空后写回的形态，不能当有效地址
    expect(isApiActive({ dataMode: "api", apiPath: "   " })).toBe(false);
  });
  test("非对象/数组不炸", () => {
    expect(isApiActive("api")).toBe(false);
    expect(isApiActive(["api"])).toBe(false);
    expect(isApiActive(42)).toBe(false);
  });
});

describe("describeDataMode：选了动态就必须提示", () => {
  test("静态模式不提示（不给正常态乱加红字）", () => {
    expect(describeDataMode({ dataMode: "static" })).toBeNull();
    expect(describeDataMode({})).toBeNull();
    expect(describeDataMode(null)).toBeNull();
  });
  test("接口模式但地址没配 ⇒ warn（组件其实还在按静态渲染）", () => {
    const h = describeDataMode({ dataMode: "api", apiUrl: "", apiPath: "" });
    expect(h?.level).toBe("warn");
    expect(h?.text).toContain("地址未配置");
  });
  test("接口模式且地址配好 ⇒ ok，并说清数据来自哪", () => {
    const h = describeDataMode({ dataMode: "api", apiUrl: "https://x/api" });
    expect(h?.level).toBe("ok");
    expect(h?.detail).toContain("https://x/api");
  });
  test("绑定全局数据源 ⇒ ok 并说明自带配置让位", () => {
    const h = describeDataMode({ dataSourceId: "ds1" });
    expect(h?.level).toBe("ok");
    expect(h?.text).toContain("全局数据源");
    expect(h?.detail).toContain("暂不生效");
  });
  test("纯函数：同样入参两次结果一致（面板每次渲染都会调）", () => {
    const a = describeDataMode({ dataMode: "api" });
    const b = describeDataMode({ dataMode: "api" });
    expect(a).toEqual(b);
  });
  test("绑定 api 型数据源（组件自带配置全空）⇒ 也算真的走接口", () => {
    // 这是「属性栏 ↔ 画布联动」的核心：用户选了数据源，组件就必须按那个源取数，
    // 而不是拿组件自带的空配置当静态渲染。
    expect(isApiActive({ dataMode: "static" }, { dataMode: "api", apiUrl: "https://x/api" })).toBe(true);
    expect(isApiActive({ dataMode: "static", apiUrl: "https://own/api" }, { dataMode: "api", apiPath: "/p" })).toBe(true);
  });
  test("绑定的数据源是静态型 ⇒ 覆盖掉了组件自己的接口意图", () => {
    // resolveEffectiveDataConfig 的语义是「源说了算」，源没写 dataMode 就回落 static。
    expect(isApiActive({ dataMode: "api", apiUrl: "https://own/api" }, { apiUrl: null })).toBe(false);
    expect(isApiActive({ dataMode: "api", apiUrl: "https://own/api" }, { dataMode: "static" })).toBe(false);
  });
  test("绑定了 api 源但源没给地址 ⇒ warn，别让组件假装成接口", () => {
    const h = describeDataMode({ dataMode: "static" }, { dataMode: "api", apiUrl: "" });
    expect(h?.level).toBe("warn");
    expect(h?.text).toContain("数据源");
  });
  test("绑定 api 源且地址齐 ⇒ ok", () => {
    const h = describeDataMode({ dataMode: "static" }, { dataMode: "api", apiPath: "/list" });
    expect(h?.level).toBe("ok");
    expect(h?.detail).toContain("/list");
  });
});

describe("契约锁：提示口径两端同源", () => {
  test("画布与属性栏共用 describeDataMode（画布侧由包裹层统一渲染）", () => {
    // 提示渲染已从 TableRenderer 上收到画布包裹层 EditorCanvasComponent：
    // 全部数据型组件（树 15 变体/列表/表格/指标）一套机制，杜绝逐渲染器接线遗漏
    // （漏接一个就是「配了接口却没提示」，正是本轮 P0-1 要消灭的形态）。
    const canvas = readFileSync(join(process.cwd(), "src/editor/canvas/EditorCanvasComponent.tsx"), "utf8");
    const renderer = readFileSync(join(process.cwd(), "src/editor/renderers/TableRenderer.tsx"), "utf8");
    const fields = readFileSync(join(process.cwd(), "src/editor/dataSourceFields.ts"), "utf8");
    // boundSource 必须透传：绑定全局数据源时可达性要按覆盖后的结果判断，
    // 否则会提示「接口模式已启用」而实际请求的是一个空壳源。
    expect(canvas).toContain("describeDataMode(cfg, boundSource)");
    expect(canvas).toContain("<DataModeHint hint={dataHint} />");
    // 表格不再内联提示（包裹层已覆盖；同一组件两条提示 = 漂移源）
    expect(renderer).not.toContain("dataHint");
    // 属性栏：dataMode 字段挂 diagnose，且直接引用同一口径函数（不许另写文案）
    expect(fields).toContain("diagnose: (c) => describeDataMode(c)");
  });
});

describe("契约锁：两端同一判据", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  const renderer = read("src/editor/renderers/TableRenderer.tsx");
  const codegen = read("src/codegen/components/table/index.ts");

  test("编辑区与发布端都走共享层 boundData 的覆盖解析（查源与判据只有一份实现）", () => {
    // 两端都必须：① 从 dataSourceId 查出 boundSource ② 用它做覆盖解析 + isApiActive。
    // 少任何一环，「属性栏选了数据源、组件纹丝不动」就会复现。
    // 查源这件事以前编辑区自己 `useEditorStore` + `find`、发布端自己 `gds[dsId]`，
    // 各写一份早晚漂移；现在统一走 resolveBoundData / useBoundDataConfig。
    expect(renderer).toContain("useBoundDataConfig");
    expect(renderer).toMatch(/useBoundDataConfig\(config\)/);
    // 覆盖解析后取判据（isApi/effective 同源产出）；boundSource 透传的锁在
    // canvas-data-hint.test.tsx（画布提示条侧现由包裹层查源）。
    expect(renderer).toMatch(/dsId,\s*isApi,\s*effective/);
    expect(renderer).not.toMatch(/dataSources\s*=\s*useEditorStore/);
    expect(codegen).toContain("resolveBoundData");
    expect(codegen).toMatch(/resolveBoundData\(c as Record<string, unknown>, ctx\.globalDataSources\)/);
    expect(codegen).toMatch(/ctx\.globalDataSources/);
    // 取数字段读**覆盖后**的配置：只改判据不改取数 = 接口打向空地址静默失败
    expect(codegen).toMatch(/apiUrl: String\(eff\.apiUrl/);
    expect(codegen).toMatch(/authEnabled: readAuthEnabled\(eff\.authEnabled\)/);
  });

  test("两端都不再各自写死旧判据", () => {
    const code = (s: string) =>
      s
        .split("\n")
        .filter((l) => !l.trimStart().startsWith("//") && !l.trimStart().startsWith("*"))
        .join("\n");
    // 编辑区旧写：const isApi = dataMode === "api";
    expect(code(renderer)).not.toMatch(/const\s+isApi\s*=\s*dataMode\s*===\s*"api"\s*;/);
    // 发布端旧写：dataMode === "api" && (String(c.apiUrl ?? "") || String(c.apiPath ?? ""))
    expect(code(codegen)).not.toMatch(/const\s+isApi\s*=\s*dataMode\s*===\s*"api"/);
  });
});
