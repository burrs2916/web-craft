import i18n from "../../core/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useLinkedNodePath, linkedNodeRing } from "./treeNodeLinkage";
import { useEditorStore } from "../../store/editorStore";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import {
  collectBranchKeys,
  collectKeysByLevel,
  getTreeNodeAt,
  isTreeDescendant,
  moveTreeNodeKeyed,
  remapTreeKey,
  remapTreeKeys,
  treeKeyToPath,
  type TreeNodeModel,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";

/**
 * 树形控件·拖拽树（tree-draggable）编辑区渲染器
 *
 * 与基础树 tree 同构，差异在**结构可调**：
 *  - 行可拖（HTML5 draggable），拖起时半透明
 *  - 落到某节点上 → 成为其子节点；落在节点间隙 → 同层重排（受dropBefore 控制）
 *  - 放置位用一条指示线标出（线在节点上方=之前、下方=之后）
 *  - **禁止拖进自己的后代**（会造环，由数据层 isTreeDescendant 兜住）
 *
 * 移动全部走数据层 moveTreeNode（不可变纯函数，与发布端同口径），
 * 拖拽只改**内存树**（预览态），不回写用户 config。
 */

/** 放置位：某节点的上/下方，或节点内部（成为子节点） */
type DropPos = { key: string; where: "before" | "after" | "inside" };

export function TreeDraggableRenderer(props: ComponentRendererProps) {
  const { config, componentId, mode } = props;
  // 节点动作：判据与派发收敛在共享 hook（与发布端同口径）
  const fireNodeAction = useTreeNodeAction(props);
  // 画布↔面板节点互选：编辑态读 store 里的联动选中路径（label 路径口径）。
  // 拖拽是 dragstart/dragover/drop 事件，与点击捕获拦截互不影响。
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

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  // 取数 / 展开 / 懒加载状态机下沉到共享 useTreeLazyLoad（15 个树变体共用，与发布端同口径）。
  // 拖拽树需要一份不受 lazy 合并影响的 origin 来播种并复位自身 expanded / 工作副本（避免展开触发 lazy 合并后 expanded 被重置→节点莫名折叠）。
  const { nodes: origin, lazyEnabled, loadChildren, isLoading, isFailed, retry } = useTreeLazyLoad({ config, expandLevel, disabled });
  const [nodes, setNodes] = useState<TreeNodeModel[]>(origin);
  useEffect(() => setNodes(origin), [origin]);

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    new Set(expandLevel >= 99 ? collectBranchKeys(origin) : collectKeysByLevel(origin, expandLevel)),
  );
  const [dragKey, setDragKey] = useState<string>("");
  const [dropPos, setDropPos] = useState<DropPos | null>(null);
  const [selected, setSelected] = useState("");

  // ─── 编辑态拖拽隔离（2026-10-17，用户：「编辑区里面的节点拖不动」）───
  // 画布用 react-moveable 移动/缩放组件，其 gesto 监听**就绑在组件 target 元素上**
  // （moveable.cjs.js: target.addEventListener(eventName, ...)，bubble 阶段），且拖拽
  // 启动时 e.preventDefault()（preventDefault prop 默认 true）—— 这会**抑制**
  // draggable 元素的 native drag 启动 → 编辑态在树节点上起拖毫无反应，只能拖组件外框。
  //
  // React 合成事件（含 onPointerDownCapture）都委托在 root container 层派发，
  // **晚于** target 上的原生监听，事后 stopPropagation 已来不及 → 必须在**树根容器**
  // 上挂原生 capture 监听（早于 target 阶段）：命中节点行即 stopPropagation，
  // **不** preventDefault（native drag 依赖 mousedown 默认行为启动）。
  // 预览态画布无 Moveable，不拦；disabled 不拦。
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || mode !== "edit" || disabled) return;
    const swallow = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[data-drag-row]")) e.stopPropagation();
    };
    el.addEventListener("pointerdown", swallow, true);
    el.addEventListener("mousedown", swallow, true);
    return () => {
      el.removeEventListener("pointerdown", swallow, true);
      el.removeEventListener("mousedown", swallow, true);
    };
  }, [mode, disabled]);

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

  // ─── 键盘导航（ARIA tree 模式，与基础树同样板； Ctrl/⌘+方向键 = 结构移动）───
  const visibleList = useMemo(() => {
    const out: { node: TreeNodeModel; key: string; hasChildren: boolean; path: string }[] = [];
    const walk = (list: TreeNodeModel[], parentKey: string, parentPath: string) => {
      list.forEach((node, i) => {
        const key = parentKey ? `${parentKey}-${i}` : `${i}`;
        const hasChildren = canExpand(node);
        const path = parentPath ? `${parentPath}/${String(node.label ?? "")}` : String(node.label ?? "");
        out.push({ node, key, hasChildren, path });
        // children 守卫：toggle 先开再异步拉子层，窗口期内 expanded.has(key) 真但 children 仍 undefined
        if (hasChildren && expanded.has(key) && node.children) walk(node.children, key, path);
      });
    };
    walk(nodes, "", "");
    return out;
  }, [nodes, expanded, lazyEnabled]);

  /**
   * 执行移动（鼠标拖拽 / 键盘移动共用入口）。
   * 新键 + expanded/selected 全量重映射：键是层级索引路径，移位后旧键全部漂移，
   * 不重映射 → 该折叠的展开、该展开的折叠、选中错行（拖拽树特有，只读树无此问题）。
   */
  const performMove = (fromKey: string, toParentKey: string, toIndex: number): boolean => {
    if (disabled) return false;
    // 防环：不能拖进自己或自己的后代（数据层内核也会兜，这里先拦一层给即时反馈）
    if (toParentKey && isTreeDescendant(toParentKey, fromKey)) return false;
    const moved = moveTreeNodeKeyed(nodes, fromKey, toParentKey, toIndex);
    if (!moved) return false;
    const { nodes: next, newKey, at } = moved;
    setNodes(next);
    // 展开集合重映射 + 目标父自动展开（inside 放置后结果可见；before/after 的父本就展开，幂等）
    const nextExpanded = remapTreeKeys(expanded, fromKey, newKey, toParentKey, at);
    if (toParentKey) nextExpanded.add(remapTreeKey(toParentKey, fromKey, newKey, toParentKey, at));
    setExpanded(nextExpanded);
    // 选中跟随重映射（键盘移动时选中的就是被移节点 → 天然落到新键）
    const nextSel = selected ? remapTreeKey(selected, fromKey, newKey, toParentKey, at) : "";
    setSelected(nextSel);
    // 联动路径同步：升/降级会改 label 路径，重报保持画布↔面板一致
    if (nextSel) reportNodePath(treeKeyToPath(next, nextSel, "/", true));
    return true;
  };

  /** 执行放置（按放置位算出目标父与索引，交 performMove） */
  const applyDrop = (from: string, pos: DropPos) => {
    if (disabled || from === pos.key) return;
    if (pos.where === "inside") {
      performMove(from, pos.key, 0);
      return;
    }
    // before/after：挂到该节点的父下，索引按方向算（内核内部会钳制越界）
    const parts = pos.key.split("-");
    const idx = Number(parts[parts.length - 1]);
    const parentKey = parts.slice(0, -1).join("-");
    performMove(from, parentKey, pos.where === "before" ? idx : idx + 1);
  };

  /**
   * 键盘结构移动（鼠标拖拽的键盘等价物，拖拽树特有；家族其他变体没有此能力）：
   *  - Ctrl/⌘+↑↓：同父内上移/下移一位
   *  - Ctrl/⌘+→：降级 —— 成为前一兄弟的最后一个子节点
   *  - Ctrl/⌘+←：升级 —— 成为父节点的下一个兄弟
   * 无聚焦节点（未选中）不移动；每次移动直接走数据层内核生效并重映射键。
   */
  const keyboardMove = (dir: "up" | "down" | "in" | "out") => {
    if (disabled || !selected) return;
    const parts = selected.split("-");
    const idx = Number(parts[parts.length - 1]);
    const parentKey = parts.slice(0, -1).join("-");
    if (dir === "up") {
      if (idx <= 0) return;
      performMove(selected, parentKey, idx - 1);
    } else if (dir === "down") {
      const siblings = parentKey ? getTreeNodeAt(nodes, parentKey)?.children?.length ?? 0 : nodes.length;
      if (idx >= siblings - 1) return; // 已是末位
      performMove(selected, parentKey, idx + 1);
    } else if (dir === "in") {
      if (idx <= 0) return; // 无前一兄弟
      const prevKey = parentKey ? `${parentKey}-${idx - 1}` : `${idx - 1}`;
      const prev = getTreeNodeAt(nodes, prevKey);
      if (!prev) return;
      performMove(selected, prevKey, prev.children?.length ?? 0);
    } else {
      if (!parentKey) return; // 已在根层
      const gp = parentKey.split("-");
      const pIdx = Number(gp.pop());
      performMove(selected, gp.join("-"), pIdx + 1);
    }
  };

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
    // Ctrl/⌘+方向键 = 结构移动（本变体特有）；裸方向键 = 家族标准导航
    const mod = e.ctrlKey || e.metaKey;
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); if (mod) keyboardMove("down"); else move(cur + 1); break;
      case "ArrowUp": e.preventDefault(); if (mod) keyboardMove("up"); else move(cur - 1); break;
      case "ArrowRight": {
        e.preventDefault();
        if (mod) { keyboardMove("in"); break; }
        const row = visibleList[clamp(cur)];
        if (row.hasChildren && !expanded.has(row.key)) {
          toggleExpand(row.key);
          // 懒加载节点：键盘展开也要拉子层（与点击路径同判据）
          if (lazyEnabled) loadChildren(row.node, row.key);
        } else move(cur + 1); // 已展开 → 进入第一个子节点
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        if (mod) { keyboardMove("out"); break; }
        const row = visibleList[clamp(cur)];
        if (row.hasChildren && expanded.has(row.key)) toggleExpand(row.key);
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
        if (row.hasChildren) {
          toggleExpand(row.key);
          if (lazyEnabled) loadChildren(row.node, row.key);
        }
        break;
      }
      default:
        break;
    }
  };

  // path = label 路径（"父/子/孙"），与属性面板 TreeListEditor 同口径 —— 联动的桥梁
  const renderNode = (node: TreeNodeModel, key: string, level: number, path: string, isLast = false): React.ReactNode => {
    const expandable = canExpand(node);
    const isExpanded = expanded.has(key);
    const isLoadingThis = isLoading(key);
    const isFailedThis = isFailed(key);
    const isDragging = dragKey === key;
    const isSelected = selected === key;
    // 放置指示线：本行上方(before)或下方(after)
    const lineBefore = dropPos?.key === key && dropPos.where === "before";
    const lineAfter = dropPos?.key === key && dropPos.where === "after";
    // 连接线几何常量（与 codegen tree-draggable.ts 同口径，lbl 锚定纯 CSS）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心：padding-left 6 + 箭头宽 16 的一半 8 = 14；indent<14 退化到行左缘）；
    // 父节点子女导轨（stub 用）= RAIL。行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确
    const RAIL = Math.min(14, s.indent);
    const lineOn = s.showLine && level > 0;

    return (
      <Box
        key={key}
        data-drag-row={key}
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
        {/* 同层重排指示线（上方） */}
        {lineBefore && s.dropBefore && (
          <Box sx={{ position: "absolute", left: 0, right: 0, top: 0, height: "2px", backgroundColor: s.dropLineColor, zIndex: 3, pointerEvents: "none" }} />
        )}
        <Box
          id={componentId ? `${componentId}-node-${key}` : undefined}
          role="treeitem"
          aria-expanded={expandable ? isExpanded : undefined}
          aria-selected={isSelected}
          draggable={!disabled}
          className={lineOn ? `is-child${isLast ? " is-last" : ""}` : undefined}
          onDragStart={(e: React.DragEvent) => {
            if (disabled) return;
            setDragKey(key);
            e.dataTransfer.effectAllowed = "move";
            // Firefox 需要 setData 才会触发 drag
            e.dataTransfer.setData("text/plain", key);
          }}
          onDragEnd={() => {
            setDragKey("");
            setDropPos(null);
          }}
          onDragOver={(e: React.DragEvent) => {
            if (disabled || !dragKey || dragKey === key) return;
            e.preventDefault();
            // 隔离画布级组件拖放子系统：树节点内部拖拽绝不冒泡到画布 handleDragOver，
            // 避免其把 dropEffect 强改 'copy' 与 effectAllowed='move' 冲突导致 drop 被拒
            e.stopPropagation();
            e.dataTransfer.dropEffect = "move";
            // 纵向位置决定 before / inside / after：上1/3=前、中1/3=内部、下1/3=后
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
            const where: DropPos["where"] = ratio < 0.33 ? "before" : ratio > 0.67 ? "after" : "inside";
            if (where === "before" && !s.dropBefore) {
              setDropPos({ key, where: "inside" });
            } else {
              setDropPos({ key, where });
            }
          }}
          onDragLeave={() => {
            setDropPos((cur) => (cur?.key === key ? null : cur));
          }}
          onDrop={(e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (disabled) return;
            const from = dragKey || e.dataTransfer.getData("text/plain");
            if (from && dropPos && dropPos.key === key) applyDrop(from, dropPos);
            setDragKey("");
            setDropPos(null);
          }}
          onClick={() => {
            if (disabled) return;
            // 失败态：点击重试（重试优先级高于节点动作/展开 —— 用户明确要的是"再试一次"）
            if (isFailedThis) {
              retry(node, key);
              return;
            }
            setSelected(key);
            reportNodePath(path);
            // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
            if (fireNodeAction(node, key)) return;
            if (expandable) {
              toggleExpand(key);
              // 懒加载节点：展开时按需拉子层（loadChildren 自带 needsLazyLoad 守卫，非懒节点 no-op）
              if (lazyEnabled) loadChildren(node, key);
            }
          }}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "4px",
            padding: "3px 6px",
            marginLeft: `${level * s.indent}px`,
            height: s.rowHeight > 0 ? `${s.rowHeight}px` : undefined,
            cursor: disabled ? "default" : isDragging ? "grabbing" : expandable ? "pointer" : "grab",
            borderRadius: `${s.radius}px`,
            opacity: isDragging ? s.dragOpacity : 1,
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
            // 面板→画布联动高亮环：仅编辑态出现（拖拽放置指示在后，拖拽中不被覆盖）
            ...(mode === "edit" && linkedPath === path ? linkedNodeRing(s.activeColor) : {}),
            // 允许"内部"放置时给个轻微高亮提示可放置
            ...(dropPos?.key === key && dropPos.where === "inside"
              ? { boxShadow: `inset 0 0 0 1px ${s.dropLineColor}` }
              : {}),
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
          {/* 加载中 / 失败 状态提示（行内，不另起块） */}
          {isLoadingThis && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.loadingColor }}>
              {i18n.t(`editor:TreeDraggableRenderer.t_1`)}
            </Box>
          )}
          {!isLoadingThis && isFailedThis && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
              {i18n.t(`editor:TreeDraggableRenderer.t_2`)}
            </Box>
          )}
        </Box>
        {/* 同层重排指示线（下方） */}
        {lineAfter && (
          <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "2px", backgroundColor: s.dropLineColor, zIndex: 3, pointerEvents: "none" }} />
        )}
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
      ref={rootRef}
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
