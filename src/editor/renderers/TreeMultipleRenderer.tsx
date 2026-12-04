import i18n from "../../core/i18n";
import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useLinkedNodePath, linkedNodeRing } from "./treeNodeLinkage";
import { useEditorStore } from "../../store/editorStore";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { useTreeWindowing } from "../hooks/useTreeWindowing";
import { type TreeNodeModel } from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";

/**
 * 树形控件·多选树（tree-multiple）编辑区渲染器
 *
 * 与基础树 `tree` 同构（共享数据层 tableData/tree + 样式层 resolveTreeStyle + 取数/懒加载 useTreeLazyLoad），
 * 差异只在**选中模型**：
 *  - 基础树：单选（点一个换掉上一个）
 *  - 多选树：selected 是**集合**，点谁切谁，可同时选中多个互不相干的节点，
 *    **不做父子级联**（级联语义属tree-checkbox；这里刻意独立，避免两种勾选语义混淆）。
 *
 * 键路径口径与展开集合完全一致（根 "0"，子 "0-2"）。
 *
 * 虚拟滚动（2026-10-19 下沉）：virtual:true 时走 useTreeWindowing 窗口化（与发布端
 * 共享虚拟内核的多选模式同口径）——键盘模型本就基于全量行模型（visibleList），
 * 窗口化后导航天然不受切片边界影响；行渲染复用 renderLbl（fixedH 固定行高 + border-box）。
 */
export function TreeMultipleRenderer(props: ComponentRendererProps) {
  const { config, componentId, mode } = props;
  // 节点动作：判据与派发收敛在共享 hook（与发布端同口径）
  const fireNodeAction = useTreeNodeAction(props);
  // 画布↔面板节点互选：编辑态读 store 里的联动选中路径（label 路径口径）
  const linkedPath = useLinkedNodePath(componentId);
  // 节点联动**自报通道**（2026-10-14 修复）：以 tree-checkbox 为参照，刻意**不走**画布 capture 的
  // data-node-path 通道——那条会 preventDefault+stopPropagation 接管点击，多选树的行内 toggle 选中
  // 在编辑态会被整体封死（见 EditorCanvasComponent.handleNodeClickCapture）。这里改为「自报 + 不拦截」：
  // 点击行为分毫不变，联动照常（selectTreeNode 写回 store，面板树编辑器据此定位/高亮）。
  const selectTreeNode = useEditorStore((st) => st.selectTreeNode);
  const reportNodePath = (path: string) => {
    if (mode === "edit" && componentId) selectTreeNode(componentId, path);
  };
  const s = resolveTreeStyle(config);
  const disabled = s.disabled;

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  const { nodes: data, expanded, toggle, isLoading, isFailed, lazyEnabled } =
    useTreeLazyLoad({ config, expandLevel, disabled });

  const defaultSelected = useMemo(() => {
    const raw = String(config.defaultSelectedKeys ?? "");
    return new Set<string>(raw.split(",").map((k) => k.trim()).filter(Boolean));
  }, [config.defaultSelectedKeys]);

  const [selected, setSelected] = useState<Set<string>>(defaultSelected);

  useEffect(() => setSelected(defaultSelected), [defaultSelected]);

  // 键盘导航焦点：与「选中集合」解耦 —— 焦点走 aria-activedescendant（容器 tabindex=0），
  // 选中走 is-sel（可多个）。多选树的键盘模型 ≠ 基础树的单选（焦点=选中）。
  const [focused, setFocused] = useState<string>("");

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  const canExpand = (node: TreeNodeModel) =>
    (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);

  /** 多选核心：切当前节点，**不动其他节点**（无级联） */
  const toggleSelect = (key: string) => {
    if (disabled) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // 键盘导航：当前「可见」节点的扁平表（按祖先 -kids 是否展开推导），带 key / level / path。
  // path 与 renderLbl 同口径（根 = label，子 = "父/子"），供焦点自报给属性面板联动。
  const visibleList = useMemo(() => {
    const out: { node: TreeNodeModel; key: string; level: number; hasChildren: boolean; path: string }[] = [];
    const walk = (list: TreeNodeModel[], parentKey: string, parentPath: string, level: number) => {
      list.forEach((node, i) => {
        const key = parentKey ? `${parentKey}-${i}` : `${i}`;
        const hasChildren = canExpand(node);
        const path = parentPath ? `${parentPath}/${String(node.label ?? "")}` : String(node.label ?? "");
        out.push({ node, key, level, hasChildren, path });
        // children 守卫：toggle 先开再异步拉子层，窗口期内 expanded.has(key) 真但 children 仍 undefined → 无守卫会崩
        if (hasChildren && expanded.has(key) && node.children) walk(node.children, key, path, level + 1);
      });
    };
    walk(data, "", "", 0);
    return out;
  }, [data, expanded, lazyEnabled]);

  // 虚拟滚动内核（无条件调用——hooks 规则；virtual 关闭时忽略切片结果，走全量渲染）
  const virtualOn = s.virtual === true;
  const win = useTreeWindowing({ rows: visibleList, rowH: s.virtualRowHeight, overscan: s.overscan });

  // 键盘导航（ARIA tree 模式，多选语义：方向键移焦点、空格/回车 toggle 选中、左右展开折叠）
  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || visibleList.length === 0) return;
    const cur = visibleList.findIndex((r) => r.key === focused);
    const clamp = (n: number) => Math.max(0, Math.min(visibleList.length - 1, n));
    const focusAt = (n: number) => {
      const idx = clamp(n);
      const row = visibleList[idx];
      setFocused(row.key);
      reportNodePath(row.path); // 焦点自报：面板树编辑器据此定位/高亮
      if (virtualOn) win.ensureVisible(idx); // 虚拟化：焦点移动滚动跟随
    };
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); focusAt(cur + 1); break;
      case "ArrowUp": e.preventDefault(); focusAt(cur - 1); break;
      case "ArrowRight": {
        e.preventDefault();
        const row = cur >= 0 ? visibleList[cur] : null;
        if (row && row.hasChildren && !expanded.has(row.key)) toggle(row.node, row.key);
        else focusAt(cur + 1); // 已展开 → 进入下一项
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        const row = cur >= 0 ? visibleList[cur] : null;
        if (row && row.hasChildren && expanded.has(row.key)) toggle(row.node, row.key);
        else focusAt(cur - 1); // 已折叠 → 回到上一项（扁平序即父）
        break;
      }
      case "Enter":
      case " ": {
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        const row = visibleList[cur];
        // 与鼠标点击同判据：toggle 选中 → 自报 → 独占动作 → 展开
        toggleSelect(row.key);
        reportNodePath(row.path);
        if (fireNodeAction(row.node, row.key)) return;
        if (row.hasChildren) toggle(row.node, row.key);
        break;
      }
      default:
        break;
    }
  };

  // path = label 路径（"父/子/孙"），与属性面板 TreeListEditor 同口径 —— 联动的桥梁
  /** 行（lbl）渲染 —— 虚拟/嵌套两用：fixedH 传入时固定行高 + border-box（窗口化占位数学必需） */
  const renderLbl = (node: TreeNodeModel, key: string, level: number, path: string, opts?: { fixedH?: number; isLast?: boolean }): React.ReactNode => {
    const isLast = opts?.isLast === true;
    const expandable = canExpand(node);
    const isExpanded = expanded.has(key);
    const isSelected = selected.has(key);
    // 连接线几何常量（与 codegen tree-multiple.ts 同口径，lbl 锚定纯 CSS）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心：padding-left 6 + 箭头宽 16 的一半 8 = 14；indent<14 退化到行左缘）；
    // 父节点子女导轨（stub 用）= RAIL。行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确
    const RAIL = Math.min(14, s.indent);
    const lineOn = s.showLine && level > 0;

    return (
      <Box
        id={componentId ? `${componentId}-node-${key}` : undefined}
        role="treeitem"
        aria-expanded={expandable ? isExpanded : undefined}
        aria-selected={isSelected}
        className={lineOn ? `is-child${isLast ? " is-last" : ""}` : undefined}
        onClick={() => {
          // 只读态整体阻断（与基础树 / 复选框树 / 发布端 tree-multiple.ts 同口径）：
          // 不能只挡选中——展开折叠、节点动作也必须一并停，否则只读树仍可点开节点。
          if (disabled) return;
          setFocused(key); // 鼠标点击同步键盘焦点（aria-activedescendant 跟随）
          toggleSelect(key);
          reportNodePath(path);
          // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
          if (fireNodeAction(node, key)) return;
          if (expandable) toggle(node, key);
        }}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "4px",
          padding: "3px 6px",
          marginLeft: `${level * s.indent}px`,
          height: opts?.fixedH != null ? `${opts.fixedH}px` : s.rowHeight > 0 ? `${s.rowHeight}px` : undefined,
          boxSizing: opts?.fixedH != null ? "border-box" : undefined,
          cursor: disabled ? "default" : "pointer",
          borderRadius: `${s.radius}px`,
          backgroundColor: isSelected ? s.activeBg : "transparent",
          "&:hover": disabled ? {} : { backgroundColor: isSelected ? s.activeBg : s.hoverBg },
          userSelect: "none",
          position: "relative",
          zIndex: 1,
          // 连接线：横 tick（::after）仍锚定 .lbl.is-child（行心连父导轨）；竖轨已上移到 .node.ln::before
          "&.is-child::after": {
            content: '""',
            position: "absolute",
            left: `${RAIL - s.indent}px`,
            top: "50%",
            width: `${s.indent - RAIL}px`,
            height: "1px",
            backgroundColor: s.lineColor,
            pointerEvents: "none",
            zIndex: -1,
          },
          // 面板→画布联动高亮环：与多选语义解耦，仅编辑态出现
          ...(mode === "edit" && linkedPath === path ? linkedNodeRing(s.activeColor) : {}),
        }}
      >
        {expandable ? (
          s.showIcon ? (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                color: s.iconColor,
                flexShrink: 0,
                transition: "transform 0.2s",
                transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)",
                lineHeight: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24">
                <path d="M10 17l5-5-5-5z" fill="currentColor" />
              </svg>
            </Box>
          ) : null
        ) : (
          <Box
            component="span"
            sx={{
              display: "inline-flex",
              color: s.leafIconColor,
              flexShrink: 0,
              marginLeft: "5px",
              lineHeight: 0,
            }}
          >
            <svg width="6" height="6" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="8" fill="currentColor" />
            </svg>
          </Box>
        )}
        {/* 连接线下行短轨（stub）：可展开行才烘；仅展开态渲染 → 折叠态不出线；zIndex:-1 落在箭头图标之后 */}
        {s.showLine && expandable && isExpanded && (
          <Box
            component="i"
            sx={{
              position: "absolute",
              left: `${RAIL}px`,
              top: "50%",
              height: "50%",
              width: "1px",
              backgroundColor: s.lineColor,
              pointerEvents: "none",
              zIndex: -1,
            }}
          />
        )}
        {/* 节点图标：数据里配了 icon/menuIcon 才渲染（Material 几何表，未知名回落实心点）；无图标行不占位 */}
        {nodeIconName(node) && (
          <Box
            component="span"
            sx={{
              display: "inline-flex",
              flexShrink: 0,
              color: isSelected ? s.activeColor : s.iconColor,
              lineHeight: 0,
            }}
          >
            {resolveIcon(nodeIconName(node), "circle", s.nodeIconSize)}
          </Box>
        )}
        <Box
          component="span"
          sx={{
            fontSize: `${s.fontSize}px`,
            color: isSelected ? s.activeColor : s.textColor,
            lineHeight: 1.4,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {node.label}
        </Box>
        {isLoading(key) && (
          <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.loadingColor }}>
            {i18n.t(`editor:TreeMultipleRenderer.t_1`)}
          </Box>
        )}
        {!isLoading(key) && isFailed(key) && (
          <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
            {i18n.t(`editor:TreeMultipleRenderer.t_2`)}
          </Box>
        )}
      </Box>
    );
  };

  const renderNode = (node: TreeNodeModel, key: string, level: number, path: string, isLast = false): React.ReactNode => {
    const expandable = canExpand(node);
    const isExpanded = expanded.has(key);
    // 连接线几何常量（与 codegen tree-multiple.ts 同口径，lbl 锚定纯 CSS）
    const RAIL = Math.min(14, s.indent);
    const lineOn = s.showLine && level > 0;

    return (
      <Box
        key={key}
        className={lineOn ? `ln${isLast ? " ln-last" : ""}` : undefined}

        style={lineOn ? ({ ["--rail-x"]: `${(level - 1) * s.indent + RAIL}px` } as React.CSSProperties) : undefined}

        sx={{
          display: "flex",
          flexDirection: "column",
          position: "relative",
          // 竖轨锚定 .node.ln（覆盖整棵子树：行 + 全部展开后代 → 展开节点后再无断裂）；
          // left 消费内联 --rail-x（=(level-1)*indent+RAIL，按深度递进），CSS 零运行时测量
          "&.ln::before": {
            content: '""',
            position: "absolute",
            left: "var(--rail-x)",
            top: `${-s.gap}px`,
            width: "1px",
            height: `calc(100% + ${s.gap}px)`,
            backgroundColor: s.lineColor,
            pointerEvents: "none",
            zIndex: -1,
          },
          "&.ln.ln-last::before": { height: `calc(50% + ${s.gap}px)` },
        }}
      >
        {renderLbl(node, key, level, path, { isLast })}
        {expandable && isExpanded && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
            {/* children 守卫：lazyEnabled 时 toggle 先开再异步拉子层，窗口期内 children 仍 undefined → 无守卫必崩 */}
            {node.children?.map((child, i) => renderNode(child, `${key}-${i}`, level + 1, `${path}/${String(child.label ?? "")}`, i === node.children!.length - 1))}
          </Box>
        )}
      </Box>
    );
  };

  // 已选计数条（可选）：多选树的价值在于"选了几个"；虚拟化时必须在滚动容器**外**（窗口重写其内容）
  const countBar = config.showSelectedCount === true && data.length > 0 && (
    <Box
      sx={{
        marginTop: "6px",
        paddingTop: "6px",
        borderTop: `1px solid ${s.lineColor}`,
        color: s.textColor,
        fontSize: `${Math.max(11, s.fontSize - 2)}px`,
        opacity: 0.7,
      }}
    >
      {i18n.t(`editor:TreeMultipleRenderer.t_3`, { p0: selected.size })}
    </Box>
  );

  return (
    <Box
      sx={s.outer}
      role="tree"
      tabIndex={0}
      onKeyDown={onTreeKeyDown}
      aria-activedescendant={componentId && focused ? `${componentId}-node-${focused}` : undefined}
    >
      {data.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : virtualOn ? (
        <>
          {/* 虚拟窗口化：滚动容器 + totalH 骨架 + 上下占位（与发布端共享内核同构） */}
          <Box
            ref={win.scrollRef as React.RefObject<HTMLDivElement>}
            onScroll={win.onScroll}
            sx={{ width: "100%", height: "100%", overflowY: "auto", overflowX: "hidden", padding: "4px", boxSizing: "border-box" }}
          >
            <Box sx={{ height: `${win.slice.totalH}px`, position: "relative" }}>
              <Box sx={{ height: `${win.slice.padTop}px` }} />
              {win.visible.map((r) => renderLbl(r.node, r.key, r.level, r.path, { fixedH: s.virtualRowHeight }))}
              <Box sx={{ height: `${win.slice.padBottom}px` }} />
            </Box>
          </Box>
          {countBar}
        </>
      ) : (
        <>
          <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
            {data.map((node, i) => renderNode(node, `${i}`, 0, String(node.label ?? ""), i === data.length - 1))}
          </Box>
          {countBar}
        </>
      )}
    </Box>
  );
}
