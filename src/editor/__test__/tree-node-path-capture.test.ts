/**
 * 树族「节点联动自报通道」契约（2026-10-14 新增）。
 *
 * 背景：编辑区画布 `EditorCanvasComponent.handleNodeClickCapture` 是**捕获阶段**拦截器
 * （绑在 onClickCapture），对带 `data-node-path` 的元素 preventDefault+stopPropagation 接管点击，
 * 把行内 onClick（选中/勾选/展开/懒加载/重试）在编辑态整体封死。
 * 带自身富交互的树变体必须**不走**该通道、改用渲染器自报 `selectTreeNode(componentId, path)`。
 *
 * 本测试锁定全族 9 个渲染器文件（TreeVisualRenderers.tsx 一文件含 tree-icon/tree-badge/tree-rich 三渲染器）：
 * —— 都不得再标 `data-node-path=` 属性，且都改用自报。
 * 只读态整体阻断（onClick 顶部先判 disabled）按各文件 onClick 形态分三组锁时序。
 */
import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RENDERERS_DIR = join(__dirname, "../renderers");
const src = (f: string) => readFileSync(join(RENDERERS_DIR, f), "utf8");

const FIXED: Array<[string, string]> = [
  ["TreeRenderer.tsx", "基础树 tree"],
  ["TreeMultipleRenderer.tsx", "多选树 tree-multiple"],
  ["TreeCheckboxRenderer.tsx", "复选框树 tree-checkbox"],
  ["TreeVirtualRenderer.tsx", "虚拟滚动后端（tree + virtual:true 委托复用）"],
  ["TreeDraggableRenderer.tsx", "拖拽树 tree-draggable"],
  ["TreeMenuRenderer.tsx", "导航菜单树 tree-menu"],
  ["TreeTableRenderer.tsx", "树表格 tree-table"],
  ["TreeSearchRenderer.tsx", "搜索树 tree-search"],
  ["TreeVisualRenderers.tsx", "视觉三件套 tree-icon/badge/rich"],
];

describe("树族 节点联动自报通道（2026-10-14）", () => {
  for (const [file, name] of FIXED) {
    test(`${name}：刻意不标 data-node-path 属性（捕获会封死编辑态交互）`, () => {
      const s = src(file);
      // 注释里会出现 data-node-path 字样（解释为何不走该通道），故锁 JSX 属性 `data-node-path=` 而非裸词
      expect(s, `${file} 不应再有 data-node-path= JSX 属性`).not.toMatch(/data-node-path=/);
    });

    test(`${name}：改用自报 selectTreeNode(componentId, path)`, () => {
      const s = src(file);
      // TreeVisualRenderers 的 useTreeBase 用 props.componentId 形式，其余直接解构
      expect(s, `${file} 编辑态应自报节点路径`).toMatch(/selectTreeNode\((props\.)?componentId, path\)/);
    });
  }
});

describe("树族 只读态整体阻断一致性（2026-10-14 补，对齐发布端）", () => {
  // 只读不能只挡「选中」——展开折叠、节点动作、懒加载、重试也必须一并停。编辑区各渲染器都应在
  // 行内 onClick（或其点击处理器）顶部 `if (disabled) return;`（发布端 codegen 同样在脚本最前面
  // 整体阻断，见 codegen/__test__/tree-variants-parity.test.ts 的只读契约）。
  // 按 onClick 形态分三组：
  //  A. 无参箭头 + `if (disabled) return;`（tree/tree-multiple/tree-checkbox/tree-virtual(后端)/tree-draggable/tree-table/tree-search）
  const GROUP_A = FIXED.filter(([f]) => f !== "TreeMenuRenderer.tsx" && f !== "TreeVisualRenderers.tsx");
  for (const [file, name] of GROUP_A) {
    test(`${name}：行内 onClick 顶部先判 disabled（只读不展开/不动作/不懒加载）`, () => {
      const s = src(file);
      // onClick 体里 disabled 守卫须出现在 toggle/toggleSelect 之前（中间允许注释/带参）
      // ⚠️ 允许箭头带参数（如 (e: React.MouseEvent)）：复选框区点击守卫需 e.target，P1-3 引入，不影响守卫时序
      expect(
        s,
        `${file} 的 onClick 应先 if (disabled) return; 再做事`,
      ).toMatch(/onClick=\{\([^)]*\) => \{[\s\S]*?if \(disabled\) return;[\s\S]*?toggle/);
    });
  }

  //  B. 视觉三件套：判据走样式解析结果 `if (s.disabled) return;`
  test("视觉三件套 tree-icon/badge/rich：onClick 顶部先判 s.disabled", () => {
    const s = src("TreeVisualRenderers.tsx");
    expect(
      s,
      "TreeVisualRenderers 的 onClick 应先 if (s.disabled) return; 再 toggle",
    ).toMatch(/onClick=\{\(\) => \{[\s\S]*?if \(s\.disabled\) return;[\s\S]*?toggle/);
  });

  //  C. 导航菜单树：onClick 带事件参数（锚点 preventDefault），disabled 守卫在 onItemClick 顶部
  test("导航菜单树 tree-menu：onItemClick 顶部先判 disabled", () => {
    const s = src("TreeMenuRenderer.tsx");
    expect(
      s,
      "TreeMenuRenderer 的 onItemClick 应先 if (disabled) return; 再 setSelected",
    ).toMatch(/const onItemClick = \(item: MenuItem, key: string, path: string\) => \{[\s\S]*?if \(disabled\) return;[\s\S]*?setSelected/);
  });
});

describe("多选树 键盘导航/ARIA（2026-10-14 补，对齐发布端 tree-multiple.ts）", () => {
  // 多选树的键盘模型 ≠ 基础树单选：焦点与选中分离 ——
  // 方向键只移焦点（aria-activedescendant，容器 tabindex=0），空格/回车才 toggle 选中（is-sel 可多个）。
  const s = src("TreeMultipleRenderer.tsx");

  test("容器是 ARIA tree：role=tree + tabIndex + aria-activedescendant", () => {
    expect(s, "容器应有 role=\"tree\"").toContain('role="tree"');
    expect(s, "容器应可聚焦（tabIndex=0）").toContain("tabIndex={0}");
    expect(s, "焦点应走 aria-activedescendant").toContain("aria-activedescendant");
    expect(s, "应挂键盘处理器").toContain("onKeyDown={onTreeKeyDown}");
  });

  test("焦点与选中分离：方向键只 setFocused，不 toggleSelect", () => {
    // ArrowDown/ArrowUp 分支只允许移焦点（focusAt 内是 setFocused + reportNodePath）
    expect(s, "ArrowDown 应只移焦点").toContain('case "ArrowDown": e.preventDefault(); focusAt(cur + 1); break;');
    expect(s, "ArrowUp 应只移焦点").toContain('case "ArrowUp": e.preventDefault(); focusAt(cur - 1); break;');
    // toggle 选中只允许出现在 Enter/Space 分支（多选：空格/回车才切选中）
    expect(s, "Enter/Space 才 toggle 选中").toMatch(/case "Enter":\s*case " ": \{[\s\S]*?toggleSelect\(row\.key\)/);
  });

  test("焦点态与选中态解耦：focused state 独立于 selected Set", () => {
    expect(s, "应有独立焦点 state").toContain("const [focused, setFocused] = useState<string>");
    // 可见表按祖先展开态推导（键盘导航的序）
    expect(s, "应有可见节点扁平表").toContain("const visibleList = useMemo");
  });

  test("行节点是 treeitem：id/role/aria-expanded/aria-selected", () => {
    expect(s, "行应有 role=\"treeitem\"").toContain('role="treeitem"');
    expect(s, "行应有 aria-selected").toContain("aria-selected={isSelected}");
    expect(s, "行应有 aria-expanded").toContain("aria-expanded={expandable ? isExpanded : undefined}");
    expect(s, "行 id 供 aria-activedescendant 引用").toContain("`${componentId}-node-${key}`");
  });
});

describe("树族 useMemo 内 canExpand 前置（2026-10-14 TDZ 修复：编辑态一挂载即崩）", () => {
  // 根因：visibleList useMemo 回调在渲染时**同步执行**，walk 内调 canExpand(node)；若
  // `const canExpand` 定义在 useMemo 之后 = TDZ → ReferenceError: Cannot access 'canExpand'
  // before initialization → CanvasErrorBoundary 整树报错（TreeCheckboxRenderer 上轮补键盘导航时踩中）。
  // 锁：凡有 visibleList useMemo 的渲染器，canExpand 定义必须在其之前。
  const FILES_WITH_VISIBLELIST = [
    "TreeRenderer.tsx",
    "TreeMultipleRenderer.tsx",
    "TreeCheckboxRenderer.tsx",
    "TreeSearchRenderer.tsx",
    "TreeMenuRenderer.tsx",
    "TreeEditableRenderer.tsx",
  ];
  for (const file of FILES_WITH_VISIBLELIST) {
    test(`${file}：canExpand 定义在 visibleList useMemo 之前（防 TDZ 崩溃）`, () => {
      const s = src(file);
      const vis = s.indexOf("const visibleList = useMemo");
      const can = s.indexOf("const canExpand = ");
      expect(vis, `${file} 应有 visibleList useMemo`).toBeGreaterThan(-1);
      expect(can, `${file} 应有 canExpand 定义`).toBeGreaterThan(-1);
      expect(
        can,
        `${file} 的 canExpand 必须定义在 visibleList 之前（useMemo 同步求值，否则 TDZ 一挂载即崩）`,
      ).toBeLessThan(vis);
    });
  }
});

