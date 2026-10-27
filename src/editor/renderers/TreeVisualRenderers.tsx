import { useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useLinkedNodePath, linkedNodeRing } from "./treeNodeLinkage";
import { useEditorStore } from "../../store/editorStore";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { useTreeWindowing } from "../hooks/useTreeWindowing";
import {
  nodeBadgeText,
  nodeIconName,
  nodeRichDescs,
  type TreeNodeModel,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { resolveIcon } from "../plugins/IconResolver";

/**
 * 树形控件·视觉增强三件套（tree-icon / tree-badge / tree-rich）编辑区渲染器
 *
 * 三者共享同一套树遍历骨架（`useTreeBase`），差异只在**节点右侧渲染什么**：
 *  - tree-icon：节点图标（Material 几何表，未知图标名自动 fallback）
 *  - tree-badge：徽标计数（超阈值 99+、可配告警阈值色）
 *  - tree-rich：节点下方描述项（标签 + 值，值走 treeCellText 口径不出 [object Object]）
 *
 * 骨架共享的收益：展开/缩进/选中/只读这些行为天然一致，改一处三处同步。
 * 取数 / 展开 / 懒加载状态机已下沉到共享 `useTreeLazyLoad`（15 个树变体共用，与发布端同口径）。
 */

/** 三个组件共用的取数 + 展开态 + 渲染入口 */
function useTreeBase(props: ComponentRendererProps) {
  const config = props.config as unknown as Record<string, unknown>;
  const s = resolveTreeStyle(config);
  const disabled = s.disabled;
  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  const { nodes: data, expanded, toggle, lazyEnabled } = useTreeLazyLoad({ config, expandLevel, disabled });
  const [selected, setSelected] = useState("");

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  const canExpand = (node: TreeNodeModel) =>
    (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);

  // 节点动作：三个组件共用同一判据（共享 hook，与发布端同口径）
  const fireNodeAction = useTreeNodeAction(props);
  // 画布↔面板节点互选：编辑态读 store 里的联动选中路径（label 路径口径）
  const linkedPath = useLinkedNodePath(props.componentId);
  // 节点联动自报（与基础树/多选树/复选框树同口径）：刻意不标 data-node-path ——
  // 画布 onClickCapture 会对带该属性的元素 preventDefault+stopPropagation，把行内
  // onClick（选中/展开）整个掐断；改为编辑态自报写回 store，联动照常。
  const selectTreeNode = useEditorStore((st) => st.selectTreeNode);
  const reportNodePath = (path: string) => {
    if (props.mode === "edit" && props.componentId) selectTreeNode(props.componentId, path);
  };

  return { s, data, expanded, selected, setSelected, canExpand, toggle, fireNodeAction, linkedPath, reportNodePath, mode: props.mode, lazyEnabled };
}

/* ── 虚拟滚动（树家族通用属性）共享件 ──
 * 扁平可见行（与发布端 flatten 同口径：键路径 + 展开集合驱动）；虚拟态行高
 * 由 CSS 强制确定（rich 描述项块高可确定 → 变高窗口化，virtualSliceHeights 前缀和）。 */
type VisualFlatRow = { node: TreeNodeModel; key: string; level: number; path: string };

function flattenVisibleRows(
  data: TreeNodeModel[],
  expanded: Set<string>,
  lazyEnabled: boolean,
): VisualFlatRow[] {
  const out: VisualFlatRow[] = [];
  const walk = (nodes: TreeNodeModel[], prefix: string, level: number, pathPrefix: string) => {
    nodes.forEach((node, i) => {
      const key = `${prefix}${i}`;
      const path = pathPrefix ? `${pathPrefix}/${String(node.label ?? "")}` : String(node.label ?? "");
      out.push({ node, key, level, path });
      const expandable = (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);
      if (expandable && expanded.has(key) && node.children) {
        walk(node.children, `${key}-`, level + 1, path);
      }
    });
  };
  walk(data, "", 0, "");
  return out;
}

/** 虚拟滚动配置三元组（面板 virtual / virtualRowHeight / overscan） */
function virtualOpts(config: Record<string, unknown>) {
  return {
    virtualOn: config.virtual === true,
    vRowH: Number(config.virtualRowHeight ?? 28),
    overscan: Number(config.overscan ?? 3),
  };
}

/** 展开箭头（三个组件同款） */
function Arrow({ open, color, size = 14 }: { open: boolean; color: string; size?: number }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        color,
        flexShrink: 0,
        transition: "transform 0.15s",
        transform: open ? "rotate(90deg)" : "rotate(0deg)",
        lineHeight: 0,
      }}
    >
      <svg width={size} height={size} viewBox="0 0 24 24">
        <path d="M10 17l5-5-5-5z" fill="currentColor" />
      </svg>
    </Box>
  );
}

/* ══════════════════════════════════════════════
 * tree-icon 图标树
 * ══════════════════════════════════════════════ */
export function TreeIconRenderer(props: ComponentRendererProps) {
  const { s, data, expanded, selected, setSelected, canExpand, toggle, fireNodeAction, linkedPath, reportNodePath, mode, lazyEnabled } = useTreeBase(props);
  const { virtualOn, vRowH, overscan } = virtualOpts(props.config as unknown as Record<string, unknown>);
  const flatRows = flattenVisibleRows(data, expanded, lazyEnabled);
  const win = useTreeWindowing({ rows: flatRows, rowH: vRowH, overscan });

  // ══ 图标树独占：图标芯片（与导航菜单树的裸点缀区分） ══
  // shape=none（默认/老实例）→ 回落裸图标，行为与改动前逐字节一致；其余形状包成带底色芯片。
  const cfg = props.config as unknown as Record<string, unknown>;
  const iconShape = typeof cfg.iconShape === "string" && cfg.iconShape ? cfg.iconShape : "none";
  const iconBgColor = typeof cfg.iconBgColor === "string" && cfg.iconBgColor ? cfg.iconBgColor : "transparent";
  const chipRadius = iconShape === "circle" ? "50%" : iconShape === "square" ? "0px" : iconShape === "rounded" ? "6px" : "0px";
  const chipPad = 3;
  const chipSize = s.nodeIconSize + chipPad * 2;
  const isChip = iconShape !== "none";

  // path = label 路径（"父/子/孙"），与属性面板 TreeListEditor 同口径 —— 联动的桥梁
  const renderNode = (node: TreeNodeModel, key: string, level: number, path: string, opts?: { noKids?: boolean }): React.ReactNode => {
    const expandable = canExpand(node);
    const isOpen = expanded.has(key);
    const isSel = selected === key;
    const iconName = nodeIconName(node);
    return (
      <Box key={key} sx={{ display: "flex", flexDirection: "column" }}>
        <Box
          onClick={() => {
            if (s.disabled) return;
            setSelected(key);
            reportNodePath(path);
            // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
            if (fireNodeAction(node, key)) return;
            if (expandable) toggle(node, key);
          }}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            padding: "3px 6px",
            marginLeft: `${level * s.indent}px`,
            cursor: s.disabled ? "default" : "pointer",
            borderRadius: `${s.radius}px`,
            backgroundColor: isSel ? s.activeBg : "transparent",
            "&:hover": s.disabled ? {} : { backgroundColor: isSel ? s.activeBg : s.hoverBg },
            userSelect: "none",
            // 虚拟态：行高固定（占位计算的前提）
            ...(virtualOn ? { height: `${vRowH}px`, boxSizing: "border-box" } : {}),
            // 面板→画布联动高亮环：仅编辑态出现
            ...(mode === "edit" && linkedPath === path ? linkedNodeRing(s.activeColor) : {}),
          }}
        >
          {expandable && s.showIcon ? (
            <Arrow open={isOpen} color={s.iconColor} />
          ) : (
            <Box component="span" sx={{ display: "inline-flex", width: "14px", flexShrink: 0 }} />
          )}
          {/* 节点图标：Material 几何表，未知名自动 fallback；可渲染成带底色的图标芯片 */}
          {isChip ? (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                flexShrink: 0,
                alignItems: "center",
                justifyContent: "center",
                width: `${chipSize}px`,
                height: `${chipSize}px`,
                borderRadius: chipRadius,
                backgroundColor: iconBgColor,
                color: isSel ? s.activeColor : s.iconColor,
              }}
            >
              {resolveIcon(iconName || "circle", "circle", s.nodeIconSize)}
            </Box>
          ) : (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                flexShrink: 0,
                width: `${s.nodeIconSize}px`,
                color: isSel ? s.activeColor : s.iconColor,
              }}
            >
              {resolveIcon(iconName || "circle", "circle", s.nodeIconSize)}
            </Box>
          )}
          <Box
            component="span"
            sx={{
              flex: 1,
              minWidth: 0,
              fontSize: `${s.fontSize}px`,
              color: isSel ? s.activeColor : s.textColor,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {node.label}
          </Box>
        </Box>
        {!opts?.noKids && expandable && isOpen && (
          <Box sx={{ display: "flex", flexDirection: "column" }}>
            {/* children 守卫：lazyEnabled 时 expandable 含「无 children 非叶子」，窗口期内 children 仍 undefined → 无守卫必崩 */}
            {node.children?.map((child, i) => renderNode(child, `${key}-${i}`, level + 1, `${path}/${String(child.label ?? "")}`))}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box sx={s.outer}>
      {virtualOn ? (
        <Box ref={win.scrollRef} onScroll={win.onScroll} sx={{ width: "100%", height: "100%", overflowY: "auto", overflowX: "hidden" }}>
          <Box sx={{ height: `${win.slice.padTop}px`, flexShrink: 0 }} />
          {win.visible.map((r) => renderNode(r.node, r.key, r.level, r.path, { noKids: true }))}
          <Box sx={{ height: `${win.slice.padBottom}px`, flexShrink: 0 }} />
        </Box>
      ) : data.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : (
        data.map((node, i) => renderNode(node, `${i}`, 0, String(node.label ?? "")))
      )}
    </Box>
  );
}

/* ══════════════════════════════════════════════
 * tree-badge 徽标树
 * ══════════════════════════════════════════════ */
export function TreeBadgeRenderer(props: ComponentRendererProps) {
  const { s, data, expanded, selected, setSelected, canExpand, toggle, fireNodeAction, linkedPath, reportNodePath, mode, lazyEnabled } = useTreeBase(props);
  const { virtualOn, vRowH, overscan } = virtualOpts(props.config as unknown as Record<string, unknown>);
  const flatRows = flattenVisibleRows(data, expanded, lazyEnabled);
  const win = useTreeWindowing({ rows: flatRows, rowH: vRowH, overscan });

  // path = label 路径（"父/子/孙"），与属性面板 TreeListEditor 同口径 —— 联动的桥梁
  const renderNode = (node: TreeNodeModel, key: string, level: number, path: string, opts?: { noKids?: boolean }): React.ReactNode => {
    const expandable = canExpand(node);
    const isOpen = expanded.has(key);
    const isSel = selected === key;
    const badge = nodeBadgeText(node, s.badgeMax);
    // 阈值分档：达到 badgeWarnAt 用告警色
    const raw = typeof node.badge === "number" ? node.badge : Number(node.badge);
    const bg =
      s.badgeWarnAt > 0 && Number.isFinite(raw) && raw >= s.badgeWarnAt
        ? s.badgeWarnColor
        : typeof node.badgeColor === "string" && node.badgeColor
        ? node.badgeColor
        : s.badgeBg;

    return (
      <Box key={key} sx={{ display: "flex", flexDirection: "column" }}>
        <Box
          onClick={() => {
            if (s.disabled) return;
            setSelected(key);
            reportNodePath(path);
            // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
            if (fireNodeAction(node, key)) return;
            if (expandable) toggle(node, key);
          }}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            padding: "3px 6px",
            marginLeft: `${level * s.indent}px`,
            cursor: s.disabled ? "default" : "pointer",
            borderRadius: `${s.radius}px`,
            backgroundColor: isSel ? s.activeBg : "transparent",
            "&:hover": s.disabled ? {} : { backgroundColor: isSel ? s.activeBg : s.hoverBg },
            userSelect: "none",
            // 虚拟态：行高固定（占位计算的前提）
            ...(virtualOn ? { height: `${vRowH}px`, boxSizing: "border-box" } : {}),
            // 面板→画布联动高亮环：仅编辑态出现
            ...(mode === "edit" && linkedPath === path ? linkedNodeRing(s.activeColor) : {}),
          }}
        >
          {expandable && s.showIcon ? (
            <Arrow open={isOpen} color={s.iconColor} />
          ) : (
            <Box component="span" sx={{ display: "inline-flex", width: "14px", flexShrink: 0 }} />
          )}
          {/* badge 节点图标（2026-10-26 公用属性）：数据配了 icon/menuIcon 才渲染（裸图标）；与发布端同判据 */}
          {(() => {
            const iconName = nodeIconName(node);
            if (!iconName) return null;
            return (
              <Box
                component="span"
                sx={{
                  display: "inline-flex",
                  flexShrink: 0,
                  width: `${s.nodeIconSize}px`,
                  color: isSel ? s.activeColor : s.iconColor,
                }}
              >
                {resolveIcon(iconName, "circle", s.nodeIconSize)}
              </Box>
            );
          })()}
          <Box
            component="span"
            sx={{
              flex: 1,
              minWidth: 0,
              fontSize: `${s.fontSize}px`,
              color: isSel ? s.activeColor : s.textColor,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {node.label}
          </Box>
          {badge && (
            <Box
              component="span"
              sx={{
                flexShrink: 0,
                minWidth: "18px",
                height: "18px",
                padding: "0 5px",
                boxSizing: "border-box",
                borderRadius: "9px",
                backgroundColor: bg,
                color: s.badgeColor,
                fontSize: "11px",
                lineHeight: "18px",
                textAlign: "center",
              }}
            >
              {badge}
            </Box>
          )}
        </Box>
        {!opts?.noKids && expandable && isOpen && (
          <Box sx={{ display: "flex", flexDirection: "column" }}>
            {/* children 守卫：lazyEnabled 时 expandable 含「无 children 非叶子」，窗口期内 children 仍 undefined → 无守卫必崩 */}
            {node.children?.map((child, i) => renderNode(child, `${key}-${i}`, level + 1, `${path}/${String(child.label ?? "")}`))}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box sx={s.outer}>
      {virtualOn ? (
        <Box ref={win.scrollRef} onScroll={win.onScroll} sx={{ width: "100%", height: "100%", overflowY: "auto", overflowX: "hidden" }}>
          <Box sx={{ height: `${win.slice.padTop}px`, flexShrink: 0 }} />
          {win.visible.map((r) => renderNode(r.node, r.key, r.level, r.path, { noKids: true }))}
          <Box sx={{ height: `${win.slice.padBottom}px`, flexShrink: 0 }} />
        </Box>
      ) : data.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : (
        data.map((node, i) => renderNode(node, `${i}`, 0, String(node.label ?? "")))
      )}
    </Box>
  );
}

/* ══════════════════════════════════════════════
 * tree-rich 富文本树（节点 + 描述项）
 * ══════════════════════════════════════════════ */
export function TreeRichRenderer(props: ComponentRendererProps) {
  const { s, data, expanded, selected, setSelected, canExpand, toggle, fireNodeAction, linkedPath, reportNodePath, mode, lazyEnabled } = useTreeBase(props);
  const { virtualOn, vRowH, overscan } = virtualOpts(props.config as unknown as Record<string, unknown>);
  const flatRows = flattenVisibleRows(data, expanded, lazyEnabled);
  // 变高窗口化：描述项块高可确定（虚拟态 CSS 强制 desc 行高 18px）→ heights 前缀和切片，
  // 与发布端 __hOf 同口径（ROW_H + n*(竖排?37:18) + (n-1)*descGap + 6）
  const descColumns = props.config.descColumns === true;
  const richHeights = virtualOn
    ? flatRows.map((r) => {
        const n = nodeRichDescs(r.node).length;
        return n ? vRowH + n * (descColumns ? 37 : 18) + (n - 1) * s.descGap + 6 : vRowH;
      })
    : undefined;
  const win = useTreeWindowing({ rows: flatRows, rowH: vRowH, overscan, heights: richHeights });

  // path = label 路径（"父/子/孙"），与属性面板 TreeListEditor 同口径 —— 联动的桥梁
  const renderNode = (node: TreeNodeModel, key: string, level: number, path: string, opts?: { noKids?: boolean }): React.ReactNode => {
    const expandable = canExpand(node);
    const isOpen = expanded.has(key);
    const isSel = selected === key;
    const descs = nodeRichDescs(node);
    // 行交互统一入口：描述项块与行共用（发布端点击域已放宽到 -node，两端同口径）
    const onRowClick = () => {
      if (s.disabled) return;
      setSelected(key);
      reportNodePath(path);
      // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
      if (fireNodeAction(node, key)) return;
      if (expandable) toggle(node, key);
    };

    return (
      <Box key={key} sx={{ display: "flex", flexDirection: "column" }}>
        <Box
          onClick={onRowClick}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            padding: "3px 6px",
            marginLeft: `${level * s.indent}px`,
            cursor: s.disabled ? "default" : "pointer",
            borderRadius: `${s.radius}px`,
            backgroundColor: isSel ? s.activeBg : "transparent",
            "&:hover": s.disabled ? {} : { backgroundColor: isSel ? s.activeBg : s.hoverBg },
            userSelect: "none",
            // 虚拟态：行高固定（占位计算的前提）
            ...(virtualOn ? { height: `${vRowH}px`, boxSizing: "border-box" } : {}),
            // 面板→画布联动高亮环：仅编辑态出现
            ...(mode === "edit" && linkedPath === path ? linkedNodeRing(s.activeColor) : {}),
          }}
        >
          {expandable && s.showIcon ? (
            <Arrow open={isOpen} color={s.iconColor} />
          ) : (
            <Box component="span" sx={{ display: "inline-flex", width: "14px", flexShrink: 0 }} />
          )}
          {/* rich 节点图标（2026-10-26）：数据配了 icon/menuIcon 才渲染（裸图标）；与发布端同判据 */}
          {(() => {
            const iconName = nodeIconName(node);
            if (!iconName) return null;
            return (
              <Box
                component="span"
                sx={{
                  display: "inline-flex",
                  flexShrink: 0,
                  width: `${s.nodeIconSize}px`,
                  color: isSel ? s.activeColor : s.iconColor,
                }}
              >
                {resolveIcon(iconName, "circle", s.nodeIconSize)}
              </Box>
            );
          })()}
          <Box
            component="span"
            sx={{
              flex: 1,
              minWidth: 0,
              fontSize: `${s.fontSize}px`,
              color: isSel ? s.activeColor : s.textColor,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {node.label}
          </Box>
        </Box>
        {/* 描述项：值统一用 String()，对象走 label/name 兜底，不出 [object Object]；点击与行交互同口径 */}
        {descs.length > 0 && (
          <Box
            onClick={onRowClick}
            sx={{
              display: "flex",
              flexDirection: "column",
              gap: `${s.descGap}px`,
              marginLeft: `${level * s.indent + 20}px`,
              padding: "2px 0 4px",
              cursor: s.disabled ? "default" : "pointer",
            }}
          >
            {descs.map((d, i) => (
              <Box
                key={i}
                sx={{
                  display: "flex",
                  gap: "6px",
                  fontSize: `${Math.max(10, s.fontSize - 2)}px`,
                  ...(descColumns ? { flexDirection: "column", gap: "1px" } : {}),
                }}
              >
                {d.label && (
                  <Box
                    component="span"
                    sx={{
                      color: s.descLabelColor,
                      flexShrink: 0,
                      // 虚拟态：行高强制确定（块高参与占位计算）
                      ...(virtualOn ? { height: "18px", lineHeight: "18px" } : {}),
                    }}
                  >
                    {d.label}
                  </Box>
                )}
                <Box
                  component="span"
                  sx={{
                    color: s.descValueColor,
                    minWidth: 0,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    // 虚拟态：行高强制确定（块高参与占位计算）
                    ...(virtualOn ? { height: "18px", lineHeight: "18px" } : {}),
                  }}
                >
                  {d.value}
                </Box>
              </Box>
            ))}
          </Box>
        )}
        {!opts?.noKids && expandable && isOpen && (
          <Box sx={{ display: "flex", flexDirection: "column" }}>
            {/* children 守卫：lazyEnabled 时 expandable 含「无 children 非叶子」，窗口期内 children 仍 undefined → 无守卫必崩 */}
            {node.children?.map((child, i) => renderNode(child, `${key}-${i}`, level + 1, `${path}/${String(child.label ?? "")}`))}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box sx={s.outer}>
      {virtualOn ? (
        <Box ref={win.scrollRef} onScroll={win.onScroll} sx={{ width: "100%", height: "100%", overflowY: "auto", overflowX: "hidden" }}>
          <Box sx={{ height: `${win.slice.padTop}px`, flexShrink: 0 }} />
          {win.visible.map((r) => renderNode(r.node, r.key, r.level, r.path, { noKids: true }))}
          <Box sx={{ height: `${win.slice.padBottom}px`, flexShrink: 0 }} />
        </Box>
      ) : data.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : (
        data.map((node, i) => renderNode(node, `${i}`, 0, String(node.label ?? "")))
      )}
    </Box>
  );
}
