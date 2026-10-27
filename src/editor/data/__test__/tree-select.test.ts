import { describe, test, expect } from "vitest";
import {
  resolveSelectedKeys,
  selectedKeysToText,
  treeKeyToLabel,
  treeKeyToPath,
  type TreeNodeModel,
} from "../tableData/tree";

const TREE: TreeNodeModel[] = [
  {
    label: "src",
    children: [
      { label: "editor", children: [{ label: "TreeRenderer.tsx" }] },
      { label: "store" },
    ],
  },
  { label: "public", children: [{ label: "index.html" }] },
];

describe("树选择器内核（tree-select 基石）", () => {
  test("键 → 标签回显", () => {
    expect(treeKeyToLabel(TREE, "0")).toBe("src");
    expect(treeKeyToLabel(TREE, "0-0")).toBe("editor");
    expect(treeKeyToLabel(TREE, "0-0-0")).toBe("TreeRenderer.tsx");
    expect(treeKeyToLabel(TREE, "9-9"), "不存在的键回空串").toBe("");
  });

  test("键 → 祖先路径（触发器显示层级）", () => {
    expect(treeKeyToPath(TREE, "0-0-0")).toBe("src / editor / TreeRenderer.tsx");
    expect(treeKeyToPath(TREE, "0-0-0", " > ")).toBe("src > editor > TreeRenderer.tsx");
    // fromRoot=false：不含根，只从"父"起
    expect(treeKeyToPath(TREE, "0-0-0", " / ", false)).toBe("editor / TreeRenderer.tsx");
    expect(treeKeyToPath(TREE, "1")).toBe("public");
  });

  test("解析默认选中：过滤数据里已不存在的键", () => {
    // ⚠️ 数据源换过后旧键会失效；留着会让触发器显示空白
    const keys = resolveSelectedKeys(TREE, "0, 0-1, 9-9,1");
    expect([...keys].sort()).toEqual(["0", "0-1", "1"]);
    expect(keys.has("9-9"), "不存在的键应被过滤").toBe(false);
  });

  test("已选键 → 显示文本（多选拼接）", () => {
    const keys = new Set(["0-0", "1"]);
    expect(selectedKeysToText(TREE, keys)).toBe("editor、public");
    expect(selectedKeysToText(TREE, new Set()), "空选集返回空串").toBe("");
    // 路径模式
    expect(selectedKeysToText(TREE, new Set(["0-0-0"]), "、", true))
      .toBe("src / editor / TreeRenderer.tsx");
  });

  test("已选键含失效键时不产生空标签（不显示悬空分隔符）", () => {
    const keys = new Set(["0-0", "9-9"]);
    expect(selectedKeysToText(TREE, keys), "失效键应被跳过").toBe("editor");
  });

  test("解析：空串/空白输入 → 空集合", () => {
    expect(resolveSelectedKeys(TREE, "").size).toBe(0);
    expect(resolveSelectedKeys(TREE, "  , , ").size).toBe(0);
  });
});
