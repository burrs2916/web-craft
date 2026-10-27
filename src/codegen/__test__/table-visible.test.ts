import { describe, test, expect } from "vitest";
import { tableCodegen } from "../components/table";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

// visible 列显隐的发布端回归：面板「API 列识别」/「表格数据」取消勾选后，
// 编辑区（visibleColumnDefs）、静态 bake（buildStaticHtml）、mountScript 运行时
// 三端都必须真正隐藏该列。此前三端渲染层均不消费 visible → 勾选形同虚设。

const baseComponent = (over: Partial<SceneComponent> = {}): SceneComponent => ({
  id: "c1",
  type: "table",
  name: "Table",
  transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 260 }),
  layerId: "l1",
  zIndex: 0,
  locked: false,
  visible: true,
  config: { dataMode: "static" },
  children: [],
  parentId: null,
  ...over,
});

const makeScene = (components: SceneComponent[]): SceneDSL => ({
  id: "visible-test",
  name: "Visible Test",
  status: "draft",
  tags: [],
  metadata: {},
  createdAt: 0,
  updatedAt: 0,
  canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
  views: [{ id: "v1", name: "Dashboard", components, layers: [] }],
  apiConfig: { baseUrl: "", authEnabled: false, defaultHeaders: {}, timeout: 10000 },
});

const makeCtx = (scene: SceneDSL): CodegenContext => ({
  view: scene.views![0]!,
  canvasConfig: scene.canvasConfig!,
  scene,
  preview: true,
  componentMap: new Map(scene.views![0]!.components.map((c) => [c.id, c])),
  childrenByParent: new Map(),
  pageStyles: [],
  pageScripts: [],
  externalDeps: [],
  iconData: {},
});

const HIDDEN_COL_DATA = {
  tableData: JSON.stringify({
    columns: [
      { field: "name", header: "名称", type: "text", align: "left", sortable: true, visible: true },
      { field: "secret", header: "机密", type: "text", align: "left", sortable: true, visible: false },
      { field: "count", header: "数量", type: "number", align: "right", sortable: true, visible: true },
    ],
    rows: [
      { name: "苹果", secret: "不应出现", count: 10 },
      { name: "香蕉", secret: "也不应出现", count: 20 },
    ],
  }),
};

describe("tableCodegen visible 列显隐", () => {
  test("静态 bake：visible:false 列的 th/td 均不渲染，值不泄漏", () => {
    const scene = makeScene([baseComponent({ config: { ...HIDDEN_COL_DATA } })]);
    const html = tableCodegen(scene.views![0]!.components[0]!, makeCtx(scene));
    // 可见列正常渲染
    expect(html).toContain("名称");
    expect(html).toContain("数量");
    expect(html).toContain("苹果");
    // 隐藏列的表头与单元格值都不得出现
    expect(html).not.toContain("机密");
    expect(html).not.toContain("不应出现");
    expect(html).not.toContain("也不应出现");
  });

  test("全部列隐藏：渲染空态而非空 tr", () => {
    const allHidden = {
      tableData: JSON.stringify({
        columns: [
          { field: "name", header: "名称", type: "text", visible: false },
          { field: "count", header: "数量", type: "number", visible: false },
        ],
        rows: [{ name: "苹果", count: 10 }],
      }),
    };
    const scene = makeScene([baseComponent({ config: { ...allHidden } })]);
    const html = tableCodegen(scene.views![0]!.components[0]!, makeCtx(scene));
    expect(html).toContain("暂无数据");
    expect(html).not.toContain("苹果");
  });

  test("接口模式：mountScript 保留运行时 visible 过滤（renderTable 内）", () => {
    const scene = makeScene([
      baseComponent({
        config: {
          dataMode: "api",
          apiUrl: "https://example.com/api/list",
          ...HIDDEN_COL_DATA,
        },
      }),
    ]);
    const html = tableCodegen(scene.views![0]!.components[0]!, makeCtx(scene));
    // renderTable 函数体内的过滤逻辑必须存在（运行时列显隐）
    expect(html).toContain("col.visible !== false");
  });

  test("列顺序：columns 数组顺序 = 渲染 th 顺序（勾选列表上下移写回生效）", () => {
    const reordered = {
      tableData: JSON.stringify({
        columns: [
          { field: "count", header: "数量", type: "number", visible: true },
          { field: "name", header: "名称", type: "text", visible: true },
        ],
        rows: [{ name: "苹果", count: 10 }],
      }),
    };
    const scene = makeScene([baseComponent({ config: { ...reordered } })]);
    const html = tableCodegen(scene.views![0]!.components[0]!, makeCtx(scene));
    const countPos = html.indexOf("数量");
    const namePos = html.indexOf("名称");
    expect(countPos).toBeGreaterThan(-1);
    expect(namePos).toBeGreaterThan(-1);
    expect(countPos).toBeLessThan(namePos);
  });
});
