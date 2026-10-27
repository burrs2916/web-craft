import { describe, test, expect } from "vitest";
import { tableCodegen } from "../components/table";
import { parseRowFilters, filterRowsByRules, rowMatchesRules } from "../../editor/data/tableData";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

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
  id: "rowfilter-test",
  name: "RowFilter Test",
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

const UNIFIED_DATA = {
  tableData: JSON.stringify({
    columns: [
      { field: "name", header: "名称", type: "text", align: "left", sortable: true, visible: true },
      { field: "count", header: "数量", type: "number", align: "right", sortable: true, visible: true },
    ],
    rows: [
      { name: "苹果", count: 10 },
      { name: "香蕉", count: 20 },
      { name: "橙子", count: 5 },
    ],
  }),
};

describe("行过滤口径", () => {
  test("parseRowFilters：JSON 串 / 非法输入 / op 白名单", () => {
    expect(parseRowFilters('[{"field":"a","op":"eq","value":"1"}]')).toEqual([{ field: "a", op: "eq", value: "1" }]);
    expect(parseRowFilters("")).toEqual([]);
    expect(parseRowFilters("not json")).toEqual([]);
    expect(parseRowFilters('[{"field":"a","op":"hack","value":"1"}]')).toEqual([]);
    expect(parseRowFilters('[{"field":"","op":"eq"}]')).toEqual([]);
  });

  test("rowMatchesRules / filterRowsByRules 语义", () => {
    const rows = [{ n: "苹果", c: 10 }, { n: "香蕉", c: 20 }, { n: "", c: 3 }, "junk"];
    expect(rowMatchesRules({ n: "苹果" }, [{ field: "n", op: "contains", value: "果" }])).toBe(true);
    expect(rowMatchesRules({ n: "香蕉" }, [{ field: "n", op: "eq", value: "苹果" }])).toBe(false);
    expect(rowMatchesRules({ c: 10 }, [{ field: "c", op: "gt", value: "5" }])).toBe(true);
    expect(rowMatchesRules({ c: "abc" }, [{ field: "c", op: "gt", value: "5" }])).toBe(false);
    expect(rowMatchesRules({ c: 3 }, [{ field: "c", op: "lt", value: "5" }])).toBe(true);
    expect(rowMatchesRules({ n: "" }, [{ field: "n", op: "empty" }])).toBe(true);
    expect(rowMatchesRules({ n: "x" }, [{ field: "n", op: "notEmpty" }])).toBe(true);
    expect(rowMatchesRules({ n: "苹果", c: 10 }, [{ field: "n", op: "eq", value: "苹果" }, { field: "c", op: "gt", value: "5" }])).toBe(true);
    expect(rowMatchesRules({ n: "苹果", c: 3 }, [{ field: "n", op: "eq", value: "苹果" }, { field: "c", op: "gt", value: "5" }])).toBe(false);
    // 多规则 AND + 非对象行（取值 undefined → ""）
    const filtered = filterRowsByRules(rows as never[], [
      { field: "n", op: "ne", value: "" },
      { field: "c", op: "gt", value: "4" },
    ]);
    expect(filtered).toEqual([{ n: "苹果", c: 10 }, { n: "香蕉", c: 20 }]);
  });
});

describe("tableCodegen 行过滤", () => {
  test("静态 bake：不匹配行编译期即被剔除", () => {
    const scene = makeScene([
      baseComponent({
        config: {
          ...UNIFIED_DATA,
          rowFilters: '[{"field":"name","op":"ne","value":"香蕉"}]',
        },
      }),
    ]);
    const html = tableCodegen(scene.views![0]!.components[0]!, makeCtx(scene));
    expect(html).toContain("苹果");
    expect(html).toContain("橙子");
    expect(html).not.toContain("香蕉");
  });

  test("无规则：全部行渲染，产物不含过滤逻辑", () => {
    const scene = makeScene([baseComponent({ config: { ...UNIFIED_DATA } })]);
    const html = tableCodegen(scene.views![0]!.components[0]!, makeCtx(scene));
    expect(html).toContain("苹果");
    expect(html).toContain("香蕉");
  });

  test("接口模式：mountScript 含 ROW_FILTERS，</script> 注入被转义", () => {
    const scene = makeScene([
      baseComponent({
        config: {
          dataMode: "api",
          apiUrl: "https://example.com/api/list",
          apiPath: "",
          rowFilters: '[{"field":"name","op":"eq","value":"</script><script>alert(1)</script>"}]',
        },
      }),
    ]);
    const html = tableCodegen(scene.views![0]!.components[0]!, makeCtx(scene));
    expect(html).toContain("ROW_FILTERS");
    expect(html).toContain("filterRowsByRules");
    // 用户值里的 </script> 必须被转义成 \u003c，不得出现明文闭合标签
    expect(html).not.toContain("</script><script>alert(1)");
  });

  test("静态虚拟滚动：编译期不过滤（留给运行时），bootstrap 灌全量", () => {
    const scene = makeScene([
      baseComponent({
        config: {
          ...UNIFIED_DATA,
          virtualScroll: true,
          rowFilters: '[{"field":"name","op":"eq","value":"苹果"}]',
        },
      }),
    ]);
    const html = tableCodegen(scene.views![0]!.components[0]!, makeCtx(scene));
    // 数据岛灌全量（运行时过滤），mountScript 持有规则
    expect(html).toContain("香蕉");
    expect(html).toContain("ROW_FILTERS");
  });
});
