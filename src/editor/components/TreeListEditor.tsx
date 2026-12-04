/**
 * TreeListEditor — 树结构可视化编辑器
 *
 * 用于 ConfigField.type === "tree-editor"，**替代树数据的 JSON 文本编辑**。
 *
 * 为什么必须有独立类型（不能直接用 list-editor）：
 *   list-editor 只能编辑**扁平**对象数组，而树是**任意深度嵌套**
 *   （`{label, children:[{label, children:[…]}]}`）。用 list-editor 的结果是
 *   "根节点可视化、子节点还得手填 JSON" —— 把问题往下推了一层，没真正去 JSON 化。
 *
 * 能力：
 *  - 任意层级递归渲染，每层都能加/删节点（深度上限由 treeConfig.maxDepth 控制）
 *  - 节点字段复用 ObjectListEditor 的 ItemFieldControl（text/select/color/icon-picker…）
 *  - 拖不动就点：每个节点有「添加子节点 / 删除 / 上移 / 下移」
 *  - 折叠状态按 key 记住（用路径 key，不用索引，避免增删后错位）
 *
 * 历史配置兼容：老配置里树数据可能是 **JSON 字符串**，面板必须能读出来，
 * 否则用户一存就把老数据覆盖没了 → 走 `parseTreeNodes` 归一（各组件的真源函数）。
 */
import { useState, useCallback, useMemo, memo, useEffect } from "react";
import {
  Box,
  Button,
  IconButton,
  TextField,
  Typography,
  Collapse,
  Paper,
  Switch,
  Select,
  MenuItem as MuiMenuItem,
} from "@mui/material";
/* ⚠️ 深路径 import 刻意为之：barrel 具名 import（from "@mui/icons-material"）会执行
   整个 icons barrel —— node 测试环境要解析 7000+ 模块（实测 90s+），
   panel-field-render 的 beforeAll 直接 10s 超时。新增图标一律走深路径。 */
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import ArrowUpIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownIcon from "@mui/icons-material/ArrowDownward";
import type { ConfigField } from "../../types/editor";
import { ItemFieldControl } from "./ObjectListEditor";
import { FormLabel, SectionTitle } from "./MenuItemFormParts";
import { useEditorStore } from "../../store/editorStore";
import i18n from "../../core/i18n";
import { parseColumnDefs, visibleColumnDefs, TREE_STRUCT_FIELDS } from "../data/tableData";
import {
  collectLinkTargets,
  LINK_TYPE_LABELS,
  type MenuLinkType,
} from "../utils/menuItems";
import { NODE_CLICK_EVENT } from "../data/tableData/tree";

/** 树节点（编辑器内部用的松散形态） */
type TreeItem = Record<string, unknown>;

export interface TreeListEditorProps {
  value: unknown;
  onChange: (v: unknown) => void;
  field: ConfigField;
  /** 宿主组件 id：用于上下文感知（判断该组件是否在事件 tab 绑定了 node-click） */
  componentId?: string;
  /**
   * 宿主组件**整体 config**：treeConfig.dataColumnsKey 指向的列定义从这里读
   * （tree-table 的「数据列」→ 为每个可见列派生一个节点字段，业务值可直接填）。
   */
  componentConfig?: Record<string, unknown>;
  /** 当前从画布联动过来的选中节点路径（label 路径）；为空表示未选中 */
  selectedNodePath?: string;
  /** 面板内点选节点时回传路径，供画布高亮 */
  onSelectNode?: (path: string) => void;
}

interface NodeProps {
  node: TreeItem;
  /** 路径 key（用 label 拼，稳定不受增删影响） */
  path: string;
  depth: number;
  cfg: NonNullable<ConfigField["treeConfig"]>;
  nodeFields: ConfigField[];
  labelKey: string;
  childrenKey: string;
  expanded: Set<string>;
  onToggle: (path: string) => void;
  onChange: (path: string, next: TreeItem) => void;
  onAddChild: (path: string) => void;
  onRemove: (path: string) => void;
  onMove: (path: string, dir: -1 | 1) => void;
  /** 联动：当前从画布选中的节点路径（label 路径） */
  selectedNodePath?: string;
  /** 联动：面板内点选节点回传路径 */
  onSelectNode?: (path: string) => void;
  /** 宿主组件 id：透传给递归子节点，供「节点值」字段做上下文感知 */
  componentId?: string;
  /** 数据列派生的节点字段（tree-table：按列定义自动生成，与静态 nodeFields 分区渲染） */
  columnFields: ConfigField[];
  /** 改名专用：迁移展开态与联动选中到新路径（用普通 onChange 会让子树突然折叠） */
  onRename?: (path: string, nextLabel: string) => void;
}

/**
 * 节点链接区（对齐水平/垂直导航栏 MenuItemsEditor 的「链接」分区）：
 * linkType 下拉 → 按类型出对应选择器（站内页面/内容面板/弹出框/抽屉/外部链接/锚点）。
 * 数据与导航栏同一份词汇（utils/menuItems），目标解析共用 collectLinkTargets。
 */
function NodeLinkSection({
  node,
  path,
  onChange,
}: {
  node: TreeItem;
  path: string;
  onChange: (path: string, next: TreeItem) => void;
}) {
  const views = useEditorStore((s) => s.views);
  const components = useEditorStore((s) => s.components);
  const targets = useMemo(() => collectLinkTargets(components), [components]);

  const href = typeof node.href === "string" ? node.href : "";
  // 老数据推断口径与 menuItems.normalizeItem 一致（#开头 = 锚点，否则 = 外部链接）
  const linkType: MenuLinkType =
    typeof node.linkType === "string" && node.linkType in LINK_TYPE_LABELS
      ? (node.linkType as MenuLinkType)
      : href
        ? (href.startsWith("#") ? "anchor" : "url")
        : "none";
  const patch = (p: Partial<TreeItem>) => onChange(path, { ...node, ...p });

  return (
    <>
      <SectionTitle>{i18n.t("editor:TreeListEditor.s_1")}</SectionTitle>
      {/* 行1：类型选择 —— 这一行只放选择框，不放任何提示/输入，避免互相挤占宽度 */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <FormLabel>{i18n.t("editor:TreeListEditor.s_2")}</FormLabel>
        <Select
          size="small"
          value={linkType}
          onChange={(e) => patch({ linkType: e.target.value as MenuLinkType })}
          sx={{ fontSize: 12, flex: 1, minWidth: 0 }}
        >
          {(Object.keys(LINK_TYPE_LABELS) as MenuLinkType[]).map((t) => (
            <MuiMenuItem key={t} value={t} sx={{ fontSize: 12 }}>
              {LINK_TYPE_LABELS[t]}
            </MuiMenuItem>
          ))}
        </Select>
      </Box>
      {/* 行2：目标输入（选择器/文本框占满整行，与上方 FormLabel 缩进对齐） */}
      {(linkType === "page" || linkType === "pane" || linkType === "modal" || linkType === "drawer" || linkType === "url" || linkType === "anchor") && (
        <Box sx={{ pl: "50px" }}>
          {linkType === "page" && (
            <Select
              size="small"
              displayEmpty
              value={href}
              onChange={(e) => patch({ href: e.target.value })}
              sx={{ fontSize: 12, width: "100%" }}
            >
              <MuiMenuItem value="" disabled sx={{ fontSize: 12 }}>{i18n.t("editor:TreeListEditor.s_3")}</MuiMenuItem>
              {views.map((v) => (
                <MuiMenuItem key={v.id} value={v.id} sx={{ fontSize: 12 }}>{v.name}</MuiMenuItem>
              ))}
            </Select>
          )}
          {linkType === "pane" && targets.panes.length > 0 && (
            <Select size="small" displayEmpty value={href} onChange={(e) => patch({ href: e.target.value })} sx={{ fontSize: 12, width: "100%" }}>
              <MuiMenuItem value="" disabled sx={{ fontSize: 12 }}>{i18n.t("editor:TreeListEditor.s_4")}</MuiMenuItem>
              {targets.panes.map((p) => (
                <MuiMenuItem key={p.id} value={p.id} sx={{ fontSize: 12 }}>{p.name} ({p.compName})</MuiMenuItem>
              ))}
            </Select>
          )}
          {linkType === "modal" && targets.modals.length > 0 && (
            <Select size="small" displayEmpty value={href} onChange={(e) => patch({ href: e.target.value })} sx={{ fontSize: 12, width: "100%" }}>
              <MuiMenuItem value="" disabled sx={{ fontSize: 12 }}>{i18n.t("editor:TreeListEditor.s_5")}</MuiMenuItem>
              {targets.modals.map((m) => (
                <MuiMenuItem key={m.id} value={m.id} sx={{ fontSize: 12 }}>{m.name} ({m.compName})</MuiMenuItem>
              ))}
            </Select>
          )}
          {linkType === "drawer" && targets.drawers.length > 0 && (
            <Select size="small" displayEmpty value={href} onChange={(e) => patch({ href: e.target.value })} sx={{ fontSize: 12, width: "100%" }}>
              <MuiMenuItem value="" disabled sx={{ fontSize: 12 }}>{i18n.t("editor:TreeListEditor.s_6")}</MuiMenuItem>
              {targets.drawers.map((d) => (
                <MuiMenuItem key={d.id} value={d.id} sx={{ fontSize: 12 }}>{d.name} ({d.compName})</MuiMenuItem>
              ))}
            </Select>
          )}
          {linkType === "url" && (
            <TextField
              size="small"
              fullWidth
              placeholder="https://..."
              value={href}
              onChange={(e) => patch({ href: e.target.value })}
              sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
            />
          )}
          {linkType === "anchor" && (
            <TextField
              size="small"
              fullWidth
              placeholder={i18n.t("editor:TreeListEditor.s_7")}
              value={href}
              onChange={(e) => patch({ href: e.target.value })}
              sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
            />
          )}
        </Box>
      )}
      {/* 行3：提示/空态文案 —— 独立一行，绝不与选择框/输入框同行挤占空间 */}
      {(linkType === "none" || (linkType === "pane" && targets.panes.length === 0) || (linkType === "modal" && targets.modals.length === 0) || (linkType === "drawer" && targets.drawers.length === 0)) && (
        <Box sx={{ pl: "50px" }}>
          {linkType === "none" && (
            <Typography sx={{ fontSize: 11, color: "text.disabled", fontStyle: "italic" }}>
              {i18n.t("editor:TreeListEditor.t_34")}
            </Typography>
          )}
          {linkType === "pane" && targets.panes.length === 0 && (
            <Typography sx={{ fontSize: 11, color: "warning.main", fontStyle: "italic" }}>{i18n.t("editor:TreeListEditor.s_8")}</Typography>
          )}
          {linkType === "modal" && targets.modals.length === 0 && (
            <Typography sx={{ fontSize: 11, color: "warning.main", fontStyle: "italic" }}>{i18n.t("editor:TreeListEditor.s_9")}</Typography>
          )}
          {linkType === "drawer" && targets.drawers.length === 0 && (
            <Typography sx={{ fontSize: 11, color: "warning.main", fontStyle: "italic" }}>{i18n.t("editor:TreeListEditor.s_10")}</Typography>
          )}
        </Box>
      )}
      {/* 打开方式：仅 url 类型出现（与导航栏「新窗口」开关同口径） */}
      {linkType === "url" && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, pl: "50px" }}>
          <Switch
            size="small"
            checked={node.target === "_blank"}
            onChange={(e) => patch({ target: e.target.checked ? "_blank" : "_self" })}
          />
          <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>{i18n.t("editor:TreeListEditor.s_11")}</Typography>
        </Box>
      )}
    </>
  );
}

/** 单个节点（递归）。memo 包裹：输入 props 稳定就不重渲染整棵树。 */
const TreeNodeRow = memo(function TreeNodeRow({
  node,
  path,
  depth,
  cfg,
  nodeFields,
  columnFields,
  labelKey,
  childrenKey,
  expanded,
  onToggle,
  onChange,
  onAddChild,
  onRemove,
  onMove,
  selectedNodePath,
  onSelectNode,
  componentId,
  onRename,
}: NodeProps) {
  const kids = (node[childrenKey] as TreeItem[] | undefined) ?? [];
  const hasKids = kids.length > 0;
  const isOpen = expanded.has(path);
  const label = String(node[labelKey] ?? "");
  const atMaxDepth = cfg.maxDepth ? depth >= cfg.maxDepth : false;
  const isNodeSelected = selectedNodePath === path;
  // 上下文感知：本组件是否在事件 tab 绑定了 node-click 源事件。
  // 「节点值」字段的唯一消费者是 node-click 载荷的 detail.value——
  // 没绑定时填了也无人消费，灰显 + 提示，避免"配了却没反应"的困惑。
  const hasNodeClickBinding = useEditorStore((s) =>
    componentId != null &&
    (s.eventBindings ?? []).some(
      (b) => b.sourceComponentId === componentId && b.sourceEvent === NODE_CLICK_EVENT,
    ),
  );

  // 摘要：标题 + 少量关键字段（用户折叠时也能认出这条是啥）
  const summary = (cfg.summaryKeys ?? [])
    .map((k) => {
      const v = node[k];
      if (v == null || v === "") return "";
      return `${nodeFields.find((f) => f.key === k)?.label ?? k}: ${String(v)}`;
    })
    .filter(Boolean)
    .slice(0, 3)
    .join(" · ");

  return (
    <Box sx={{ ml: depth === 0 ? 0 : 1.25, mt: 0.5 }}>
      {/*层级缩进线：让"这个节点属于谁"一眼可见（纯装饰，不吃事件） */}
      {depth > 0 && (
        <Box
          sx={{
            position: "absolute",
            left: -8,
            top: 0,
            bottom: 0,
            width: "1px",
            bgcolor: "divider",
            pointerEvents: "none",
          }}
        />
      )}
      <Paper
        variant="outlined"
        className="tle-paper"
        sx={{
          overflow: "hidden",
          borderRadius: "5px",
          transition: "border-color .12s, box-shadow .12s, background-color .12s",
          // hover 整张卡 → 边框高亮 + 展开操作区（见下方 .tle-actions）
          "&:hover": { borderColor: "primary.light" },
          "&:hover .tle-actions": { width: 68, opacity: 1 },
          ...(hasKids ? { boxShadow: isOpen ? "0 1px 3px rgba(0,0,0,.10)" : "none" } : {}),
          // 联动高亮：画布中选中的节点在面板里亮起
          ...(isNodeSelected ? {
            borderColor: "primary.main",
            boxShadow: "0 0 0 1px rgba(25,118,210,.35)",
            bgcolor: "action.selected",
          } : {}),
        }}
      >
        {/* ── 折叠态：一行摘要（不摆输入框，保持行内干净） ── */}
        <Box
          onClick={(e) => {
            e.stopPropagation();
            onSelectNode?.(path);
            if (hasKids) onToggle(path);
          }}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0,// 零间隙：标题贴左，把宽度全给内容
            pr: 0.25,
            pl: 0.25,
            minHeight: 32,
            cursor: hasKids ? "pointer" : "default",
            "&:hover": { bgcolor: "action.hover" },
          }}
        >
          {/* 展开箭头：固定 18px 窄槽，无子节点时画一个空心点（比隐藏占位更省空间，也给出"叶子"提示） */}
          <Box
            onClick={(e) => { e.stopPropagation(); onSelectNode?.(path); if (hasKids) onToggle(path); }}
            sx={{
              flexShrink: 0,
              width: 18, height: 18,
              display: "inline-flex", alignItems: "center", justifyContent: "center",
              cursor: hasKids ? "pointer" : "default",
              color: hasKids ? "text.secondary" : "text.disabled",
              borderRadius: "3px",
              "&:hover": hasKids ? { bgcolor: "action.hover" } : {},
            }}
          >
            {hasKids ? (
              isOpen ? <ExpandMoreIcon sx={{ fontSize: 15 }} /> : <ChevronRightIcon sx={{ fontSize: 15 }} />
            ) : (
              <Box sx={{ width: 3, height: 3, borderRadius: "50%", bgcolor: "currentColor" }} />
            )}
          </Box>

          {/* 层级徽标（根层不显示，避免噪声） */}
          {depth > 0 && (
            <Box
              sx={{
                flexShrink: 0,
                minWidth: 14,
                height: 14,
                ml: 0.25,
                px: 0.3,
                borderRadius: "3px",
                bgcolor: isOpen ? "primary.main" : "action.selected",
                color: isOpen ? "primary.contrastText" : "text.secondary",
                fontSize: 8,
                fontWeight: 600,
                lineHeight: "14px",
                textAlign: "center",
              }}
            >
              L{depth}
            </Box>
          )}

          <Typography
            variant="body2"
            sx={{
              flex: "1 1 auto", minWidth: 0,
              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              fontSize: 12,
              fontWeight: hasKids ? 600 : 400,
              lineHeight: "30px",
            }}
          >
            {label || <span style={{ opacity: 0.45 }}>{i18n.t("editor:TreeListEditor.s_14")}</span>}
            {hasKids && (
              <Box component="span" sx={{ ml: 0.25, fontSize: 9, color: "text.disabled" }}>
                {kids.length}
              </Box>
            )}
          </Typography>

          {/* 摘要（折叠时才有意义） */}
          {!isOpen && hasKids && summary && (
            <Typography
              variant="caption"
              sx={{
                flexShrink: 1, maxWidth: "55%",
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                fontSize: 9, color: "text.disabled",
              }}
            >
              {summary}
            </Typography>
          )}

          {/* 节点字段的折叠态速览（如徽标数、链接）；target 是打开方式，非展示内容，折叠态略过 */}
          {nodeFields.filter((f) => f.key !== "target").map((f) => {
            const v = node[f.key];
            if (v == null || v === "") return null;
            return (
              <Box
                key={f.key}
                sx={{
                  flexShrink: 0,
                  maxWidth: 56,
                  ml: 0.25,
                  px: 0.4, height: 14,
                  borderRadius: "3px",
                  bgcolor: "action.hover",
                  fontSize: 8, color: "text.secondary",
                  lineHeight: "14px",
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                }}
              >
                {String(v)}
              </Box>
            );
          })}

          {/*
            操作区：默认**完全不占宽**（width:0 + overflow hidden），
            hover 本行时展开 —— 行内常驻 3 个按钮会把标题挤成两行。
            宽度用 transition 过渡，展开不跳变。
          */}
          <Box
            className="tle-actions"
            sx={{
              display: "flex",
              flexShrink: 0,
              width: 0,
              overflow: "hidden",
              opacity: 0,
              transition: "width .14s ease, opacity .12s",
              "&:hover": { width: 42, opacity: 1 },
            }}
          >
            <IconButton
              size="small"
              onClick={(e) => { e.stopPropagation(); onMove(path, -1); }}
              title={i18n.t("editor:TreeListEditor.s_15")}
              sx={{ p: 0.1 }}
            >
              <ArrowUpIcon sx={{ fontSize: 12 }} />
            </IconButton>
            <IconButton
              size="small"
              onClick={(e) => { e.stopPropagation(); onMove(path, 1); }}
              title={i18n.t("editor:TreeListEditor.s_16")}
              sx={{ p: 0.1 }}
            >
              <ArrowDownIcon sx={{ fontSize: 12 }} />
            </IconButton>
            <IconButton
              size="small"
              onClick={(e) => { e.stopPropagation(); onRemove(path); }}
              title={i18n.t("editor:TreeListEditor.s_17")}
              sx={{ p: 0.1, color: "error.main" }}
            >
              <DeleteIcon sx={{ fontSize: 12 }} />
            </IconButton>
          </Box>
        </Box>

        {/* ── 展开态：名称输入 + 节点字段 + 子节点 ── */}
        <Collapse in={isOpen}>
          <Box
            sx={{
              px: 1, pt: 1, pb: 1,
              /* ⚠️ 统一纵向间距：MUI shrink 悬浮 label 绝对定位上浮约 9px，
                 各分区之间必须留出 ≥10px 空隙，否则 label 压进上一分区 */
              display: "flex", flexDirection: "column", gap: 1.25,
              borderTop: "1px solid", borderColor: "divider",
              bgcolor: "action.hover", // 极浅底，明确"这是展开区"
            }}
          >
            {/* ── 基础 ── */}
            <SectionTitle>{i18n.t("editor:TreeListEditor.s_18")}</SectionTitle>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:TreeListEditor.s_19")}</FormLabel>
              <TextField
                size="small"
                fullWidth
                placeholder={i18n.t("editor:TreeListEditor.s_20")}
                value={label}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => {
                  // 改名走专用通道（迁移展开态/联动选中），其余字段走通用 onChange
                  if (onRename) onRename(path, e.target.value);
                  else onChange(path, { ...node, [labelKey]: e.target.value });
                }}
                slotProps={{
                  inputLabel: { shrink: true },
                  htmlInput: { style: { fontSize: 12 } },
                }}
                sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
              />
            </Box>

            {/* ── 链接（对齐导航栏「条目自带」范式；仅可动作树提供） ── */}
            {cfg.nodeLink && (
              <Box onClick={(e) => e.stopPropagation()} sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>
                <NodeLinkSection node={node} path={path} onChange={onChange} />
              </Box>
            )}

            {/* ── 属性（各树特有 nodeFields；href/target 由链接区接管） ── */}
            {(() => {
              const attrFields = nodeFields.filter(
                (f) => f.key !== "target" && f.key !== "href",
              );
              /* 字段行渲染（属性区与数据列区共用）：左标签 + 控件同行 */
              const renderFieldRow = (f: ConfigField) => {
                // 「节点值」特殊处理：它在事件 tab 绑定 node-click 才有消费者，
                // 否则是静默死配置 —— 灰显 + 提示，并提供「↘用名称」一键派生。
                const isValue = f.key === "value";
                const valueIdle = isValue && componentId != null && !hasNodeClickBinding;
                // 块级编辑器（list-editor 等）：标签在上、控件占整行（同行布局塞不下多行编辑器）
                const isBlockEditor = f.type === "list-editor";
                return (
                  <Box key={f.key} sx={{ display: "flex", flexDirection: "column", gap: 0.5, minWidth: 0 }}>
                    <Box
                      sx={{
                        display: "flex",
                        flexDirection: isBlockEditor ? "column" : "row",
                        alignItems: isBlockEditor ? "stretch" : "center",
                        gap: 1, minWidth: 0,
                        ...(valueIdle ? { opacity: 0.55 } : {}),
                      }}
                    >
                      <FormLabel>{f.label}</FormLabel>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <ItemFieldControl
                          f={f}
                          val={node[f.key]}
                          item={node}
                          hideLabel
                          onChange={(v) => onChange(path, { ...node, [f.key]: v })}
                        />
                      </Box>
                      {isValue && (
                        <Button
                          size="small"
                          variant="text"
                          onClick={() => onChange(path, { ...node, value: String(node[labelKey] ?? "") })}
                          sx={{
                            flexShrink: 0, minWidth: 0, px: 0.5, py: 0.25,
                            fontSize: 10, color: "text.secondary", textTransform: "none",
                          }}
                          title={i18n.t("editor:TreeListEditor.s_21")}
                        >
                          {i18n.t("editor:TreeListEditor.t_35")}
                        </Button>
                      )}
                    </Box>
                  </Box>
                );
              };
              return (
                <>
                  {attrFields.length > 0 && (
                    <>
                      <SectionTitle>{i18n.t("editor:TreeListEditor.s_22")}</SectionTitle>
                      {/* gap 1.5=12px：shrink 悬浮 label 上浮约 9px，字段间距必须大于它才不重叠 */}
                      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                        {attrFields.map(renderFieldRow)}
                      </Box>
                    </>
                  )}
                  {/* 数据列（tree-table：按列定义派生，业务值直接填 → 画布/发布即时可见） */}
                  {columnFields.length > 0 && (
                    <>
                      <SectionTitle>{i18n.t("editor:TreeListEditor.s_23")}</SectionTitle>
                      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                        {columnFields.map(renderFieldRow)}
                      </Box>
                    </>
                  )}
                </>
              );
            })()}

            {/* 子节点 */}
            {hasKids && (
              <Box sx={{ mt: 1, display: "flex", flexDirection: "column", gap: 1 }}>
                {kids.map((kid, i) => {
                  const klabel = String(kid[labelKey] ?? i18n.t("editor:TreeListEditor.t_10", { p0: i + 1 }));
                  return (
                    <TreeNodeRow
                      key={`${path}/${klabel}`}
                      node={kid}
                      path={`${path}/${klabel}`}
                      depth={depth + 1}
                      cfg={cfg}
                      nodeFields={nodeFields}
                      columnFields={columnFields}
                      labelKey={labelKey}
                      childrenKey={childrenKey}
                      expanded={expanded}
                      onToggle={onToggle}
                      onChange={onChange}
                      onAddChild={onAddChild}
                      onRemove={onRemove}
                      onMove={onMove}
                      selectedNodePath={selectedNodePath}
                      onSelectNode={onSelectNode}
                      componentId={componentId}
                      onRename={onRename}
                    />
                  );
                })}
              </Box>
            )}

            {!atMaxDepth && (
              <Button
                size="small"
                startIcon={<AddIcon sx={{ fontSize: 13 }} />}
                onClick={() => onAddChild(path)}
                sx={{
                  mt: 1, ml: 0.25,
                  py: 0.25, px: 0.75, minWidth: 0,
                  fontSize: 11,
                  color: "primary.main",
                  border: "1px dashed",
                  borderColor: "divider",
                  borderRadius: "4px",
                  "&:hover": { borderColor: "primary.main", bgcolor: "action.hover" },
                }}
              >
                {cfg.addChildLabel ?? i18n.t("editor:TreeListEditor.s_25")}
              </Button>
            )}
          </Box>
        </Collapse>
      </Paper>
    </Box>
  );

});

export function TreeListEditor({ value, onChange, field, componentId, componentConfig, selectedNodePath, onSelectNode }: TreeListEditorProps) {
  const cfg = field.treeConfig ?? {};
  const labelKey = cfg.labelKey ?? "label";
  const childrenKey = cfg.childrenKey ?? "children";
  const nodeFields = cfg.nodeFields ?? [];
  /* 数据列派生字段（tree-table）：按组件 config 里列定义的真源（parseColumnDefs
     + visibleColumnDefs，与画布/发布端渲染同口径）为每个**可见**列生成一个文本字段
     —— 用户可直接给节点填该列业务值，树表按同一 field 取值显示（面板所见 = 画布所得）。
     去重：跳过 nodeFields 已占用的键与树结构字段（label/children 等）。 */
  const columnFields = useMemo<ConfigField[]>(() => {
    const key = cfg.dataColumnsKey;
    if (!key || !componentConfig) return [];
    const taken = new Set(nodeFields.map((f) => f.key));
    return visibleColumnDefs(parseColumnDefs(componentConfig[key]))
      .filter((c) => c.field && !TREE_STRUCT_FIELDS.has(c.field) && !taken.has(c.field))
      .map((c) => ({
        key: c.field,
        label: c.header || c.field,
        type: "text" as const,
        help: i18n.t("editor:TreeListEditor.t_12", { p0: c.header || c.field }),
      }));
  }, [cfg.dataColumnsKey, componentConfig, nodeFields]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // 联动：画布点选节点 → 路径变化 → 自动展开该节点及其祖先链，保证在面板里可见
  useEffect(() => {
    if (!selectedNodePath) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      let acc = "";
      for (const part of selectedNodePath.split("/")) {
        acc = acc ? `${acc}/${part}` : part;
        next.add(acc);
      }
      return next;
    });
  }, [selectedNodePath]);

  // 归一：老配置可能是 JSON 字符串 / 对象数组 / 单个根对象（singleRoot）
  const nodes: TreeItem[] = useCallback(() => {
    let raw = value;
    if (typeof raw === "string") {
      try {
        raw = JSON.parse(raw);
      } catch {
        return [];
      }
    }
    if (Array.isArray(raw)) return raw as TreeItem[];
    // 只在 singleRoot 下承认「对象 = 一个根」：其它组件拿到对象仍是空列表（老行为不变）
    if (cfg.singleRoot && raw && typeof raw === "object") return [raw as TreeItem];
    return [];
  }, [value, cfg.singleRoot])();

  /**
   * 写回形态（2026-10-29 图表族去 JSON 化时补齐，缺省行为一字未改）：
   *  - 缺省：JSON 字符串 —— 15 类树组件与它们的 codegen 解析器都吃串；
   *  - `emitParsed`：真数组 —— 矩形树图/旭日图的渲染层把 config.data 直接当数组用，
   *    写串会让编辑区拿到字符串、画布一片空白；
   *  - `singleRoot`：单个根对象 —— 树图（echart-tree）两端都是「对象 → [对象]」消费的，
   *    老配置也存的是对象，写数组等于改了数据结构。
   * 读取侧三种形态都能解析（串 / 数组 / 对象），因此历史实例零迁移。
   */
  const emit = (next: TreeItem[]) => {
    if (cfg.singleRoot) {
      // 老配置本就是数组（多根）→ 继续写数组，别把用户的其它根吃掉
      const wasArray = typeof value === "string" ? true : Array.isArray(value);
      onChange(wasArray ? next : next[0] ?? {});
      return;
    }
    onChange(cfg.emitParsed ? next : JSON.stringify(next));
  };

  const toggle = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  /**
   * 按路径定位并更新节点。
   * 路径是 `父label/子label/孙label` 形式 —— 标签改名后路径会变，
   * 但那种情况只影响"改名瞬间后再点别的"，用户感知极低；换来的是增删节点时路径稳定。
   */
  const changeAt = (path: string, next: TreeItem) => {
    const walk = (list: TreeItem[], prefix: string): TreeItem[] => {
      return list.map((n) => {
        const label = String(n[labelKey] ?? "");
        const p = prefix ? `${prefix}/${label}` : label;
        if (p === path) return next;
        const kids = n[childrenKey] as TreeItem[] | undefined;
        if (kids?.length) return { ...n, [childrenKey]: walk(kids, p) };
        return n;
      });
    };
    emit(walk(nodes, ""));
  };

  /**
   * 改名：除更新 label 外，必须把「以旧路径为前缀」的展开态与联动选中**迁移**到新路径。
   * label 路径的固有代价：改名 = 该节点及其全部后代的路径前缀同时变化；
   * 不迁移的话，改名瞬间子树突然折叠、画布联动高亮丢失（2026-10-08 路径健壮性专项）。
   */
  const renameAt = (path: string, nextLabel: string) => {
    if (String(nextLabel) === String(path.split("/").pop() ?? "")) return; // 未变，跳过
    const parentPrefix = path.split("/").slice(0, -1).join("/");
    const newSelfPath = parentPrefix ? `${parentPrefix}/${nextLabel}` : nextLabel;
    const remap = (p: string): string => {
      if (p === path) return newSelfPath;
      if (p.startsWith(`${path}/`)) return `${newSelfPath}${p.slice(path.length)}`;
      return p;
    };
    // 展开态迁移（本地 UI 态）
    setExpanded((prev) => {
      const next = new Set<string>();
      let changed = false;
      prev.forEach((k) => {
        const nk = remap(k);
        if (nk !== k) changed = true;
        next.add(nk);
      });
      return changed ? next : prev;
    });
    // 联动选中迁移（store 是外部态，命中才回传，避免无谓写）
    if (selectedNodePath && (selectedNodePath === path || selectedNodePath.startsWith(`${path}/`))) {
      onSelectNode?.(remap(selectedNodePath));
    }
    const target = findNode(nodes, path, labelKey, childrenKey);
    if (!target) return;
    changeAt(path, { ...target, [labelKey]: nextLabel });
  };

  const addChild = (parentPath: string) => {
    const walk = (list: TreeItem[], prefix: string): TreeItem[] =>
      list.map((n) => {
        const label = String(n[labelKey] ?? "");
        const p = prefix ? `${prefix}/${label}` : label;
        if (p === parentPath) {
          const kids = [...((n[childrenKey] as TreeItem[] | undefined) ?? [])];
          const newLabel = i18n.t("editor:TreeListEditor.t_13", { p0: kids.length + 1 });
          kids.push({ [labelKey]: newLabel });
          return { ...n, [childrenKey]: kids };
        }
        const kids = n[childrenKey] as TreeItem[] | undefined;
        if (kids?.length) return { ...n, [childrenKey]: walk(kids, p) };
        return n;
      });
    emit(walk(nodes, ""));
  };

  const remove = (path: string) => {
    const walk = (list: TreeItem[], prefix: string): TreeItem[] => {
      const out: TreeItem[] = [];
      for (const n of list) {
        const label = String(n[labelKey] ?? "");
        const p = prefix ? `${prefix}/${label}` : label;
        if (p === path) continue; // 命中即跳过（连带整棵子树）
        const kids = n[childrenKey] as TreeItem[] | undefined;
        out.push(kids?.length ? { ...n, [childrenKey]: walk(kids, p) } : n);
      }
      return out;
    };
    emit(walk(nodes, ""));
  };

  const move = (path: string, dir: -1 | 1) => {
    const parentPath = path.split("/").slice(0, -1).join("/");
    const target = parentPath ? findList(nodes, parentPath, labelKey, childrenKey) : nodes;
    if (!target) return;
    const idx = target.findIndex((n) => {
      const label = String(n[labelKey] ?? "");
      // ⚠️ 必须比对**完整路径**：曾写成 `parentPath === path`（恒 false），
      // 子节点的上移/下移点了没反应 —— 只有根层节点能移动。
      return parentPath ? `${parentPath}/${label}` === path : label === path;
    });
    if (idx < 0) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= target.length) return;
    const copy = [...target];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    if (parentPath) {
      const parentNode = findNode(nodes, parentPath, labelKey, childrenKey);
      if (!parentNode) return;
      changeAt(parentPath, { ...parentNode, [childrenKey]: copy });
    } else {
      emit(copy);
    }
  };

  return (
    <Box
      sx={{
        // 统计条：一眼看到"几层 / 几个节点"，也是空态的落点
        display: "flex",
        flexDirection: "column",
        gap: 0.25,
        px: 0.25,
        pt: 0.25,
        pb: 0.25,
        borderRadius: "5px",
        bgcolor: "action.hover",
        border: "1px solid",
        borderColor: "divider",
      }}
    >
      {/* 统计条 */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, px: 0.5, pt: 0.25 }}>
        <Typography sx={{ fontSize: 10, fontWeight: 600, color: "text.secondary", letterSpacing: 0.2 }}>
          {i18n.t("editor:TreeListEditor.t_36")}
        </Typography>
        <Box sx={{ flex: 1 }} />
        {(() => {
          let count = 0, maxDepth = 0;
          const walk = (list: TreeItem[], d: number) => {
            for (const n of list) {
              count++;
              if (d > maxDepth) maxDepth = d;
              const kids = n[childrenKey] as TreeItem[] | undefined;
              if (kids?.length) walk(kids, d + 1);
            }
          };
          walk(nodes, 1);
          return (
            <Typography sx={{ fontSize: 10, color: "text.disabled" }}>
              {i18n.t("editor:TreeListEditor.t_39", { p0: count })}{maxDepth > 1 ? i18n.t("editor:TreeListEditor.t_14", { p0: maxDepth }) : ""}
            </Typography>
          );
        })()}
        {(() => {
          // 同级重名检测：label 路径在重名下有歧义 —— changeAt/move 命中第一个同名节点，
          // 画布联动定位同样歧义。轻提示出声，不阻断编辑。
          const seen = new Map<string, number>();
          const walk = (list: TreeItem[], prefix: string) => {
            for (const n of list) {
              const label = String(n[labelKey] ?? "");
              const p = prefix ? `${prefix}/${label}` : label;
              seen.set(p, (seen.get(p) ?? 0) + 1);
              const kids = n[childrenKey] as TreeItem[] | undefined;
              if (kids?.length) walk(kids, p);
            }
          };
          walk(nodes, "");
          const dup = [...seen.values()].filter((c) => c > 1).length;
          if (dup === 0) return null;
          return (
            <Typography
              sx={{ fontSize: 9.5, color: "warning.main", whiteSpace: "nowrap" }}
              title={i18n.t("editor:TreeListEditor.s_29")}
            >
              {i18n.t("editor:TreeListEditor.t_37", { p0: dup })}
            </Typography>
          );
        })()}
      </Box>

      {nodes.length === 0 ? (
        <Box
          sx={{
            py: 2.5, px: 1, textAlign: "center",
            border: "1px dashed", borderColor: "divider", borderRadius: "5px",
          }}
        >
          <Typography sx={{ fontSize: 12, color: "text.disabled", fontStyle: "italic" }}>
            {i18n.t("editor:TreeListEditor.t_38")}
          </Typography>
        </Box>
      ) : (
        nodes.map((n, i) => {
          const label = String(n[labelKey] ?? i18n.t("editor:TreeListEditor.t_10", { p0: i + 1 }));
          return (
            <TreeNodeRow
              key={label}
              node={n}
              path={label}
              depth={0}
              cfg={cfg}
              nodeFields={nodeFields}
              columnFields={columnFields}
              labelKey={labelKey}
              childrenKey={childrenKey}
              expanded={expanded}
              onToggle={toggle}
              onChange={changeAt}
              onAddChild={addChild}
              onRemove={remove}
              onMove={move}
              selectedNodePath={selectedNodePath}
              onSelectNode={onSelectNode}
              componentId={componentId}
              onRename={renameAt}
            />
          );
        })
      )}

      {/* 添加根节点：虚线按钮，与"加子节点"同一视觉语言 */}
      <Button
        size="small"
        fullWidth
        startIcon={<AddIcon sx={{ fontSize: 14 }} />}
        onClick={() => {
          const next = [...nodes, { [labelKey]: i18n.t("editor:TreeListEditor.t_13", { p0: nodes.length + 1 }) }];
          emit(next);
        }}
        sx={{
          py: 0.4,
          fontSize: 11,
          color: "primary.main",
          border: "1px dashed",
          borderColor: "divider",
          borderRadius: "5px",
          "&:hover": { borderColor: "primary.main", bgcolor: "background.paper" },
        }}
      >
        {cfg.addRootLabel ?? i18n.t("editor:TreeListEditor.s_33")}
      </Button>
    </Box>
  );
}


/** 按路径找到该节点所在的孩子数组（根层传 ""） */
function findList(
  list: TreeItem[],
  path: string,
  labelKey: string,
  childrenKey: string,
): TreeItem[] | null {
  if (!path) return list;
  const walk = (cur: TreeItem[], prefix: string): TreeItem[] | null => {
    for (const n of cur) {
      const label = String(n[labelKey] ?? "");
      const p = prefix ? `${prefix}/${label}` : label;
      if (p === path) return (n[childrenKey] as TreeItem[] | undefined) ?? [];
      const kids = n[childrenKey] as TreeItem[] | undefined;
      if (kids?.length) {
        const hit = walk(kids, p);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(list, "");
}

/** 按路径找到节点本身 */
function findNode(
  list: TreeItem[],
  path: string,
  labelKey: string,
  childrenKey: string,
): TreeItem | null {
  let cur: TreeItem | undefined;
  const walk = (arr: TreeItem[], prefix: string): void => {
    for (const n of arr) {
      const label = String(n[labelKey] ?? "");
      const p = prefix ? `${prefix}/${label}` : label;
      if (p === path) {
        cur = n;
        return;
      }
      const kids = n[childrenKey] as TreeItem[] | undefined;
      if (kids?.length) walk(kids, p);
    }
  };
  walk(list, "");
  return cur ?? null;
}
