import i18n from "../../core/i18n";
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useLinkedNodePath, linkedNodeRing } from "./treeNodeLinkage";
import { useEditorStore } from "../../store/editorStore";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { useTreeWindowing } from "../hooks/useTreeWindowing";
import {
  collectBranchKeys,
  collectKeysByLevel,
  flattenTree,
  type TreeNodeModel,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";

/**
 * 树形控件·虚拟滚动后端编辑区渲染器（tree + virtual:true 时由 TreeRenderer 委托复用；
 * 2026-10-19 起虚拟滚动不再是独立组件类型）
 *
 * 面向**大树**（几千节点）：普通树会一次渲染全部节点，卡；虚拟树只渲染
 * 可视窗口内的几十行，其余用上下占位撑开滚动条。
 *
 * 实现要点（全部走数据层，两端同口径）：
 *  - flattenTree：按展开集合把树压成一维可见行（键路径与展开集合同源）
 *  - virtualSlice：由 scrollTop/视口高算出 [start,end) 与上下占位高度
 *  - **占位高度必须守恒**（padTop + 渲染行高 + padBottom = 总高），否则滚动会跳
 *  - 展开/折叠后重算切片并把scrollTop 夹到合法范围（否则折叠后会滚到空白）
 *
 * 取数 / 懒加载走共享 `useTreeLazyLoad`：本渲染器保留自己的展开集合（虚拟滚动需要它驱动 flattenTree），
 * 仅在展开懒加载节点时调用 hook 的 loadChildren；行内 hasChildren 用 canExpand 覆盖，让"无 children 的懒节点"也显示箭头。
 */
export function TreeVirtualRenderer(props: ComponentRendererProps) {
  const { config, componentId, mode } = props;
  // 节点动作：判据与派发收敛在共享 hook（与发布端同口径）
  const fireNodeAction = useTreeNodeAction(props);
  // 画布↔面板节点互选：编辑态读 store 里的联动选中路径（label 路径口径）
  const linkedPath = useLinkedNodePath(componentId);
  // 节点联动自报（与基础树/多选树/复选框树同口径）：刻意不标 data-node-path ——
  // 画布 onClickCapture 会对带该属性的元素 preventDefault+stopPropagation，把行内
  // onClick（选中/展开/懒加载）整个掐断；改为编辑态自报写回 store，联动照常。
  const selectTreeNode = useEditorStore((st) => st.selectTreeNode);
  const reportNodePath = (path: string) => {
    if (mode === "edit" && componentId) selectTreeNode(componentId, path);
  };
  const s = resolveTreeStyle(config);
  const disabled = s.disabled;
  const rowH = s.virtualRowHeight;

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  const { nodes: data, loadChildren, isLoading, isFailed, lazyEnabled } =
    useTreeLazyLoad({ config, expandLevel, disabled });

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    new Set(expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel)),
  );
  const [selected, setSelected] = useState("");

  // 可见行（一维）
  const rows = useMemo(() => flattenTree(data, expanded), [data, expanded]);
  // 窗口化三件套（视口测量/切片/滚动跟随）收口到共享 hook —— 与发布端 treeVirtualRuntime 同口径
  const { scrollRef, onScroll, slice, visible, ensureVisible } = useTreeWindowing({
    rows,
    rowH,
    overscan: s.overscan,
  });

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  const canExpand = (node: TreeNodeModel) =>
    (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // 键盘导航（与发布端 kbRuntime 同模型：焦点在容器、方向键/Home/End/Enter/Space）。
  // 用扁平化 rows（全量可见行）做导航，而非 DOM 查询 —— 虚拟树只渲染切片内的行。
  // 滚动跟随走共享 hook 的 ensureVisible（行高固定才能算偏移）。
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || rows.length === 0) return;
    const cur = rows.findIndex((r) => r.key === selected);
    const focus = (x: number) => {
      const idx = Math.max(0, Math.min(rows.length - 1, x));
      setSelected(rows[idx].key);
      reportNodePath(rows[idx].path);
      ensureVisible(idx);
    };
    const row = cur >= 0 ? rows[cur] : null;
    const expandable = row ? canExpand(row.node) : false;
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); focus(cur < 0 ? 0 : cur + 1); break;
      case "ArrowUp": e.preventDefault(); focus(cur < 0 ? 0 : cur - 1); break;
      case "Home": e.preventDefault(); focus(0); break;
      case "End": e.preventDefault(); focus(rows.length - 1); break;
      case "ArrowRight":
        e.preventDefault();
        if (row && expandable && !expanded.has(row.key)) {
          toggleExpand(row.key);
          if (lazyEnabled) loadChildren(row.node, row.key);
        } else focus(cur < 0 ? 0 : cur + 1);
        break;
      case "ArrowLeft":
        e.preventDefault();
        if (row && expandable && expanded.has(row.key)) toggleExpand(row.key);
        else focus(cur < 0 ? 0 : cur - 1);
        break;
      case "Enter": case " ":
        e.preventDefault();
        if (cur < 0 || !row) { focus(0); return; }
        // 与点击同判据：带动作的节点独占，不连带展开折叠
        if (fireNodeAction(row.node, row.key)) return;
        if (expandable) {
          toggleExpand(row.key);
          if (lazyEnabled) loadChildren(row.node, row.key);
        }
        break;
    }
  };

  const renderRow = (row: (typeof visible)[number]) => {
    const { node, key, path, level } = row;
    // 用 canExpand 覆盖 flattenTree 的 hasChildren：让"无 children 的懒节点"也显示箭头并可在展开时拉子层
    const expandable = canExpand(node);
    const isOpen = expanded.has(key);
    const isSelected = selected === key;
    return (
      <Box
        key={key}
        onClick={() => {
          if (disabled) return;
          setSelected(key);
          reportNodePath(path);
          // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
          if (fireNodeAction(node, key)) return;
          if (expandable) {
            toggleExpand(key);
            if (lazyEnabled) loadChildren(node, key);
          }
        }}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "4px",
          height: `${rowH}px`,
          padding: "0 6px",
          boxSizing: "border-box",
          marginLeft: `${level * s.indent}px`,
          cursor: disabled ? "default" : "pointer",
          borderRadius: `${s.radius}px`,
          backgroundColor: isSelected ? s.activeBg : "transparent",
          "&:hover": disabled ? {} : { backgroundColor: isSelected ? s.activeBg : s.hoverBg },
          userSelect: "none",
          // 面板→画布联动高亮环：仅编辑态出现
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
                transition: "transform 0.15s",
                transform: isOpen ? "rotate(90deg)" : "rotate(0deg)",
                lineHeight: 0,
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24">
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
              marginLeft: expandable ? "0" : "4px",
              lineHeight: 0,
            }}
          >
            <svg width="5" height="5" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="8" fill="currentColor" />
            </svg>
          </Box>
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
            {i18n.t(`editor:TreeVirtualRenderer.t_1`)}
          </Box>
        )}
        {!isLoading(key) && isFailed(key) && (
          <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
            {i18n.t(`editor:TreeVirtualRenderer.t_2`)}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box
      ref={scrollRef}
      onScroll={onScroll}
      role="tree"
      tabIndex={0}
      onKeyDown={onKeyDown}
      sx={{
        width: "100%",
        height: "100%",
        overflowY: "auto",
        overflowX: "hidden",
        padding: "4px",
        boxSizing: "border-box",
        "&:focus": { outline: `1px solid ${s.activeColor}`, outlineOffset: "-1px" },
      }}
    >
      {rows.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : (
        <Box sx={{ height: `${slice.totalH}px`, position: "relative" }}>
          {/* 顶部占位：把可视窗口推到正确的滚动位置 */}
          <div style={{ height: `${slice.padTop}px` }} />
          {/* 只渲染可视窗口内的行 */}
          {visible.map(renderRow)}
          {/* 底部占位 */}
          <div style={{ height: `${slice.padBottom}px` }} />
        </Box>
      )}
    </Box>
  );
}
