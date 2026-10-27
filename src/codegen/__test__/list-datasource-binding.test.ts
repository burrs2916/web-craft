import { describe, expect, test } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

initBuiltinCodegens();

/**
 * 列表（list）绑定全局数据源 ⇒ 发布产物真的走接口 —— 契约锁。
 *
 * 由来：`list` 编辑端 `ListRenderer` 只认 `config.dataMode`，发布端 `list.ts` 写死判
 * `dataMode === "api" && (apiUrl || apiPath)`，两端又都没做全局数据源覆盖解析。
 * 面板上选了「接口型数据源」，结果画布用面板写死的 items、产物也照旧烘本地条目。
 *
 * 产物形状判据：
 *   - 静态 bake：列表项直接渲染成 `<div>` 条目（无取数骨架）
 *   - 接口运行时：容器留空 + 内联 `__wcLst_<uid>` / dataLoader 骨架
 */

const mk = (config: Record<string, unknown>): SceneComponent => ({
  id: "c1",
  type: "list",
  name: "list",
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
  return getCodegen("list")!(mk(config), { pageScripts: [], globalDataSources } as never);
}

/** 取数骨架：运行时重建列表项的 mount 脚本（绑定到 __wcLst_ 上的那个） */
const hasLoaderSkeleton = (html: string) => /__wcLst_[A-Za-z0-9_]+/.test(html);

const SOURCES = {
  apiOk: { dataMode: "api", apiUrl: "https://ds/api" },
  apiNoAddr: { dataMode: "api", apiUrl: "" },
  staticType: { dataMode: "static" },
};

describe("list 绑定全局数据源 ⇒ 产物真的走接口", () => {
  test("绑定 api 型数据源（ctx 带 globalDataSources）⇒ 产物带取数骨架", () => {
    expect(hasLoaderSkeleton(render({ dataSourceId: "apiOk" }, SOURCES))).toBe(true);
  });

  test("ctx 没带 globalDataSources ⇒ 老实按静态烘条目", () => {
    expect(hasLoaderSkeleton(render({ dataSourceId: "apiOk" }))).toBe(false);
  });

  test("绑定的源是静态型 ⇒ 覆盖掉组件自带的接口意图", () => {
    expect(hasLoaderSkeleton(render({ dataSourceId: "staticType", dataMode: "api", apiUrl: "https://own/api" }, SOURCES))).toBe(
      false,
    );
  });

  test("绑定的 api 源没给地址 ⇒ 仍按静态渲染", () => {
    expect(hasLoaderSkeleton(render({ dataSourceId: "apiNoAddr" }, SOURCES))).toBe(false);
  });

  test("组件自带 apiUrl 的老路径不受影响", () => {
    expect(hasLoaderSkeleton(render({ dataMode: "api", apiUrl: "https://own/api" }))).toBe(true);
  });

  test("判据自检：静态产物必须被认出来（防止锁形同虚设）", () => {
    const baked = render({ items: [{ title: "A" }] });
    expect(hasLoaderSkeleton(baked)).toBe(false);
  });
});
