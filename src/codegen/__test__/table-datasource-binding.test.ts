import { describe, expect, test } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

initBuiltinCodegens();

/**
 * 表格「绑定全局数据源」在**发布产物**里是否真的生效 —— 契约锁。
 *
 * 背景：面板上选一个全局数据源（`globalDataSourceField` → `config.dataSourceId`）之后，
 * 这个绑定必须一路贯通到产物：发布端要靠 `ctx.globalDataSources` 查到那个源，
 * 用 `resolveEffectiveDataConfig` 覆盖掉组件自带取数配置，再交给 `isApiActive` 判接口。
 *
 * 此前发布端**压根没做这层覆盖解析**（编辑区 TableRenderer 也漏了外层那半），
 * 结果：属性栏里选了「接口型数据源」，画布和产物都还当静态渲染 —— 属性栏与组件成了两件事。
 *
 * 本文件直接看**产物 HTML 的形状**，不看中间函数：
 *   - 接口骨架 = 空 `<tbody id="tbl-xxx-body">` + 内联 `doFetch()` 脚本（运行时拉数后填行）
 *   - 静态 bake = 行的 `<tr>` 直接烘进 HTML，没有 body 骨架、没有取数脚本
 */

const mk = (config: Record<string, unknown>): SceneComponent => ({
  id: "c1",
  type: "table",
  name: "table",
  transform: createDefaultTransform({ x: 0, y: 0, width: 600, height: 320 }),
  layerId: "l1",
  zIndex: 0,
  locked: false,
  visible: true,
  config,
  children: [],
  parentId: null,
});

function render(config: Record<string, unknown>, globalDataSources?: Record<string, unknown>) {
  const scripts: string[] = [];
  const html = getCodegen("table")!(mk(config), { pageScripts: scripts, globalDataSources } as never);
  return html;
}

/**
 * 行是不是直接烘进 HTML（静态 bake）。
 * 只盯 `tbody` 内部：接口骨架是空的，而脚本里会拼 `<tr>` 字符串 ——
 * 直接全局搜 `<tr>` 会被那段运行时 JS 骗过去。
 */
const isBaked = (html: string) =>
  /<tbody[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1]?.includes("<tr") ?? false;
/** 是不是产出了空 tbody 骨架 + 取数脚本（接口运行时） */
const isRuntimeFetched = (html: string) => /id="tbl-[^"]*-body"><\/tbody>/.test(html) && html.includes("doFetch");

const STATIC_ROWS = [{ columns: [{ title: "A", field: "a" }], rows: [{ a: 1 }] }];
const SOURCES = {
  apiOk: { dataMode: "api", apiUrl: "https://ds/api" },
  apiNoAddr: { dataMode: "api", apiUrl: "" },
  staticType: { dataMode: "static" },
};

describe("绑定全局数据源 ⇒ 发布产物真的走接口", () => {
  test("绑定 api 型数据源（ctx 带 globalDataSources）⇒ 产物是空骨架 + 取数脚本", () => {
    const html = render({ dataSourceId: "apiOk" }, SOURCES);
    expect(isRuntimeFetched(html)).toBe(true);
    expect(isBaked(html)).toBe(false);
  });

  test("ctx 没带 globalDataSources（源不在场景里）⇒ 老实退化成静态渲染", () => {
    // 不能为了"看起来联动了"就硬造接口：源都找不到，硬判接口只会产出一个永远填不满的空表。
    const html = render({ dataSourceId: "apiOk" });
    expect(isRuntimeFetched(html)).toBe(false);
  });

  test("绑定源丢失（组件记着的 id 已删除）⇒ 退回组件自带数据", () => {
    const html = render(
      { dataMode: "static", tableData: STATIC_ROWS },
      { gone: { dataMode: "api", apiUrl: "https://ds/api" } },
    );
    const bound = render({ dataSourceId: "gone", dataMode: "static", tableData: STATIC_ROWS }, SOURCES);
    expect(isRuntimeFetched(bound)).toBe(false);
    expect(isBaked(html)).toBe(true);
  });

  test("绑定静态型数据源 ⇒ 不误判成接口", () => {
    const html = render({ dataSourceId: "staticType", dataMode: "api", apiUrl: "https://own/api" }, SOURCES);
    expect(isRuntimeFetched(html)).toBe(false);
  });

  test("绑定的源是 api 型但没给地址 ⇒ 仍按静态渲染（与不绑定时同口径）", () => {
    const html = render({ dataSourceId: "apiNoAddr" }, SOURCES);
    expect(isRuntimeFetched(html)).toBe(false);
  });

  test("组件自带 apiUrl 的老路径不能被这次改动带崩", () => {
    const html = render({ dataMode: "api", apiUrl: "https://own/api" });
    expect(isRuntimeFetched(html)).toBe(true);
  });

  test("判据自检：静态 bake 产物必须被 isBaked 认出来（防止锁形同虚设）", () => {
    const baked = render({ dataMode: "static", tableData: STATIC_ROWS });
    expect(isBaked(baked)).toBe(true);
    expect(isRuntimeFetched(baked)).toBe(false);
  });
});
