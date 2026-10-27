import { describe, test, expect } from "vitest";
import { isTreeDescendant, moveTreeNode, moveTreeNodeKeyed, remapTreeKey, remapTreeKeys, type TreeNodeModel } from "../tableData/tree";

const TREE: TreeNodeModel[] = [
  { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }, { label: "c.ts" }] },
  { label: "public", children: [{ label: "index.html" }] },
  { label: "docs" },
];

describe("拖拽移动内核（tree-draggable 基石）", () => {
  test("isTreeDescendant 后代判定", () => {
    expect(isTreeDescendant("0-1", "0")).toBe(true);
    expect(isTreeDescendant("0-1-2", "0")).toBe(true);
    expect(isTreeDescendant("0", "0")).toBe(true); // 自身也算（防环要拦）
    expect(isTreeDescendant("1", "0")).toBe(false);
    // ⚠️ 键是**层级索引**："1"是顶层第2个，"10"是顶层第11个 —— 二者无祖先关系。
    //    字符串前缀相同 ≠ 祖先，必须按 "-" 分段比。
    expect(isTreeDescendant("10-1", "1")).toBe(false);
    expect(isTreeDescendant("1-0", "1")).toBe(true);
  });

  test("同层拖拽：把a.ts 拖到 c.ts 之后", () => {
    // 从 0-0 拖到 0 的第 3 位（c.ts 之后）
    const out = moveTreeNode(TREE, "0-0", "0", 3);
    // 消息只能传给 expect()
    expect(out[0].children!.map((c) => c.label), "同层后移应排到末尾").toEqual(["b.ts", "c.ts", "a.ts"]);
  });

  test("同层前移：把 c.ts 拖到 a.ts 之前（索引需修正，不插错位）", () => {
    const out = moveTreeNode(TREE, "0-2", "0", 0);
    expect(out[0].children!.map((c) => c.label)).toEqual(["c.ts", "a.ts", "b.ts"]);
  });

  test("跨父移动：把 a.ts 拖到 public 下", () => {
    const out = moveTreeNode(TREE, "0-0", "1", 0);
    expect(out[0].children!.map((c) => c.label)).toEqual(["b.ts", "c.ts"]);
    expect(out[1].children!.map((c) => c.label)).toEqual(["a.ts", "index.html"]);
  });

  test("移到根层末尾", () => {
    const out = moveTreeNode(TREE, "0-0", "", 99);
    expect(out.map((n) => n.label)).toEqual(["src", "public", "docs", "a.ts"]);
  });

  test("防环：不能拖进自己的后代", () => {
    expect(moveTreeNode(TREE, "0", "0-0", 0), "拖进自己儿子").toBe(TREE);
    expect(moveTreeNode(TREE, "0", "0", 0), "拖进自己").toBe(TREE);
    expect(moveTreeNode(TREE, "0-0", "0-0-0", 0), "拖进自己孙子").toBe(TREE);
  });

  test("不存在的 key / 目标父不存在 → 原样返回", () => {
    expect(moveTreeNode(TREE, "9-9", "0", 0)).toBe(TREE);
    expect(moveTreeNode(TREE, "0-0", "9-9", 0)).toBe(TREE);
  });

  test("移动整棵子树（子节点跟着走）", () => {
    const withKids: TreeNodeModel[] = [
      { label: "A", children: [{ label: "A1", children: [{ label: "A1a" }] }] },
      { label: "B" },
    ];
    // A（原index 0）拖到 B（原 index 1）下第 0 位 → 摘除后根层只剩 [B]
    const out = moveTreeNode(withKids, "0", "1", 0);
    expect(out.map((n) => n.label), "摘除后根层只剩 B").toEqual(["B"]);
    expect(out[0].children![0].label).toBe("A");
    expect(out[0].children![0].children![0].label, "子树应完整跟随").toBe("A1");
    expect(out[0].children![0].children![0].children![0].label).toBe("A1a");
  });

  test("不可变：入参永不被改", () => {
    const before = JSON.stringify(TREE);
    moveTreeNode(TREE, "0-0", "1", 0);
    moveTreeNode(TREE, "0-2", "0", 0);
    expect(JSON.stringify(TREE)).toBe(before);
  });

  test("目标索引越界时钳制到合法范围（不崩）", () => {
    const out = moveTreeNode(TREE, "2", "0", 999);
    expect(out[0].children!.map((c) => c.label)).toEqual(["a.ts", "b.ts", "c.ts", "docs"]);
    const out2 = moveTreeNode(TREE, "0-0", "1", -5);
    expect(out2[1].children!.map((c) => c.label)).toContain("a.ts");
  });
});

describe("拖拽移动·键路径配套（moveTreeNodeKeyed / remapTreeKey，2026-10-16）", () => {
  test("非根同层前移：新键与落位（发布端同场景曾落错位，两端对齐锁）", () => {
    // src 下 [a.ts, b.ts, c.ts]，把 a.ts 拖到 c.ts 之前
    const r = moveTreeNodeKeyed(TREE, "0-0", "0", 2)!;
    expect(r.nodes[0].children!.map((c) => c.label)).toEqual(["b.ts", "a.ts", "c.ts"]);
    expect(r.newKey).toBe("0-1");
    expect(r.at).toBe(1);
  });

  test("同层后移：c.ts 拖到最前", () => {
    const r = moveTreeNodeKeyed(TREE, "0-2", "0", 0)!;
    expect(r.nodes[0].children!.map((c) => c.label)).toEqual(["c.ts", "a.ts", "b.ts"]);
    expect(r.newKey).toBe("0-0");
  });

  test("跨层降级：a.ts 成为 public 的第一个子节点", () => {
    const r = moveTreeNodeKeyed(TREE, "0-0", "1", 0)!;
    expect(r.nodes[0].children!.map((c) => c.label)).toEqual(["b.ts", "c.ts"]);
    expect(r.nodes[1].children!.map((c) => c.label)).toEqual(["a.ts", "index.html"]);
    expect(r.newKey).toBe("1-0");
  });

  test("跨层升级：a.ts 移出到根层末尾", () => {
    const r = moveTreeNodeKeyed(TREE, "0-0", "", 99)!;
    expect(r.nodes.map((n) => n.label)).toEqual(["src", "public", "docs", "a.ts"]);
    expect(r.newKey).toBe("3");
  });

  test("非法操作返回 null（与 moveTreeNode 原样返回对齐）", () => {
    expect(moveTreeNodeKeyed(TREE, "0", "0-0", 0)).toBeNull(); // 防环
    expect(moveTreeNodeKeyed(TREE, "9-9", "0", 0)).toBeNull(); // 源不存在
    expect(moveTreeNodeKeyed(TREE, "0-0", "9-9", 0)).toBeNull(); // 目标父不存在
  });

  test("remapTreeKey：同层前移后各键漂移（②-1 与 ③+1 叠加）", () => {
    // a.ts(0-0) → c.ts 前：at=1，newKey="0-1"
    const r = moveTreeNodeKeyed(TREE, "0-0", "0", 2)!;
    expect(remapTreeKey("0-1", "0-0", r.newKey, "0", r.at)).toBe("0-0"); // b.ts 前移
    expect(remapTreeKey("0-2", "0-0", r.newKey, "0", r.at)).toBe("0-2"); // c.ts -1 再 +1 = 不动
    expect(remapTreeKey("0-0", "0-0", r.newKey, "0", r.at)).toBe(r.newKey); // 自身
    expect(remapTreeKey("1", "0-0", r.newKey, "0", r.at)).toBe("1"); // 别的层不动
    expect(remapTreeKey("2", "0-0", r.newKey, "0", r.at)).toBe("2"); // 根层末尾不受影响
  });

  test("remapTreeKey：子树内键换前缀 + 源后方兄弟前移", () => {
    const withKids: TreeNodeModel[] = [
      { label: "A", children: [{ label: "A1" }, { label: "A2" }] },
      { label: "B" },
    ];
    const r = moveTreeNodeKeyed(withKids, "0", "1", 0)!; // A 整棵拖到 B 下
    expect(r.newKey).toBe("1-0");
    expect(remapTreeKey("0-0", "0", r.newKey, "1", r.at)).toBe("1-0-0"); // A1（子树内换前缀）
    expect(remapTreeKey("0-1", "0", r.newKey, "1", r.at)).toBe("1-0-1"); // A2
    expect(remapTreeKey("1", "0", r.newKey, "1", r.at)).toBe("0"); // B 前移（源后方兄弟）
  });

  test("remapTreeKeys：集合批量重映射", () => {
    const r = moveTreeNodeKeyed(TREE, "0-0", "0", 2)!;
    const out = remapTreeKeys(new Set(["0-1", "0-2", "1"]), "0-0", r.newKey, "0", r.at);
    expect([...out].sort()).toEqual(["0-0", "0-2", "1"]);
  });

  test("icon / loaded 等字段随移动保留（{...source} 全量拷贝锁；发布端 detached 曾丢）", () => {
    const withIcon: TreeNodeModel[] = [
      { label: "src", icon: "folder", children: [{ label: "a.ts", icon: "insert_drive_file" }] },
      { label: "public" },
    ];
    const r = moveTreeNodeKeyed(withIcon, "0-0", "1", 0)!;
    expect(r.nodes[1].children![0].icon).toBe("insert_drive_file");
    const lazyTree: TreeNodeModel[] = [
      { label: "src", children: [{ label: "a.ts", loaded: true }] },
      { label: "public" },
    ];
    const r2 = moveTreeNodeKeyed(lazyTree, "0-0", "1", 0)!;
    expect(r2.nodes[1].children![0].loaded).toBe(true);
  });

  test("键盘移动三态算键（编辑区 keyboardMove 同参数同预期）", () => {
    expect(moveTreeNodeKeyed(TREE, "0-1", "0", 0)!.newKey).toBe("0-0"); // Ctrl+↑：b.ts 上移
    const r = moveTreeNodeKeyed(TREE, "0-1", "0-0", 0)!; // Ctrl+→：b.ts 降级为 a.ts 的子节点
    expect(r.nodes[0].children!.map((c) => c.label)).toEqual(["a.ts", "c.ts"]);
    expect(r.nodes[0].children![0].children!.map((c) => c.label)).toEqual(["b.ts"]);
    expect(r.newKey).toBe("0-0-0");
    const r2 = moveTreeNodeKeyed(TREE, "1-0", "", 2)!; // Ctrl+←：index.html 升级为根层 public 的下一兄弟
    expect(r2.nodes.map((n) => n.label)).toEqual(["src", "public", "index.html", "docs"]);
    expect(r2.newKey).toBe("2");
  });
});
