import i18n from "../../core/i18n";
import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { useTreeWindowing } from "../hooks/useTreeWindowing";
import {
  cascadeCheck,
  hasCheckedDescendant,
  type TreeNodeModel,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useLinkedNodePath, linkedNodeRing } from "./treeNodeLinkage";
import { useEditorStore } from "../../store/editorStore";

/**
 * 树形控件·复选框树（tree-checkbox）编辑区渲染器
 *
 * 与基础树 `tree` 同构（共享数据层 tableData/tree + 样式层 resolveTreeStyle + 取数/懒加载 useTreeLazyLoad），
 * 差异只在**勾选模型**：
 *  - 基础树：单选，选中集合是"一个 key"
 *  - 复选框树：勾选集合 checked: Set<string>，**父子级联**
 *    · 勾父 → 铺满全部后代（cascadeCheck）
 *    · 勾子 → 父自动成全选；部分勾 → 父呈**半选**（indeterminate）
 *
 * 键路径口径与展开集合完全一致（根 "0"，子 "0-2"），与数据层 collectBranchKeys 同源。
 * 状态铁律同基础树：展开/勾选/半选全部由 React state 承载，不写 DOM inline。
 *
 * 2026-10-13 家族对齐（以 tree-multiple 为参照）：
 *  - 勾选行视觉：全勾行 activeBg 底色 + 文字/图标 activeColor（半选行 halfBg），hover 不掉底色；
 *  - 懒加载行内提示：isLoading/isFailed → 「加载中…/加载失败」（发布端 hint 早已存在，此处补编辑端观感）；
 *  - 节点联动**自报通道**：见下方 reportNodePath 注释（刻意不走画布 capture 的 data-node-path）。
 */
export function TreeCheckboxRenderer(props: ComponentRendererProps) {
  const { config, componentId, mode } = props;
  const s = resolveTreeStyle(config);
  const disabled = s.disabled;

  // 节点动作：判据与派发收敛在共享 hook（与基础树 tree 同源口径，独占规则一致）
  // ⚠️ 必须传完整 props：hook 用 props.componentId 派发 node-click，
  //   传 { config } 会丢 componentId → emitComponentEvent(undefined,…) → 事件 tab 绑定静默失效。
  const fireNodeAction = useTreeNodeAction(props);

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  const { nodes: data, expanded, toggle, isLoading, isFailed, lazyEnabled } =
    useTreeLazyLoad({ config, expandLevel, disabled });

  const defaultChecked = useMemo(() => {
    const raw = String(config.defaultCheckedKeys ?? "");
    return new Set<string>(raw.split(",").map((k) => k.trim()).filter(Boolean));
  }, [config.defaultCheckedKeys]);

  const [checked, setChecked] = useState<Set<string>>(defaultChecked);

  useEffect(() => setChecked(defaultChecked), [defaultChecked]);

  // 画布↔面板节点互选（自报通道，2026-10-13）：
  // 编辑态点击行/勾选盒时把 label 路径写进 store，面板树编辑器据此定位/高亮；
  // 反向（面板点节点）经 useLinkedNodePath 读回，画高亮环。
  // ⚠️ 刻意**不走**画布 capture 的 data-node-path 通道：那条会 preventDefault+stopPropagation
  //   接管点击，复选框树编辑态的勾选/展开会被整体封死（EditorCanvasComponent 捕获预警的场景），
  //   故本变体用「自报 + 不拦截」——点击行为分毫不变，联动照常。
  const linkedPath = useLinkedNodePath(componentId);
  const selectTreeNode = useEditorStore((st) => st.selectTreeNode);
  const reportNodePath = (path: string) => {
    if (mode === "edit" && componentId) selectTreeNode(componentId, path);
  };

  // 键盘导航焦点：与「勾选集合」解耦 —— 焦点走 aria-activedescendant（容器 tabindex=0），
  // 勾选态走 is-checked（可级联）。复选框树键盘模型：方向键移焦点、Enter/Space 级联勾选（对齐基础树/多选树）。
  const [focused, setFocused] = useState<string>("");

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  // ⚠️ 必须定义在 visibleList useMemo 之前：useMemo 回调渲染时同步执行，回调内调 canExpand；
  //    const 定义在后 = TDZ（ReferenceError: Cannot access 'canExpand' before initialization），
  //    编辑态一挂载即崩（CanvasErrorBoundary 全树报错）。2026-10-14 踩坑修复（对齐 TreeSearchRenderer 顺序）。
  const canExpand = (node: TreeNodeModel) =>
    (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);

  // 键盘导航：当前「可见」节点的扁平表（基于 data + expanded 推导），带 key / level / path（虚拟滚动切片需要 level 算缩进与连接线）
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

  // 键盘导航（ARIA tree 模式，对齐基础树 onTreeKeyDown）：方向键移焦点+展开，Enter/Space 级联勾选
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
        // 复选框树主键语义：Enter/Space = 级联勾选（与点击复选框盒同判据），而非仅展开
        toggleCheck(row.key, !checked.has(row.key));
        reportNodePath(row.path);
        break;
      }
      default:
        break;
    }
  };

  const toggleCheck = (key: string, want: boolean) => {
    if (disabled) return;
    setChecked((prev) => cascadeCheck(data, key, want, prev));
  };

  /** 行（lbl）渲染 —— 虚拟/嵌套两用：fixedH 传入时固定行高 + border-box（窗口化占位数学必需） */
  const renderLbl = (node: TreeNodeModel, key: string, level: number, path: string, opts?: { fixedH?: number; isLast?: boolean }): React.ReactNode => {
    const isLast = opts?.isLast === true;
    const expandable = canExpand(node);
    const isExpanded = expanded.has(key);
    const isChecked = checked.has(key);
    const isHalf = !isChecked && hasCheckedDescendant(checked, key);
    // 连接线几何常量（与 codegen tree-checkbox.ts 同口径，复选框树专用，lbl 锚定纯 CSS）：
    // RAIL=竖轨相对行左缘的 x = 复选框左缘（lbl padding-left 6 = PAD）——虚拟滚动不渲染连接线（与发布端同口径，窗口化按独立行渲染画不出跨行连续线）
    const PAD = 6;
    const RAIL = Math.min(PAD, s.indent);
    const lineOn = s.showLine && level > 0 && !virtualOn;

    return (
      <Box
        id={componentId ? `${componentId}-node-${key}` : undefined}
        role="treeitem"
        aria-expanded={expandable ? isExpanded : undefined}
        aria-selected={isChecked}
        className={lineOn ? `is-child${isLast ? " is-last" : ""}` : undefined}
        onClick={() => {
          if (disabled) return;
          setFocused(key);
          reportNodePath(path);
          // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠（与基础树、发布端同口径）
          if (fireNodeAction(node, key)) return;
          if (expandable) toggle(node, key);
        }}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "4px",
          padding: `3px ${PAD}px`,
          marginLeft: `${level * s.indent}px`,
          height: opts?.fixedH != null ? `${opts.fixedH}px` : s.rowHeight > 0 ? `${s.rowHeight}px` : undefined,
          boxSizing: opts?.fixedH != null ? "border-box" : undefined,
          cursor: disabled ? "default" : "pointer",
          borderRadius: `${s.radius}px`,
          // 勾选行视觉（与 tree-multiple 同口径）：全勾=activeBg，半选=halfBg，hover 不掉底色
          backgroundColor: isChecked ? s.activeBg : isHalf ? s.halfBg : "transparent",
          "&:hover": disabled ? {} : { backgroundColor: isChecked ? s.activeBg : isHalf ? s.halfBg : s.hoverBg },
          userSelect: "none",
          position: "relative",
          zIndex: 1,
          // 连接线：横 tick（::after）仍锚定 .lbl.is-child（行心经父导轨连到复选框左缘）；虚拟滚动关连接线
          "&.is-child::after": lineOn ? {
            content: '""',
            position: "absolute",
            left: `${RAIL - s.indent}px`,
            top: "50%",
            width: `${s.indent + PAD - RAIL}px`,
            height: "1px",
            backgroundColor: s.lineColor,
            pointerEvents: "none",
            zIndex: -1,
          } : undefined,
          // 面板→画布联动高亮环：与勾选语义解耦，仅编辑态出现
          ...(mode === "edit" && linkedPath === path ? linkedNodeRing(s.activeColor) : {}),
        }}
      >
        {/* 复选框：点击不触发折叠（stopPropagation），独立处理勾选 */}
        <Box
          component="span"
          onClick={(e: React.MouseEvent) => {
            e.stopPropagation();
            toggleCheck(key, !isChecked);
            reportNodePath(path);
          }}
          sx={{
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: `${s.checkSize}px`,
            height: `${s.checkSize}px`,
            borderRadius: "2px",
            border: `1px solid ${isChecked || isHalf ? s.checkActive : s.checkBorder}`,
            backgroundColor: isChecked ? s.checkActive : isHalf ? s.checkIndeterminate : "transparent",
            cursor: disabled ? "default" : "pointer",
            lineHeight: 0,
          }}
        >
          {/* 全选=对勾；半选=横杠（SVG，与共享内核 indeterminate 语义一致） */}
          {isChecked && (
            <svg width={s.checkSize * 0.8} height={s.checkSize * 0.8} viewBox="0 0 24 24">
              <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill={s.checkActive} />
            </svg>
          )}
          {!isChecked && isHalf && (
            <svg width={s.checkSize * 0.8} height={s.checkSize * 0.8} viewBox="0 0 24 24">
              <rect x="5" y="11" width="14" height="2" fill="#fff" />
            </svg>
          )}
        </Box>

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
        {/* 连接线下行短轨（stub）：虚拟滚动关连接线 → 不渲染 */}
        {lineOn && expandable && isExpanded && (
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
              color: isChecked ? s.activeColor : s.iconColor,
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
            // 勾选行文字变色（与 tree-multiple / 基础树同口径）
            color: isChecked ? s.activeColor : s.textColor,
            lineHeight: 1.4,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {node.label}
        </Box>
        {/* 懒加载行内提示（与 tree-multiple 同文案；发布端 -hint 早已存在，此处补编辑端观感） */}
        {isLoading(key) && (
          <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.loadingColor }}>
            {i18n.t(`editor:TreeCheckboxRenderer.t_1`)}
          </Box>
        )}
        {!isLoading(key) && isFailed(key) && (
          <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
            {i18n.t(`editor:TreeCheckboxRenderer.t_2`)}
          </Box>
        )}
      </Box>
    );
  };

  const renderNode = (node: TreeNodeModel, key: string, level: number, path: string, isLast = false): React.ReactNode => {
    const expandable = canExpand(node);
    const isExpanded = expanded.has(key);
    // 连接线几何常量（与 codegen tree-checkbox.ts 同口径，复选框树专用，lbl 锚定纯 CSS）
    // RAIL=竖轨相对行左缘的 x = 复选框左缘（lbl padding-left 6 = PAD）；虚拟滚动走 renderLbl 不进此包裹层
    const PAD = 6;
    const RAIL = Math.min(PAD, s.indent);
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
        </>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
          {data.map((node, i) => renderNode(node, `${i}`, 0, String(node.label ?? ""), i === data.length - 1))}
        </Box>
      )}
    </Box>
  );
}
