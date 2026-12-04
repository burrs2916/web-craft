import i18n from "../../core/i18n";
import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useLinkedNodePath, linkedNodeRing } from "./treeNodeLinkage";
import { useEditorStore } from "../../store/editorStore";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import {
  collectBranchKeys,
  collectKeysByLevel,
  collectMatchedKeys,
  filterTreeNodes,
  type TreeNodeModel,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";

/**
 * 树形控件·搜索过滤树（tree-search）编辑区渲染器
 *
 * 与基础树 tree 同构，差异在**搜索层**：
 *  - 顶部内置搜索框，输入即过滤（filterTreeNodes：命中项保留整棵子树、
 *    父链保留、无关分支剪掉）
 *  - 自动展开到命中项（collectMatchedKeys），命中父链也展开，避免"命中了却看不到"
 *  - 命中文字用高亮色标出
 *
 * 过滤/命中判定全部走数据层 filterTreeNodes + collectMatchedKeys（与发布端同口径）。
 * 取数 / 懒加载走共享 `useTreeLazyLoad`；本渲染器保留自己的展开集合（搜索自动展开 ∪ 手动），
 * 仅在展开懒加载节点时调用 hook 的 loadChildren。
 */
export function TreeSearchRenderer(props: ComponentRendererProps) {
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

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  const { nodes: data, loadChildren, isLoading, isFailed, lazyEnabled } =
    useTreeLazyLoad({ config, expandLevel, disabled });

  const [keyword, setKeyword] = useState("");
  const [selected, setSelected] = useState("");

  const filtered = useMemo(() => filterTreeNodes(data, keyword), [data, keyword]);
  const kw = keyword.trim().toLowerCase();
  const hitKeys = useMemo(() => new Set(collectMatchedKeys(data, kw)), [data, kw]);

  /** 搜索时展开到命中；无搜索时按 defaultExpandLevel */
  const defaultExpanded = useMemo(() => {
    if (kw) return hitKeys;
    return new Set<string>(expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel));
  }, [kw, hitKeys, data, expandLevel]);

  const [manualExpanded, setManualExpanded] = useState<Set<string>>(new Set());
  useEffect(() => setManualExpanded(new Set()), [keyword]);

  const expanded = useMemo(() => {
    if (kw) return defaultExpanded;
    const merged = new Set(manualExpanded);
    defaultExpanded.forEach((k) => merged.add(k));
    return merged;
  }, [kw, defaultExpanded, manualExpanded]);

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  const canExpand = (node: TreeNodeModel) =>
    (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);

  const toggleExpand = (key: string) => {
    if (disabled) return;
    setManualExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // 键盘导航焦点：与「单选高亮」解耦 —— 焦点走 aria-activedescendant（容器 tabindex=0），
  // 选中走 is-selected（单一）。搜索树键盘模型：方向键移焦点、Enter/Space 触发点击同判据。
  const [focused, setFocused] = useState<string>("");

  // 键盘导航：当前「可见」节点的扁平表（基于 filtered + expanded 推导），带 key / path。
  // path 与 renderNode 同口径（根 = label，子 = "父/子"），供焦点自报给属性面板联动。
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
    walk(filtered, "", "");
    return out;
  }, [filtered, expanded, lazyEnabled]);

  // 键盘导航（ARIA tree 模式，对齐基础树/多选树）：方向键移焦点、Enter/Space 触发点击同判据
  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || visibleList.length === 0) return;
    const cur = visibleList.findIndex((r) => r.key === focused);
    const clamp = (n: number) => Math.max(0, Math.min(visibleList.length - 1, n));
    const focusAt = (n: number) => {
      const row = visibleList[clamp(n)];
      setFocused(row.key);
      reportNodePath(row.path); // 焦点自报：面板树编辑器据此定位/高亮
    };
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); focusAt(cur + 1); break;
      case "ArrowUp": e.preventDefault(); focusAt(cur - 1); break;
      case "ArrowRight": {
        e.preventDefault();
        const row = cur >= 0 ? visibleList[cur] : null;
        // 展开与点击/Enter 同判据：折叠分支 → 展开 + 按需拉子层（loadChildren 自带 needsLazyLoad 守卫，非懒节点 no-op）
        if (row && row.hasChildren && !expanded.has(row.key)) {
          toggleExpand(row.key);
          if (lazyEnabled) loadChildren(row.node, row.key);
        }
        else focusAt(cur + 1); // 已展开 → 进入下一项
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        const row = cur >= 0 ? visibleList[cur] : null;
        if (row && row.hasChildren && expanded.has(row.key)) toggleExpand(row.key);
        else focusAt(cur - 1); // 已折叠 → 回到上一项（扁平序即父）
        break;
      }
      case "Enter":
      case " ": {
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        const row = visibleList[cur];
        // 与鼠标点击同判据：选中 → 自报 → 独占动作 → 展开/懒加载
        setSelected(row.key);
        setFocused(row.key);
        reportNodePath(row.path);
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
    // 搜索时强制展开命中路径；非搜索时按"用户手动展开 ∪ 默认展开"
    const isExpanded = expanded.has(key);
    const isSelected = selected === key;
    const isHit = kw ? hitKeys.has(key) && node.label.toLowerCase().includes(kw) : false;
    // 连接线几何常量（与 codegen tree-search.ts 同口径，lbl 锚定纯 CSS）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心：padding-left 6 + 箭头宽 16 的一半 8 = 14；indent<14 退化到行左缘）；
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
            setFocused(key);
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
            padding: "3px 6px",
            marginLeft: `${level * s.indent}px`,
            height: s.rowHeight > 0 ? `${s.rowHeight}px` : undefined,
            cursor: disabled ? "default" : "pointer",
            borderRadius: `${s.radius}px`,
            backgroundColor: isHit ? s.hitBg : isSelected ? s.activeBg : "transparent",
            "&:hover": disabled
              ? {}
              : { backgroundColor: isHit ? s.hitBg : isSelected ? s.activeBg : s.hoverBg },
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
            // 面板→画布联动高亮环：与搜索命中/选中态解耦，仅编辑态出现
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
              color: isHit ? s.hitColor : isSelected ? s.activeColor : s.textColor,
              fontWeight: isHit ? 600 : 400,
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
              {i18n.t(`editor:TreeSearchRenderer.t_2`)}
            </Box>
          )}
          {!isLoading(key) && isFailed(key) && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
              {i18n.t(`editor:TreeSearchRenderer.t_3`)}
            </Box>
          )}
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
      sx={{ ...s.outer, display: "flex", flexDirection: "column" }}
      role="tree"
      tabIndex={0}
      onKeyDown={onTreeKeyDown}
      aria-activedescendant={componentId && focused ? `${componentId}-node-${focused}` : undefined}
    >
      {/* 搜索框：始终显示（这是本类型的存在意义） */}
      <Box
        component="input"
        value={keyword}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setKeyword(e.target.value)}
        placeholder={s.searchPlaceholder}
        disabled={disabled}
        sx={{
          width: "100%",
          boxSizing: "border-box",
          marginBottom: "6px",
          padding: "4px 8px",
          fontSize: `${Math.max(11, s.fontSize - 1)}px`,
          color: s.textColor,
          backgroundColor: s.searchBg,
          border: `1px solid ${s.searchBorder}`,
          borderRadius: `${s.radius}px`,
          outline: "none",
          userSelect: "text",
        }}
      />
      {filtered.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {kw ? (config.noMatchText ? String(config.noMatchText) : i18n.t("editor:TreeSearchRenderer.s_1")) : s.emptyText}
        </Box>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
          {filtered.map((node, i) => renderNode(node, `${i}`, 0, String(node.label ?? ""), i === filtered.length - 1))}
        </Box>
      )}
    </Box>
  );
}
