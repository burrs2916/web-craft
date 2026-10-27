import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { isTreeExpandable, type TreeNodeModel } from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";
import { useLinkedNodePath, linkedNodeRing } from "./treeNodeLinkage";
import { useEditorStore } from "../../store/editorStore";

/**
 * 树形控件·异步懒加载树（tree-async）编辑区渲染器
 *
 * 与基础树 tree 同构，差异在**按需取数**：
 *  - 根树仍走既有数据源（静态 JSON / 全局接口）拿第一层
 *  - 展开某个**没有子节点**的节点时，才按 lazyUrl 模板请求它的子节点
 *  - 节点 isLeaf=true（服务端声明叶子）→ 不显示箭头、永不请求
 *  - 请求中显示"加载中…"，失败显示"加载失败，点击重试"
 *  - 已加载过的节点不再重复请求（含"请求回空"的情况）
 *
 * 取数 / 展开 / 加载状态机已下沉到共享 `useTreeLazyLoad`（15 个树变体共用，与发布端同口径）；
 * 本渲染器只保留「选中态 + 节点动作 + 行内 loading/失败徽标」的差异部分。
 *
 * a11y / 键盘（2026-10-16 家族对齐，与基础树 tree / tree-checkbox 同口径）：
 *  - 容器 role=tree + tabIndex=0 + onKeyDown；行 role=treeitem + aria-expanded/aria-selected + id
 *  - 方向键导航（可见项按 expanded 推导）、Enter/Space=激活（失败态优先重试，与点击同判据）
 *  - aria-activedescendant 锚定选中行（单选态即焦点）
 */
export function TreeAsyncRenderer(props: ComponentRendererProps) {
  const { config, componentId, mode } = props;
  // 节点动作：判据与派发收敛在共享 hook（与发布端同口径）
  const fireNodeAction = useTreeNodeAction(props);
  const s = resolveTreeStyle(config);
  const disabled = s.disabled;

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  const {
    nodes,
    expanded,
    toggle,
    isLoading,
    isFailed,
    retry,
  } = useTreeLazyLoad({ config, expandLevel, disabled });

  // 默认选中（单选语义：取第一个有效键，与发布端 slice(0,1) 同口径；键路径根 "0"、子 "0-1"）
  const defaultSelected = useMemo(() => {
    const raw = String(config.defaultSelectedKeys ?? "");
    return raw.split(",").map((k) => k.trim()).filter(Boolean)[0] ?? "";
  }, [config.defaultSelectedKeys]);
  const [selected, setSelected] = useState(defaultSelected);
  useEffect(() => setSelected(defaultSelected), [defaultSelected]);

  // 画布↔面板节点互选（自报通道，与 tree-checkbox 同口径）：
  // 编辑态点击行把 label 路径写进 store，面板树编辑器据此定位/高亮；
  // 反向（面板点节点）经 useLinkedNodePath 读回，画高亮环。
  const linkedPath = useLinkedNodePath(componentId);
  const selectTreeNode = useEditorStore((st) => st.selectTreeNode);
  const reportNodePath = (path: string) => {
    if (mode === "edit" && componentId) selectTreeNode(componentId, path);
  };

  // ─── 键盘导航（ARIA tree 模式，与基础树 tree / tree-checkbox 同口径）───
  // 可见节点扁平表：基于 nodes + expanded 推导（懒加载子节点合并进 nodes 后自动进入表），带 key/path。
  // hasChildren 判据用 isTreeExpandable（与 renderNode 内同一函数，防判据漂移；异步树语义：非叶子即可展开）。
  const visibleList = useMemo(() => {
    const out: { node: TreeNodeModel; key: string; hasChildren: boolean; path: string }[] = [];
    const walk = (list: TreeNodeModel[], parentKey: string, parentPath: string) => {
      list.forEach((node, i) => {
        const key = parentKey ? `${parentKey}-${i}` : `${i}`;
        const hasChildren = isTreeExpandable(node);
        const path = parentPath ? `${parentPath}/${String(node.label ?? "")}` : String(node.label ?? "");
        out.push({ node, key, hasChildren, path });
        // ⚠️ children 守卫：toggle 先把 key 加进 expanded（先打开），懒加载回填 children 是异步的
        //   → 窗口期内 expanded.has(key) 为真但 node.children 仍 undefined，无守卫 walk(undefined) 直接崩
        //   （编辑态一展开懒分支必踩）。窗口期该行仍作为「展开中」行可见，children 回来后自然进入可见表。
        if (hasChildren && expanded.has(key) && node.children) walk(node.children, key, path);
      });
    };
    walk(nodes, "", "");
    return out;
  }, [nodes, expanded]);

  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || visibleList.length === 0) return;
    const cur = visibleList.findIndex((r) => r.key === selected);
    const clamp = (n: number) => Math.max(0, Math.min(visibleList.length - 1, n));
    // 键盘移动同样自报：编辑态高亮读 store，不自报=键盘导航无视觉反馈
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
        // 折叠分支 → 展开（懒加载随之触发）；已展开/叶子 → 进入下一项
        if (row.hasChildren && !expanded.has(row.key)) toggle(row.node, row.key);
        else move(cur + 1);
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        const row = visibleList[clamp(cur)];
        if (row.hasChildren && expanded.has(row.key)) toggle(row.node, row.key);
        else move(cur - 1);
        break;
      }
      case "Enter":
      case " ": {
        e.preventDefault();
        const row = visibleList[clamp(cur)];
        // 失败态：优先重试（与点击同判据——用户明确要的是"再试一次"，高于选中/动作/展开）
        if (isFailed(row.key)) { retry(row.node, row.key); return; }
        setSelected(row.key);
        reportNodePath(row.path);
        // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
        if (fireNodeAction(row.node, row.key)) return;
        if (row.hasChildren) toggle(row.node, row.key);
        break;
      }
      default:
        break;
    }
  };

  const renderNode = (node: TreeNodeModel, key: string, level: number, path: string, isLast = false): React.ReactNode => {
    // isLeaf 决定箭头；无子节点的非叶子也算可展开（点开去请求）
    const canExpand = isTreeExpandable(node);
    const isExpanded = expanded.has(key);
    const isLoadingThis = isLoading(key);
    const isFailedThis = isFailed(key);
    const isSelected = selected === key;
    // 连接线几何常量（与 codegen tree-async.ts 同口径，lbl 锚定纯 CSS）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心：padding-left 6 + 箭头宽 16 的一半 8 = 14；indent<14 退化到行左缘）；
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
          aria-expanded={canExpand ? isExpanded : undefined}
          aria-selected={isSelected}
          className={lineOn ? `is-child${isLast ? " is-last" : ""}` : undefined}
          onClick={() => {
            if (disabled) return;
            if (isFailedThis) {
              // 失败态：点击重试（重试优先级高于节点动作 —— 用户明确要的是"再试一次"）
              retry(node, key);
              return;
            }
            setSelected(key);
            reportNodePath(path); // 焦点自报：面板树编辑器据此定位/高亮
            // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
            if (fireNodeAction(node, key)) return;
            if (canExpand) toggle(node, key);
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
            // 面板→画布联动高亮环：与选中语义解耦，仅编辑态出现
            ...(mode === "edit" && linkedPath === path ? linkedNodeRing(s.activeColor) : {}),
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
          }}
        >
          {/* 箭头位：可展开才占位；isLeaf 走叶子圆点 */}
          {canExpand ? (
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
          {s.showLine && canExpand && isExpanded && (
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

          {/* 加载中 / 失败 状态提示（行内，不另起块） */}
          {isLoadingThis && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.loadingColor }}>
              {s.loadingText}
            </Box>
          )}
          {!isLoadingThis && isFailedThis && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
              {s.errorText}
            </Box>
          )}
        </Box>
        {canExpand && isExpanded && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
            {node.children?.map((child, i) => renderNode(child, `${key}-${i}`, level + 1, path ? `${path}/${String(child.label ?? "")}` : String(child.label ?? ""), i === node.children!.length - 1))}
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
      {nodes.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
          {nodes.map((node, i) => renderNode(node, `${i}`, 0, String(node.label ?? ""), i === nodes.length - 1))}
        </Box>
      )}
    </Box>
  );
}
