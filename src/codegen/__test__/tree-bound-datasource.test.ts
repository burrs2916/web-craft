import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

/**
 * 树家族「绑定全局数据源」发布端契约（P0-1 修复锁，2026-10-20）
 *
 * 背景：13 个树 codegen 的 resolveTreeData 都传**裸 config**，绑定静态源时
 * 产物渲染组件自带 data、源的 staticData 被忽略（"选了数据源纹丝不动"，
 * 与 form 家族 2026-10-13 修过的同根因）。修复 = 传覆盖后的 eff + bound 标记。
 *
 * 锁四件事：
 * ① 绑定静态源 → 产物烘源的数据，不烘组件自带数据；
 * ② 绑定空静态源 → 空态（不回退组件自带数据/演示树）；
 * ③ 未绑定 → 组件自带数据照烘（逐字节老行为）；
 * ④ 绑定接口源 → loader 取数地址走源的 apiUrl（覆盖后口径）。
 */

const OWN = [{ label: "组件自带甲", type: "目录" }];
const SRC = [{ label: "全局源乙", type: "目录" }];

const render = (
  type: string,
  config: Record<string, unknown>,
  gds?: Record<string, unknown>,
): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type, name: "n",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: JSON.stringify(OWN), ...config },
  };
  return getCodegen(type)!(comp, { ...sink, globalDataSources: gds } as never);
};

const STATIC_SRC = {
  "ds-static": { id: "ds-static", dataMode: "static", staticData: JSON.stringify(SRC) },
  "ds-empty": { id: "ds-empty", dataMode: "static", staticData: "[]" },
};
const API_SRC = {
  "ds-api": { id: "ds-api", dataMode: "api", apiUrl: "/api/from-source", apiPath: "" },
};

/** 抽三类代表：tree-table（本批主角）/ tree（家族基准）/ tree-checkbox（勾选变体） */
const SPOT = ["tree-table", "tree", "tree-checkbox"] as const;

describe("树家族绑定全局数据源（发布端，P0-1）", () => {
  test("① 绑定静态源 → 烘源数据，不烘组件自带数据", () => {
    for (const type of SPOT) {
      const html = render(type, { dataSourceId: "ds-static", dataMode: "static" }, STATIC_SRC);
      expect(html, `${type}: 应烘全局源数据`).toContain("全局源乙");
      expect(html, `${type}: 不应烘组件自带数据`).not.toContain("组件自带甲");
    }
  });

  test("② 绑定空静态源 → 空态，不回退组件自带数据", () => {
    for (const type of SPOT) {
      const html = render(type, { dataSourceId: "ds-empty", dataMode: "static" }, STATIC_SRC);
      expect(html, `${type}: 空源不应烘组件自带数据`).not.toContain("组件自带甲");
      // 树表的空态文案；tree/checkbox 空态同样不出现自带甲即证明走了空分支
      if (type === "tree-table") expect(html, "空态文案应存在").toContain("暂无数据");
    }
  });

  test("③ 未绑定 → 组件自带数据照烘（老行为）", () => {
    for (const type of SPOT) {
      const html = render(type, {}, STATIC_SRC);
      expect(html, `${type}: 未绑定应烘组件自带数据`).toContain("组件自带甲");
      expect(html, `${type}: 未绑定不应烘源数据`).not.toContain("全局源乙");
    }
  });

  test("④ 绑定接口源 → loader 取数地址走源的 apiUrl（覆盖后口径）", () => {
    // 组件自己 apiUrl 是空/别的值，绑源后必须用源的地址
    const html = render("tree-table", { dataSourceId: "ds-api", apiUrl: "/api/own" }, API_SRC);
    expect(html, "应走源的接口地址").toContain("/api/from-source");
    expect(html, "不应走组件自带地址").not.toContain("/api/own");
  });

  test("⑤ 全 13 变体编译面锁定：绑定静态源都走 eff（防回归漏改）", () => {
    // 逐变体渲染一次即验证「resolveTreeData 收到 eff」的修复在位；
    // 任何漏改文件都会烘出组件自带数据。
    const ALL = [
      "tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-editable",
      "tree-draggable", "tree-async", "tree-table", "tree-select",
      "tree-menu", "tree-transfer", "tree-icon", "tree-badge",
    ];
    for (const type of ALL) {
      const html = render(type, { dataSourceId: "ds-static", dataMode: "static" }, STATIC_SRC);
      expect(html, `${type}: 应烘全局源数据`).toContain("全局源乙");
      expect(html, `${type}: 不应烘组件自带数据`).not.toContain("组件自带甲");
    }
  });
});
