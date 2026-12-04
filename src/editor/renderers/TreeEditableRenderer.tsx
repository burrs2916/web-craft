import i18n from "../../core/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import {
  addTreeChild,
  collectBranchKeys,
  collectKeysByLevel,
  removeTreeNode,
  renameTreeNode,
  type TreeNodeModel,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";

/**
 * 树形控件·行内编辑树（tree-editable）编辑区渲染器
 *
 * 与基础树 tree 同构，差异在**可维护性**：
 *  - 双击节点 → 就地改名（Enter 确认 / Esc 取消 / 失焦提交）
 *  - 行尾「+」→ 给该节点加子节点（新增后直接进入编辑态）
 *  - 行尾「−」→ 删除该节点及其子树
 *  - 可开关：allowRename / allowAdd / allowDelete
 *
 * 所有变更走数据层**不可变纯函数**（renameTreeNode / addTreeChild / removeTreeNode），
 * 与发布端同一口径；编辑完的新树只落在**组件本地 state**（画布预览态），
 * 不回写用户 config —— 编辑器里试改不影响已配好的内容。
 */
export function TreeEditableRenderer({ config, componentId }: ComponentRendererProps) {
  const s = resolveTreeStyle(config);
  const disabled = s.disabled || config.editable === false;
  const allowRename = config.allowRename !== false;
  const allowAdd = config.allowAdd !== false;
  const allowDelete = config.allowDelete !== false;
  const newNodeLabel = String(config.newNodeLabel ?? i18n.t("editor:TreeEditableRenderer.s_1"));

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  // 取数 / 展开 / 懒加载状态机下沉到共享 useTreeLazyLoad（15 个树变体共用，与发布端同口径）。
  // 编辑树需要一份不受 lazy 合并影响的 origin 来播种并复位自身 expanded / 工作副本（避免展开触发 lazy 合并后 expanded 被重置→节点莫名折叠）。
  const { nodes: origin, lazyEnabled, loadChildren, isLoading, isFailed, retry } = useTreeLazyLoad({ config, expandLevel, disabled });
  // 可编辑树自己持有工作副本（编辑态）；数据源变化时重置
  const [nodes, setNodes] = useState<TreeNodeModel[]>(origin);
  useEffect(() => setNodes(origin), [origin]);

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    new Set(expandLevel >= 99 ? collectBranchKeys(origin) : collectKeysByLevel(origin, expandLevel)),
  );
  const [editingKey, setEditingKey] = useState<string>("");
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  const canExpand = (node: TreeNodeModel) =>
    (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);

  useEffect(() => {
    if (editingKey && inputRef.current) inputRef.current.focus();
  }, [editingKey]);

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const startEdit = (key: string, current: string) => {
    if (disabled || !allowRename) return;
    setEditingKey(key);
    setDraft(current);
  };

  // 键盘导航焦点：与「编辑态/展开态」解耦 —— 焦点走 aria-activedescendant（容器 tabindex=0）。
  // 可编辑树键盘模型：方向键移焦点 + 展开折叠；Enter = 就地改名（对齐双击）；Space = 展开/折叠（对齐单击）。
  const [focused, setFocused] = useState<string>("");

  // 键盘导航：当前「可见」节点扁平表（基于 nodes + expanded 推导），带 key/node/hasChildren。
  // ⚠️ canExpand 必须已定义（在本 useMemo 之前）：useMemo 回调渲染时同步执行，回调内调 canExpand，
  //    const 定义在后 = TDZ（ReferenceError）→ 编辑态一挂载即崩（复选框树 2026-10-14 同款坑）。
  const visibleList = useMemo(() => {
    const out: { node: TreeNodeModel; key: string; hasChildren: boolean }[] = [];
    const walk = (list: TreeNodeModel[], parentKey: string) => {
      list.forEach((node, i) => {
        const key = parentKey ? `${parentKey}-${i}` : `${i}`;
        const hasChildren = canExpand(node);
        out.push({ node, key, hasChildren });
        // children 守卫：展开先开再异步拉子层，窗口期内 expanded.has(key) 真但 children 仍 undefined → 无守卫会崩
        if (hasChildren && expanded.has(key) && node.children) walk(node.children, key);
      });
    };
    walk(nodes, "");
    return out;
  }, [nodes, expanded, lazyEnabled]);

  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || visibleList.length === 0) return;
    if (editingKey) return; // 编辑输入框内不拦截（Enter/Esc 由 input 自己处理）
    const cur = visibleList.findIndex((r) => r.key === focused);
    const clamp = (n: number) => Math.max(0, Math.min(visibleList.length - 1, n));
    const focusAt = (n: number) => setFocused(visibleList[clamp(n)].key);
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); focusAt(cur + 1); break;
      case "ArrowUp": e.preventDefault(); focusAt(cur - 1); break;
      case "ArrowRight": {
        e.preventDefault();
        const row = cur >= 0 ? visibleList[cur] : null;
        // 展开与点击同判据：折叠分支 → 展开 + 按需拉子层（loadChildren 自带 needsLazyLoad 守卫，非懒节点 no-op）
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
        else focusAt(cur - 1); // 已折叠 → 回到上一项
        break;
      }
      case "Enter": {
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        const row = visibleList[cur];
        // 可编辑树主键 = 就地改名（对齐双击）；不允许改名则只移焦点
        if (allowRename) startEdit(row.key, row.node.label);
        break;
      }
      case " ": {
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        const row = visibleList[cur];
        if (row.hasChildren) {
          toggleExpand(row.key);
          // 与点击/ArrowRight 同判据：展开时按需拉子层（loadChildren 自带 needsLazyLoad 守卫）
          if (lazyEnabled) loadChildren(row.node, row.key);
        }
        break;
      }
      case "Delete":
      case "Backspace": {
        // 键盘删除聚焦节点（对齐鼠标「−」；编辑输入框内由 input 自行处理，这里 editingKey 已提前 return）
        e.preventDefault();
        if (cur < 0) break;
        handleDelete(visibleList[cur].key);
        break;
      }
      default:
        break;
    }
  };

  const commitEdit = () => {
    if (!editingKey) return;
    const label = draft.trim();
    if (label) setNodes((prev) => renameTreeNode(prev, editingKey, label));
    setEditingKey("");
  };

  const cancelEdit = () => setEditingKey("");

  const handleAdd = (key: string) => {
    if (disabled || !allowAdd) return;
    // 算新节点 key（与 renderNode 的 index 口径一致）：根级 = 顶层长度；子级 = 父键 + "-" + 目标原 children 数
    const kidsCount = (() => {
      const parts = key ? key.split("-") : [];
      let cur: TreeNodeModel[] = nodes;
      for (let i = 0; i < parts.length - 1; i++) {
        const n = cur[Number(parts[i])];
        if (!n) return 0;
        cur = n.children || [];
      }
      const target = parts.length ? cur[Number(parts[parts.length - 1])] : undefined;
      return target ? (target.children?.length ?? 0) : nodes.length;
    })();
    const newKey = key ? `${key}-${kidsCount}` : `${kidsCount}`;
    setNodes((prev) => addTreeChild(prev, key, newNodeLabel));
    // 展开父节点，让新子节点可见（根级 key="" 加空串进 Set 无副作用，故仅子级展开）
    if (key) setExpanded((prev) => new Set(prev).add(key));
    // 新增后直接进入就地编辑态（对齐头注释宣称"新增后直接进入编辑态"；旧实现 setTimeout 设空 key 是死代码）
    setEditingKey(newKey);
    setDraft(newNodeLabel);
  };

  const handleDelete = (key: string) => {
    if (disabled || !allowDelete) return;
    setNodes((prev) => removeTreeNode(prev, key));
    // 删除后若正在编辑该节点，退出编辑
    setEditingKey((cur) => (cur === key ? "" : cur));
  };

  const renderNode = (node: TreeNodeModel, key: string, level: number, isLast = false): React.ReactNode => {
    const expandable = canExpand(node);
    const isExpanded = expanded.has(key);
    const isEditing = editingKey === key;
    const isLoadingThis = isLoading(key);
    const isFailedThis = isFailed(key);
    // 连接线几何常量（与 codegen tree-editable.ts 同口径，lbl 锚定纯 CSS）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心：padding-left 6 + 箭头宽 16 的一半 8 = 14；indent<14 退化到行左缘）；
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
          className={lineOn ? `is-child${isLast ? " is-last" : ""}` : undefined}
          aria-expanded={expandable ? isExpanded : undefined}
          onClick={() => { if (!disabled) setFocused(key); }}
          onDoubleClick={() => startEdit(key, node.label)}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "4px",
            padding: "3px 6px",
            marginLeft: `${level * s.indent}px`,
            height: s.rowHeight > 0 ? `${s.rowHeight}px` : undefined,
            borderRadius: `${s.radius}px`,
            "&:hover": { backgroundColor: s.hoverBg },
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
          {expandable ? (
            s.showIcon ? (
              <Box
                component="span"
                onClick={(e: React.MouseEvent) => {
                  e.stopPropagation();
                  if (disabled) return;
                  // 失败态：点击箭头重试（重试优先级高于展开）
                  if (isFailedThis) {
                    retry(node, key);
                    return;
                  }
                  toggleExpand(key);
                  // 懒加载节点：展开时按需拉子层（loadChildren 自带 needsLazyLoad 守卫，非懒节点 no-op）
                  if (lazyEnabled) loadChildren(node, key);
                }}
                sx={{
                  display: "inline-flex",
                  color: s.iconColor,
                  flexShrink: 0,
                  transition: "transform 0.2s",
                  transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)",
                  lineHeight: 0,
                  cursor: "pointer",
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

          {isEditing ? (
            <Box
              component="input"
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              ref={inputRef as any}
              value={draft}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === "Enter") commitEdit();
                else if (e.key === "Escape") cancelEdit();
                e.stopPropagation();
              }}
              onBlur={commitEdit}
              sx={{
                flex: 1,
                minWidth: 0,
                padding: "1px 4px",
                fontSize: `${s.fontSize}px`,
                color: s.textColor,
                backgroundColor: s.editBg,
                border: `1px solid ${s.editBorder}`,
                borderRadius: "2px",
                outline: "none",
                userSelect: "text",
              }}
            />
          ) : (
            <>
              {/* 节点图标：数据里配了 icon/menuIcon 才渲染（Material 几何表，未知名回落实心点）；无图标行不占位 */}
              {nodeIconName(node) && (
                <Box
                  component="span"
                  sx={{
                    display: "inline-flex",
                    flexShrink: 0,
                    color: s.iconColor,
                    lineHeight: 0,
                  }}
              >
                {resolveIcon(nodeIconName(node), "circle", s.nodeIconSize)}
              </Box>
              )}
              <Box
                component="span"
                sx={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: `${s.fontSize}px`,
                  color: s.textColor,
                  lineHeight: 1.4,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  cursor: allowRename && !disabled ? "text" : "default",
                }}
              >
                {node.label}
              </Box>
            </>
          )}

          {/* 加载中 / 失败 状态提示（行内，不另起块） */}
          {isLoadingThis && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.loadingColor }}>
              {i18n.t(`editor:TreeEditableRenderer.t_4`)}
            </Box>
          )}
          {!isLoadingThis && isFailedThis && (
            <Box component="span" sx={{ marginLeft: "6px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
              {i18n.t(`editor:TreeEditableRenderer.t_5`)}
            </Box>
          )}

          {/* 行尾操作区：编辑态下不显示，避免误触 */}
          {!isEditing && !disabled && (allowAdd || allowDelete) && (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: `${s.actionGap}px`,
                flexShrink: 0,
                marginLeft: "auto",
                paddingLeft: "4px",
              }}
            >
              {allowAdd && (
                <Box
                  component="span"
                  onClick={(e: React.MouseEvent) => { e.stopPropagation(); handleAdd(key); }}
                  title={i18n.t("editor:TreeEditableRenderer.s_2")}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "16px",
                    height: "16px",
                    borderRadius: "2px",
                    color: s.iconColor,
                    cursor: "pointer",
                    lineHeight: 0,
                    fontSize: "13px",
                    flexShrink: 0,
                    "&:hover": { backgroundColor: s.hoverBg, color: s.textColor },
                  }}
                >
                  +
                </Box>
              )}
              {allowDelete && (
                <Box
                  component="span"
                  onClick={(e: React.MouseEvent) => { e.stopPropagation(); handleDelete(key); }}
                  title={i18n.t("editor:TreeEditableRenderer.s_3")}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "16px",
                    height: "16px",
                    borderRadius: "2px",
                    color: s.iconColor,
                    cursor: "pointer",
                    lineHeight: 0,
                    fontSize: "13px",
                    flexShrink: 0,
                    "&:hover": { backgroundColor: s.hoverBg, color: s.dangerColor },
                  }}
                >
                  −
                </Box>
              )}
            </Box>
          )}
        </Box>
        {expandable && isExpanded && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
            {/* children 守卫：lazyEnabled 时 toggle 先开再异步拉子层，窗口期内 children 仍 undefined → 无守卫必崩 */}
            {node.children?.map((child, i) => renderNode(child, `${key}-${i}`, level + 1, i === node.children!.length - 1))}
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
      {nodes.length === 0 ? (
        <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
          {s.emptyText}
        </Box>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: `${s.gap}px` }}>
          {nodes.map((node, i) => renderNode(node, `${i}`, 0, i === nodes.length - 1))}
        </Box>
      )}
      {/* 根级新增：编辑型树需要能加顶层节点 */}
      {!disabled && allowAdd && (
        <Box
          onClick={() => {
            setNodes((prev) => addTreeChild(prev, "", newNodeLabel));
          }}
          sx={{
            marginTop: "6px",
            padding: "3px 6px",
            fontSize: `${s.fontSize}px`,
            color: s.iconColor,
            cursor: "pointer",
            borderRadius: `${s.radius}px`,
            "&:hover": { backgroundColor: s.hoverBg, color: s.textColor },
          }}
        >
          + {newNodeLabel}
        </Box>
      )}
    </Box>
  );
}
