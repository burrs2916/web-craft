import i18n from "../../core/i18n";
import { useEffect, useState, useMemo, useRef } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { useTreeWindowing } from "../hooks/useTreeWindowing";
import {
  appendNodes,
  collectBranchKeys,
  collectKeysByLevel,
  extractSubtrees,
  splitTransfer,
  type TreeNodeModel,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";

/* ── 勾选级联（2026-10-24：父子联动 + 半选，与发布端同口径） ── */
function trFindByKey(list: TreeNodeModel[], key: string): TreeNodeModel | null {
  let found: TreeNodeModel | null = null;
  const walk = (arr: TreeNodeModel[], pk: string) => {
    arr.forEach((n, i) => {
      const k = pk ? `${pk}-${i}` : `${i}`;
      if (k === key) found = n;
      else if (n.children && n.children.length) walk(n.children, k);
    });
  };
  walk(list, "");
  return found;
}
function trSubtreeKeys(list: TreeNodeModel[], key: string): string[] {
  const out = [key];
  const walk = (arr: TreeNodeModel[], pk: string) => {
    arr.forEach((n, i) => {
      const k = pk ? `${pk}-${i}` : `${i}`;
      if (k.indexOf(`${key}-`) === 0) out.push(k);
      if (n.children && n.children.length) walk(n.children, k);
    });
  };
  walk(list, "");
  return out;
}
function trFullyChecked(list: TreeNodeModel[], key: string, checked: Set<string>): boolean {
  if (!checked.has(key)) return false;
  const node = trFindByKey(list, key);
  if (!node || !node.children) return true;
  return node.children.every((_c, i) => trFullyChecked(list, `${key}-${i}`, checked));
}
function trAnyDescendantChecked(list: TreeNodeModel[], key: string, checked: Set<string>): boolean {
  const node = trFindByKey(list, key);
  if (!node || !node.children) return false;
  return node.children.some((_c, i) => {
    const k = `${key}-${i}`;
    return checked.has(k) || trAnyDescendantChecked(list, k, checked);
  });
}
/** 点某节点：级联切换整棵子树，并自底向上回写祖先（全选→祖先选中 / 否则半选或取消） */
function trCascadeToggle(list: TreeNodeModel[], checked: Set<string>, set: (v: Set<string>) => void, key: string) {
  const next = new Set(checked);
  const makeOn = !next.has(key);
  trSubtreeKeys(list, key).forEach((k) => (makeOn ? next.add(k) : next.delete(k)));
  let pk: string | null = key.includes("-") ? key.slice(0, key.lastIndexOf("-")) : null;
  while (pk !== null) {
    const node = trFindByKey(list, pk);
    const all = node && node.children ? node.children.every((_c, i) => trFullyChecked(list, `${pk}-${i}`, next)) : false;
    if (all) next.add(pk);
    else next.delete(pk);
    pk = pk.includes("-") ? pk.slice(0, pk.lastIndexOf("-")) : null;
  }
  set(next);
}

/* ── P3 搜索：按全量树算「保留 key 集合」（命中 + 命中祖先链），与发布端 matchedKeySet 同口径 ── */
function trMatchInto(arr: TreeNodeModel[], pk: string, q: string, out: Set<string>): boolean {
  let any = false;
  arr.forEach((n, i) => {
    const k = pk ? `${pk}-${i}` : `${i}`;
    const self = n.label.toLowerCase().includes(q);
    const sub = new Set<string>();
    const anyChild = n.children && n.children.length ? trMatchInto(n.children, k, q, sub) : false;
    if (self || anyChild) {
      out.add(k);
      sub.forEach((x) => out.add(x));
      any = true;
    }
  });
  return any;
}
function trMatchedKeySet(list: TreeNodeModel[], q: string): Set<string> {
  const out = new Set<string>();
  trMatchInto(list, "", q.toLowerCase(), out);
  return out;
}
/** P3 全选：收集整栏全部 key（含分支 + 叶子） */
function trAllKeys(list: TreeNodeModel[]): string[] {
  const out: string[] = [];
  const walk = (arr: TreeNodeModel[], pk: string) => {
    arr.forEach((n, i) => {
      const k = pk ? `${pk}-${i}` : `${i}`;
      out.push(k);
      if (n.children && n.children.length) walk(n.children, k);
    });
  };
  walk(list, "");
  return out;
}

/**
 * 树形控件·树形穿梭框（tree-transfer）编辑区渲染器
 *
 * 左右两栏 + 中间按钮组：把"可选项"分配到"已选项"。
 *
 * 所有搬运走数据层 extractSubtrees / appendNodes / splitTransfer（两端同口径），核心语义：
 *  - **按 key 搬运整棵子树**（不是只搬叶子，也不按 label 匹配）
 *  - 搬过去的节点若右栏已有同 label → 跳过（去重）
 *
 * P3（2026-10-24）：每栏搜索框 + 全选/清空 + 键盘方向键导航，与发布端 tree-transfer 同口径。
 * 2026-10-24 中钮改版：⇄ 反选 → »/« 全部移动对。Ant 同款四钮（自上而下）：
 *   › 选中右移 / » 全部右移 / « 全部左移 / ‹ 选中左移。
 * ⚠️ 配置键沿用历史 showReverse（老配置不破坏），语义已改为门控 »/« 这一对。
 */
export function TreeTransferRenderer({ config }: ComponentRendererProps) {
  const s = resolveTreeStyle(config);
  const virtualOn = s.virtual === true;
  const rowH = s.virtualRowHeight;
  const overscan = s.overscan;
  const disabled = s.disabled;
  // ⚠️ 键名沿用历史 showReverse（老配置不破坏）；语义已从「反选」改为「显示 »/« 全部移动按钮对」
  const showMoveAll = config.showReverse !== false;
  const titleLeft = String(config.titleLeft ?? i18n.t("editor:TreeTransferRenderer.s_1"));
  const titleRight = String(config.titleRight ?? i18n.t("editor:TreeTransferRenderer.s_2"));

  // 取数 / 展开 / 懒加载状态机下沉到共享 useTreeLazyLoad（15 个树变体共用，与发布端同口径）。
  // 穿梭框的双栏是「源树的快照」、各自独立 key，不适合逐栏懒加载（会破坏搬运状态），
  // 故穿梭框不暴露/不消费 lazyUrl（面板已对该组件隐藏懒加载字段），仅复用取数口径，避免重复样板与口径漂移。
  // 用 origin（懒合并前的源树）播种双栏，避免懒合并触发双栏重置→已搬运丢失。
  const { nodes: origin } = useTreeLazyLoad({ config, expandLevel: Number(config.defaultExpandLevel ?? 99), disabled });
  const data = origin;

  // 初始两栏：源树按 defaultRight（右栏键，逗号分隔）拆分
  const [left, setLeft] = useState<TreeNodeModel[]>(() => splitTransfer(data, new Set()).left);
  const [right, setRight] = useState<TreeNodeModel[]>(() => splitTransfer(data, new Set()).right);
  useEffect(() => {
    const rightKeys = new Set(
      String(config.defaultRight ?? "")
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
    );
    const split = splitTransfer(data, rightKeys);
    setLeft(split.left);
    setRight(split.right);
  }, [data, config.defaultRight]);

  const [checkedLeft, setCheckedLeft] = useState<Set<string>>(new Set());
  const [checkedRight, setCheckedRight] = useState<Set<string>>(new Set());

  // 每栏独立的展开态
  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  const initOpen = (list: TreeNodeModel[]) =>
    new Set(expandLevel >= 99 ? collectBranchKeys(list) : collectKeysByLevel(list, expandLevel));
  const [openLeft, setOpenLeft] = useState<Set<string>>(() => initOpen(left));
  const [openRight, setOpenRight] = useState<Set<string>>(() => initOpen(right));
  useEffect(() => { setOpenLeft(initOpen(left)); }, [left]);
  useEffect(() => { setOpenRight(initOpen(right)); }, [right]);

  // P3：每栏搜索关键字 + 键盘活跃行 + 列表容器 ref（焦点恢复用）
  const [filterLeft, setFilterLeft] = useState("");
  const [filterRight, setFilterRight] = useState("");
  const [activeLeft, setActiveLeft] = useState<string | null>(null);
  const [activeRight, setActiveRight] = useState<string | null>(null);
  const leftListRef = useRef<HTMLDivElement>(null);
  const rightListRef = useRef<HTMLDivElement>(null);
  const keepLeft = useMemo(() => (filterLeft ? trMatchedKeySet(left, filterLeft) : null), [left, filterLeft]);
  const keepRight = useMemo(() => (filterRight ? trMatchedKeySet(right, filterRight) : null), [right, filterRight]);
  // 过滤态强制展开全部分支（保证命中项可见）；否则用每栏真实展开态
  const openLeftView = useMemo(() => (filterLeft ? new Set(collectBranchKeys(left)) : openLeft), [left, openLeft, filterLeft]);
  const openRightView = useMemo(() => (filterRight ? new Set(collectBranchKeys(right)) : openRight), [right, openRight, filterRight]);

  const toggleCheck = (
    list: TreeNodeModel[],
    checked: Set<string>,
    set: (v: Set<string>) => void,
    key: string,
  ) => {
    // 2026-10-24：勾选级联（父子联动 + 半选），与发布端同口径
    trCascadeToggle(list, checked, set, key);
  };

  const toggleOpen = (
    open: Set<string>,
    set: (v: Set<string>) => void,
    key: string,
  ) => {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    set(next);
  };

  /** P3：全选 / 清空某栏勾选 */
  const selectAll = (side: "l" | "r") => {
    if (disabled) return;
    const list = side === "l" ? left : right;
    const set = side === "l" ? setCheckedLeft : setCheckedRight;
    set(new Set(trAllKeys(list)));
  };
  const clearAll = (side: "l" | "r") => {
    if (disabled) return;
    if (side === "l") setCheckedLeft(new Set());
    else setCheckedRight(new Set());
  };

  /** 移入：左栏勾选 → 右栏 */
  const moveToRight = () => {
    if (disabled || !checkedLeft.size) return;
    const { rest, moved } = extractSubtrees(left, checkedLeft);
    setLeft(rest);
    setRight((prev) => appendNodes(prev, moved, config.dedupe !== false));
    setCheckedLeft(new Set());
    setOpenRight((prev) => new Set([...prev, ...moved.length ? collectBranchKeys(moved) : []]));
  };

  /** 移出：右栏勾选 → 左栏 */
  const moveToLeft = () => {
    if (disabled || !checkedRight.size) return;
    const { rest, moved } = extractSubtrees(right, checkedRight);
    setRight(rest);
    setLeft((prev) => appendNodes(prev, moved, config.dedupe !== false));
    setCheckedRight(new Set());
    setOpenLeft((prev) => new Set([...prev, ...moved.length ? collectBranchKeys(moved) : []]));
  };

  /** 全部右移（»）：左栏整栏搬去右栏，与发布端 toRightAll 同口径 */
  const moveAllRight = () => {
    if (disabled || !left.length) return;
    const { rest, moved } = extractSubtrees(left, new Set(trAllKeys(left)));
    setLeft(rest);
    setRight((prev) => appendNodes(prev, moved, config.dedupe !== false));
    setCheckedLeft(new Set());
    setOpenRight((prev) => new Set([...prev, ...moved.length ? collectBranchKeys(moved) : []]));
  };

  /** 全部左移（«）：右栏整栏搬回左栏，与发布端 toLeftAll 同口径 */
  const moveAllLeft = () => {
    if (disabled || !right.length) return;
    const { rest, moved } = extractSubtrees(right, new Set(trAllKeys(right)));
    setRight(rest);
    setLeft((prev) => appendNodes(prev, moved, config.dedupe !== false));
    setCheckedRight(new Set());
    setOpenLeft((prev) => new Set([...prev, ...moved.length ? collectBranchKeys(moved) : []]));
  };

  /** P3：键盘导航（方向键/Home/End/Enter/Space），与发布端同判据 */
  const makeKeyDown = (
    flat: { node: TreeNodeModel; key: string; level: number }[],
    listRef: React.RefObject<HTMLDivElement | null>,
    activeKey: string | null,
    setActiveKey: (k: string | null) => void,
    toggleCheckFn: (key: string) => void,
    toggleOpenFn: (key: string) => void,
  ) => (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (!flat.length) return;
    const idx = flat.findIndex((r) => r.key === activeKey);
    const clamp = (n: number) => Math.max(0, Math.min(flat.length - 1, n));
    const focusKey = (k: string) => {
      setActiveKey(k);
      const el = listRef.current?.querySelector(`[data-key="${k}"]`) as HTMLElement | null;
      if (el) el.focus();
    };
    if (e.key === "ArrowDown") { e.preventDefault(); focusKey(flat[clamp(idx < 0 ? 0 : idx + 1)].key); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focusKey(flat[clamp(idx < 0 ? 0 : idx - 1)].key); }
    else if (e.key === "Home") { e.preventDefault(); focusKey(flat[0].key); }
    else if (e.key === "End") { e.preventDefault(); focusKey(flat[flat.length - 1].key); }
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (idx < 0) { focusKey(flat[0].key); return; }
      const r = flat[idx];
      toggleCheckFn(r.key);
      if (r.node.children && r.node.children.length) toggleOpenFn(r.key);
      focusKey(r.key);
    }
  };

  /** 单栏渲染（标题 + 搜索 + 树 + 复选框），节点递归渲染（支持任意层级） */
  const renderPanel = (cfg: {
    title: string;
    side: "l" | "r";
    list: TreeNodeModel[];
    checked: Set<string>;
    openView: Set<string>;
    keep: Set<string> | null;
    filterText: string;
    onFilterChange: (v: string) => void;
    activeKey: string | null;
    setActiveKey: (k: string | null) => void;
    listRef: React.RefObject<HTMLDivElement | null>;
    toggleCheckFn: (key: string) => void;
    toggleOpenFn: (key: string) => void;
  }) => {
    const { title, side, list, checked, openView, keep, filterText, onFilterChange, activeKey, setActiveKey, listRef, toggleCheckFn, toggleOpenFn } = cfg;
    const flat = flattenPanel(list, openView, keep);
    const noMatch = !!keep && keep.size === 0;
    const onKeyDown = makeKeyDown(flat, listRef, activeKey, setActiveKey, toggleCheckFn, toggleOpenFn);

    /** 单行（复选框 + 箭头 + 标签），子层缩进由 marginLeft 表达 */
    const renderRow = (node: TreeNodeModel, key: string, level: number): React.ReactNode => {
      // 搜索剪枝：按全量树算出的保留 key 集合跳过无关节点（保留原 key，勾选态不漂移）
      if (keep && !keep.has(key)) return null;
      const hasChildren = !!(node.children && node.children.length);
      const isOpen = openView.has(key);
      const isChecked = checked.has(key);
      // 半选：自身未勾选但子树有勾选（与发布端同口径）
      const isHalf = !isChecked && trAnyDescendantChecked(list, key, checked);
      const isActive = activeKey === key;
      return (
        <Box key={key} sx={{ display: "flex", flexDirection: "column" }}>
          <Box
            data-key={key}
            data-side={side}
            tabIndex={isActive ? 0 : -1}
            onFocus={() => setActiveKey(key)}
            onClick={() => {
              if (disabled) return;
              toggleCheckFn(key);
              if (hasChildren) toggleOpenFn(key);
              setActiveKey(key);
            }}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              padding: "2px 6px",
              marginLeft: `${level * s.indent}px`,
              cursor: "pointer",
              borderRadius: "3px",
              "&:hover": { backgroundColor: s.hoverBg },
              outline: "none",
              ...(isActive ? { outline: `2px solid ${s.activeColor}`, outlineOffset: "-2px" } : {}),
              userSelect: "none",
            }}
          >
            {/* 复选框（穿梭框核心交互） */}
            <Box
              component="span"
              sx={{
                width: "13px",
                height: "13px",
                flexShrink: 0,
                borderRadius: "2px",
                border: `1px solid ${isChecked ? s.activeColor : s.iconColor}`,
                backgroundColor: isChecked ? s.activeColor : "transparent",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#fff",
                fontSize: "9px",
                lineHeight: 1,
              }}
            >
              {isChecked ? "✓" : isHalf ? "–" : ""}
            </Box>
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
                <svg width="12" height="12" viewBox="0 0 24 24">
                  <path d="M10 17l5-5-5-5z" fill="currentColor" />
                </svg>
              </Box>
            ) : (
              <Box component="span" sx={{ display: "inline-flex", width: "12px", flexShrink: 0 }} />
            )}
            {/* 节点图标：数据里配了 icon/menuIcon 才渲染（Material 几何表，未知名回落实心点）；无图标行不占位 */}
          {nodeIconName(node) && (
              <Box
                component="span"
                sx={{
                  display: "inline-flex",
                  flexShrink: 0,
                  color: isChecked ? s.activeColor : hasChildren ? s.iconColor : s.leafIconColor,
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
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {node.label}
            </Box>
          </Box>
          {hasChildren && isOpen && (
            <Box sx={{ display: "flex", flexDirection: "column" }}>
              {node.children!.map((child, i) => renderRow(child, `${key}-${i}`, level + 1))}
            </Box>
          )}
        </Box>
      );
    };

    return (
      <Box sx={{ flex: "1 1 0", minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
        <Box
          sx={{
            fontSize: `${Math.max(11, s.fontSize - 1)}px`,
            color: s.iconColor,
            padding: "0 2px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span>{title}</span>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
            <span>{checked.size || ""}</span>
            {miniBtn("✓", i18n.t("editor:TreeTransferRenderer.s_3"), () => selectAll(side), disabled)}
            {miniBtn("✕", i18n.t("editor:TreeTransferRenderer.s_4"), () => clearAll(side), disabled)}
          </Box>
        </Box>
        <Box
          component="input"
          value={filterText}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onFilterChange(e.target.value)}
          placeholder={i18n.t("editor:TreeTransferRenderer.s_5")}
          disabled={disabled}
          sx={{
            width: "100%",
            boxSizing: "border-box",
            marginBottom: "4px",
            padding: "3px 8px",
            fontSize: `${Math.max(11, s.fontSize - 1)}px`,
            color: s.textColor,
            backgroundColor: (s as any).searchBg || "#fff",
            border: `1px solid ${(s as any).searchBorder || s.lineColor}`,
            borderRadius: "3px",
            outline: "none",
          }}
        />
        <Box
          ref={listRef}
          data-list={side}
          onKeyDown={onKeyDown}
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            border: `1px solid ${s.lineColor}`,
            borderRadius: "3px",
            padding: "4px 0",
          }}
        >
          {list.length === 0 ? (
            <Box sx={{ padding: "8px", textAlign: "center", fontSize: `${s.fontSize}px`, color: s.iconColor, opacity: 0.7 }}>
              {s.emptyText}
            </Box>
          ) : noMatch ? (
            <Box sx={{ padding: "8px", textAlign: "center", fontSize: `${s.fontSize}px`, color: s.iconColor, opacity: 0.7 }}>
              {i18n.t(`editor:TreeTransferRenderer.t_13`)}
            </Box>
          ) : (
            list.map((node, i) => renderRow(node, `${i}`, 0))
          )}
        </Box>
      </Box>
    );
  };

  const btn = (label: string, title: string, onClick: () => void, disabledBtn: boolean) => (
    <Box
      onClick={onClick}
      title={title}
      sx={{
        width: "24px",
        height: "24px",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "3px",
        fontSize: "13px",
        color: disabledBtn ? s.iconColor : s.activeColor,
        opacity: disabledBtn ? 0.4 : 1,
        cursor: disabledBtn ? "default" : "pointer",
        backgroundColor: s.hoverBg,
        "&:hover": disabledBtn ? {} : { backgroundColor: s.activeBg },
        userSelect: "none",
      }}
    >
      {label}
    </Box>
  );

  return (
    <Box sx={{ width: "100%", height: "100%", display: "flex", alignItems: "stretch", gap: "8px" }}>
      {virtualOn ? (
        <TransferPanelVirtual
          title={titleLeft}
          side="l"
          list={left}
          checked={checkedLeft}
          open={openLeftView}
          keep={keepLeft}
          filterText={filterLeft}
          onFilterChange={setFilterLeft}
          activeKey={activeLeft}
          setActiveKey={setActiveLeft}
          toggleCheckFn={(k) => toggleCheck(left, checkedLeft, setCheckedLeft, k)}
          toggleOpenFn={(k) => toggleOpen(openLeft, setOpenLeft, k)}
          onSelectAll={() => selectAll("l")}
          onClear={() => clearAll("l")}
          rowH={rowH}
          overscan={overscan}
          s={s}
          showIcon={s.showIcon}
          disabled={disabled}
        />
      ) : (
        renderPanel({
          title: titleLeft,
          side: "l",
          list: left,
          checked: checkedLeft,
          openView: openLeftView,
          keep: keepLeft,
          filterText: filterLeft,
          onFilterChange: setFilterLeft,
          activeKey: activeLeft,
          setActiveKey: setActiveLeft,
          listRef: leftListRef,
          toggleCheckFn: (k) => toggleCheck(left, checkedLeft, setCheckedLeft, k),
          toggleOpenFn: (k) => toggleOpen(openLeft, setOpenLeft, k),
        })
      )}
      {/* 中间按钮组：Ant 同款四钮（自上而下）› 选中右移 / » 全部右移 / « 全部左移 / ‹ 选中左移；
          »/« 成对出现，由 showMoveAll（历史键 showReverse）门控，老配置关掉时零按钮 */}
      <Box sx={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: "6px", flexShrink: 0 }}>
        {btn("›", i18n.t("editor:TreeTransferRenderer.s_6"), moveToRight, disabled || !checkedLeft.size)}
        {showMoveAll && btn("»", i18n.t("editor:TreeTransferRenderer.s_7"), moveAllRight, disabled || !left.length)}
        {showMoveAll && btn("«", i18n.t("editor:TreeTransferRenderer.s_8"), moveAllLeft, disabled || !right.length)}
        {btn("‹", i18n.t("editor:TreeTransferRenderer.s_9"), moveToLeft, disabled || !checkedRight.size)}
      </Box>
      {virtualOn ? (
        <TransferPanelVirtual
          title={titleRight}
          side="r"
          list={right}
          checked={checkedRight}
          open={openRightView}
          keep={keepRight}
          filterText={filterRight}
          onFilterChange={setFilterRight}
          activeKey={activeRight}
          setActiveKey={setActiveRight}
          toggleCheckFn={(k) => toggleCheck(right, checkedRight, setCheckedRight, k)}
          toggleOpenFn={(k) => toggleOpen(openRight, setOpenRight, k)}
          onSelectAll={() => selectAll("r")}
          onClear={() => clearAll("r")}
          rowH={rowH}
          overscan={overscan}
          s={s}
          showIcon={s.showIcon}
          disabled={disabled}
        />
      ) : (
        renderPanel({
          title: titleRight,
          side: "r",
          list: right,
          checked: checkedRight,
          openView: openRightView,
          keep: keepRight,
          filterText: filterRight,
          onFilterChange: setFilterRight,
          activeKey: activeRight,
          setActiveKey: setActiveRight,
          listRef: rightListRef,
          toggleCheckFn: (k) => toggleCheck(right, checkedRight, setCheckedRight, k),
          toggleOpenFn: (k) => toggleOpen(openRight, setOpenRight, k),
        })
      )}
    </Box>
  );
}

/** P3：标题行迷你动作按钮（全选 / 清空），禁用态挂 is-off */
function miniBtn(label: string, title: string, onClick: () => void, disabled: boolean) {
  return (
    <Box
      onClick={onClick}
      title={title}
      sx={{
        width: "18px",
        height: "18px",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "3px",
        fontSize: "11px",
        backgroundColor: "transparent",
        color: disabled ? "gray" : "inherit",
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? "default" : "pointer",
        "&:hover": disabled ? {} : { backgroundColor: "rgba(0,0,0,0.08)" },
        userSelect: "none",
      }}
    >
      {label}
    </Box>
  );
}

/**
 * 穿梭框·虚拟滚动面板（双栏各自独立窗口化；对齐发布端 treeTransferVirtualCodegen）。
 *
 * 固定行高 rowH（border-box）+ 扁平化切片：按展开集把可见树压成一维行，只渲染可视窗口。
 * 非虚拟路径仍走 renderPanel 的递归渲染（行为不变）。
 */
function flattenPanel(
  list: TreeNodeModel[],
  open: Set<string>,
  keep?: Set<string> | null,
): { node: TreeNodeModel; key: string; level: number }[] {
  const out: { node: TreeNodeModel; key: string; level: number }[] = [];
  const walk = (arr: TreeNodeModel[], pk: string) => {
    arr.forEach((n, i) => {
      const k = pk ? `${pk}-${i}` : `${i}`;
      if (keep && !keep.has(k)) return;
      out.push({ node: n, key: k, level: pk ? pk.split("-").length : 0 });
      if (n.children && n.children.length && open.has(k)) walk(n.children, k);
    });
  };
  walk(list, "");
  return out;
}

function TransferPanelVirtual(props: {
  title: string;
  side: "l" | "r";
  list: TreeNodeModel[];
  checked: Set<string>;
  open: Set<string>;
  keep: Set<string> | null;
  filterText: string;
  onFilterChange: (v: string) => void;
  activeKey: string | null;
  setActiveKey: (k: string | null) => void;
  toggleCheckFn: (key: string) => void;
  toggleOpenFn: (key: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  rowH: number;
  overscan: number;
  s: ReturnType<typeof resolveTreeStyle>;
  showIcon: boolean;
  disabled: boolean;
}) {
  const {
    title, side, list, checked, open, keep, filterText, onFilterChange, activeKey, setActiveKey,
    toggleCheckFn, toggleOpenFn, onSelectAll, onClear, rowH, overscan, s, showIcon, disabled,
  } = props;
  const rows = useMemo(() => flattenPanel(list, open, keep), [list, open, keep]);
  const win = useTreeWindowing({ rows, rowH, overscan });
  const noMatch = !!keep && keep.size === 0;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (!rows.length) return;
    const idx = rows.findIndex((r) => r.key === activeKey);
    const clamp = (n: number) => Math.max(0, Math.min(rows.length - 1, n));
    const focusKey = (k: string) => {
      setActiveKey(k);
      const el = win.scrollRef.current?.querySelector(`[data-key="${k}"]`) as HTMLElement | null;
      if (el) el.focus();
    };
    if (e.key === "ArrowDown") { e.preventDefault(); focusKey(rows[clamp(idx < 0 ? 0 : idx + 1)].key); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focusKey(rows[clamp(idx < 0 ? 0 : idx - 1)].key); }
    else if (e.key === "Home") { e.preventDefault(); focusKey(rows[0].key); }
    else if (e.key === "End") { e.preventDefault(); focusKey(rows[rows.length - 1].key); }
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (idx < 0) { focusKey(rows[0].key); return; }
      const r = rows[idx];
      toggleCheckFn(r.key);
      if (r.node.children && r.node.children.length) toggleOpenFn(r.key);
      focusKey(r.key);
    }
  };

  const renderFlatRow = (node: TreeNodeModel, key: string, level: number): React.ReactNode => {
    const hasChildren = !!(node.children && node.children.length);
    const isOpen = open.has(key);
    const isChecked = checked.has(key);
    // 半选：自身未勾选但子树有勾选（与发布端同口径）
    const isHalf = !isChecked && trAnyDescendantChecked(list, key, checked);
    const isActive = activeKey === key;
    return (
      <Box
        key={key}
        data-key={key}
        data-side={side}
        tabIndex={isActive ? 0 : -1}
        onFocus={() => setActiveKey(key)}
        onClick={() => {
          if (disabled) return;
          toggleCheckFn(key);
          if (hasChildren) toggleOpenFn(key);
          setActiveKey(key);
        }}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "4px",
          padding: "0 6px",
          marginLeft: `${level * s.indent}px`,
          height: `${rowH}px`,
          boxSizing: "border-box",
          cursor: "pointer",
          borderRadius: "3px",
          "&:hover": { backgroundColor: s.hoverBg },
          outline: "none",
          ...(isActive ? { outline: `2px solid ${s.activeColor}`, outlineOffset: "-2px" } : {}),
          userSelect: "none",
        }}
      >
        {/* 复选框（穿梭框核心交互） */}
        <Box
          component="span"
          sx={{
            width: "13px",
            height: "13px",
            flexShrink: 0,
            borderRadius: "2px",
            border: `1px solid ${isChecked ? s.activeColor : s.iconColor}`,
            backgroundColor: isChecked ? s.activeColor : "transparent",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#fff",
            fontSize: "9px",
            lineHeight: 1,
          }}
        >
          {isChecked ? "✓" : isHalf ? "–" : ""}
        </Box>
        {hasChildren && showIcon ? (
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
            <svg width="12" height="12" viewBox="0 0 24 24">
              <path d="M10 17l5-5-5-5z" fill="currentColor" />
            </svg>
          </Box>
        ) : (
          <Box component="span" sx={{ display: "inline-flex", width: "12px", flexShrink: 0 }} />
        )}
        {nodeIconName(node) && (
          <Box
            component="span"
            sx={{
              display: "inline-flex",
              flexShrink: 0,
              color: isChecked ? s.activeColor : hasChildren ? s.iconColor : s.leafIconColor,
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
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {node.label}
        </Box>
      </Box>
    );
  };

  return (
    <Box sx={{ flex: "1 1 0", minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
      <Box
        sx={{
          fontSize: `${Math.max(11, s.fontSize - 1)}px`,
          color: s.iconColor,
          padding: "0 2px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <span>{title}</span>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
          <span>{checked.size || ""}</span>
          {miniBtn("✓", i18n.t("editor:TreeTransferRenderer.s_10"), onSelectAll, disabled)}
          {miniBtn("✕", i18n.t("editor:TreeTransferRenderer.s_11"), onClear, disabled)}
        </Box>
      </Box>
      <Box
        component="input"
        value={filterText}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onFilterChange(e.target.value)}
        placeholder={i18n.t("editor:TreeTransferRenderer.s_12")}
        disabled={disabled}
        sx={{
          width: "100%",
          boxSizing: "border-box",
          marginBottom: "4px",
          padding: "3px 8px",
          fontSize: `${Math.max(11, s.fontSize - 1)}px`,
          color: s.textColor,
          backgroundColor: (s as any).searchBg || "#fff",
          border: `1px solid ${(s as any).searchBorder || s.lineColor}`,
          borderRadius: "3px",
          outline: "none",
        }}
      />
      <Box
        ref={win.scrollRef as React.RefObject<HTMLDivElement>}
        data-list={side}
        onScroll={win.onScroll}
        onKeyDown={handleKeyDown}
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          border: `1px solid ${s.lineColor}`,
          borderRadius: "3px",
          padding: "4px 0",
        }}
      >
        {list.length === 0 ? (
          <Box sx={{ padding: "8px", textAlign: "center", fontSize: `${s.fontSize}px`, color: s.iconColor, opacity: 0.7 }}>
            {s.emptyText}
          </Box>
        ) : noMatch ? (
          <Box sx={{ padding: "8px", textAlign: "center", fontSize: `${s.fontSize}px`, color: s.iconColor, opacity: 0.7 }}>
            {i18n.t(`editor:TreeTransferRenderer.t_14`)}
          </Box>
        ) : (
          <Box sx={{ height: `${win.slice.totalH}px`, position: "relative" }}>
            <Box sx={{ height: `${win.slice.padTop}px` }} />
            {win.visible.map((r) => renderFlatRow(r.node, r.key, r.level))}
            <Box sx={{ height: `${win.slice.padBottom}px` }} />
          </Box>
        )}
      </Box>
    </Box>
  );
}
