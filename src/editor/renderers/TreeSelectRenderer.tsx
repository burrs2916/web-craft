import i18n from "../../core/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { useTreeWindowing } from "../hooks/useTreeWindowing";
import {
  cascadeCheck,
  collectBranchKeys,
  collectKeysByLevel,
  filterTreeNodes,
  hasCheckedDescendant,
  resolveSelectedKeys,
  selectedKeysToText,
  type TreeNodeModel,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";

/**
 * 树形控件·树形选择器（tree-select）编辑区渲染器
 *
 * 表单里的"选一个/选多个树节点"：触发器显示已选，点开浮层选节点。
 *
 * 沿用 form-select 的浮层与可达性约定（观感与键盘行为保持一致）：
 *  - 点击外部 / Esc 关闭；Enter/Space/ArrowDown 打开
 *  - 触发器 aria-expanded、浮层 role=listbox、选项 role=option
 *
 * 关键体验点（树选择器最常见缺陷都在这）：
 *  - **路径回溯**：选深层节点时触发器显示 "根 / 子 / 孙"，否则用户不知选了什么
 *  - **失效键过滤**：数据源换了以后旧键失效，自动剔除而非显示空白
 *  - 单选即刻关闭浮层；多选可继续选，带已选数量
 */
export function TreeSelectRenderer({ config }: ComponentRendererProps) {
  const s = resolveTreeStyle(config);
  const disabled = s.disabled;
  const multiple = config.multiple === true;
  /* ─── 复选框模式（P1-1，与发布端同口径）───
      多选时行首勾框 + 父子级联（cascadeCheck）+ 半选派生（hasCheckedDescendant）；
      选中值只取叶子键（勾父铺满后代后父子不重复计数）。老实例无键 → 回落行高亮。 */
  const checkOn = multiple && config.checkboxMode === true;
  const showPath = config.showPath === true;
  const searchable = config.searchable !== false;
  const clearable = config.clearable !== false;

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  // 取数 / 展开 / 懒加载状态机下沉到共享 useTreeLazyLoad（15 个树变体共用，与发布端同口径）。
  // 选择器保留自身 expanded（搜索自动展开 + 手动展开），展开懒节点时触发 loadChildren。
  const { nodes: data, origin, lazyEnabled, loadChildren, isLoading, isFailed, retry } = useTreeLazyLoad({ config, expandLevel, disabled });
  const placeholder = String(config.placeholder ?? i18n.t("editor:TreeSelectRenderer.s_1"));

  // ── P2 表单回写（2026-10-22）：隐藏 input[name] 承载选中值 + 变更事件 ──
  // fieldName 回落链（与发布端 codegen 同口径）：显式 fieldName → 组件标签 → "tree-select"
  const cfg = config as Record<string, unknown>;
  const separator = String(cfg.separator ?? ",");
  const rawFieldName = String(cfg.fieldName ?? "").trim();
  const fieldName = rawFieldName
    || String(cfg.label ?? "").trim().replace(/\s+/g, "_").replace(/[^\p{L}\p{N}_\-]/gu, "_").replace(/^_+|_+$/g, "")
    || "tree-select";
  // key → 标签（与发布端 labelOf 同口径，供事件 detail.labels）
  const labelOfKey = (key: string): string => {
    const parts = key.split("-");
    let cur: TreeNodeModel[] = data;
    let label = "";
    for (const p of parts) {
      const n = cur[Number(p)];
      if (!n) return label;
      label = n.label;
      cur = n.children ?? [];
    }
    return label;
  };

  // 已选：过滤掉数据里不存在的键（数据源换过后旧键会失效）
  const [selected, setSelected] = useState<Set<string>>(() =>
    resolveSelectedKeys(data, String(config.defaultValue ?? "")),
  );
  useEffect(() => {
    setSelected(resolveSelectedKeys(data, String(config.defaultValue ?? "")));
  }, [data, config.defaultValue]);

  const [open, setOpen] = useState(false);
  const [kw, setKw] = useState("");
  /* ─── 键盘导航（P0-4，与发布端同口径）───
      浮层打开（焦点在触发器）：↑↓ 移动高亮行、→ 展开/进子层、← 折叠/回父、
      Enter 选中、Home/End 首末。高亮（act）与选中（selected）是两个状态。 */
  const [act, setAct] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  /**
   * Portal 弹层定位（对齐 form-select，2026-10-21）：
   * 画布组件包裹层 overflow:hidden（EditorCanvasComponent）会把「组件内」弹出层裁掉
   * —— 此前浮层挂组件内 absolute，点开也被裁剪 → 编辑区点开什么都看不见。
   * 故 Portal 逃出包裹层，按触发器 getBoundingClientRect（已含画布 transform 缩放）
   * 用 position:fixed 视口坐标定位，弹层紧贴触发器底边。
   */
  const [popup, setPopup] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);

  // 打开时计算 fixed 坐标；画布平移/缩放、窗口变化都会让 fixed 坐标失效，直接关闭避免错位
  useEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const maxHeight = Math.max(80, Math.min(Math.max(80, s.panelMaxH), window.innerHeight - rect.bottom - 8));
    setPopup({ top: rect.bottom, left: rect.left, width: rect.width, maxHeight });
    const close = () => setOpen(false);
    /* 滚动关闭（2026-10-22 预览态 bug 2 修复，与发布端同口径）：此前无目标判据 ——
       浮层内部滚一下选项就闪退（用户原话「向下滑动弹出框自动退出」）。滚动来自浮层
       自身（面板/选项容器均在 popup 内）不关；只关外部滚动（画布平移会让 fixed 坐标失效）。 */
    const onScroll = (e: Event) => {
      const t = e.target as Node | null;
      if (popupRef.current && t && (popupRef.current === t || popupRef.current.contains(t))) return;
      close();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, s.panelMaxH]);

  // 点击组件外部关闭浮层。⚠️ 不用 ClickAwayListener：portal 内容不在其 children 里，
  // 点击浮层会被判「外部」误关；改 document mousedown + root/popup ref contains 判断。
  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current && rootRef.current.contains(t)) return;
      if (popupRef.current && popupRef.current.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [open]);

  // 箭头/可展开判据：有 children 一定可展开；未配 lazyUrl 时回落原版（无 children 非叶子仍是叶子圆点，零回归）
  const canExpand = (node: TreeNodeModel) =>
    (node.children?.length ?? 0) > 0 || (lazyEnabled && !node.isLeaf);

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    new Set(expandLevel >= 99 ? collectBranchKeys(origin) : collectKeysByLevel(origin, expandLevel)),
  );
  useEffect(() => {
    setExpanded(
      new Set(expandLevel >= 99 ? collectBranchKeys(origin) : collectKeysByLevel(origin, expandLevel)),
    );
  }, [origin, expandLevel]);

  // 搜索：过滤树 + 自动展开到命中项
  const filtered = useMemo(() => filterTreeNodes(data, kw), [data, kw]);
  const kwl = kw.trim().toLowerCase();

  // ─── 虚拟滚动（树家族通用属性）───
  // 窗口化落在**浮层选项容器**内（触发器/combobox 语义不变）；选项行高取 virtualRowHeight
  const virtualOn = config.virtual === true;
  /* ─── 树连接线（2026-10-22 P1-2，与发布端同口径）───
      扁平行结构（margin-left 缩进）→ 行左缘绝对 x = level*indent，父导轨（父箭头中心）
      = (level-1)*indent + RAIL → 竖段/短轨相对行左缘恒为 RAIL-indent（负值常量）；
      横 tick 宽 indent-RAIL 接到本行箭头左缘。三件套同 tree 家族。 */
  const showLine = s.showLine === true;
  const RAIL = Math.min(14, s.indent);
  const vRowH = Number(config.virtualRowHeight ?? 28);
  const overscan = Number(config.overscan ?? 3);
  const obRef = useRef<HTMLDivElement | null>(null);
  /* 滚轮链条切断（2026-10-22 预览态 bug 2 修复，与发布端同口径）：overscroll-behavior
     挡住「可滚但到边界」的链条；这里补「内容不溢出、压根滚不动」的情形 —— 该方向不可滚时
     preventDefault，wheel 不再 chain 到画布容器/页面滚动（否则滚动 → 上面的 scroll 关闭
     监听 → 用户还没选就闪退）。⚠️ React onWheel 是被动监听拦不住默认行为，必须挂原生
     非被动监听；依赖带 popup（portal 渲染后 popupRef 才就位）。⚠️ 本 effect 引用
     virtualOn/obRef → 必须置于两者声明之后（tsc 对块级变量提前引用直接报错）。 */
  useEffect(() => {
    if (!open || !popup) return;
    const pop = popupRef.current;
    if (!pop) return;
    const onWheel = (e: WheelEvent) => {
      const sc = virtualOn ? obRef.current : popupRef.current;
      if (!sc) return;
      const dy = e.deltaY;
      if (!dy) return;
      const max = sc.scrollHeight - sc.clientHeight;
      if (dy < 0 ? sc.scrollTop <= 0 : sc.scrollTop >= max - 1) e.preventDefault();
    };
    pop.addEventListener("wheel", onWheel, { passive: false });
    return () => pop.removeEventListener("wheel", onWheel);
  }, [open, popup, virtualOn]);
  const popupRows = useMemo(() => {
    const out: { node: TreeNodeModel; key: string; level: number; isLast: boolean }[] = [];
    const walk = (nodes: TreeNodeModel[], prefix: string, level: number) => {
      nodes.forEach((node, i) => {
        const key = prefix ? `${prefix}-${i}` : `${i}`;
        out.push({ node, key, level, isLast: i === nodes.length - 1 });
        const hasChildren = canExpand(node);
        const isOpen = kwl ? true : expanded.has(key);
        if (hasChildren && isOpen && node.children) walk(node.children, key, level + 1);
      });
    };
    walk(kwl ? filtered : data, "", 0);
    return out;
  }, [kwl, filtered, data, expanded, lazyEnabled]);
  const win = useTreeWindowing({ rows: popupRows, rowH: vRowH, overscan });
  // 打开浮层 / 换搜索词 → 窗口回顶（与发布端同口径）
  useEffect(() => {
    if (virtualOn && obRef.current) obRef.current.scrollTop = 0;
  }, [open, kwl, virtualOn]);

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const pick = (key: string) => {
    if (disabled) return;
    if (multiple) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    } else {
      setSelected(new Set([key]));
      setOpen(false);
    }
  };

  /* 复选框模式级联勾选（勾父铺满全部后代/取消清空；与发布端 tcSet 同口径） */
  const toggleCheck = (key: string) => {
    if (disabled) return;
    setSelected((prev) => cascadeCheck(data, key, !prev.has(key), prev));
  };
  /* 选中值只取叶子键（勾父铺满后代后父子不重复计数，与发布端 validSel 同口径） */
  const leafKeys = useMemo(() => {
    if (!checkOn) return selected;
    const out = new Set<string>();
    selected.forEach((k) => {
      let cur: TreeNodeModel[] = data;
      let n: TreeNodeModel | undefined;
      for (const p of k.split("-")) {
        n = cur[Number(p)];
        if (!n) return;
        cur = n.children ?? [];
      }
      if (n && !(n.children && n.children.length)) out.add(k);
    });
    return out;
  }, [checkOn, data, selected]);

  // ── P2 表单回写：选中键集合 + 提交值（在 selected/leafKeys 就绪后计算）──
  const selKeys = checkOn ? Array.from(leafKeys) : Array.from(selected);
  const submitted = selKeys.join(separator);

  /* ─── 键盘导航动作（在 popupRows 上移动；与发布端 moveAct/actArrow 同口径）─── */
  const actIdx = () => popupRows.findIndex((r) => r.key === act);
  const moveAct = (dir: number) => {
    const n = popupRows.length;
    if (!n) return;
    const i = actIdx();
    const next = i < 0 ? (dir > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, i + dir));
    setAct(popupRows[next].key);
  };
  const actArrow = (dir: number) => {
    const i = actIdx();
    if (i < 0) return;
    const row = popupRows[i];
    if (dir > 0) {
      // →：未展开先展开（高亮不动）；已展开/叶子 → 进入下一行
      if (canExpand(row.node) && !expanded.has(row.key)) {
        toggleExpand(row.key);
        if (lazyEnabled) loadChildren(row.node, row.key);
      } else moveAct(1);
    } else {
      // ←：已展开先折叠；否则回父级（键路径去掉最后一段）
      if (canExpand(row.node) && expanded.has(row.key)) {
        toggleExpand(row.key);
      } else {
        const li = row.key.lastIndexOf("-");
        if (li > 0) setAct(row.key.slice(0, li));
      }
    }
  };
  // 打开时初始化高亮：当前选中行优先，无选中取第一行；换搜索词 → 高亮失效重来
  useEffect(() => {
    if (!open) { setAct(""); return; }
    const firstSel = Array.from(selected)[0];
    setAct(firstSel && popupRows.some((r) => r.key === firstSel) ? firstSel : (popupRows[0]?.key ?? ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (kwl) setAct("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kwl]);
  // ── P2 变更事件：选中变化派发 wc:tree-select-change（对齐发布端；跳过挂载首跑避免加载误触）──
  const firstRun = useRef(true);
  useEffect(() => {
    if (!fieldName) return;
    const root = rootRef.current;
    if (!root) return;
    if (firstRun.current) { firstRun.current = false; return; }
    const detail = { name: fieldName, value: submitted, keys: selKeys, labels: selKeys.map((k) => labelOfKey(k)) };
    try {
      root.dispatchEvent(new CustomEvent("wc:tree-select-change", { detail, bubbles: true, composed: true }));
    } catch (e) { /* noop */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitted, fieldName]);
  // 虚拟态：高亮行滚进视口（与非虚拟 scrollIntoView 等效）
  useEffect(() => {
    if (!virtualOn || !act) return;
    const i = popupRows.findIndex((r) => r.key === act);
    if (i >= 0) win.ensureVisible(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act, virtualOn]);

  const displayText = useMemo(
    () => selectedKeysToText(data, checkOn ? leafKeys : selected, "、", showPath),
    [data, checkOn, leafKeys, selected, showPath],
  );

  const renderNode = (node: TreeNodeModel, key: string, level: number, isLast: boolean, opts?: { noKids?: boolean }): React.ReactNode => {
    const hasChildren = canExpand(node);
    // 搜索时强制展开命中路径
    const isOpen = kwl ? true : expanded.has(key);
    const isSel = selected.has(key);
    // 复选框态派生（半选不存储：自身未勾但有后代被勾，与发布端 tcChecked/tcHalf 同口径）
    const isChecked = selected.has(key);
    const isHalf = checkOn && !isChecked && hasCheckedDescendant(selected, key);
    const selfHit = kwl ? node.label.toLowerCase().includes(kwl) : false;
    const isLoadingThis = isLoading(key);
    const isFailedThis = isFailed(key);

    return (
      <Box key={key} sx={{ display: "flex", flexDirection: "column" }}>
        <Box
          className={
            [
              showLine && level > 0 ? "is-sub" : "",
              showLine && isLast ? "is-last" : "",
            ].filter(Boolean).join(" ") || undefined
          }
          onClick={() => {
            // 失败态：点击重试（重试优先级高于选中/展开 —— 用户明确要的是"再试一次"）
            if (isFailedThis) {
              retry(node, key);
              return;
            }
            // checkbox 模式：点行 = 级联勾选（不展开；逐层浏览走箭头）
            if (checkOn) {
              toggleCheck(key);
              return;
            }
            // 2026-10-23 用户选定「先展开再选中」：折叠的分支行第一击 = 只展开（不选中不关浮层）；
            // 已展开的分支行 / 叶子行 = 选中（单选关浮层 / 多选 toggle）。与发布端 optClick 同口径。
            if (canExpand(node) && !isOpen) {
              toggleExpand(key);
              // 懒加载节点：展开时按需拉子层（loadChildren 自带 needsLazyLoad 守卫，非懒节点 no-op）
              if (lazyEnabled) loadChildren(node, key);
              return;
            }
            pick(key);
          }}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "4px",
            // 节点行打磨（2026-10-23，与发布端 .uid-opt 同口径）：纵向 padding 4→6、min-height 对齐虚拟态 28
            padding: "6px 8px",
            marginLeft: `${level * s.indent}px`,
            // 连接线（P1-2）：竖段 ::before（末行收行心）+ 横 tick ::after，纯 CSS 常量几何
            ...(showLine && level > 0
              ? {
                  position: "relative",
                  "&::before": {
                    content: '""',
                    position: "absolute",
                    left: `${RAIL - s.indent}px`,
                    top: 0,
                    bottom: 0,
                    width: "1px",
                    backgroundColor: s.treeLineColor,
                    pointerEvents: "none",
                    zIndex: -1,
                    ...(isLast ? { bottom: "auto", height: "50%" } : {}),
                  },
                  "&::after": {
                    content: '""',
                    position: "absolute",
                    left: `${RAIL - s.indent}px`,
                    top: "50%",
                    width: `${s.indent - RAIL}px`,
                    height: "1px",
                    backgroundColor: s.treeLineColor,
                    pointerEvents: "none",
                    zIndex: -1,
                  },
                }
              : {}),
            // 虚拟态：行高固定（占位计算的前提）
            ...(virtualOn
              ? { height: `${vRowH}px`, boxSizing: "border-box" }
              : { minHeight: `${Math.max(28, s.triggerHeight - 8)}px` }),
            cursor: "pointer",
            borderRadius: "3px",
            // 底色优先级：选中 > 键盘高亮 > 半选 > 搜索命中（与发布端 is-sel/is-act/is-half/is-hit 类规则同序）
            backgroundColor: isSel ? s.activeBg : key === act ? s.hoverBg : isHalf ? s.halfBg : selfHit ? s.hitBg : "transparent",
            color: isSel ? s.activeColor : s.textColor,
            "&:hover": { backgroundColor: isSel ? s.activeBg : s.hoverBg },
            userSelect: "none",
          }}
        >
          {/* 连接线父下行短轨（stub）：分支行展开时从行心到行底（仅 showLine 渲染；与发布端 .stub 同几何） */}
          {showLine && isOpen && (
            <Box
              component="i"
              sx={{
                position: "absolute",
                left: `${RAIL - s.indent}px`,
                top: "50%",
                height: "50%",
                width: "1px",
                backgroundColor: s.treeLineColor,
                pointerEvents: "none",
                zIndex: -1,
              }}
            />
          )}
          {/* 复选框（checkbox 模式行首；点击不触发行逻辑，级联勾选） */}
          {checkOn && (
            <Box
              component="span"
              data-wc-box="1"
              onClick={(e: React.MouseEvent) => {
                e.stopPropagation();
                toggleCheck(key);
              }}
              sx={{
                flexShrink: 0,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: `${s.checkSize}px`,
                height: `${s.checkSize}px`,
                boxSizing: "border-box",
                border: `1px solid ${isChecked || isHalf ? s.checkActive : s.checkBorder}`,
                borderRadius: "2px",
                backgroundColor: isChecked ? s.checkActive : isHalf ? s.checkIndeterminate : "transparent",
                cursor: disabled ? "default" : "pointer",
                lineHeight: 0,
              }}
            >
              {/* 全选=对勾；半选=横杠（与发布端 boxHTML 同款几何） */}
              {isChecked && (
                <svg width={s.checkSize * 0.8} height={s.checkSize * 0.8} viewBox="0 0 24 24">
                  <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="#fff" />
                </svg>
              )}
              {!isChecked && isHalf && (
                <svg width={s.checkSize * 0.8} height={s.checkSize * 0.8} viewBox="0 0 24 24">
                  <rect x="5" y="11" width="14" height="2" fill="#fff" />
                </svg>
              )}
            </Box>
          )}
          {hasChildren ? (
            s.showIcon ? (
              <Box
                component="span"
                data-wc-exp={hasChildren ? "1" : undefined}
                onClick={(e: React.MouseEvent) => {
                  // 点箭头 = 纯展开/折叠（不选中、不关浮层）：单选也能逐层浏览深层节点。
                  // 与发布端 optClick(fromArrow) 同口径 —— 此前箭头点击冒泡到行 =
                  // 展开+选中+关浮层三连，深层节点必须挨个"选中"才能看。
                  e.stopPropagation();
                  toggleExpand(key);
                  if (lazyEnabled) loadChildren(node, key);
                }}
                sx={{
                  display: "inline-flex",
                  color: s.iconColor,
                  flexShrink: 0,
                  transition: "transform 0.15s",
                  transform: isOpen ? "rotate(90deg)" : "rotate(0deg)",
                  lineHeight: 0,
                  cursor: "pointer",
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
                width: "14px",
                lineHeight: 0,
                justifyContent: "center",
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
                color: isSel ? s.activeColor : s.iconColor,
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
            <Box component="span" sx={{ marginLeft: "4px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.loadingColor }}>
              {s.loadingText}
            </Box>
          )}
          {!isLoadingThis && isFailedThis && (
            <Box component="span" sx={{ marginLeft: "4px", fontSize: `${Math.max(10, s.fontSize - 3)}px`, color: s.errorColor }}>
              {s.errorText}
            </Box>
          )}
        </Box>
        {!opts?.noKids && hasChildren && isOpen && (
          <Box sx={{ display: "flex", flexDirection: "column" }}>
            {/* children 守卫：lazyEnabled 时 hasChildren 含「无 children 非叶子」，窗口期内 children 仍 undefined → 无守卫必崩 */}
            {node.children?.map((child, i) => renderNode(child, `${key}-${i}`, level + 1, i === (node.children?.length ?? 0) - 1))}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box ref={rootRef} sx={{ width: "100%", position: "relative" }}>
      {/* P2 表单回写：隐藏 input 承载提交值（预览态不实际提交，仅保持与发布端结构同源） */}
      <input type="hidden" name={fieldName} value={submitted} />
      {/* 触发器 */}
      <Box
        ref={triggerRef}
        onClick={() => { if (!disabled) setOpen((v) => !v); }}
        onKeyDown={(e: React.KeyboardEvent) => {
          if (disabled) return;
          if (e.key === "Escape") {
            setOpen(false);
            return;
          }
          if (!open) {
            if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
            }
            return;
          }
          /* 浮层打开（焦点仍在触发器）：↑↓ 移动高亮、→← 展开折叠/回父、Enter 选中、Home/End 首末 */
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            const k = act || popupRows[0]?.key;
            if (!k) return;
            // checkbox 模式：Enter = 级联勾选（不展开、不关浮层，与发布端 actEnter 同口径）
            if (checkOn) {
              toggleCheck(k);
              return;
            }
            // 与发布端 optClick 同口径（2026-10-23「先展开再选中」）：折叠分支行 Enter = 只展开；
            // 已展开分支行 / 叶子行 = 选中（单选关浮层 / 多选 toggle）
            const row = popupRows.find((r) => r.key === k);
            if (row && canExpand(row.node) && !(kwl ? true : expanded.has(k))) {
              toggleExpand(k);
              if (lazyEnabled) loadChildren(row.node, k);
              return;
            }
            pick(k);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            moveAct(1);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            moveAct(-1);
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            actArrow(1);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            actArrow(-1);
          } else if (e.key === "Home") {
            e.preventDefault();
            if (popupRows.length) setAct(popupRows[0].key);
          } else if (e.key === "End") {
            e.preventDefault();
            if (popupRows.length) setAct(popupRows[popupRows.length - 1].key);
          }
        }}
        tabIndex={disabled ? -1 : 0}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "6px",
          minHeight: `${s.triggerHeight}px`,
          padding: "0 10px",
          boxSizing: "border-box",
          cursor: disabled ? "default" : "pointer",
          backgroundColor: "transparent",
          border: `1px solid ${open ? s.activeColor : s.panelBorder}`,
          borderRadius: "4px",
          outline: "none",
          userSelect: "none",
        }}
      >
        <Box
          component="span"
          sx={{
            flex: 1,
            minWidth: 0,
            fontSize: `${s.fontSize}px`,
            color: displayText ? s.textColor : "rgba(128,128,128,0.9)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {displayText || placeholder}
        </Box>
        {clearable && displayText && !disabled && (
          <Box
            component="span"
            onClick={(e: React.MouseEvent) => { e.stopPropagation(); setSelected(new Set()); }}
            title={i18n.t("editor:TreeSelectRenderer.s_2")}
            sx={{
              display: "inline-flex",
              color: s.iconColor,
              cursor: "pointer",
              lineHeight: 0,
              flexShrink: 0,
              "&:hover": { color: s.textColor },
            }}
          >
            ✕
          </Box>
        )}
        <Box
          component="span"
          sx={{
            display: "inline-flex",
            color: s.iconColor,
            flexShrink: 0,
            lineHeight: 0,
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.15s",
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24">
            <path d="M7 10l5 5 5-5z" fill="currentColor" />
          </svg>
        </Box>
      </Box>

      {/* 浮层：Portal 到 body + fixed 视口坐标（对齐 form-select；组件内挂载会被画布裁剪）
          ⚠️ createPortal 返回的是 portal 对象（$$typeof=REACT_PORTAL_TYPE），MUI Box 的
          PropTypes.node 只认 REACT_ELEMENT_TYPE → 直接当 Box 子节点会报
          "Invalid prop children"（2026-10-23 实测）。包一层 Fragment 让 Box 收到合法元素，
          渲染/DOM 零变化（Fragment 透明，portal 仍挂 document.body）。 */}
      {open && popup && (
        <>
          {createPortal(
            <Paper
          ref={popupRef}
          elevation={8}
          sx={{
            position: "fixed",
            // 显式 px 字符串：确保 fixed 锚点精准（getBoundingClientRect 已含画布缩放）
            top: `${popup.top}px`,
            left: `${popup.left}px`,
            width: `${popup.width}px`,
            zIndex: 2147483000,
            // overscroll-behavior（2026-10-22 预览态 bug 2，与发布端 .uid-panel 同口径）：
            // 滚到选项滚动边界时切断 wheel 向画布容器/页面的链条传导。
            overscrollBehavior: "contain",
            // 滚动条隐藏（2026-10-23，与发布端 .uid-panel 同口径）：可滚动但隐轨道
            ...(virtualOn
              ? {}
              : {
                  maxHeight: `${popup.maxHeight}px`,
                  overflowY: "auto",
                  scrollbarWidth: "none",
                  "&::-webkit-scrollbar": { display: "none" },
                }),
            backgroundColor: s.panelBg,
            border: `1px solid ${s.panelBorder}`,
            borderRadius: "4px",
            // padding 必须为 0（2026-10-23 搜索框遮挡修复，与发布端 .uid-panel 同口径）：
            // sticky 子元素的约束包含块 = Paper 内容盒，padding 内缩会让搜索框只能钉在
            // 距顶 4px 处，顶缘 4px 缝里滚动选项直接透出（用户实测「背后有乱七八糟的东西」）。
            padding: 0,
            boxSizing: "border-box",
          }}
        >
          {searchable && (
            <Box
              component="input"
              value={kw}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setKw(e.target.value)}
              placeholder={s.selectSearchPlaceholder}
              sx={{
                // sticky（2026-10-22 预览态 bug 1，与发布端 .uid-sb 同口径）：非虚拟态面板
                // 本体即滚动容器，搜索框若随选项滚出顶缘被裁切 →「搜索框没有显示完整」。
                // 钉在滚动口顶（与未滚时同位置）；底色不透明 + z-index 保证选项从其下穿过时不透视。
                // 全宽零边距零圆角（2026-10-23 遮挡修复）：此前的 8px 侧漏边 + 4px 底缝会让
                // 带底色的滚动选项从搜索框四周透出（用户实测「背后有乱七八糟的东西」）——
                // 全宽后方角与面板边框齐平，选项只能从正下方经过、被完全盖住。
                position: "sticky",
                top: 0,
                zIndex: 1,
                width: "100%",
                margin: 0,
                padding: "6px 10px",
                fontSize: `${s.fontSize}px`,
                border: `1px solid ${s.panelBorder}`,
                borderRadius: 0,
                outline: "none",
                boxSizing: "border-box",
                transition: "border-color 0.15s, box-shadow 0.15s",
                // 背景微区分（2026-10-23 二轮，与发布端 .uid-sb 同口径）：panelBg + 8% 白叠加轻提亮；
                // 聚焦态 = 激活色描边 + 微光晕（灵动反馈）；占位文字降调（iconColor）。
                backgroundColor: s.panelBg,
                backgroundImage: "linear-gradient(rgba(255,255,255,0.08), rgba(255,255,255,0.08))",
                color: s.textColor,
                "&::placeholder": { color: s.iconColor },
                "&:focus": {
                  borderColor: s.activeColor,
                  boxShadow: `0 0 0 2px ${s.activeColor}33`,
                },
              }}
            />
          )}
          {virtualOn ? (
            <Box
              ref={obRef}
              sx={{
                overflowY: "auto",
                overscrollBehavior: "contain",
                maxHeight: `${popup.maxHeight - 8 - (searchable ? 34 : 0)}px`,
                // 滚动条隐藏（2026-10-23，与发布端 .uid-ob 同口径）
                scrollbarWidth: "none",
                "&::-webkit-scrollbar": { display: "none" },
              }}
            >
              <Box sx={{ height: `${win.slice.padTop}px`, flexShrink: 0 }} />
              {win.visible.map((r) => renderNode(r.node, r.key, r.level, r.isLast, { noKids: true }))}
              <Box sx={{ height: `${win.slice.padBottom}px`, flexShrink: 0 }} />
            </Box>
          ) : filtered.length === 0 ? (
            <Box sx={{ padding: "10px", textAlign: "center", fontSize: `${s.fontSize}px`, color: s.iconColor }}>
              {kwl ? i18n.t("editor:TreeSelectRenderer.s_3") : i18n.t("editor:TreeSelectRenderer.s_4")}
            </Box>
          ) : (
            filtered.map((node, i) => renderNode(node, `${i}`, 0, i === filtered.length - 1))
          )}
          {multiple && (checkOn ? leafKeys.size : selected.size) > 0 && (
            <Box
              onClick={() => setOpen(false)}
              sx={{
                // sticky bottom（2026-10-22，与搜索框同款缺陷类，对齐发布端 .uid-ok）：
                // 多选态下按钮若随选项滚出底缘被裁切，用户选完找不到确认入口。
                position: "sticky",
                bottom: 0,
                zIndex: 1,
                marginTop: "4px",
                padding: "6px 10px",
                fontSize: `${Math.max(11, s.fontSize - 1)}px`,
                color: s.activeColor,
                cursor: "pointer",
                borderTop: `1px solid ${s.panelBorder}`,
                backgroundColor: s.panelBg,
              }}
            >
              {i18n.t(`editor:TreeSelectRenderer.t_5`, { p0: checkOn ? leafKeys.size : selected.size })}
            </Box>
          )}
        </Paper>,
        document.body,
          )}
        </>
      )}
    </Box>
  );
}
