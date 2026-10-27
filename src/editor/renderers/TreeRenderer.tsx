import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useEditorStore } from "../../store/editorStore";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { type TreeNodeModel } from "../data/tableData";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";
import { resolveTreeStyle } from "../data/tableStyle";
// 虚拟滚动下沉：tree + virtual:true 复用 TreeVirtualRenderer（与发布端 tree-virtual 内核同口径）。
// 虚拟滚动不再是独立组件，而是 tree 的渲染层能力。
import { TreeVirtualRenderer } from "./TreeVirtualRenderer";

/**
 * 树形控件（tree）编辑区渲染器 —— 与发布端 `codegen/components/tree.ts` 结构同构。
 *
 * 修掉的既有缺陷：
 * 1. **未透传 dataSourceId**：编辑区不消费全局数据源绑定，发布端（engine.withEffectiveConfig）
 *    却消费 → "画布上是静态树、发布后变成全局源的数据"。现两端同一套绑定语义。
 * 2. 树的默认数据/归一规则/展开键算法两端各写一份 → 收口到 `data/tableData.ts`。
 * 3. 「默认全部展开」只有布尔，没有层级概念 → 改为 `defaultExpandLevel`（0 全折叠 / 99 全展开）。
 * 4. 补齐：显示箭头 / 连接线 / 缩进 / 行高 / 节点圆角 / 选中背景色 / 空态。
 *
 * 取数 / 展开 / 懒加载状态机已下沉到共享 `useTreeLazyLoad`（15 个树变体共用，与发布端同口径），
 * 本渲染器只保留「编辑态选中联动 + 键盘导航 + 节点动作」的差异部分。
 */
export function TreeRenderer(props: ComponentRendererProps) {
  const { config } = props;
  const s = resolveTreeStyle(config);
  // 虚拟滚动下沉：tree + virtual:true 委托给 TreeVirtualRenderer（同一渲染器 → 零回归）。
  if (s.virtual === true) return <TreeVirtualRenderer {...props} />;
  const { componentId, mode } = props;
  const disabled = s.disabled;
  // 树节点联动：编辑态下选中节点以 store 为准（属性面板 ↔ 画布互选）；预览态保持本地选中态
  const storeSelectedPath = useEditorStore((st) =>
    componentId ? (st.selectedTreeNodes?.[componentId] ?? "") : "",
  );
  // 节点联动**自报通道**（2026-10-14 修复，与 tree-checkbox / tree-multiple 同口径）：
  // 刻意**不走**画布 capture 的 data-node-path 通道——那条会 preventDefault+stopPropagation 接管点击，
  // 基础树编辑态的「选中 + 展开」会被整体封死（见 EditorCanvasComponent.handleNodeClickCapture）。
  // 改为「自报 + 不拦截」：点击行为（选中 + 展开）分毫不变，联动照常（selectTreeNode 写回 store，面板据此定位/高亮）。
  const selectTreeNode = useEditorStore((st) => st.selectTreeNode);
  const reportNodePath = (path: string) => {
    if (mode === "edit" && componentId) selectTreeNode(componentId, path);
  };

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  const { nodes: data, expanded, toggle, lazyEnabled } = useTreeLazyLoad({ config, expandLevel, disabled });

  const [selected, setSelected] = useState<string>("");

  // 节点动作：判据与派发收敛在共享 hook（9 个树渲染器复用同一份口径）
  const fireNodeAction = useTreeNodeAction(props);

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  const canExpand = (node: TreeNodeModel) =>
    (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);

  // ─── 键盘导航（ARIA tree 模式样板）───
  const visibleList = useMemo(() => {
    const out: { node: TreeNodeModel; key: string; hasChildren: boolean; path: string }[] = [];
    const walk = (list: TreeNodeModel[], parentKey: string, parentPath: string) => {
      list.forEach((node, i) => {
        const key = parentKey ? `${parentKey}-${i}` : `${i}`;
        const hasChildren = canExpand(node);
        const path = parentPath ? `${parentPath}/${String(node.label ?? "")}` : String(node.label ?? "");
        out.push({ node, key, hasChildren, path });
        // children 守卫：toggle 先开再异步拉子层，窗口期内 expanded.has(key) 真但 children 仍 undefined → 无守卫会崩
        if (hasChildren && expanded.has(key) && node.children) walk(node.children, key, path);
      });
    };
    walk(data, "", "");
    return out;
  }, [data, expanded, lazyEnabled]);

  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || visibleList.length === 0) return;
    const cur = visibleList.findIndex((r) => r.key === selected);
    const clamp = (n: number) => Math.max(0, Math.min(visibleList.length - 1, n));
    // 键盘移动同样自报：编辑态高亮读 store（本地 selected 不被读取），不自报=键盘导航无视觉反馈
    const move = (n: number) => {
      const row = visibleList[clamp(n)];
      setSelected(row.key);
      reportNodePath(row.path);
    };
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); move(cur + 1); break;
      case "ArrowUp": e.preventDefault(); move(cur - 1); break;
      case "ArrowRight": {
        e.preventDefault();
        const row = visibleList[clamp(cur)];
        if (row.hasChildren && !expanded.has(row.key)) toggle(row.node, row.key);
        else move(cur + 1); // 已展开 → 进入第一个子节点
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        const row = visibleList[clamp(cur)];
        if (row.hasChildren && expanded.has(row.key)) toggle(row.node, row.key);
        else move(cur - 1); // 已折叠 → 回到父节点
        break;
      }
      case "Enter":
      case " ": {
        e.preventDefault();
        const row = visibleList[clamp(cur)];
        setSelected(row.key);
        reportNodePath(row.path);
        // 与点击同判据：带动作的节点只执行动作（编辑区按惯例只派发，不真导航）
        if (fireNodeAction(row.node, row.key)) return;
        if (row.hasChildren) toggle(row.node, row.key);
        break;
      }
      default:
        break;
    }
  };

  // path = label 路径（"父/子/孙"），与属性面板 TreeListEditor 的节点路径同一口径 —— 联动的桥梁
  const renderNode = (node: TreeNodeModel, key: string, level: number, path: string, isLast = false): React.ReactNode => {
    const expandable = canExpand(node);
    const isExpanded = expanded.has(key);
    const isSelected = mode === "edit" ? storeSelectedPath === path : selected === key;
    // 节点图标（导航栏菜单项同款范式：数据里配了 icon/menuIcon 才出；未知名回落实心点）
    const iconName = nodeIconName(node);
    // 连接线几何常量（与 codegen tree.ts 同口径，lbl 锚定纯 CSS）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心：padding-left 6 + 箭头宽 16 的一半 8 = 14；indent<14 退化到行左缘）；
    // 父节点子女导轨（stub 用）= RAIL。行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确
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
        <Box
          id={componentId ? `${componentId}-node-${key}` : undefined}
          role="treeitem"
          aria-expanded={expandable ? isExpanded : undefined}
          aria-selected={isSelected}
          className={lineOn ? `is-child${isLast ? " is-last" : ""}` : undefined}
          onClick={() => {
            if (disabled) return;
            setSelected(key);
            reportNodePath(path);
            // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠（两端同口径）
            if (fireNodeAction(node, key)) return;
            if (expandable) toggle(node, key);
          }}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "4px",
            padding: "3px 6px",
            marginLeft: `${level * s.indent}px`,
            height: s.rowHeight > 0 ? `${s.rowHeight}px` : undefined,
            cursor: disabled ? "default" : "pointer",
            borderRadius: `${s.radius}px`,
            backgroundColor: isSelected ? s.activeBg : "transparent",
            "&:hover": disabled ? {} : { backgroundColor: isSelected ? s.activeBg : s.hoverBg },
            userSelect: "none",
            position: "relative",
            zIndex: 1,
            // 连接线：横 tick（::after）仍锚定 .lbl.is-child（行心连父导轨到本行左缘）；竖轨已上移到 .node.ln::before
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
          {/* 节点图标：配了才渲染，不占位（无图标行与接入前完全一致） */}
          {iconName && (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                flexShrink: 0,
                color: isSelected ? s.activeColor : s.iconColor,
                lineHeight: 0,
              }}
            >
              {resolveIcon(iconName, "circle", s.nodeIconSize)}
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
        </Box>
        {expandable && isExpanded && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
            {/* children 守卫：lazyEnabled 时 toggle 先开再异步拉子层，窗口期内 children 仍 undefined → 无守卫必崩 */}
            {node.children?.map((child, i) => renderNode(child, `${key}-${i}`, level + 1, `${path}/${String(child.label ?? "")}`, i === node.children!.length - 1))}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box
      sx={s.outer}
      role="tree"
      tabIndex={0}
      onKeyDown={onTreeKeyDown}
      aria-activedescendant={componentId && selected ? `${componentId}-node-${selected}` : undefined}
    >
      {data.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
          {data.map((node, i) => renderNode(node, `${i}`, 0, String(node.label ?? ""), i === data.length - 1))}
        </Box>
      )}
    </Box>
  );
}
