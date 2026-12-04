import i18n from "../../core/i18n";
import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useEditorStore } from "../../store/editorStore";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { useTreeWindowing } from "../hooks/useTreeWindowing";
import { useTreeNodeAction } from "./useTreeNodeAction";
import {
  collectBranchKeys,
  collectKeysByLevel,
  isOnSelectedPath,
  menuHref,
  nodeBadgeText,
  type MenuItem,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { resolveIcon } from "../plugins/IconResolver";

/**
 * 树形控件·导航菜单（tree-menu）编辑区渲染器
 *
 * 后台系统侧边栏形态：分组标题 + 可折叠项 + 图标 + 链接跳转。
 *
 * 与普通树的三点差异（内核见 data/tableData/tree）：
 *  1. **选中路径高亮**：选中子项时祖先链一起高亮（isOnSelectedPath）
 *  2. **图标**：菜单项带 icon（Material 名）
 *  3. **链接**：配了 href 就跳转；没配只切选中
 */
export function TreeMenuRenderer(props: ComponentRendererProps) {
  const { config, componentId, mode } = props;
  const s = resolveTreeStyle(config);
  const disabled = s.disabled;
  const openNewTab = config.openNewTab === true;
  // 树节点联动：编辑态下选中节点以 store 为准（属性面板 ↔ 画布互选）；预览态保持本地选中态
  const storeSelectedPath = useEditorStore((st) =>
    componentId ? (st.selectedTreeNodes?.[componentId] ?? "") : "",
  );
  // 节点联动自报（与基础树/多选树/复选框树同口径）：刻意不标 data-node-path ——
  // 画布 onClickCapture 会对带该属性的元素 preventDefault+stopPropagation，把行内
  // onClick（选中/展开/懒加载）整个掐断；本组件编辑态高亮读 store，移除后必须自报。
  const selectTreeNode = useEditorStore((st) => st.selectTreeNode);
  const reportNodePath = (path: string) => {
    if (mode === "edit" && componentId) selectTreeNode(componentId, path);
  };
  // 节点动作（href 跳转 / action 派发）：判据与派发收敛到共享 hook，判据 resolveNodeAction 与发布端同源
  const fireNodeAction = useTreeNodeAction(props);

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  // 取数 / 展开 / 懒加载状态机下沉到共享 useTreeLazyLoad（15 个树变体共用，与发布端同口径）。
  // 菜单树保留自身 expanded（选中路径高亮 + 键盘导航依赖它），展开懒节点时触发 loadChildren。
  const { nodes: sourceNodes, origin, lazyEnabled, loadChildren, isLoading, isFailed, retry } = useTreeLazyLoad({ config, expandLevel, disabled });
  const data = sourceNodes as MenuItem[];
  const [expanded, setExpanded] = useState<Set<string>>(() =>
    new Set(expandLevel >= 99 ? collectBranchKeys(origin) : collectKeysByLevel(origin, expandLevel)),
  );
  useEffect(() => {
    setExpanded(
      new Set(expandLevel >= 99 ? collectBranchKeys(origin) : collectKeysByLevel(origin, expandLevel)),
    );
  }, [origin, expandLevel]);

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  const canExpand = (item: MenuItem) =>
    (item.children?.length ?? 0) > 0 || (lazyEnabled && !item.isLeaf);

  const [selected, setSelected] = useState(String(config.defaultSelected ?? ""));

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // ─── 键盘导航（ARIA tree 模式样板）───
  // aria-activedescendant 方案：焦点恒在容器，节点不进 Tab 序。可见行按展开后的扁平顺序推导。
  const visibleList = useMemo(() => {
    const out: { item: MenuItem; key: string; hasChildren: boolean; path: string; level: number; isLast: boolean }[] = [];
    const walk = (list: MenuItem[], parentKey: string, parentPath: string, level: number) => {
      list.forEach((item, i) => {
        const key = parentKey ? `${parentKey}-${i}` : `${i}`;
        const hasChildren = canExpand(item);
        const path = parentPath ? `${parentPath}/${String(item.label ?? "")}` : String(item.label ?? "");
        out.push({ item, key, hasChildren, path, level, isLast: i === list.length - 1 });
        // children 守卫：lazyEnabled 时 hasChildren 含「无 children 非叶子」，窗口期内 children 仍 undefined → 无守卫必崩
        if (hasChildren && expanded.has(key) && item.children) walk(item.children as MenuItem[], key, path, level + 1);
      });
    };
    walk(data, "", "", 0);
    return out;
  }, [data, expanded, lazyEnabled]);

  // ─── 虚拟滚动（树家族通用属性）───
  // 菜单行高就是 itemHeight（常驻配置）→ 不挂第二个行高字段，虚拟态把 min-height 升格为固定 height
  const virtualOn = config.virtual === true;
  const overscan = Number(config.overscan ?? 3);
  const win = useTreeWindowing({ rows: visibleList, rowH: s.itemHeight, overscan });

  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || visibleList.length === 0) return;
    const cur = visibleList.findIndex((r) => r.key === selected);
    const clamp = (n: number) => Math.max(0, Math.min(visibleList.length - 1, n));
    // 键盘移动同样自报：编辑态高亮读 store（本地 selected 不被读取），不自报=键盘导航无视觉反馈
    const move = (n: number) => {
      const idx = clamp(n);
      const row = visibleList[idx];
      setSelected(row.key);
      reportNodePath(row.path);
      if (virtualOn) win.ensureVisible(idx); // 虚拟态：焦点行滚进视口
    };
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); move(cur + 1); break;
      case "ArrowUp": e.preventDefault(); move(cur - 1); break;
      case "ArrowRight": {
        e.preventDefault();
        const row = visibleList[clamp(cur)];
        if (row.hasChildren && !expanded.has(row.key)) {
          toggleExpand(row.key);
          if (lazyEnabled) loadChildren(row.item, row.key);
        } else move(cur + 1);
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        const row = visibleList[clamp(cur)];
        if (row.hasChildren && expanded.has(row.key)) toggleExpand(row.key);
        else move(cur - 1);
        break;
      }
      case "Enter":
      case " ": {
        e.preventDefault();
        const row = visibleList[clamp(cur)];
        setSelected(row.key);
        reportNodePath(row.path);
        if (fireNodeAction(row.item, row.key)) return; // 独占：带动作只执行动作
        if (row.hasChildren) {
          toggleExpand(row.key);
          if (lazyEnabled) loadChildren(row.item, row.key);
        }
        break;
      }
      default:
        break;
    }
  };

  const onItemClick = (item: MenuItem, key: string, path: string) => {
    if (disabled) return;
    // 失败态：点击重试（重试优先级高于节点动作/展开 —— 用户明确要的是"再试一次"）
    if (isFailed(key)) {
      retry(item, key);
      return;
    }
    // 节点动作（href 跳转 / action 派发）：判据与派发收敛到共享 hook（resolveNodeAction 与发布端同源）。
    // 编辑区有意差异（与其余 9 树一致）：link 模式**不真导航**——真跳转会离开编辑器/预览窗；
    // 只派发 webcraft:tree-node-click 让宿主页面决定（detail 已带 href/blank）。
    // 曾在此 window.location 真跳转 + 只看组件级 openNewTab，是全族唯二的漂移点，已收口。
    if (fireNodeAction(item, key)) return; // 独占：带动作的节点只执行动作，不连带展开折叠
    setSelected(key);
    reportNodePath(path); // 编辑态高亮读 store：自报后面板/画布联动才生效
    // 无动作：可展开则折叠/展开并触发懒加载，否则仅选中
    if (canExpand(item)) {
      toggleExpand(key);
      // 懒加载节点：展开时按需拉子层（loadChildren 自带 needsLazyLoad 守卫，非懒节点 no-op）
      if (lazyEnabled) loadChildren(item, key);
    }
  };

  // path = label 路径（"父/子/孙"），与属性面板 TreeListEditor 的节点路径同一口径 —— 联动的桥梁
  const renderItem = (item: MenuItem, key: string, level: number, path: string, opts?: { noKids?: boolean; isLast?: boolean }): React.ReactNode => {
    const hasChildren = canExpand(item);
    const isOpen = expanded.has(key);
    const isLoadingThis = isLoading(key);
    const isFailedThis = isFailed(key);
    // 选中路径高亮：自身或祖先链上都高亮。
    // 编辑态选中来自 store（label 路径），祖先链判断直接用前缀匹配；预览态沿用原 key 口径
    const onPath = mode === "edit"
      ? (storeSelectedPath === path || storeSelectedPath.startsWith(`${path}/`))
      : isOnSelectedPath(key, selected);
    const isActive = mode === "edit" ? storeSelectedPath === path : selected === key;
    const href = menuHref(item);
    const isGroup = config.showGroups === true && level === 0;
    // 缩进连接线（侧边栏层级引导线，与发布端同款几何）
    const showLine = s.showLine === true;
    // 徽标：菜单项右侧计数（badge 字段，超上限 99+，可设告警阈值分档），与发布端同口径
    const badge = nodeBadgeText(item, s.badgeMax);
    const rawBadge = typeof item.badge === "number" ? item.badge : Number(item.badge);
    const badgeBgColor =
      s.badgeWarnAt > 0 && Number.isFinite(rawBadge) && rawBadge >= s.badgeWarnAt
        ? s.badgeWarnColor
        : typeof item.badgeColor === "string" && item.badgeColor
        ? item.badgeColor
        : s.badgeBg;

    return (
      <Box key={key} sx={{ display: "flex", flexDirection: "column" }}>
        <Box
          id={componentId ? `${componentId}-node-${key}` : undefined}
          role="treeitem"
          className={showLine && level > 0 ? (opts?.isLast ? "is-sub is-last" : "is-sub") : undefined}
          style={showLine && level > 0 ? ({ "--rail": `${10 + (level - 1) * s.indent + Math.min(14, s.indent)}px` } as React.CSSProperties) : undefined}
          aria-expanded={hasChildren ? isOpen : undefined}
          aria-selected={isActive}
          onClick={(e: React.MouseEvent) => {
            // 锚点默认导航由事件派发接管（宿主决定怎么开），否则会双跳转/整页带离
            if (href) e.preventDefault();
            onItemClick(item, key, path);
          }}
          component={href ? "a" : "div"}
          {...(href ? { href, target: item.target === "_blank" ? "_blank" : (item.target === "_self" ? undefined : (openNewTab ? "_blank" : undefined)), rel: "noopener" } : {})}
          sx={{
            display: "flex",
            alignItems: "center",
            // 行内间距（箭头/图标/文字之间）：与基础树家族标准一致 4px；
            // 侧边栏菜单行前缀 = 10px 左边距 + 14px 箭头位 + 4px + 16px 图标 + 4px = 顶级文字落在 48px
            gap: "4px",
            // 虚拟态：min-height 升格为固定 height（高度参与占位计算必须可确定）
            ...(virtualOn ? { height: `${s.itemHeight}px` } : { minHeight: `${s.itemHeight}px` }),
            padding: `0 10px 0 ${10 + level * s.indent}px`,
            boxSizing: "border-box",
            cursor: disabled ? "default" : "pointer",
            textDecoration: "none",
            color: isGroup ? s.groupColor : isActive ? s.activeColor : s.textColor,
            fontSize: `${s.fontSize}px`,
            fontWeight: isGroup || isActive ? 600 : 400,
            backgroundColor: isActive ? s.activeBg : "transparent",
            // 祖先链保持轻微高亮（后台侧边栏通用观感）
            boxShadow: onPath && !isActive ? `inset 2px 0 0 ${s.activeColor}` : "none",
            "&:hover": disabled ? {} : { backgroundColor: isActive ? s.activeBg : s.hoverBg },
            userSelect: "none",
            // 缩进连接线（侧边栏层级引导线）：与发布端同款几何，仅 showLine 且子级才生效。
            // 门控条件注入 —— 老实例无 showLine 键，此段 CSS 零注入，产物逐字节不变。
            ...(showLine
              ? {
                  "&.is-sub": {
                    position: "relative",
                    "&::before": {
                      content: '""',
                      position: "absolute",
                      left: "var(--rail)",
                      top: 0,
                      bottom: 0,
                      width: "1px",
                      backgroundColor: s.treeLineColor,
                      pointerEvents: "none",
                    },
                    "&::after": {
                      content: '""',
                      position: "absolute",
                      left: "var(--rail)",
                      top: "50%",
                      width: `${s.indent - Math.min(14, s.indent)}px`,
                      height: "1px",
                      backgroundColor: s.treeLineColor,
                      pointerEvents: "none",
                    },
                    // 末行：竖线只到横拐角中点（与发布端 is-last 同款几何）
                    "&.is-last::before": { bottom: "calc(50% + 1px)" },
                  },
                }
              : {}),
          }}
        >
          {hasChildren && s.showIcon ? (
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
          ) : (
            <Box component="span" sx={{ display: "inline-flex", width: "14px", flexShrink: 0 }} />
          )}
          {/* 菜单图标：数据里配了 menuIcon/icon 出真图标（MATERIAL 几何表，未知名回落实心点），否则留同宽占位保对齐 */}
          <Box
            component="span"
            sx={{
              display: "inline-flex",
              color: isActive ? s.activeColor : s.iconColor,
              flexShrink: 0,
              width: `${s.nodeIconSize}px`,
              lineHeight: 0,
            }}
          >
            {(item.menuIcon ?? item.icon)
              ? resolveIcon(String(item.menuIcon ?? item.icon).trim(), "circle", s.nodeIconSize)
              : null}
          </Box>
          <Box
            component="span"
            sx={{
              flex: 1,
              minWidth: 0,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {item.label}
          </Box>
          {/* 加载中 / 失败 状态提示（行内，不另起块） */}
          {isLoadingThis && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.loadingColor }}>
              {i18n.t(`editor:TreeMenuRenderer.t_1`)}
            </Box>
          )}
          {!isLoadingThis && isFailedThis && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
              {i18n.t(`editor:TreeMenuRenderer.t_2`)}
            </Box>
          )}
          {/* 徽标：菜单项右侧计数（flex:1 的标签把徽标推到行尾；无计数不渲染） */}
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
                backgroundColor: badgeBgColor,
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
        {!opts?.noKids && hasChildren && isOpen && (
          <Box sx={{ display: "flex", flexDirection: "column" }}>
            {/* children 守卫：lazyEnabled 时 hasChildren 含「无 children 非叶子」，窗口期内 children 仍 undefined → 无守卫必崩 */}
            {item.children?.map((child, i) =>
              renderItem(child as MenuItem, `${key}-${i}`, level + 1, `${path}/${String((child as MenuItem).label ?? "")}`, { isLast: i === (item.children!.length - 1) }),
            )}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box
      sx={{ width: "100%", height: "100%", overflowY: "auto", overflowX: "hidden" }}
      role="tree"
      tabIndex={0}
      onKeyDown={onTreeKeyDown}
      aria-activedescendant={componentId && selected ? `${componentId}-node-${selected}` : undefined}
      ref={virtualOn ? win.scrollRef : undefined}
      onScroll={virtualOn ? win.onScroll : undefined}
    >
      {virtualOn ? (
        <>
          <Box sx={{ height: `${win.slice.padTop}px`, flexShrink: 0 }} />
          {win.visible.map((r) => renderItem(r.item, r.key, r.level, r.path, { noKids: true, isLast: r.isLast }))}
          <Box sx={{ height: `${win.slice.padBottom}px`, flexShrink: 0 }} />
        </>
      ) : data.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : (
        data.map((item, i) => renderItem(item, `${i}`, 0, String(item.label ?? "")))
      )}
    </Box>
  );
}
