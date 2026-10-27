import { describe, test, expect } from "vitest";
import type { ColumnDef } from "../tableData/columns";
import {
  flattenTreeTable,
  sortTreeTableRows,
  treeCellText,
  treeRowParentKey,
  treeTableDataFields,
  inferTreeColumnDefs,
  normalizeTreePayload,
  TREE_STRUCT_FIELDS,
  type TreeNodeModel,
} from "../tableData/tree";

const TREE: TreeNodeModel[] = [
  {
    label: "src",
    size: 1024,
    type: "dir",
    children: [
      { label: "a.ts", size: 512, type: "file" },
      { label: "b.ts", size: 256, type: "file" },
    ],
  },
  { label: "public", size: 64, type: "dir" },
];

describe("树形表格内核（tree-table 基石）", () => {
test("单元格取值：按字段取，缺字段回退空串", () => {
    const n = TREE[0];
    expect(treeCellText(n, "size")).toBe("1024");
    expect(treeCellText(n, "type")).toBe("dir");
    // 消息只能传给 expect()，toBe 不接受第二参
    expect(treeCellText(n, "notExist"), "缺失字段回退空串").toBe("");
  });

  test("树结构字段不作为数据列（label/children 等）", () => {
    const n = TREE[0];
    expect(treeCellText(n, "label"), "label 是树结构，不应出现在数据列").toBe("");
    expect(treeCellText(n, "children")).toBe("");
    expect(TREE_STRUCT_FIELDS.has("label")).toBe(true);
    expect(TREE_STRUCT_FIELDS.has("isLeaf")).toBe(true);
  });

  test("对象值不显示 [object Object]（取内层 label/name 兜底）", () => {
    const n: TreeNodeModel = { label: "x", meta: { label: "内部" } as never };
    expect(treeCellText(n, "meta")).toBe("内部");
    const n2: TreeNodeModel = { label: "y", meta: { name: "命名" } as never };
    expect(treeCellText(n2, "meta")).toBe("命名");
    // 兜底都没有 → 空串，不出[object Object]
    const n3: TreeNodeModel = { label: "z", meta: { foo: 1 } as never };
    expect(treeCellText(n3, "meta")).toBe("");
  });

  test("数据列字段剔除树结构字段", () => {
    const cols = [{ field: "label" }, { field: "size" }, { field: "children" }, { field: "type" }];
    expect(treeTableDataFields(cols)).toEqual(["size", "type"]);
  });

  test("扁平化：折叠只出根层、展开出子行", () => {
    const cols = [{ field: "size" }];
    expect(flattenTreeTable(TREE, new Set(), cols).map((r) => r.node.label))
      .toEqual(["src", "public"]);
    const rows = flattenTreeTable(TREE, new Set(["0"]), cols);
    expect(rows.map((r) => r.node.label)).toEqual(["src", "a.ts", "b.ts", "public"]);
    expect(rows[1].level).toBe(1);
    expect(rows[0].hasChildren).toBe(true);
  });

  test("扁平化：键路径与展开集合同源", () => {
    const rows = flattenTreeTable(TREE, new Set(["0"]), []);
    expect(rows.map((r) => r.key)).toEqual(["0", "0-0", "0-1", "1"]);
  });

  test("数据列在每个节点都能取到值（含叶子）", () => {
    const cols = [{ field: "size" }, { field: "type" }];
    const rows = flattenTreeTable(TREE, new Set(["0"]), cols);
    //叶子 a.ts 有自己的 size/type
    const leaf = rows.find((r) => r.node.label === "a.ts")!;
    expect(treeCellText(leaf.node, "size")).toBe("512");
    expect(treeCellText(leaf.node, "type")).toBe("file");
  });
});

/* ── 列排序（2026-10-20 P1-2，与发布端 sortRows / 编辑区渲染器同口径）── */

/** flattenTreeTable 的列参数只读 field；排序列带 type/sortable → 提为具名 const 绕过字面量 excess check */
const SORT_COLS = [
  { field: "size", header: "大小", type: "number" as const, sortable: true },
  { field: "type", header: "类型", sortable: true },
];
const COLS_ONLY_FIELD = [{ field: "size" }];

describe("树形表格排序 sortTreeTableRows（P1-2）", () => {
  test("父键推导（根 '0' → ''；深层 '0-2-1' → '0-2'）", () => {
    expect(treeRowParentKey("0")).toBe("");
    expect(treeRowParentKey("0-2")).toBe("0");
    expect(treeRowParentKey("0-2-1")).toBe("0-2");
  });

  test("同级行排序：size 数值降序", () => {
    const rows = flattenTreeTable(TREE, new Set(["0"]), SORT_COLS);
    const sorted = sortTreeTableRows(rows, SORT_COLS, "size", "desc");
    expect(sorted.map((r) => r.node.label)).toEqual(["src", "a.ts", "b.ts", "public"]);
  });

  test("排序后键路径零漂移（EXPAND/SEL 定位依据不变）", () => {
    const rows = flattenTreeTable(TREE, new Set(["0"]), SORT_COLS);
    const before = rows.map((r) => r.key).sort();
    const sorted = sortTreeTableRows(rows, SORT_COLS, "size", "desc");
    expect(sorted.map((r) => r.key).sort(), "键集合必须与排序前完全一致").toEqual(before);
    // 逐行 node 引用也不变（纯行视图操作，不复制节点）
    sorted.forEach((r) => expect(rows.some((o) => o.node === r.node && o.key === r.key)).toBe(true));
  });

  test("深层级联：父行移动带动整棵子树（父先行于子恒成立）", () => {
    // 根层 [src(1024, 展开), public(64)] → asc：public(64) 应跑到 src 前面，
    // 且 src 的两个子行（a.ts 512 / b.ts 256）整体跟随 src 之后
    const rows = flattenTreeTable(TREE, new Set(["0"]), SORT_COLS);
    const asc = sortTreeTableRows(rows, SORT_COLS, "size", "asc");
    expect(asc.map((r) => r.node.label)).toEqual(["public", "src", "b.ts", "a.ts"]);
    // 子层同样按 size 排序（a.ts 512 > b.ts 256 → desc 时 a 在前，asc 时 b 在前）
    expect(sortTreeTableRows(rows, SORT_COLS, "size", "desc").map((r) => r.key))
      .toEqual(["0", "0-0", "0-1", "1"]);
    expect(asc.map((r) => r.key)).toEqual(["1", "0", "0-1", "0-0"]);
  });

  test("三态：none / 空字段原样返回（同一引用）", () => {
    const rows = flattenTreeTable(TREE, new Set(["0"]), SORT_COLS);
    expect(sortTreeTableRows(rows, SORT_COLS, "size", "none")).toBe(rows);
    expect(sortTreeTableRows(rows, SORT_COLS, "", "asc")).toBe(rows);
  });

  test("sortable:false 的列不参与排序（原样返回）", () => {
    const rows = flattenTreeTable(TREE, new Set(["0"]), SORT_COLS);
    const cols = [{ field: "size", sortable: false }];
    expect(sortTreeTableRows(rows, cols, "size", "desc")).toBe(rows);
  });

  test("类型比较：文本按 localeCompare、日期按时间、布尔按真假", () => {
    // ⚠️ 文本排序用 ASCII 造数据：localeCompare 依赖运行 locale（中文排序在不同
    // ICU locale 下顺序不同），产品行为与表格组件同口径（localeCompare），
    // 测试必须确定性 → 不押中文语序。
    const tree: TreeNodeModel[] = [
      { label: "banana", rank: "b" },
      { label: "apple", rank: "a" },
      { label: "cherry", rank: "c" },
    ];
    const rows = flattenTreeTable(tree, new Set(), COLS_ONLY_FIELD);
    expect(sortTreeTableRows(rows, [{ field: "rank", sortable: true }], "rank", "asc").map((r) => r.node.label))
      .toEqual(["apple", "banana", "cherry"]);
    const dates: TreeNodeModel[] = [
      { label: "晚", d: "2026-01-02" },
      { label: "早", d: "2025-12-31" },
    ];
    const drows = flattenTreeTable(dates, new Set(), COLS_ONLY_FIELD);
    expect(sortTreeTableRows(drows, [{ field: "d", type: "date", sortable: true }], "d", "asc").map((r) => r.node.label))
      .toEqual(["早", "晚"]);
    const bools: TreeNodeModel[] = [
      { label: "否", ok: false },
      { label: "是", ok: true },
    ];
    const brows = flattenTreeTable(bools, new Set(), COLS_ONLY_FIELD);
    expect(sortTreeTableRows(brows, [{ field: "ok", type: "boolean", sortable: true }], "ok", "asc").map((r) => r.node.label))
      .toEqual(["否", "是"]);
  });

  test("缺字段行排在后（null 恒大于有值）", () => {
    const tree: TreeNodeModel[] = [
      { label: "有值", size: 5 },
      { label: "缺字段" },
    ];
    const rows = flattenTreeTable(tree, new Set(), COLS_ONLY_FIELD);
    expect(sortTreeTableRows(rows, [{ field: "size", type: "number" as const, sortable: true }], "size", "asc").map((r) => r.node.label))
      .toEqual(["有值", "缺字段"]);
  });

  test("稳定排序：同值保持原相对序", () => {
    const tree: TreeNodeModel[] = [
      { label: "A", size: 1 },
      { label: "B", size: 1 },
      { label: "C", size: 1 },
    ];
    const rows = flattenTreeTable(tree, new Set(), COLS_ONLY_FIELD);
    const cols = [{ field: "size", type: "number" as const, sortable: true }];
    expect(sortTreeTableRows(rows, cols, "size", "asc").map((r) => r.node.label)).toEqual(["A", "B", "C"]);
    expect(sortTreeTableRows(rows, cols, "size", "desc").map((r) => r.node.label)).toEqual(["A", "B", "C"]);
  });

  test("虚拟滚动场景：大列表排序后总量守恒（键不重不漏）", () => {
    const big: TreeNodeModel[] = Array.from({ length: 30 }, (_, i) => ({ label: `n-${i}`, size: 30 - i }));
    const rows = flattenTreeTable(big, new Set(), COLS_ONLY_FIELD);
    const sorted = sortTreeTableRows(rows, [{ field: "size", type: "number" as const, sortable: true }], "size", "asc");
    expect(sorted.length, "排序不增不减行").toBe(30);
    expect(new Set(sorted.map((r) => r.key)).size, "键不重").toBe(30);
    expect(sorted[0].node.label).toBe("n-29");
  });
});

/* ── 列值格式化（P0-格式，2026-10-21）：对齐表格家族 formatCellDisplay，
   由 treeCellText 第二参 col 驱动；未传/无 type/format → 纯 String 兜底（老行为不变）。── */

describe("树形表格列值格式化 treeCellText（P0-格式）", () => {
  test("无 col / 文本列 → 纯 String 兜底（老行为不变）", () => {
    const n: TreeNodeModel = { label: "x", size: 1280, type: "file", at: "2026-09-28T08:30:00" };
    expect(treeCellText(n, "size")).toBe("1280");
    expect(treeCellText(n, "type")).toBe("file");
    // 传一个纯文本列定义 → 仍走兜底
    const textCol = { field: "size", type: "text" as const } as ColumnDef;
    expect(treeCellText(n, "size", textCol)).toBe("1280");
  });

  test("数字精度：format=整数 N → 保留 N 位小数", () => {
    const n: TreeNodeModel = { label: "x", size: 1280.5, ratio: 0.1234 };
    const c2 = { field: "size", type: "number" as const, format: "2" } as ColumnDef;
    expect(treeCellText(n, "size", c2)).toBe("1280.50");
    const c3 = { field: "ratio", type: "number" as const, format: "3" } as ColumnDef;
    expect(treeCellText(n, "ratio", c3)).toBe("0.123");
  });

  test("数字百分比：format=percent → 乘100加%", () => {
    const n: TreeNodeModel = { label: "x", p: 0.5, p2: 0.1234 };
    const c = { field: "p", type: "number" as const, format: "percent" } as ColumnDef;
    expect(treeCellText(n, "p", c)).toBe("50.00%");
    const c2 = { field: "p2", type: "number" as const, format: "percent" } as ColumnDef;
    expect(treeCellText(n, "p2", c2)).toBe("12.34%");
  });

  test("数字无 format → 仍纯 String（不强制小数）", () => {
    const n: TreeNodeModel = { label: "x", size: 1280 };
    const c = { field: "size", type: "number" as const } as ColumnDef;
    expect(treeCellText(n, "size", c)).toBe("1280");
  });

  test("日期格式化：按 token 重排（YYYY/MM/DD/HH/mm/ss）", () => {
    const n: TreeNodeModel = { label: "x", at: "2026-09-28T08:30:05" };
    const c = { field: "at", type: "date" as const, format: "YYYY-MM-DD" } as ColumnDef;
    expect(treeCellText(n, "at", c)).toBe("2026-09-28");
    const c2 = { field: "at", type: "date" as const, format: "YYYY/MM/DD HH:mm:ss" } as ColumnDef;
    expect(treeCellText(n, "at", c2)).toBe("2026/09/28 08:30:05");
  });

  test("日期无 format → 原串兜底", () => {
    const n: TreeNodeModel = { label: "x", at: "2026-09-28T08:30:05" };
    const c = { field: "at", type: "date" as const } as ColumnDef;
    expect(treeCellText(n, "at", c)).toBe("2026-09-28T08:30:05");
  });

  test("布尔列 → 是/否", () => {
    const n: TreeNodeModel = { label: "x", ok: true, bad: false, okStr: "true" };
    const c = { field: "ok", type: "boolean" as const } as ColumnDef;
    expect(treeCellText(n, "ok", c)).toBe("是");
    const c2 = { field: "bad", type: "boolean" as const } as ColumnDef;
    expect(treeCellText(n, "bad", c2)).toBe("否");
    const c3 = { field: "okStr", type: "boolean" as const } as ColumnDef;
    expect(treeCellText(n, "okStr", c3)).toBe("是");
  });

  test("对象值 + col → 仍走 label/name 兜底（不显示 [object Object]）", () => {
    const n = { label: "x", meta: { label: "内部" } as never } as TreeNodeModel;
    const c = { field: "meta", type: "text" as const } as ColumnDef;
    expect(treeCellText(n, "meta", c)).toBe("内部");
  });
});

/* ── 动态列推断 inferTreeColumnDefs（P0-1 数据层，2026-10-21）── */

describe("树形表格动态列推断 inferTreeColumnDefs（P0-1）", () => {
  const T: TreeNodeModel[] = [
    {
      label: "src",
      size: 1024,
      type: "dir",
      url: "https://example.com/src",
      children: [
        { label: "a.ts", size: 512, type: "file", pic: "https://x.com/a.png" },
        { label: "b.ts", size: 256, type: "file" },
      ],
    },
    { label: "public", size: 64, type: "dir", at: "2026-01-02" },
  ];

  test("首见顺序：父字段先、子节点新增字段追加末尾", () => {
    const defs = inferTreeColumnDefs(T);
    expect(defs.map((d) => d.field)).toEqual(["size", "type", "url", "pic", "at"]);
  });

  test("复用 inferColumnDefs 启发式：number/link/image/date/text", () => {
    const defs = inferTreeColumnDefs(T);
    const byField = Object.fromEntries(defs.map((d) => [d.field, d]));
    expect(byField.size.type).toBe("number");
    expect(byField.size.align).toBe("right"); // 数字右对齐
    expect(byField.type.type).toBe("text"); // "dir"/"file" 普通串 → text
    expect(byField.url.type).toBe("link"); // https 非图片扩展 → link
    expect(byField.pic.type).toBe("image"); // 以 .png 结尾 → image
    expect(byField.at.type).toBe("date"); // ISO 日期 → date
  });

  test("排除树结构 + 树元字段：label/children/value/icon/href 等不成列", () => {
    const rich: TreeNodeModel[] = [
      {
        label: "root",
        value: "v1",
        icon: "folder",
        menuIcon: "m",
        href: "#x",
        target: "_blank",
        linkType: "anchor",
        disabled: true,
        isLeaf: false,
        loaded: true,
        size: 10,
      },
    ];
    const defs = inferTreeColumnDefs(rich);
    const fields = defs.map((d) => d.field);
    for (const ex of ["label", "children", "nodes", "items", "isLeaf", "loaded", "value", "icon", "menuIcon", "href", "target", "linkType", "disabled"]) {
      expect(fields, `${ex} 不应成列`).not.toContain(ex);
    }
    expect(fields).toEqual(["size"]);
  });

  test("仅出现在深层子节点的字段仍被收集", () => {
    const deep: TreeNodeModel[] = [
      {
        label: "root",
        children: [{ label: "mid", children: [{ label: "leaf", onlyHere: "deep" }] }],
      },
    ];
    expect(inferTreeColumnDefs(deep).map((d) => d.field)).toEqual(["onlyHere"]);
  });

  test("字段映射键被排除（防御性：映射源键不成列）", () => {
    const mapped = normalizeTreePayload(
      [{ name: "root", sub: [{ name: "child", size: 5 }], size: 10 }],
      { label: "name", children: "sub" },
    );
    const defs = inferTreeColumnDefs(mapped, { label: "name", children: "sub" });
    const fields = defs.map((d) => d.field);
    expect(fields).not.toContain("name");
    expect(fields).not.toContain("sub");
    expect(fields).toEqual(["size"]);
  });

  test("空树 → 空列定义", () => {
    expect(inferTreeColumnDefs([])).toEqual([]);
  });
});