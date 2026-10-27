import { describe, test, expect } from "vitest";
import { flattenTree, virtualSlice, type TreeNodeModel } from "../tableData/tree";

const TREE: TreeNodeModel[] = [
  {
    label: "src",
    children: [
      { label: "editor", children: [{ label: "a.ts" }, { label: "b.ts" }] },
      { label: "store" },
    ],
  },
  { label: "public", children: [{ label: "index.html" }] },
  { label: "docs" },
];

describe("虚拟滚动内核（flattenTree / virtualSlice，树族共享）", () => {
  test("折叠时只出根层", () => {
    const rows = flattenTree(TREE, new Set());
    expect(rows.map((r) => r.node.label)).toEqual(["src", "public", "docs"]);
    expect(rows.every((r) => r.level === 0)).toBe(true);
  });

  test("展开 src → 出子层（层级正确）", () => {
    const rows = flattenTree(TREE, new Set(["0"]));
    expect(rows.map((r) => r.node.label)).toEqual(["src", "editor", "store", "public", "docs"]);
    expect(rows[0].level).toBe(0);
    expect(rows[1].level, "editor 是 src 的子").toBe(1);
    expect(rows[2].level, "store 同层").toBe(1);
  });

  test("多层展开：层级递进 + 键路径与展开集合同源", () => {
    const rows = flattenTree(TREE, new Set(["0", "0-0"]));
    expect(rows.map((r) => r.node.label)).toEqual([
      "src", "editor", "a.ts", "b.ts", "store", "public", "docs",
    ]);
    expect(rows.map((r) => r.level)).toEqual([0, 1, 2, 2, 1, 0, 0]);
    // 键路径必须与 collectBranchKeys 同口径，否则展开/滚动会错位
    expect(rows[2].key).toBe("0-0-0");
    expect(rows[4].key).toBe("0-1");
  });

  test("hasChildren / isOpen 标记正确", () => {
    const rows = flattenTree(TREE, new Set(["0"]));
    const src = rows[0];
    expect(src.hasChildren).toBe(true);
    expect(src.isOpen).toBe(true);
    const docs = rows.find((r) => r.node.label === "docs")!;
    expect(docs.hasChildren).toBe(false);
  });

  test("isLast 标记每层末尾（判据= 后面无同层/更浅层行）", () => {
    const rows = flattenTree(TREE, new Set(["0", "0-0"]));
    const byKey = new Map(rows.map((r) => [r.key, r]));
    //展开后可见序列：src(0) editor(1) a.ts(2) b.ts(2) store(1) public(0) docs(0)
    expect(byKey.get("0")!.isLast, "src 后面还有同层 public/docs").toBe(false);
    expect(byKey.get("0-0")!.isLast, "editor 后面还有同层 store").toBe(false);
    expect(byKey.get("0-1")!.isLast, "store 后面还有更浅层 public/docs").toBe(false);
    expect(byKey.get("0-0-0")!.isLast, "a.ts 后面还有同层 b.ts").toBe(false);
    // **只有全局最后一行** 才是末尾
    expect(byKey.get("2")!.isLast, "docs 是可见序列最后一行").toBe(true);
  });

  test("isLast：末个子节点在其父层内是末尾（后面无任何行时）", () => {
    // 只留一个带子节点的根，且它是唯一根 → 其最后一个子节点后面无行
    const single: TreeNodeModel[] = [
      { label: "only", children: [{ label: "x" }, { label: "y" }] },
    ];
    const rows = flattenTree(single, new Set(["0"]));
    const byKey = new Map(rows.map((r) => [r.key, r]));
    expect(byKey.get("0-1")!.isLast, "y 是可见序列最后一行").toBe(true);
    expect(byKey.get("0-0")!.isLast, "x 后面还有同层 y").toBe(false);
    // only 后面只有更深的子节点行（level 1 > 0），没有同层/更浅层行 → 它是末尾
    expect(byKey.get("0")!.isLast, "only 后面无同层/更浅层行 → 是末尾").toBe(true);
  });

  test("虚拟切片：起始位置随滚动变化", () => {
    const rows = flattenTree(TREE, new Set());
    const r = 20;
    // 滚到顶：切片从 0 开始
    const top = virtualSlice(rows, 0, 100, r, 2);
    expect(top.start).toBe(0);
    expect(top.padTop).toBe(0);
    // 视口 100 高、overscan 2 → 可见 5 + 4 = 9 行，但只有 3 行 → end=3
    expect(top.end).toBe(3);
    expect(top.totalH).toBe(60);
    expect(top.padBottom).toBe(0);
  });

  test("虚拟切片：滚动后偏移正确、占位高度守恒", () => {
    const big: TreeNodeModel[] = Array.from({ length: 100 }, (_, i) => ({ label: `n${i}` }));
    const rows = flattenTree(big, new Set());
    const r = 20;
    const s = virtualSlice(rows, 200, 100, r, 2);
    // 第一可见行= 200/20=10，overscan 2 → start=8
    expect(s.start).toBe(8);
    expect(s.padTop).toBe(8 * r);
    expect(s.end).toBe(Math.min(100, 8 + Math.ceil(100 / r) + 4));
    expect(s.totalH, "总高= 行数×行高").toBe(2000);
    // 占位守恒：padTop + 渲染行高 + padBottom = totalH
    const renderedH = (s.end - s.start) * r;
    expect(s.padTop + renderedH + s.padBottom, "占位必须守恒，否则会有空隙/跳动").toBe(s.totalH);
  });

  test("虚拟切片：滚到底部不越界", () => {
    const big: TreeNodeModel[] = Array.from({ length: 50 }, (_, i) => ({ label: `n${i}` }));
    const rows = flattenTree(big, new Set());
    const s = virtualSlice(rows, 10000, 100, 20, 2);
    expect(s.end).toBeLessThanOrEqual(50);
    expect(s.start).toBeLessThanOrEqual(s.end);
    expect(s.padBottom).toBe(0);
  });

  test("虚拟切片：行高非法时兜底为 1（不崩/不除零）", () => {
    const rows = flattenTree(TREE, new Set());
    const s = virtualSlice(rows, 0, 100, 0, 2);
    expect(Number.isFinite(s.totalH)).toBe(true);
    expect(s.totalH).toBe(3); // 3 行 × 兜底 1px
  });

  test("空树：切片安全", () => {
    const rows = flattenTree([], new Set());
    const s = virtualSlice(rows, 0, 100, 20, 2);
    expect(s.totalH).toBe(0);
    expect(s.start).toBe(0);
    expect(s.end).toBe(0);
  });
});
