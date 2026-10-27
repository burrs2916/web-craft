/**
 * 契约锁：编辑区树键盘导航「展开必带懒加载」（2026-10-16 修两类同款缺口）
 *
 * 缺口实锤（用户「能修的就修」指示下全族扫描）：
 *  - `TreeEditableRenderer`：ArrowRight / Space 只 `toggleExpand` 不 `loadChildren`
 *    → 键盘展开懒分支永远不出数据（点击路径 :269-272 是有的，双路径不一致）；
 *  - `TreeSearchRenderer`：ArrowRight 同样只 `toggleExpand`（其 Enter/Space 与点击都正确）。
 * 正面样板：`TreeMenuRenderer` 键盘两条展开路径都带 `lazyEnabled` 守卫的 loadChildren。
 * 发布端无此缺口（tree-editable 的 loadInto 在 `teSetOpen` 内部，:266）。
 *
 * 本锁用源码级断言（仓库既有范式，见 data-source-group-filter.test.ts）：
 * 交互行为无 jsdom 不可直测，但「toggleExpand 与 loadChildren 成对出现」可静态锁定，
 * 防止后人删掉 loadChildren 行 reintroduce。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(rel, "utf8");
/** 归一化空白：断言对缩进/换行不敏感，只锁语句序列 */
const norm = (s: string) => s.replace(/\s+/g, " ");

describe("编辑区树键盘导航：展开分支必须与 loadChildren 成对", () => {
  it("TreeEditableRenderer：ArrowRight 与 Space 展开均带懒加载", () => {
    const src = norm(read("src/editor/renderers/TreeEditableRenderer.tsx"));
    // ArrowRight：折叠分支 → 展开 + 拉子层
    expect(src).toContain(
      "if (row && row.hasChildren && !expanded.has(row.key)) { toggleExpand(row.key); if (lazyEnabled) loadChildren(row.node, row.key); }",
    );
    // Space：展开 + 拉子层（中间允许有注释）
    expect(src).toMatch(
      /if \(row\.hasChildren\) \{ toggleExpand\(row\.key\);[\s\S]{0,240}?if \(lazyEnabled\) loadChildren\(row\.node, row\.key\);/,
    );
  });

  it("TreeSearchRenderer：ArrowRight 展开带懒加载；Enter/Space 不被改坏", () => {
    const src = norm(read("src/editor/renderers/TreeSearchRenderer.tsx"));
    expect(src).toContain(
      "if (row && row.hasChildren && !expanded.has(row.key)) { toggleExpand(row.key); if (lazyEnabled) loadChildren(row.node, row.key); }",
    );
    // Enter/Space 回归锁（本就正确）
    expect(src).toContain(
      "if (row.hasChildren) { toggleExpand(row.key); if (lazyEnabled) loadChildren(row.node, row.key); }",
    );
  });

  it("TreeMenuRenderer（正面样板）：键盘两条展开路径都带懒加载", () => {
    const src = norm(read("src/editor/renderers/TreeMenuRenderer.tsx"));
    const pairs = src.match(/toggleExpand\(row\.key\); if \(lazyEnabled\) loadChildren\(row\.item, row\.key\);/g) ?? [];
    expect(pairs.length, "ArrowRight + Enter/Space 两处").toBe(2);
  });

  it("TreeDraggableRenderer：ArrowRight 与 Enter/Space 展开均带懒加载", () => {
    const src = norm(read("src/editor/renderers/TreeDraggableRenderer.tsx"));
    // ArrowRight：折叠分支 → 展开 + 拉子层（中间允许有注释）
    expect(src).toMatch(
      /if \(row\.hasChildren && !expanded\.has\(row\.key\)\) \{ toggleExpand\(row\.key\);[\s\S]{0,240}?if \(lazyEnabled\) loadChildren\(row\.node, row\.key\);/,
    );
    // Enter/Space：展开 + 拉子层
    expect(src).toContain(
      "if (row.hasChildren) { toggleExpand(row.key); if (lazyEnabled) loadChildren(row.node, row.key); }",
    );
  });

  it("TreeTableRenderer：键盘两条展开路径都带懒加载（2026-10-20 P0-4 补键盘后转正）", () => {
    // 历史：tree-table 两端无键盘 → 反向锁「不得出现 onTreeKeyDown」。
    // P0-4 补齐键盘导航（对齐家族 treeKeyboardRuntime 范式）后转正向锁：
    // ArrowRight 与 Enter/Space 的展开都必须与 loadChildren 成对，防回归。
    const src = norm(read("src/editor/renderers/TreeTableRenderer.tsx"));
    expect(src, "应有键盘导航入口").toContain("onTreeKeyDown");
    // ArrowRight：折叠分支 → 展开 + 拉子层（中间允许有注释）
    expect(src).toMatch(
      /if \(rowExpandable\(row\) && !row\.isOpen\) \{ toggleExpand\(row\.key\);[\s\S]{0,240}?if \(lazyEnabled\) loadChildren\(row\.node, row\.key\);/,
    );
    // Enter/Space：展开 + 拉子层
    expect(src).toMatch(
      /if \(rowExpandable\(row\)\) \{ toggleExpand\(row\.key\);[\s\S]{0,240}?if \(lazyEnabled\) loadChildren\(row\.node, row\.key\);/,
    );
  });
});
