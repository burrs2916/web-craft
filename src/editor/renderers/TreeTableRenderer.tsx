import i18n from "../../core/i18n";
import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useTreeNodeAction } from "./useTreeNodeAction";
import { useLinkedNodePath, linkedNodeRing } from "./treeNodeLinkage";
import { useEditorStore } from "../../store/editorStore";
import { useTreeLazyLoad } from "../hooks/useTreeLazyLoad";
import { useTreeWindowing } from "../hooks/useTreeWindowing";
import {
  cascadeCheck,
  collectBranchKeys,
  collectKeysByLevel,
  filterTreeNodes,
  collectMatchedKeys,
  flattenTreeTable,
  hasCheckedDescendant,
  isFullyChecked,
  inferTreeColumnDefs,
  mergeColumnDefs,
  parseColumnDefs,
  sortTreeTableRows,
  treeCellText,
  visibleColumnDefs,
  type TreeTableRow,
} from "../data/tableData";
import { resolveTreeStyle } from "../data/tableStyle";
import { nodeIconName } from "../data/tableData";
import { resolveIcon } from "../plugins/IconResolver";

/* 富单元格 URL 协议白名单（P2-c）：与表格家族 TableRenderer.isSafeUrl / 发布端 cellRich 的
   safeUrl 同口径 —— link/image 列的 href/src 只放行 http/https/data，其余按不安全处理
   （link → #unsafe 占位、image → 不渲染），防 javascript: 等协议。 */
const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "data:"]);
function isSafeUrl(url: string): boolean {
  try { return SAFE_URL_PROTOCOLS.has(new URL(url, "http://localhost").protocol); } catch { return false; }
}

/**
 * 树形控件·树形表格（tree-table）编辑区渲染器
 *
 * 树 + 右侧多列数据（组织架构、分类管理、文件列表带大小/时间等场景）。
 *
 * 与其它树类型的差异：**不自己定义列模型**，直接复用表格的列口径
 * （parseColumnDefs / visibleColumnDefs），避免树表格与普通表格两套列语义。
 *
 * 结构：第一列是树（可展开/折叠，按层级缩进），右侧各列按 field 从节点取值
 * （treeCellText）。键路径与展开集合同源。
 *
 * 虚拟滚动（2026-10-19，默认开启）：大数据场景下只渲染可视窗口内的行，
 * 上下占位撑开滚动高度；切片走共享 useTreeWindowing（与发布端同口径）。
 * virtual 关闭时全量渲染、行高回落 minHeight 自适应（老实例行为逐字节不变）。
 */
export function TreeTableRenderer(props: ComponentRendererProps) {
  const { config, componentId, mode } = props;
  // 节点动作：判据与派发收敛在共享 hook（与发布端同口径）
  const fireNodeAction = useTreeNodeAction(props);
  // 画布↔面板节点互选：编辑态读 store 里的联动选中路径（label 路径口径，flattenTreeTable 逐行携带）
  const linkedPath = useLinkedNodePath(componentId);
  // 节点联动自报（与基础树/多选树/复选框树同口径）：刻意不标 data-node-path ——
  // 画布 onClickCapture 会对带该属性的元素 preventDefault+stopPropagation，把行内
  // onClick（选中/展开/懒加载/重试）整个掐断；改为编辑态自报写回 store，联动照常。
  const selectTreeNode = useEditorStore((st) => st.selectTreeNode);
  const reportNodePath = (path: string) => {
    if (mode === "edit" && componentId) selectTreeNode(componentId, path);
  };
  const s = resolveTreeStyle(config);
  const disabled = s.disabled;
  const rowH = s.virtualRowHeight;
  // 虚拟滚动（2026-10-19 下沉为树家族共享能力）：老实例无 virtual 键 → false → 全量渲染
  const virtual = s.virtual;
  /* ─── 表格形态视觉属性（2026-10-20 P2-a，与发布端 tree-table 同口径）───
     老实例无键 → resolveTreeStyle 回落值 = 迁移前行为（showHeader true / headerHeight 0
     / rowHover true / stripe 关）→ 编辑区渲染与迁移前一致。 */
  const showHeader = s.showHeader === true;
  const headerMinH = s.headerHeight > 0 ? s.headerHeight : rowH;
  const stripeOn = s.stripeEnabled === true;
  const rowHoverOn = s.rowHoverEnabled === true;

  const expandLevel = Number(config.defaultExpandLevel ?? 99);
  // 取数 / 展开 / 懒加载状态机下沉到共享 useTreeLazyLoad（15 个树变体共用，与发布端同口径）。
  // 树表格保留自身 expanded（flattenTreeTable 依赖它），按 origin 播种/复位（避免懒合并触发 expanded 重置→节点莫名折叠）。展开懒节点时触发 loadChildren。
  const { nodes: data, origin, lazyEnabled, loadChildren, isLoading, isFailed, retry, isApi, fieldMap } = useTreeLazyLoad({ config, expandLevel, disabled });

  // 列定义：复用表格口径（面板 columns JSON → ColumnDef[] → 过滤 visible）
  // 接口/绑定源模式：列跟随接口数据动态出现（infer 全树业务字段 + merge「panel 优先」），
  // 与发布端 P2 同口径；静态模式只用面板列（零变化）。
  const columns = useMemo(() => {
    const panelColumns = parseColumnDefs(config.columns);
    if (isApi) {
      return visibleColumnDefs(mergeColumnDefs(inferTreeColumnDefs(origin, fieldMap), panelColumns));
    }
    return visibleColumnDefs(panelColumns);
  }, [config.columns, isApi, origin, fieldMap]);

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    new Set(expandLevel >= 99 ? collectBranchKeys(origin) : collectKeysByLevel(origin, expandLevel)),
  );
  const [selected, setSelected] = useState("");

  /* ─── 内置搜索过滤（2026-10-20 P1-4，与 tree-search 家族同口径）───
     搜索框隔离在 role=tree 键盘容器之外（避免打字时空格/回车误触树导航）；
     命中项保留整棵子树 + 父链保留 + 无关剪枝（filterTreeNodes 同口径）；
     搜索时把展开集覆盖为命中键（collectMatchedKeys），保证i18n.t("editor:TreeTableRenderer.s_1")；
     关键字为空 → 退回用户手动展开态（expanded 原样）。默认关闭（老实例无键）。 */
  const searchEnabled = config.searchable === true;
  // 展开/折叠全部工具条（P2-a）：老实例无 showToolbar 键 → 不渲染
  const showToolbar = config.showToolbar === true;
  const [keyword, setKeyword] = useState("");
  const noMatchText = String(config.noMatchText ?? i18n.t("editor:TreeTableRenderer.s_2"));
  // 跨列搜索（2026-10-21 P1-搜索）：命中判据含所有数据列字段（fieldHit），按 type/size 等列值也能搜到
  const columnFields = useMemo(() => columns.map((c) => c.field), [columns]);
  // 富渲染（P2-c）：任一列 type=link 时行点击放过链接（点链接只导航，不连带选中/展开），
  // 与发布端 linkEnabled 门控的 closest('a') 守卫同口径
  const linkEnabled = useMemo(() => columns.some((c) => c.type === "link"), [columns]);

  /* ─── 树连接线（2026-10-20 补齐 tree 家族能力：树形控件/多选树/勾选树都有此开关）───
     树表格是**扁平行**结构（无嵌套 DOM），故连接线按「行内伪元素」画，与 tree 家族同几何：
       RAIL = 父导轨 x（= 父级箭头中心 = min(14, indent)）；
       竖线段：x = 6 + (level-1)*indent + RAIL（本行的父导轨），从行顶贯穿到行底；
       横拐角：同 x 起，宽 indent-RAIL → 正好接到本行箭头左缘（箭头 x = 6 + level*indent）。
     默认关闭（老实例无 showLine 键 → 零影响）。 */
  const showLine = s.showLine === true;
  const RAIL = Math.min(14, s.indent);
  const railX = (level: number) => 6 + (level - 1) * s.indent + RAIL;
  /* ─── 冻结树列（P1-冻结，2026-10-21）：sticky 树格 + 表头首格。
     底色由 renderRow 内联算（选中/全勾 > 半选 > 斑马 > 基础 bodyBgColor），与发布端 --ttrowbg 同口径。
     老实例无 freezeTreeColumn 键 → false → 不加 sticky，逐字节不变。 ─── */
  const freezeOn = s.freezeTreeColumn === true;

  /* ─── 复选框多选（2026-10-20 P1-3，与 tree-checkbox 家族同口径）───
     勾选集合 checked + cascadeCheck 级联（勾父铺满全部后代 / 取消清空）；
     半选态派生（hasCheckedDescendant），不存状态。默认关闭（老实例无键）。 */
  const checkEnabled = config.showCheckbox === true;
  const [checked, setChecked] = useState<Set<string>>(() =>
    new Set(String(config.defaultCheckedKeys ?? "").split(",").map((k) => k.trim()).filter(Boolean)),
  );
  const toggleCheck = (key: string, want: boolean) => {
    setChecked((prev) => cascadeCheck(data, key, want, prev));
  };

  useEffect(() => {
    setExpanded(expandLevel >= 99 ? new Set(collectBranchKeys(origin)) : new Set(collectKeysByLevel(origin, expandLevel)));
  }, [origin, expandLevel]);

  // 搜索过滤（P1-4）：关键字为空 → 用用户手动展开态；非空 → 过滤树 + 展开覆盖为命中键
  const kw = keyword.trim();
  const kwLower = kw.toLowerCase();
  const filtered = useMemo(
    () => (kw ? filterTreeNodes(data, kw, columnFields) : data),
    [data, kw, columnFields],
  );
  const searchExpanded = useMemo(
    () => (kw ? new Set(collectMatchedKeys(data, kw, columnFields)) : null),
    [data, kw, columnFields],
  );
  const rows = useMemo(
    () => flattenTreeTable(filtered as typeof data, searchExpanded ?? expanded, columns),
    [filtered, expanded, searchExpanded, columns],
  );

  /* ─── 列排序（2026-10-20 P1-2，与表格组件 / 发布端 sortRows 同口径）───
     排序为纯行视图操作：sortTreeTableRows 按父键分组排序后 DFS 重建，row.key 不变
     → 展开/选中/懒加载状态零漂移。窗口化与键盘导航都走排序后的 viewRows
     （视觉顺序 = 交互顺序）。 */
  const [sortField, setSortField] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | "none">("none");
  const viewRows = useMemo(
    () => sortTreeTableRows(rows, columns, sortField, sortOrder),
    [rows, columns, sortField, sortOrder],
  );

  // 窗口化内核（无条件调用 —— hooks 规则；virtual 关闭时忽略切片结果，走全量渲染）。
  // 虚拟滚动必须固定行高：行样式按 virtual 切 height/minHeight。
  // ensureVisible：键盘导航把焦点行滚进视口（与发布端 treeKeyboardRuntime 同口径）。
  const { scrollRef, onScroll, slice, visible, ensureVisible } = useTreeWindowing({
    rows: viewRows,
    rowH,
    overscan: s.overscan,
  });

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /* ─── 表头全选（P2-b）：对当前可见行（viewRows）级联勾选/取消，半选/全选态派生（与发布端 tcSelectAll 同口径）─── */
  const allVisibleChecked = checkEnabled && viewRows.length > 0 && viewRows.every((r) => isFullyChecked(checked, r.key, r.node));
  const someVisibleChecked = checkEnabled && !allVisibleChecked && viewRows.some((r) => checked.has(r.key) || hasCheckedDescendant(checked, r.key));
  const toggleSelectAll = () => {
    if (disabled || viewRows.length === 0) return;
    let next = checked;
    viewRows.forEach((r) => { next = cascadeCheck(data, r.key, !allVisibleChecked, next); });
    setChecked(next);
  };

  /* ─── 键盘导航（2026-10-20 P0-4：ARIA tree 模式，与 TreeRenderer / 发布端 treeKeyboardRuntime 同口径）───
     模型 = 扁平化全量行（viewRows 即排序后的 flatten 产物，与展开集合同源）；
     Enter/Space 与点击同判据（独占动作优先 → 展开折叠 → 懒加载按需拉子层）。 */
  const rowExpandable = (row: (typeof viewRows)[number]) =>
    row.hasChildren || (lazyEnabled && !row.node.isLeaf);
  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || viewRows.length === 0) return;
    const cur = viewRows.findIndex((r) => r.key === selected);
    const clamp = (n: number) => Math.max(0, Math.min(viewRows.length - 1, n));
    // 键盘移动同样自报 + 滚动跟随：编辑态高亮读 store（本地 selected 不被读取），无反馈=导航无感知
    const move = (n: number) => {
      const idx = clamp(n);
      const row = viewRows[idx];
      setSelected(row.key);
      reportNodePath(row.path);
      ensureVisible(idx);
    };
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); move(cur + 1); break;
      case "ArrowUp": e.preventDefault(); move(cur - 1); break;
      case "ArrowRight": {
        e.preventDefault();
        const row = viewRows[clamp(cur)];
        if (rowExpandable(row) && !row.isOpen) {
          toggleExpand(row.key);
          if (lazyEnabled) loadChildren(row.node, row.key);
        } else move(cur + 1);    // 已展开 → 进入下一行
        break;
      }
      case "ArrowLeft": {
        e.preventDefault();
        const row = viewRows[clamp(cur)];
        if (rowExpandable(row) && row.isOpen) toggleExpand(row.key);
        else move(cur - 1);    // 已折叠 → 回到上一行
        break;
      }
      case "Enter":
      case " ": {
        // 复选框模式（P1-3）：Space = 级联勾选（对齐 tree-checkbox 家族语义），Enter 保持选中/展开
        if (e.key === " " && checkEnabled) {
          e.preventDefault();
          const row = viewRows[clamp(cur)];
          if (!row) break;
          setSelected(row.key);
          reportNodePath(row.path);
          toggleCheck(row.key, !checked.has(row.key));
          break;
        }
        e.preventDefault();
        const row = viewRows[clamp(cur)];
        if (!row) break;
        setSelected(row.key);
        reportNodePath(row.path);
        // 与点击同判据：带动作的节点只执行动作（编辑区按惯例只派发，不真导航）
        if (fireNodeAction(row.node, row.key)) return;
        if (rowExpandable(row)) {
          toggleExpand(row.key);
          if (lazyEnabled) loadChildren(row.node, row.key);
        }
        break;
      }
      default:
        break;
    }
  };

  /* 命中高亮：把标签里命中关键字的那段包进 <span>（hitColor + 字重 600）。
     与发布端 -hl 类规则同口径；空关键字原样返回（不增高亮开销）。 */
  const highlightLabel = (label: string, kw: string): React.ReactNode => {
    if (!kw) return label;
    const lower = label.toLowerCase();
    const out: React.ReactNode[] = [];
    let i = 0;
    let seg = 0;
    for (;;) {
      const at = lower.indexOf(kw, i);
      if (at < 0) {
        out.push(label.slice(i));
        break;
      }
      if (at > i) out.push(label.slice(i, at));
      out.push(
        <span key={`hl-${seg++}`} style={{ color: s.hitColor, fontWeight: 600 }}>
          {label.slice(at, at + kw.length)}
        </span>,
      );
      i = at + kw.length;
    }
    return out;
  };

  // globalIdx = 全局行索引（排序/过滤后的视觉顺序）：斑马纹按它算奇偶 ——
  // 切片内索引会随滚动窗口漂移（同一行忽明忽暗），与发布端 rows[__i].__ri 同口径
  const renderRow = (row: TreeTableRow, globalIdx: number) => {
    const isSelected = selected === row.key;
    const expandable = row.hasChildren || (lazyEnabled && !row.node.isLeaf);
    const isLoadingThis = isLoading(row.key);
    const isFailedThis = isFailed(row.key);
    // 勾选态派生（半选不存储，与发布端 tcAllChecked/tcHasDesc 同口径）
    // 全勾 = 叶子 CHECKED[key] 或 分支全部子全勾（递归）；半选 = 自身未全勾但有后代被勾
    const isChecked = checkEnabled && isFullyChecked(checked, row.key, row.node);
    const isHalf = checkEnabled && !isChecked && hasCheckedDescendant(checked, row.key);
    // 斑马纹（P2-a）：奇数行（1 起）铺 stripeColor；选中/勾选底色优先（与发布端
    // .is-stripe 置于 .is-sel/.is-checked 之前的特异性序同效）
    const isStripe = stripeOn && globalIdx % 2 === 1;
    // 冻结列底色（仅 sticky 树格用）：选中/全勾 > 半选 > 斑马 > 基础 bodyBgColor（与发布端 --ttrowbg 同口径）
    const frozenBg = isSelected || isChecked ? s.activeBg : isHalf ? s.halfBg : isStripe ? s.stripeColor : s.bodyBgColor;
    return (
      <Box
        key={row.key}
        data-key={row.key}
        role="treeitem"
        aria-expanded={expandable}
        aria-selected={isSelected}
        aria-checked={checkEnabled ? (isChecked ? true : isHalf ? "mixed" : false) : undefined}
        // is-ro：只读态标记（tree 家族同款：禁掉手型光标与悬停底色的判据）
        className={disabled ? "is-ro" : undefined}
        onClick={(e: React.MouseEvent) => {
          if (disabled) return;
          // 复选框区点击只走勾选（box 自己 stopPropagation；双保险防边缘冒泡）
          if (checkEnabled && (e.target as Element).closest?.("[data-wc-box]")) return;
          // 链接单元格（P2-c）：点链接只导航，不连带选中/展开（与发布端 closest('a') 守卫同口径）。
          // 编辑态阻断原生跳转（会把用户带离编辑器）；预览态放行 = 发布端行为。
          // 不 stopPropagation：click 继续冒泡到画布组件层（编辑态选中组件 / 预览态派发组件级 onClick）。
          if (linkEnabled && (e.target as Element).closest?.("a")) {
            if (mode !== "preview") e.preventDefault();
            return;
          }
          // 失败态：点击重试（重试优先级高于节点动作/展开 —— 用户明确要的是"再试一次"）
          if (isFailedThis) {
            retry(row.node, row.key);
            return;
          }
          setSelected(row.key);
          reportNodePath(row.path);
          // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
          if (fireNodeAction(row.node, row.key)) return;
          if (expandable) {
            toggleExpand(row.key);
            // 懒加载节点：展开时按需拉子层（loadChildren 自带 needsLazyLoad 守卫，非懒节点 no-op）
            if (lazyEnabled) loadChildren(row.node, row.key);
          }
        }}
        sx={{
          display: "flex",
          alignItems: "stretch",
          minHeight: `${rowH}px`,
          // 虚拟滚动必须固定行高才能算偏移（关闭时保持 minHeight 自适应，迁移前行为）
          ...(virtual ? { height: `${rowH}px` } : {}),
          borderBottom: `1px solid ${s.lineColor}`,
          cursor: disabled ? "default" : "pointer",
          // 底色优先级：单选选中 > 全勾 > 半选 > 斑马纹（与发布端类规则序同效）
          backgroundColor: isSelected ? s.activeBg : isChecked ? s.activeBg : isHalf ? s.halfBg : isStripe ? s.stripeColor : "transparent",
          // hover 门控（P2-a）：rowHoverEnabled 关闭 → 无悬浮高亮（与发布端零注入同口径）
          "&:hover": disabled || !rowHoverOn
            ? {}
            : { backgroundColor: isSelected || isChecked ? s.activeBg : isHalf ? s.halfBg : s.hoverBg },
          userSelect: "none",
          // 面板→画布联动高亮环：仅编辑态出现
          ...(mode === "edit" && linkedPath === row.path ? linkedNodeRing(s.activeColor) : {}),
        }}
      >
        {/* 复选框（P1-3）：点击不触发行逻辑（stopPropagation），级联勾选 */}
        {checkEnabled && (
          <Box
            component="span"
            data-wc-box="1"
            onClick={(e: React.MouseEvent) => {
              e.stopPropagation();
              if (disabled) return;
              toggleCheck(row.key, !isChecked);
              reportNodePath(row.path);
            }}
            sx={{
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: `${s.checkSize}px`,
              height: `${s.checkSize}px`,
              marginLeft: "6px",
              borderRadius: "2px",
              border: `1px solid ${isChecked || isHalf ? s.checkActive : s.checkBorder}`,
              backgroundColor: isChecked ? s.checkActive : isHalf ? s.checkIndeterminate : "transparent",
              cursor: disabled ? "default" : "pointer",
              lineHeight: 0,
            }}
          >
            {/* 全选=对勾；半选=横杠（与发布端 boxHTML 同款几何） */}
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
        )}
        {/* 第一列：树（缩进 + 展开箭头 + 标签） */}
        <Box
          // data-wc-tree：树列测试钩子（同款 data-wc-lbl / data-wc-box；编辑区是 MUI emotion 类名，
          // 发布端是 ${uid}-tree 类名 —— 统一用属性钩子做两端对等断言）
          data-wc-tree=""
          // is-sub：子层级行（连接线判据，与发布端 .is-sub 同命名）
          className={showLine && row.level > 0 ? "is-sub" : undefined}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "4px",
            paddingLeft: `${6 + row.level * s.indent}px`,
            paddingRight: "6px",
            flex: "1 1 auto",
            minWidth: 0,
            // 冻结（P1-冻结）：sticky 左冻结 + 不透明底色（高亮行跟随、基础行 bodyBgColor）
            ...(freezeOn
              ? { position: "sticky", left: 0, zIndex: 2, backgroundColor: frozenBg }
              : {}),
            // 连接线（showLine）：父导轨竖线段 + 本行横拐角（扁平行结构的纯 CSS 画法）
            ...(showLine && row.level > 0
              ? {
                position: "relative",
                "&::before": {
                  content: '""',
                  position: "absolute",
                  left: `${railX(row.level)}px`,
                  top: 0,
                  bottom: 0,
                  width: "1px",
                  backgroundColor: s.treeLineColor,
                  pointerEvents: "none",
                },
                "&::after": {
                  content: '""',
                  position: "absolute",
                  left: `${railX(row.level)}px`,
                  top: "50%",
                  width: `${s.indent - RAIL}px`,
                  height: "1px",
                  backgroundColor: s.treeLineColor,
                  pointerEvents: "none",
                },
              }
              : {}),
          }}
        >
          {/* 箭头 / 叶子圆点（与发布端同口径）：
              分支节点 → 有箭头位就画箭头，没箭头位（showIcon 关闭）就**什么都不画**；
              叶子节点 → 画 6×6 圆点。
              ⚠️ 此前编辑端写成 i18n.t(`editor:TreeTableRenderer.t_3`) → 分支节点在
              showIcon 关闭时多画一个叶子圆点，发布端不画 → 两端缩进错位（探针实证）。
              家族 14 个编辑端都是这个写法，本轮只修 tree-table（同口径优先于家族惯性）。 */}
          {expandable ? (
            s.showIcon ? (
              <Box
                component="span"
                sx={{
                  display: "inline-flex",
                  color: s.iconColor,
                  flexShrink: 0,
                  transition: "transform 0.15s",
                  transform: row.isOpen ? "rotate(90deg)" : "rotate(0deg)",
                  lineHeight: 0,
                }}
              >
                {/* 16×16（tree 家族统一尺寸：树形控件/多选树/勾选树同款，此前树表是 14×14） */}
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
                // 叶子圆点 6×6 + 左外边距 5px（tree 家族同款：与 16px 箭头视觉等宽对齐）
                marginLeft: "5px",
                lineHeight: 0,
              }}
            >
              <svg width="6" height="6" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="8" fill="currentColor" />
              </svg>
            </Box>
          )}
          {/* 节点图标：数据里配了 icon/menuIcon 才渲染（Material 几何表，未知名回落实心点）；无图标行不占位 */}
          {nodeIconName(row.node) && (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                flexShrink: 0,
                color: isSelected ? s.activeColor : s.iconColor,
                lineHeight: 0,
              }}
            >
              {resolveIcon(nodeIconName(row.node), "circle", s.nodeIconSize)}
            </Box>
          )}
          <Box
            component="span"
            data-wc-lbl=""
            sx={{
              fontSize: `${s.fontSize}px`,
              // 选中态文字转 activeColor（tree 家族同口径：选中行文字随之高亮）
              color: isSelected ? s.activeColor : s.textColor,
              lineHeight: 1.4,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {highlightLabel(row.node.label, kwLower)}
          </Box>
          {/* 加载中 / 失败 状态提示（行内，不另起块）
              ⚠️ 文案取 s.loadingText / s.errorText（与发布端 treeLazyRuntime 的
              LAZY_LOADING_TEXT / LAZY_ERROR_TEXT 同源）——此前编辑端硬编码「加载失败」，
              发布端是「加载失败，点击重试」→ 两端口径漂移。 */}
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
        {/* 其余列：按 field 从节点取值。
            富渲染（P2-c）：type=link/image/status 时按富形态渲染（与发布端 cellRich 同口径：
            非富类型列仍走 treeCellText 格式化；空值一律回落纯文本；URL 过协议白名单）。 */}
        {columns.map((col) => {
          const rawVal = (row.node as unknown as Record<string, unknown>)[col.field];
          const richText = treeCellText(row.node, col.field, col);
          let cellInner: React.ReactNode = richText;
          if (rawVal != null && String(rawVal) !== "") {
            const rawStr = String(rawVal);
            if (col.type === "link") {
              cellInner = (
                <Box
                  component="a"
                  href={isSafeUrl(rawStr) ? rawStr : "#unsafe"}
                  target={config.openNewTab === true ? "_blank" : undefined}
                  rel="noopener noreferrer"
                  sx={{
                    color: s.activeColor,
                    textDecoration: "none",
                    fontSize: "inherit",
                    "&:hover": { textDecoration: "underline" },
                  }}
                >
                  {rawStr}
                </Box>
              );
            } else if (col.type === "image") {
              cellInner = isSafeUrl(rawStr) ? (
                <Box
                  component="img"
                  src={rawStr}
                  alt={col.header || col.field}
                  sx={{
                    height: "1.4em",
                    width: "auto",
                    maxWidth: 60,
                    borderRadius: "2px",
                    objectFit: "cover",
                    verticalAlign: "middle",
                  }}
                />
              ) : null;
            } else if (col.type === "status") {
              cellInner = (
                <Box
                  component="span"
                  sx={{
                    display: "inline-block",
                    padding: "0 8px",
                    borderRadius: `${s.radius}px`,
                    background: s.headerBg,
                    fontSize: "0.92em",
                    lineHeight: 1.6,
                  }}
                >
                  {rawStr}
                </Box>
              );
            }
          }
          return (
            <Box
              key={col.field}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: col.align === "right" ? "flex-end" : col.align === "center" ? "center" : "flex-start",
                padding: "0 8px",
                fontSize: `${s.fontSize}px`,
                color: s.textColor,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                // 列宽：优先 col.width，其次按字段名给个默认权重
                flex: col.width ? "0 0 auto" : "0 1 120px",
                width: col.width ?? undefined,
                minWidth: 0,
              }}
            >
              {cellInner}
            </Box>
          );
        })}
      </Box>
    );
  };

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        // 外框（P2-a）：wrapBorderEnabled 开启才注入（与发布端 wrapBorderCss 同口径，默认关）
        ...(s.wrapBorderEnabled
          ? { border: `${s.wrapBorderWidth}px ${s.wrapBorderStyle} ${s.wrapBorderColor}`, boxSizing: "border-box" }
          : {}),
      }}
    >
      {/* 展开/折叠全部工具条（P2-a）：置于搜索框之前、表体之前；showToolbar 才渲染 */}
      {showToolbar && (
        <Box sx={{ display: "flex", gap: "6px", padding: "4px 6px", flexShrink: 0 }}>
          {[{ label: i18n.t("editor:TreeTableRenderer.label_4"), act: "expand" }, { label: i18n.t("editor:TreeTableRenderer.label_5"), act: "collapse" }].map((b) => (
            <Box
              key={b.act}
              component="span"
              onClick={() => {
                if (disabled) return;
                setExpanded(b.act === "expand" ? new Set(collectBranchKeys(data)) : new Set());
              }}
              sx={{
                fontSize: `${Math.max(11, s.fontSize - 1)}px`,
                color: s.iconColor,
                cursor: disabled ? "default" : "pointer",
                userSelect: "none",
                padding: "2px 8px",
                borderRadius: `${s.radius}px`,
                lineHeight: 1.4,
                "&:hover": disabled ? {} : { backgroundColor: s.headerBg },
              }}
            >
              {b.label}
            </Box>
          ))}
        </Box>
      )}
      {/* 内置搜索框（P1-4）：刻意置于 role=tree 键盘容器之外（上层 column 内、滚动态之前），
          输入时空格/回车不会误触树导航（对齐 tree-search 家族范式）。searchEnabled 才渲染。 */}
      {searchEnabled && (
        <Box sx={{ padding: "6px 8px 0", flexShrink: 0 }}>
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={s.searchPlaceholder}
            disabled={disabled}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "4px 8px",
              fontSize: `${Math.max(11, s.fontSize - 1)}px`,
              color: s.textColor,
              background: s.searchBg,
              border: `1px solid ${s.searchBorder}`,
              borderRadius: `${s.radius}px`,
              outline: "none",
              userSelect: "text",
            }}
          />
        </Box>
      )}
      {/* 表体：单容器双轴滚动（2026-10-20 P0-3 横向滚动）——表头 sticky 常驻顶部，
          inner 用 max-content/min-width:100% 让表头与行共享同一宽度 → 列永远对齐，
          窄铺满、宽整体横滚（与发布端 tree-table 同构）。
          role=tree + tabIndex：键盘导航挂载点（P0-4，与 TreeRenderer / 发布端同口径） */}
      <Box
        ref={scrollRef}
        onScroll={onScroll}
        onKeyDown={onTreeKeyDown}
        data-tree-scroll="1"
        role="tree"
        tabIndex={0}
        sx={{ flex: 1, overflowX: "auto", overflowY: "auto" }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", width: "max-content", minWidth: "100%" }}>
          {/* 表头（P2-a：showHeader 关闭 → 不渲染，与发布端 headHtml 空串同口径；
              sticky：横向滚动时行内容从表头底下过，底色必须不透明） */}
          {showHeader && (
          <Box
            sx={{
              position: "sticky",
              top: 0,
              zIndex: 1,
              display: "flex",
              alignItems: "center",
              minHeight: `${headerMinH}px`,
              borderBottom: `1px solid ${s.lineColor}`,
              fontSize: `${Math.max(11, s.fontSize - 1)}px`,
              color: s.headerColor,
              flexShrink: 0,
              backgroundColor: s.headerBg,
              boxSizing: "border-box",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", paddingLeft: "6px", paddingRight: "6px", flex: "1 1 auto", minWidth: 0, fontWeight: 600,
              // 冻结（P1-冻结）：表头首格 sticky 左冻结 + headerBg 底色（与发布端 -hdname 同口径）
              ...(freezeOn ? { position: "sticky", left: 0, zIndex: 2, backgroundColor: s.headerBg } : {}) }}>
              {/* 表头全选框（P2-b）：checkEnabled 时才出现，点击级联勾选/取消所有可见行 */}
              {checkEnabled && (
                <Box
                  component="span"
                  data-wc-box="1"
                  onClick={(e: React.MouseEvent) => { e.stopPropagation(); toggleSelectAll(); }}
                  sx={{
                    display: "inline-flex", alignItems: "center", justifyContent: "center",
                    width: `${s.checkSize}px`, height: `${s.checkSize}px`, marginRight: "6px", flexShrink: 0,
                    borderRadius: "2px", border: `1px solid ${allVisibleChecked || someVisibleChecked ? s.checkActive : s.checkBorder}`,
                    backgroundColor: allVisibleChecked ? s.checkActive : someVisibleChecked ? s.checkIndeterminate : "transparent",
                    cursor: disabled ? "default" : "pointer", lineHeight: 0,
                  }}
                >
                  {allVisibleChecked && (
                    <svg width={s.checkSize * 0.8} height={s.checkSize * 0.8} viewBox="0 0 24 24"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill={s.checkActive} /></svg>
                  )}
                  {!allVisibleChecked && someVisibleChecked && (
                    <svg width={s.checkSize * 0.8} height={s.checkSize * 0.8} viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="2" fill="#fff" /></svg>
                  )}
                </Box>
              )}
              {config.firstColumnHeader ? String(config.firstColumnHeader) : i18n.t("editor:TreeTableRenderer.s_6")}
            </Box>
            {columns.map((col) => {
              // 排序（P1-2）：判据与表格组件同口径（col.sortable !== false）；
              // parseColumnDefs 归一后 sortable 恒 boolean，缺省 false → 默认不排
              const sortable = col.sortable !== false;
              const isSorted = sortField === col.field;
              return (
                <Box
                  key={col.field}
                  data-sortable={sortable ? "true" : "false"}
                  data-field={col.field}
                  onClick={
                    sortable
                      ? () => {
                          if (isSorted) {
                            setSortOrder((prev) => (prev === "asc" ? "desc" : prev === "desc" ? "none" : "asc"));
                          } else {
                            setSortField(col.field);
                            setSortOrder("asc");
                          }
                        }
                      : undefined
                  }
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: col.align === "right" ? "flex-end" : col.align === "center" ? "center" : "flex-start",
                    padding: "0 8px",
                    fontWeight: 600,
                    flex: col.width ? "0 0 auto" : "0 1 120px",
                    width: col.width ?? undefined,
                    minWidth: 0,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    ...(sortable
                      ? {
                          cursor: "pointer",
                          userSelect: "none",
                          "&:hover": { backgroundColor: s.hoverBg },
                        }
                      : {}),
                  }}
                >
                  {col.header || col.field}
                  {sortable && (
                    <Box
                      component="span"
                      sx={{ fontSize: "0.75em", marginLeft: "4px", opacity: isSorted ? 1 : 0.3 }}
                    >
                      {isSorted && sortOrder === "asc" ? "▲" : isSorted && sortOrder === "desc" ? "▼" : "⇅"}
                    </Box>
                  )}
                </Box>
              );
            })}
          </Box>
          )}
          {/* 行区：空态 / 虚拟窗口（上下占位撑开滚动高度）/ 全量（均走排序后的 viewRows） */}
          {viewRows.length === 0 ? (
            <Box sx={{ color: s.textColor, fontSize: `${s.fontSize}px`, padding: "8px", textAlign: "center", opacity: 0.6 }}>
              {kw ? noMatchText : s.emptyText}
            </Box>
          ) : virtual ? (
            <Box sx={{ height: `${slice.totalH}px`, position: "relative" }}>
              {/* 顶部占位：把可视窗口推到正确的滚动位置 */}
              <div style={{ height: `${slice.padTop}px` }} />
              {/* 只渲染可视窗口内的行（globalIdx = slice.start + i：全局行索引喂斑马纹） */}
              {visible.map((r, i) => renderRow(r, slice.start + i))}
              {/* 底部占位 */}
              <div style={{ height: `${slice.padBottom}px` }} />
            </Box>
          ) : (
            viewRows.map((r, i) => renderRow(r, i))
          )}
        </Box>
      </Box>
    </Box>
  );
}