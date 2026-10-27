/**
 * 契约锁（2026-10-16）：
 * ① 树家族懒展开**渲染递归** children 守卫；
 * ② tree-draggable 编辑区 aria / 键盘 / 键重映射契约。
 *
 * ① 背景：useTreeLazyLoad.toggle「先开再拉」（:204 setExpanded.add 先执行，
 * loadChildren 异步回来才 merge）→ 窗口期内 expanded.has(key) 真但 node.children
 * 仍 undefined → 渲染递归 `node.children!.map` 必崩。walk 侧早有守卫，渲染侧
 * 10 个文件 11 处裸奔（TreeAsyncRenderer 的 ?.map 是唯一安全写法）。
 * 本锁用源码级断言（仓库既有范式，见 tree-keyboard-lazy-load.test.ts）。
 *
 * ⚠️ TreeTransferRenderer 刻意不收编：其展开判据是 !!(node.children && length)
 * （无 lazy 分支，面板已隐藏懒加载字段），! 断言恒安全。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(rel, "utf8");

/** canExpand 含 `lazyEnabled && !node.isLeaf` 分支、渲染递归曾裸奔的文件 */
const GUARDED_FILES = [
  "TreeRenderer.tsx",
  "TreeCheckboxRenderer.tsx",
  "TreeMultipleRenderer.tsx",
  "TreeDraggableRenderer.tsx",
  "TreeMenuRenderer.tsx",
  "TreeSelectRenderer.tsx",
  "TreeVisualRenderers.tsx", // 一个文件 3 处（三个 visual 变体）
  "TreeSearchRenderer.tsx",
  "TreeEditableRenderer.tsx",
];

describe("树家族懒展开渲染递归 children 守卫", () => {
  for (const f of GUARDED_FILES) {
    it(`${f}：渲染递归必须 children?.map（lazy 窗口期不崩）`, () => {
      const src = read(`src/editor/renderers/${f}`);
      expect(src, "应有守卫写法").toContain("children?.map");
      expect(src, "不应再有裸奔的 children!.map").not.toContain("children!.map");
    });
  }

  it("TreeAsyncRenderer：正面样板（本就是 ?.map，零回归）", () => {
    const src = read("src/editor/renderers/TreeAsyncRenderer.tsx");
    expect(src).toContain("node.children?.map((child, i)");
    expect(src).not.toContain("children!.map");
  });

  it("TreeMenuRenderer：walk 侧也带 children 守卫", () => {
    const src = read("src/editor/renderers/TreeMenuRenderer.tsx");
    expect(src).toContain("expanded.has(key) && item.children) walk(");
  });

  it("TreeTransferRenderer：无 lazy 分支不在收编范围（反向文档锁）", () => {
    const src = read("src/editor/renderers/TreeTransferRenderer.tsx");
    expect(src, "展开判据基于 children 本身").toContain("!!(node.children && node.children.length)");
  });
});

describe("tree-draggable 编辑区 aria / 键盘 / 键重映射契约（2026-10-16 补齐）", () => {
  const src = read("src/editor/renderers/TreeDraggableRenderer.tsx");

  it("容器：role=tree + tabIndex + 键盘 + aria-activedescendant（家族基线，对齐 TreeRenderer）", () => {
    expect(src).toContain('role="tree"');
    expect(src).toContain("tabIndex={0}");
    expect(src).toContain("onKeyDown={onTreeKeyDown}");
    expect(src).toContain(
      "aria-activedescendant={componentId && selected ? `${componentId}-node-${selected}` : undefined}",
    );
  });

  it("行：role=treeitem + aria-expanded/selected + id", () => {
    expect(src).toContain('role="treeitem"');
    expect(src).toContain("aria-expanded={expandable ? isExpanded : undefined}");
    expect(src).toContain("aria-selected={isSelected}");
    expect(src).toContain("id={componentId ? `${componentId}-node-${key}` : undefined}");
  });

  it("Ctrl/⌘+方向键 = 结构移动（拖拽树特有的键盘拖拽，家族其他变体没有）", () => {
    expect(src).toContain("const mod = e.ctrlKey || e.metaKey;");
    expect(src).toContain('keyboardMove("down")');
    expect(src).toContain('keyboardMove("up")');
    expect(src).toContain('keyboardMove("in")');
    expect(src).toContain('keyboardMove("out")');
  });

  it("移动后 expanded/selected 全量重映射（键是索引路径，移位后旧键全漂移）", () => {
    expect(src).toContain("remapTreeKeys(expanded, fromKey, newKey, toParentKey, at)");
    expect(src).toContain("remapTreeKey(selected, fromKey, newKey, toParentKey, at)");
    expect(src).toContain("moveTreeNodeKeyed(nodes, fromKey, toParentKey, toIndex)");
  });

  it("副作用不再进 updater（P2：setExpanded 曾写在 setNodes updater 内，StrictMode 双调）", () => {
    expect(src).not.toContain("setNodes((prev) => {");
  });

  it("键盘可见行 walk 带 children 守卫（与渲染递归同判据）", () => {
    expect(src).toContain("if (hasChildren && expanded.has(key) && node.children) walk(node.children, key, path);");
  });
});
