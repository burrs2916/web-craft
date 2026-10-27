/**
 * 契约锁：tree-table 动态列 P0-2（API 列识别 / 字段类型注册 / schema 声明）
 *
 * 锁定三件事：
 *  1. tree-table 的 apiColumns 字段声明为 tree-api-columns-picker（独立的树形态 picker），
 *     且 hidden 判据覆盖「接口模式 + 绑定全局源」两种取数路径；
 *  2. 表格家族的 apiColumns 仍走 api-columns-picker，且 hidden 缺口（绑定源看不到入口）
 *     已修（hidden 含 dataSourceId）；
 *  3. picker 内核的「infer + merge」纯逻辑：接口推断出的业务字段经 mergeColumnDefs
 *     「panel 优先」后，保留面板已配的 header/width，未勾选字段回落 visible:false。
 *
 * 不 mock probeApiData（网络）：取数后的归一/推断/合并都是纯函数，直接驱动等价路径。
 */
import { describe, expect, it, beforeAll } from "vitest";
import { componentRegistry, registerBuiltinComponents } from "../registry";
import {
  inferTreeColumnDefs,
  mergeColumnDefs,
  normalizeTreePayload,
  buildTreeFieldMap,
  type ColumnDef,
  type TreeNodeModel,
} from "../data/tableData";

beforeAll(() => {
  registerBuiltinComponents();
});

const fieldOf = (type: string, key: string) =>
  (componentRegistry.get(type)?.configSchema ?? []).find((f) => f.key === key);

describe("tree-table apiColumns schema 声明（P0-2 / 方案 A 收编）", () => {
  it("tree-table 声明 apiColumns = tree-api-columns-picker，收编进「列」组且先于 columns", () => {
    const schema = componentRegistry.get("tree-table")?.configSchema ?? [];
    const f = schema.find((x) => x.key === "apiColumns");
    expect(f, "tree-table 缺少 apiColumns 字段").toBeTruthy();
    expect(f!.type).toBe("tree-api-columns-picker");
    // 方案 A：列和树节点本是一体，识别按钮收编进「列」组（原「内容（API）」组已废）
    expect(f!.group).toBe("列");
    expect(f!.label).toContain("识别列");
    // 顺序契约：识别入口（从接口识别列）在列编辑器（数据列）之前，用户先识别再微调
    expect(schema.findIndex((x) => x.key === "apiColumns"))
      .toBeLessThan(schema.findIndex((x) => x.key === "columns"));
  });

  it("apiColumns 在静态模式隐藏、接口模式 / 绑定源显示", () => {
    const f = fieldOf("tree-table", "apiColumns")!;
    const hidden = f.hidden!;
    expect(hidden({ dataMode: "static" } as Record<string, unknown>), "静态模式应隐藏").toBe(true);
    expect(hidden({ dataMode: "api" } as Record<string, unknown>), "接口模式应显示").toBe(false);
    expect(
      hidden({ dataMode: "static", dataSourceId: "ds1" } as Record<string, unknown>),
      "绑定全局源应显示（此前缺口）",
    ).toBe(false);
  });

  it("表格家族 apiColumns 仍是 api-columns-picker，且 hidden 缺口已修（含 dataSourceId）", () => {
    const f = fieldOf("table", "apiColumns");
    expect(f, "table 缺少 apiColumns 字段").toBeTruthy();
    expect(f!.type).toBe("api-columns-picker");
    const hidden = f!.hidden!;
    expect(hidden({ dataMode: "static" } as Record<string, unknown>)).toBe(true);
    expect(
      hidden({ dataMode: "static", dataSourceId: "ds1" } as Record<string, unknown>),
      "绑定全局源应显示",
    ).toBe(false);
  });
});

describe("tree-api-columns-picker 内核 infer+merge 契约（P0-2）", () => {
  // 等价 picker.handleFetch 取数后路径：归一 → 推断 → 与面板列 merge
  const rawApi = [
    { name: "src", size: 1024, kind: "dir", sub: [{ name: "a.ts", size: 512 }] },
    { name: "public", size: 64, kind: "dir" },
  ];
  const map = buildTreeFieldMap({ apiLabelField: "name", apiChildrenField: "sub" } as Record<string, unknown>);
  const tree: TreeNodeModel[] = normalizeTreePayload(rawApi, map);
  const inferred = inferTreeColumnDefs(tree, map);

  it("推断只出业务字段（排除映射源键 name/sub 与结构字段）", () => {
    expect(inferred.map((d) => d.field)).toEqual(["size", "kind"]);
  });

  it("面板已配的列属性（header/width）被 merge 保留（panel 优先）", () => {
    const panel: ColumnDef[] = [
      { field: "size", header: "大小", width: "90px", type: "number", align: "right", visible: true },
    ];
    const merged = mergeColumnDefs(inferred, panel);
    const size = merged.find((c) => c.field === "size")!;
    expect(size.header).toBe("大小");
    expect(size.width).toBe("90px");
    // 接口新增的 kind 追加到末尾
    expect(merged.map((c) => c.field)).toEqual(["size", "kind"]);
  });

  it("面板有、接口没有的列保留（API 之外的列不被吞）", () => {
    const panel: ColumnDef[] = [{ field: "owner", header: "负责人", type: "text", visible: true }];
    const merged = mergeColumnDefs(inferred, panel);
    expect(merged.map((c) => c.field)).toEqual(["size", "kind", "owner"]);
  });

  it("未勾选字段回落 visible:false（不删除，避免被推断复活）", () => {
    // 模拟用户取数后取消勾选 size：picker 写回 visible:false
    const panelAfterUncheck: ColumnDef[] = [
      { field: "size", header: "大小", type: "number", visible: false },
      { field: "kind", header: "类型", type: "text", visible: true },
    ];
    const reInfer = inferTreeColumnDefs(tree, map);
    const merged = mergeColumnDefs(reInfer, panelAfterUncheck);
    expect(merged.find((c) => c.field === "size")!.visible).toBe(false);
    expect(merged.find((c) => c.field === "kind")!.visible).toBe(true);
  });
});
