import i18n from "../../core/i18n";
import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import { treeActionRuntime, treeKeyboardRuntime, treeLazyRuntime, treeIconCss, treeIconJs, treeHasIcon, treeCustomIconMap } from "./treeRuntime";
import {
  collectBranchKeys,
  collectKeysByLevel,
  parseColumnDefs,
  resolveTreeData,
  visibleColumnDefs,
  buildTreeFieldMap,
} from "../../editor/data/tableData";
import { resolveTreeStyle, cssText } from "../../editor/data/tableStyle";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";

/**
 * tree-table 树形表格 → HTML（与编辑区 TreeTableRenderer 结构同构）
 *
 * 树 + 右侧多列数据。列定义**复用表格口径**（parseColumnDefs/visibleColumnDefs），
 * 不另造一套 —— 口径收口。
 *
 * 状态铁律：展开/选中走类规则（is-open / is-sel）；列宽/对齐是布局必需，走 inline。
 *
 * ⚠️ 静态与接口两套脚本共用同一段 `runtimeScript`（由同一组模板变量生成），
 *    保证两端行为一致 —— 不做"接口模式另写一套"的漂移。
 */
export const treeTableCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const fmap = buildTreeFieldMap(c);
  const s = resolveTreeStyle(c);
  const uid = `tree-tb-${Math.random().toString(36).slice(2, 9)}`;

  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
  const expandLevel = Number(c.defaultExpandLevel ?? 99);
  const openNewTab = c.openNewTab === true;
  const linkCtx = { openNewTab, preview: ctx.preview, pages: ctx.scene?.views ?? [] };
  const sharedRuntime = treeActionRuntime(linkCtx, buildTreeFieldMap(c));
  // 懒加载配置（与编辑区 useTreeLazyLoad 同口径）：显式 lazyUrl 优先；接口模式未配时
  // 自动派生根层 apiBase + "?value={value}"（整树接口单地址场景）—— 此前发布端不认派生，
  // 编辑区有懒行为、发布端没有（两端口径不一致）。派生本身由 treeLazyRuntime 内部做，
  // 这里只把 apiBase 透传 + 把懒门控判据补全（与运行时内部门控同口径）。
  const lazyUrl = String(c.lazyUrl ?? "");
  const lazyBaseApi = isApi ? String(eff.apiUrl ?? "") : "";
  const lazyEnabled = lazyUrl.trim().length > 0 || lazyBaseApi.trim().length > 0;

  // 节点图标（导航栏菜单项同款范式：数据里配 icon 才渲染；静态模式无图标 → 产物逐字节一致）
  const iconEnabled = isApi || treeHasIcon(data);
  const lazyMethod = String(c.lazyMethod ?? "GET").toUpperCase();
  const lazyHeaders = typeof c.lazyHeaders === "string" ? c.lazyHeaders : (c.lazyHeaders ? JSON.stringify(c.lazyHeaders) : "");
  const lazyAuth = readAuthEnabled(eff.authEnabled) === true;
  const rowH = s.virtualRowHeight;
  // 虚拟滚动（2026-10-19 下沉为树家族共享能力）：老实例无 virtual 键 → false → 全量渲染，产物逐字节不变
  const virtualEnabled = s.virtual === true;
  const firstHeader = String(c.firstColumnHeader ?? i18n.t("codegen:cg.name"));

  // 列口径与编辑区同一套（parseColumnDefs + visibleColumnDefs）
  const columns = visibleColumnDefs(parseColumnDefs(c.columns));
  /* 列值格式化（P0-格式，2026-10-21）：仅当存在「非文本类型」或「非空 format」的列
     才注入格式化分支 —— 老实例列无 type/format → cellNeedsFormat=false → cellText 用
     原始 2 参版 + COLS 不含 format 键 → 产物与接入前逐字节一致。
     P2 动态列（2026-10-21）：接口模式运行时推断列可能带 number/date 类型 → 必须注入
     cellDisp，故门控放宽 || isApi（静态 isApi 恒 false，门控值不变）。 */
  const cellNeedsFormat = columns.some(
    (col) => (col.type && col.type !== "text") || (col.format != null && String(col.format).trim() !== ""),
  ) || isApi;
  /* 富渲染（P2-c）：link→可点链接 / image→缩略图 / status→徽标。仅当存在这类列才注入
     cellRich + 专用 CSS；老实例/纯文本列 → richOn=false → buildRow 走原路径，产物逐字节不变。
     P2 动态列：接口模式推断列可能出 link/image/status → 门控放宽 || isApi（cellRich 对
     非富类型回落 cellDisp，全量注入安全）。 */
  const richOn = columns.some((col) => col.type === "link" || col.type === "image" || col.type === "status") || isApi;
  const linkEnabled = columns.some((col) => col.type === "link") || isApi;
  const colMeta = columns.map((col) => ({
    field: col.field,
    header: col.header || col.field,
    width: col.width ?? null,
    align: col.align ?? "left",
    // 排序（P1-2）：type 决定比较口径（数值/日期/布尔按类型比，其余 localeCompare）；
    // sortable 经 parseColumnDefs 归一恒为 boolean（缺省 false）——树形结构语义上
    // 同级排序才有意义，默认不排，列编辑器显式开启才排（新能力默认保持老行为）
    type: col.type ?? null,
    sortable: col.sortable === true,
    ...(cellNeedsFormat ? { format: col.format ?? null } : {}),
  }));
  // 排序门控：任一列可排序才注入排序运行时（无 sortable 列 → 产物与接入前逐字节一致）
  const sortEnabled = colMeta.some((m) => m.sortable);
  /* ── 动态列（P2，2026-10-21）：接口模式烘「全量面板列」──
     运行时 inferTreeColumnDefs（DFS 全树业务字段）+ mergeColumnDefs（panel 优先）重算 COLS
     后按 visible 过滤。⚠️ 必须烘 visible：面板取消勾选的列若不进产物，会被 merge 的
     「API 有、面板没有 → 保留推断」分支复活。仅接口模式消费 → 静态产物逐字节不变。 */
  const panelColsBaked = parseColumnDefs(c.columns).map((col) => ({
    field: col.field,
    header: col.header || col.field,
    width: col.width ?? null,
    align: col.align ?? "left",
    type: col.type ?? null,
    sortable: col.sortable === true,
    format: col.format ?? null,
    visible: col.visible !== false,
  }));
  /* ── 复选框多选（2026-10-20 P1-3，与 tree-checkbox 家族同口径）──
     勾选集合 CHECKED（键→true）+ 级联（勾父铺满全部后代 / 取消清空全部后代）；
     半选态**派生**（自身未勾但有后代被勾 → buildRow 时算，不存状态）——
     与数据层 cascadeCheck / hasCheckedDescendant 同一套键路径口径。
     默认关闭（老实例无 showCheckbox 键 → 产物逐字节不变）。 */
  const checkEnabled = c.showCheckbox === true;
  const defaultChecked = String(c.defaultCheckedKeys ?? "")
    .split(",").map((k) => k.trim()).filter(Boolean);
  /* ── 内置搜索过滤（2026-10-20 P1-4，与 tree-search 家族同口径）──
     搜索框置于键盘容器（.-body）之外；命中项保留整棵子树 + 父链保留 + 无关剪枝
     （filterTreeNodes 同口径）；搜索时展开集覆盖为命中键（collectMatchedKeys）；
     命中文字 <span class=-hl> 高亮。默认关闭（老实例无 searchable 键 → 产物逐字节不变）。 */
  const searchEnabled = c.searchable === true;
  // 展开/折叠全部工具条（P2-a，默认关：老实例无 showToolbar 键 → 不渲染，产物逐字节不变）
  const barEnabled = c.showToolbar === true;
  const noMatchText = String(c.noMatchText ?? i18n.t("codegen:cg.noMatch"));
  /* ── 表格形态视觉属性（2026-10-20 P2-a，与表格家族同口径）──
     老实例无键 → resolveTreeStyle 回落值 = 迁移前行为 → 产物逐字节不变：
       showHeader      → true  （表头照常渲染）
       headerHeight    → 0     （表头跟随行高自适应，与迁移前 min-height=rowH 同）
       rowHoverEnabled → true  （hover 规则照常产出）
       stripeEnabled   → false （斑马纹是新增能力 → 默认关 → 零注入）
       wrapBorderEnabled → false（容器外框是新增能力 → 默认关 → 零注入）
     所有新增 CSS/JS 一律走「条件注入」范式：关闭时插值结果为空串 → 字节不变。 */
  const showHeader = s.showHeader === true;
  const headerMinH = s.headerHeight > 0 ? s.headerHeight : rowH;
  const stripeOn = s.stripeEnabled === true;
  const hoverOn = s.rowHoverEnabled === true;
  // 容器外框（新增能力，默认关）：宽度/线型/颜色三件一起注入，缺一不成框
  const wrapBorderCss = s.wrapBorderEnabled
    ? `border:${s.wrapBorderWidth}px ${s.wrapBorderStyle} ${s.wrapBorderColor};box-sizing:border-box;`
    : "";

  /* ── 树连接线（2026-10-20 补齐 tree 家族能力）──
     树表格是扁平行结构（无嵌套 DOM）→ 连接线按「行内伪元素」画，与 tree 家族同几何：
       RAIL = 父导轨 x（= 父级箭头中心 = min(14, indent)）；
       竖线段 x = 6 + (level-1)*indent + RAIL（贯穿本行）；横拐角同 x 起、宽 indent-RAIL
       → 正好接到本行箭头左缘（箭头 x = 6 + level*indent）。
     默认关闭（老实例无 showLine 键 → CSS/类/变量零注入，产物逐字节不变）。 */
  const showLine = s.showLine === true;
  const RAIL = Math.min(14, s.indent);
  /* 行内 JS 表达式片段（在 TS 侧构造：indent/RAIL 必须在此插值成字面量，
     直接写进产物模板的普通字符串里会原样输出 ${...} → 产物 SyntaxError） */
  const lineClsExpr = "(row.level > 0 ? ' is-sub' : '')";
  const lineRailExpr = `(row.level > 0 ? ';--rail:' + (6 + (row.level - 1) * ${s.indent} + ${RAIL}) + 'px' : '')`;

  /* ── 冻结树列（P1-冻结，2026-10-21）──
     横向滚动多列时第一列（树/层级上下文）sticky 冻结；sticky 单元格需不透明底色防滚动穿透，
     故每行内联 --ttrowbg（高亮行跟随选中/半选/斑马色，基础行走 bodyBgColor），
     树格 CSS background:var(--ttrowbg) 取用；表头首格 sticky + headerBg（本就不透明）。
     老实例无 freezeTreeColumn 键 → freezeOn=false → CSS/内联/表头全不注入 → 产物逐字节不变。 */
  const freezeOn = s.freezeTreeColumn === true;
  const bodyBg = s.bodyBgColor;
  /* --ttrowbg 表达式（TS 侧拼成 JS 字面量；优先级：选中/全勾 > 半选 > 斑马纹 > 基础底色）。
     isChecked/isHalf 仅 checkEnabled 时 buildRow 内定义；row.__ri 仅 stripeOn 时 render 内编号
     → 按开关逐层包裹，未开的特性不进表达式（避免引用未定义变量）。 */
  let rowBgExpr = `'${bodyBg}'`;
  if (stripeOn) rowBgExpr = `(row.__ri % 2 === 1 ? '${s.stripeColor}' : ${rowBgExpr})`;
  if (checkEnabled) {
    rowBgExpr = `(isHalf ? '${s.halfBg}' : ${rowBgExpr})`;
    rowBgExpr = `(isChecked ? '${s.activeBg}' : ${rowBgExpr})`;
  }
  rowBgExpr = `(SEL === row.key ? '${s.activeBg}' : ${rowBgExpr})`;

  const rules = [
    `.${uid}-wrap{width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;${wrapBorderCss}}`,
    // 表头（P2-a）：showHeader 关闭时 HTML/CSS 都不出（老实例回落 true → 逐字节不变）；
    // min-height 用 headerMinH（0=随行高 → rowH，与迁移前同值同字节）；字色用 headerColor（留空回落 iconColor）
    ...(showHeader
      ? [
        `.${uid}-head{position:sticky;top:0;z-index:1;display:flex;align-items:center;min-height:${headerMinH}px;border-bottom:1px solid ${s.lineColor};font-size:${Math.max(11, s.fontSize - 1)}px;color:${s.headerColor};flex-shrink:0;background:${s.headerBg};box-sizing:border-box;width:100%;}`,
        `.${uid}-hd{display:flex;align-items:center;padding:0 8px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}`,
        `.${uid}-hdname{padding-left:6px;padding-right:6px;flex:1 1 auto;}`,
      ]
      : []),
    // 横向滚动（2026-10-20 P0-3）：body 单容器双轴滚动；表头 sticky 常驻顶部，
    // inner 用 max-content/min-width:100% 让「表头 + 行」共享同一宽度 → 列永远对齐，
    // 窄时铺满视口、宽时整体横向滚动（此前 overflow-x:hidden + 列 flex 固定 → 多列直接裁切不可达）
    `.${uid}-body{flex:1;overflow-x:auto;overflow-y:auto;}`,
    `.${uid}-inner{display:flex;flex-direction:column;width:max-content;min-width:100%;}`,
    // 虚拟滚动必须固定行高 + border-box（否则 border-bottom 1px 会按内容盒叠加，
    // 每行实际 29px → 占位数学全错）。关闭时不产这两段，CSS 与迁移前逐字节一致。
    `.${uid}-row{display:flex;align-items:stretch;min-height:${rowH}px;${virtualEnabled ? `height:${rowH}px;box-sizing:border-box;` : ""}border-bottom:1px solid ${s.lineColor};}`,
    `.${uid}-row:not(.is-ro){cursor:pointer;}`,
    // 斑马纹（P2-a）：类规则置于 is-sel/is-checked 之前 → 选中/勾选底色优先；
    // hover 规则特异性(0,4,0)高于 is-stripe(0,2,0) → 悬浮仍可见（与编辑端 &:hover 同序）
    ...(stripeOn ? [`.${uid}-row.is-stripe{background-color:${s.stripeColor};}`] : []),
    // 行悬浮高亮开关（P2-a）：关闭时不出 hover 规则（老实例回落 true → 逐字节不变）
    ...(hoverOn ? [`.${uid}-row:not(.is-ro):not(.is-sel):hover{background-color:${s.hoverBg};}`] : []),
    `.${uid}-row.is-sel{background-color:${s.activeBg};}`,
    // 选中行文字转 activeColor（tree 家族同款：tree.ts 的 .lbl.is-sel .txt 变体）
    `.${uid}-row.is-sel .${uid}-lbl{color:${s.activeColor};}`,
    `.${uid}-cell{display:flex;align-items:center;padding:0 8px;font-size:${s.fontSize}px;color:${s.textColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}`,
    `.${uid}-tree{display:flex;align-items:center;gap:4px;padding-right:6px;flex:1 1 auto;}`,
    `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.15s;transform:rotate(0deg);}`,
    `.${uid}-row.is-open .${uid}-arrow{transform:rotate(90deg);}`,
    `.${uid}-leaf{flex-shrink:0;line-height:0;color:${s.leafIconColor};}`,
    `.${uid}-lbl{font-size:${s.fontSize}px;color:${s.textColor};line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
    `.${uid}-empty{color:${s.textColor};font-size:${s.fontSize}px;padding:8px;text-align:center;opacity:0.6;}`,
    // 节点图标（仅数据里真有图标才产出规则；未配时与接入前逐字节一致）
    ...(iconEnabled ? [treeIconCss(uid, s, "row")] : []),
    // 懒加载行内提示（仅配了 lazyUrl 才产出；未配时与接入前逐字节一致）
    ...(lazyEnabled
      ? [
        `.${uid}-hint{margin-left:6px;font-size:${Math.max(10, s.fontSize - 3)}px;color:${s.loadingColor};white-space:nowrap;flex-shrink:0;}`,
        `.${uid}-hint.is-error{color:${s.errorColor};}`,
      ]
      : []),
    // 列排序表头交互（仅存在可排序列才产出；与表格组件同范式：pointer + hover + 排序图标）
    ...(sortEnabled
      ? [
        `.${uid}-hd[data-sortable="true"]{cursor:pointer;user-select:none;}`,
        `.${uid}-hd[data-sortable="true"]:hover{background-color:${s.hoverBg};}`,
      ]
      : []),
    // 复选框三态（仅开启复选框才产出；与 tree-checkbox 同款类规则：未勾/勾选/半选）
    ...(checkEnabled
      ? [
        `.${uid}-box{flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;width:${s.checkSize}px;height:${s.checkSize}px;border-radius:2px;border:1px solid ${s.checkBorder};background:transparent;cursor:pointer;line-height:0;}`,
        `.${uid}-box.is-checked{background-color:${s.checkActive};border-color:${s.checkActive};}`,
        `.${uid}-box.is-half{background-color:${s.checkIndeterminate};border-color:${s.checkIndeterminate};}`,
        `.${uid}-box .${uid}-tick{display:none;}`,
        `.${uid}-box.is-checked .${uid}-tick{display:inline-flex;}`,
        `.${uid}-box .${uid}-dash{display:none;}`,
        `.${uid}-box.is-half .${uid}-dash{display:inline-flex;}`,
        // 勾选行视觉（对齐 tree-checkbox：全勾 activeBg、半选 halfBg，hover 不掉底色）
        `.${uid}-row.is-half{background-color:${s.halfBg};}`,
        `.${uid}-row.is-checked{background-color:${s.activeBg};}`,
        `.${uid}-row.is-checked:not(.is-ro):hover{background-color:${s.activeBg};}`,
        `.${uid}-row.is-half:not(.is-ro):hover{background-color:${s.halfBg};}`,
      ]
      : []),
    // 内置搜索框（仅 searchable 开启时产出；置于键盘容器外，打字不误触导航）
    ...(searchEnabled
      ? [
        `.${uid}-search{width:100%;box-sizing:border-box;margin-bottom:6px;padding:4px 8px;font-size:${Math.max(11, s.fontSize - 1)}px;color:${s.textColor};background-color:${s.searchBg};border:1px solid ${s.searchBorder};border-radius:${s.radius}px;outline:none;flex-shrink:0;user-select:text;}`,
        // 命中文字高亮（对齐 tree-search：-hl 段包 hitColor + 字重）
        `.${uid}-hl{color:${s.hitColor};font-weight:600;}`,
      ]
      : []),
    // 树连接线（仅 showLine 开启时产出；老实例无此键 → 产物逐字节不变）
    ...(showLine
      ? [
        `.${uid}-tree{position:relative;}`,
        `.${uid}-tree.is-sub::before{content:'';position:absolute;left:var(--rail);top:0;bottom:0;width:1px;background-color:${s.treeLineColor};pointer-events:none;}`,
        `.${uid}-tree.is-sub::after{content:'';position:absolute;left:var(--rail);top:50%;width:${s.indent - RAIL}px;height:1px;background-color:${s.treeLineColor};pointer-events:none;}`,
      ]
      : []),
    // 冻结树列（P1-冻结）：置于数组末尾确保覆盖上面的 .${uid}-tree 基础规则（同特异性后者胜）。
    // 树格 sticky 左冻结 + var(--ttrowbg) 不透明底色（buildRow 每行内联）；表头首格 sticky + headerBg。
    ...(freezeOn
      ? [
        `.${uid}-tree{position:sticky;left:0;z-index:2;background:var(--ttrowbg, ${bodyBg});}`,
        ...(showHeader ? [`.${uid}-hdname{position:sticky;left:0;z-index:2;background:${s.headerBg};}`] : []),
      ]
      : []),
    // 展开/折叠全部工具条（P2-a）：仅 showToolbar 开启时产出
    ...(barEnabled
      ? [
        `.${uid}-bar{display:flex;gap:6px;padding:4px 6px;flex-shrink:0;}`,
        `.${uid}-tbtn{font-size:${Math.max(11, s.fontSize - 1)}px;color:${s.iconColor};cursor:pointer;user-select:none;padding:2px 8px;border-radius:${s.radius}px;line-height:1.4;}`,
        `.${uid}-tbtn:hover{background-color:${s.headerBg};}`,
      ]
      : []),
    // 表头全选框（P2-b）：仅 showCheckbox 开启时产出（置于树列标题前）
    ...(checkEnabled ? [`.${uid}-headbox{display:inline-flex;align-items:center;margin-right:6px;cursor:pointer;flex-shrink:0;}`] : []),
    // 富渲染（P2-c）：link 可点 / image 缩略图 / status 徽标；仅 richOn 时产出
    ...(richOn
      ? [
        `.${uid}-cimg{height:1.4em;width:auto;max-width:60px;border-radius:2px;object-fit:cover;vertical-align:middle;}`,
        `.${uid}-clink{color:${s.activeColor};text-decoration:none;}`,
        `.${uid}-clink:hover{text-decoration:underline;}`,
        `.${uid}-cstatus{display:inline-block;padding:0 8px;border-radius:${s.radius}px;background:${s.headerBg};font-size:0.92em;line-height:1.6;}`,
      ]
      : []),
  ].join("");
  const styleTag = `<style>${rules}</style>`;

  const wrapStyle = cssText({ width: "100%", height: "100%", display: "flex", flexDirection: "column", overflow: "hidden" });

  /** 列单元格的 flex/align（布局必需 → inline） */
  const colStyle = (m: (typeof colMeta)[number]): string => {
    const justify = m.align === "right" ? "flex-end" : m.align === "center" ? "center" : "flex-start";
    const flex = m.width ? "0 0 auto" : "0 1 120px";
    return `flex:${flex};width:${m.width ?? "auto"};justify-content:${justify};`;
  };

  // 表头 HTML（P2-a）：showHeader 关闭 → 空串（老实例回落 true → 字节不变）
  const headHtml = showHeader
    ? `<div class="${uid}-head"><div class="${uid}-hd ${uid}-hdname">${checkEnabled ? `<span class="${uid}-headbox" data-act="select-all"></span>` : ""}${escapeHTML(firstHeader)}</div>`
      + colMeta.map((m) => `<div class="${uid}-hd" style="${colStyle(m)}">${escapeHTML(m.header)}</div>`).join("")
      + `</div>`
    : "";

  // 展开/折叠全部工具条（P2-a）：置于 wrap 内、搜索框之后、表体之前；默认关 → 空串
  const barHtml = barEnabled
    ? `<div class="${uid}-bar"><span class="${uid}-tbtn" data-act="expand-all">${i18n.t("codegen:cg.expandAll")}</span><span class="${uid}-tbtn" data-act="collapse-all">${i18n.t("codegen:cg.collapseAll")}</span></div>`
    : "";

  /**
   * 运行时脚本：静态与接口共用（同一组模板变量）。
   *  - 从 TREE + EXPAND 扁平化出行
   *  - 每行第一列 = 树（缩进/箭头/标签），其余列按 field 取值（treeCellText 同口径）
   *  - 展开/折叠 + 选中，只切类
   */
  // 懒加载内核（lazyUrl 为空 → 空串；sharedRuntime 已提供 esc/normalize → 非自给；
  // 重建型流程：加载成功 → mergeLazyKids 合入 TREE → render() 重绘）。
  // ⚠️ 行类是 -row（非 -lbl）、文本 span 是 -lbl（非 -txt）→ rowClass/textClass 参数化
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl,
    apiBase: lazyBaseApi,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    emitMerge: true,
    usePaint: false,
    onLoaded: "mergeLazyKids(TREE, key, kids); render();",
    rowClass: "row",
    textClass: "lbl",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
    // 加载态文案（与编辑区同源：编辑端读 s.loadingText / s.errorText）
    // ⚠️ 老实例无这两个键 → resolveTreeStyle 回落「加载中…」/「加载失败，点击重试」
    //   → 与 treeLazyRuntime 的内部缺省逐字相同 → 产物逐字节不变。
    loadingText: s.loadingText,
    errorText: s.errorText,
  });
  /* ── JS 侧门控片段（未配 lazyUrl 时全为空串 → 产物逐字节一致） ── */
  /* ⚠️ 行尾拼接模式：独立成行会在未配置时留下空行 → 破坏逐字节一致 */
  const lazyCanExpandLine = lazyEnabled ? "\n    var canExpand = hasKids || (LAZY_ON && !n.isLeaf);" : "";
  const lazyPush = lazyEnabled ? ", canExpand: canExpand" : "";
  const RK = lazyEnabled ? "row.canExpand" : "row.hasKids";
  const lazyRowAttrs = lazyEnabled
    ? "(row.node.loaded ? ' data-loaded=\"1\"' : '') + (row.node.value != null ? ' data-value=\"' + esc(String(row.node.value)) + '\"' : '')"
    : "''";
  const lazyHint = lazyEnabled ? `+ '<span class="${uid}-hint"></span>'` : "";
  /* ── 虚拟滚动运行时（virtual 开启时注入；关闭时为空串 → 产物逐字节不变）──
     vpaint：flatten 后按滚动位/视口高切片，窗口行外加上下占位 div 撑开总高。
     与编辑区 useTreeWindowing 同口径：ROW_H*6 兜底、start 钳制、占位守恒。
     ⚠️ 行高变量名统一为 ROW_H（与 tree-virtual / treeKeyboardRuntime 的 __ensureVisible 同口径）。 */
  const virtualRuntime = virtualEnabled
    ? `
var ROW_H = ${rowH};
var VOVERSCAN = ${s.overscan};
var VSCROLL = 0;
var VVIEWPORT = 0;
function vpaint(rows){
  var h = Math.max(1, ROW_H);
  var total = rows.length * h;
  var first = Math.floor(VSCROLL / h);
  var start = Math.max(0, Math.min(first - VOVERSCAN, Math.max(0, rows.length - 1)));
  var count = Math.ceil((VVIEWPORT || h * 6) / h) + VOVERSCAN * 2;
  var end = Math.min(rows.length, start + count);
  return '<div style="height:' + total + 'px;position:relative">'
    + '<div style="height:' + (start * h) + 'px"></div>'
    + rows.slice(start, end).map(buildRow).join('')
    + '<div style="height:' + Math.max(0, (rows.length - end) * h) + 'px"></div></div>';
}`
    : "";

  /* 虚拟滚动接线（随 static/apiRuntime 首次执行跑一次）：
     scroll → 记滚动位重绘；ResizeObserver 覆盖组件缩放与「隐藏→可见」
     （隐藏 tab 首渲 clientHeight=0 回落 6 行，display:none→可见后不重绘会大片空白）。 */
  const virtualWiring = virtualEnabled
    ? `
(function(){
  var vb = root.querySelector('.${uid}-body');
  if (!vb) return;
  vb.addEventListener('scroll', function(){ VSCROLL = vb.scrollTop; render(); });
  if (typeof ResizeObserver !== 'undefined') {
    try {
      var __ro = new ResizeObserver(function(){ VVIEWPORT = vb.clientHeight; render(); });
      __ro.observe(vb);
    } catch (e) {}
  }
  VVIEWPORT = vb.clientHeight;
  render();
})();`
    : "";

  /* ── 键盘导航（2026-10-20 P0-4：收口到 treeRuntime 共享生成器，全族唯一模型基准）──
     与 tree-virtual/tree-menu 同范式：CUR_ROWS 全量可见行做索引导航（窗口化下 DOM 只有
     切片内行，必须用模型而非 DOM 查询）；单选模式 SEL = 焦点键。滚动跟随读 .-body
     （键盘挂 root、滚动在 body → scrollVar 显式传，__ensureVisible 不读错容器）。 */
  const kbRuntime = treeKeyboardRuntime(uid, {
    rowClass: "row",
    expandableExpr: RK,
    lazyEnabled,
    // 滚动跟随仅虚拟态：__ensureVisible 依赖 ROW_H（虚拟段才声明）；非虚拟行高自适应，跳过
    ensureVisible: virtualEnabled,
    scrollVar: `root.querySelector('.${uid}-body') || root`,
    // 键盘挂点：搜索开启时搜索框在 #uid 内、.-body（role=tree）外，键盘必须绑 .-body
    // 才不误吞搜索框的方向键/空格/回车（对齐 tree-search 家族范式）；未开启则绑 #uid 原样。
    container: searchEnabled ? "body" : "root",
    // 复选框模式（P1-3）：Space = 级联勾选（对齐 tree-checkbox 家族语义），Enter 保持选中/展开
    ...(checkEnabled ? { spaceToggleExpr: "tcToggle(row.key)" } : {}),
  });

  /* ── 列排序运行时（2026-10-20 P1-2：仅存在可排序列时注入；无 → 空串，产物逐字节不变）──
     与表格组件同范式：表头点击三态循环（asc → desc → none）+ ▲▼⇅ 指示器；
     排序为纯行视图操作：sortRows 按父键分组、组内排序后 DFS 重建，row.key 不变
     → EXPAND/SEL/懒加载状态零漂移（与数据层 sortTreeTableRows 同口径）；
     表头由 render() 重建（排序指示器要随状态变），点击在 bindHead 重绑
     （innerHTML 换元素 → 旧监听随元素丢弃，无重复绑定）。
     P2 动态列（2026-10-21）：接口模式也要 buildHead/bindHead（数据到达后表头重建），
     故门控放宽为 sortEnabled || isApi —— 静态模式 isApi 恒 false，门控值不变、逐字节一致。 */
  const sortRuntime = sortEnabled || isApi
    ? `
var SORT_FIELD = '';
var SORT_ORDER = 'none';
function compareFn(field, type){
  return function(a, b){
    var av = a[field], bv = b[field];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (type === 'number') { var an = Number(av), bn = Number(bv); if (!isNaN(an) && !isNaN(bn)) return an - bn; }
    if (type === 'date') { var ad = new Date(String(av)).getTime(), bd = new Date(String(bv)).getTime(); if (!isNaN(ad) && !isNaN(bd)) return ad - bd; }
    if (type === 'boolean') { var at = (av === true || av === 'true' || av === 1) ? 1 : 0; var bt = (bv === true || bv === 'true' || bv === 1) ? 1 : 0; return at - bt; }
    return String(av).localeCompare(String(bv));
  };
}
function sortRows(rows, field, order){
  if (order === 'none' || !field) return rows;
  var col = null;
  for (var i = 0; i < COLS.length; i++) { if (COLS[i].field === field) { col = COLS[i]; break; } }
  if (!col || col.sortable === false) return rows;
  var cmp = compareFn(field, col.type);
  var dir = order === 'asc' ? 1 : -1;
  /* 按父键分组（同父子行在 flatten 产物里不连续，中间夹着各自子树） */
  var groups = {};
  for (var gi = 0; gi < rows.length; gi++) {
    var rk = rows[gi].key;
    var at = rk.lastIndexOf('-');
    var pk = at > 0 ? rk.slice(0, at) : '';
    if (!groups[pk]) groups[pk] = [];
    groups[pk].push(rows[gi]);
  }
  /* 组内稳定排序（同值保持原相对序） */
  for (var gk in groups) {
    if (!groups.hasOwnProperty(gk)) continue;
    groups[gk].sort(function(a, b){ return dir * cmp(a.node, b.node); });
  }
  /* 从根组 '' DFS 重建：父行 → 其子树组（父行移动带动子树整体搬迁） */
  var out = [];
  var visit = function(g){
    var list = groups[g];
    if (!list) return;
    for (var vi = 0; vi < list.length; vi++) { out.push(list[vi]); visit(list[vi].key); }
  };
  visit('');
  return out;
}
function buildHead(){
  var h = '<div class="${uid}-hd ${uid}-hdname">'${checkEnabled ? ` + '<span class="${uid}-headbox" data-act="select-all"></span>'` : ""} + esc(${JSON.stringify(firstHeader)}) + '</div>';
  for (var i = 0; i < COLS.length; i++) {
    var m = COLS[i];
    var sortable = m.sortable !== false;
    var isSorted = SORT_FIELD === m.field;
    var icon = isSorted && SORT_ORDER === 'asc' ? '\u25b2' : (isSorted && SORT_ORDER === 'desc' ? '\u25bc' : '\u21c5');
    h += '<div class="${uid}-hd" data-field="' + esc(m.field) + '" data-sortable="' + (sortable ? 'true' : 'false') + '" style="' + colStyle(m) + '">'
      + esc(m.header) + (sortable ? '<span class="${uid}-sorticon" style="font-size:0.75em;margin-left:4px;opacity:' + (isSorted ? 1 : 0.3) + '">' + icon + '</span>' : '')
      + '</div>';
  }
  return h;
}
function bindHead(head){
  var hds = head.querySelectorAll('[data-sortable="true"]');
  for (var i = 0; i < hds.length; i++) {
    (function(hd){
      hd.addEventListener('click', function(){
        var field = hd.getAttribute('data-field');
        if (SORT_FIELD === field) {
          SORT_ORDER = SORT_ORDER === 'asc' ? 'desc' : (SORT_ORDER === 'desc' ? 'none' : 'asc');
        } else {
          SORT_FIELD = field;
          SORT_ORDER = 'asc';
        }
        render();
      });
    })(hds[i]);
  }
}`
    : "";

  /* ── 复选框多选运行时（2026-10-20 P1-3：仅 showCheckbox 开启时注入；无 → 空串，产物逐字节不变）──
     级联走**树模型**（TREE），不走 DOM —— 勾父铺满/取消清空的是全部后代
     （含折叠子树），与数据层 cascadeCheck 同口径；半选态派生不存储。
     ⚠️ 与 tree-checkbox 的 DOM 遍历式差异：tree-table 是扁平行 + innerHTML 重绘，
        折叠子行不在 DOM 里，DOM 遍历会漏 → 必须走模型。 */
  const checkRuntime = checkEnabled
    ? `
var CHECK_ON = true;
var CHECK_SIZE = ${s.checkSize};
var CHECKED = ${JSON.stringify(defaultChecked.reduce<Record<string, true>>((o, k) => { o[k] = true; return o; }, {}))};
/* 某节点全部后代键（不含自身，逐级拼接真实 key） */
function tcDescKeys(node, prefix, out){
  (node.children || []).forEach(function(c, i){
    var k = prefix + i;
    out.push(k);
    tcDescKeys(c, k + '-', out);
  });
  return out;
}
/* 按键路径取树模型节点（找不到返回 null） */
function tcNodeAt(key){
  var parts = key.split('-');
  var list = TREE, n = null;
  for (var i = 0; i < parts.length; i++) {
    n = list[Number(parts[i])];
    if (!n) return null;
    list = n.children || [];
  }
  return n;
}
/* 半选派生：自身未勾但有任一后代被勾 */
function tcHasDesc(key){
  for (var k in CHECKED) { if (CHECKED.hasOwnProperty(k) && k.indexOf(key + '-') === 0) return true; }
  return false;
}
/* 全勾派生：叶子=CHECKED[key]；分支=全部子全勾（递归）。
   ⚠️ 不短路 CHECKED[key]（避免取消某子后父仍显 checked 的口径漂移）；cascadeCheck 已保证勾上的子树全在集合。 */
function tcAllChecked(key){
  var node = tcNodeAt(key);
  var kids = (node && node.children) || [];
  if (!kids.length) return !!CHECKED[key];
  for (var i = 0; i < kids.length; i++) { if (!tcAllChecked(key + '-' + i)) return false; }
  return true;
}
function tcToggle(key){
  var n = tcNodeAt(key);
  if (!n) return;
  var want = !CHECKED[key];
  var keys = [key].concat(tcDescKeys(n, key + '-', []));
  keys.forEach(function(k){ if (want) CHECKED[k] = true; else delete CHECKED[k]; });
  render();
}
function boxHTML(isChecked, isHalf){
  var cls = '${uid}-box' + (isChecked ? ' is-checked' : (isHalf ? ' is-half' : ''));
  var tick = '<span class="${uid}-tick"><svg width="' + (CHECK_SIZE * 0.8) + '" height="' + (CHECK_SIZE * 0.8) + '" viewBox="0 0 24 24"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="#fff"/></svg></span>';
  var dash = '<span class="${uid}-dash"><svg width="' + (CHECK_SIZE * 0.8) + '" height="' + (CHECK_SIZE * 0.8) + '" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="2" fill="#fff"/></svg></span>';
  return '<span class="' + cls + '">' + tick + dash + '</span>';
}
/* 表头全选（P2-b）：对当前可见行（CUR_ROWS）级联勾选/取消；半选/全选态派生同口径 */
function tcVisibleKeys(){
  var keys = [];
  CUR_ROWS.forEach(function(r){
    var n = tcNodeAt(r.key);
    if (n) { keys.push(r.key); keys = keys.concat(tcDescKeys(n, r.key + '-', [])); }
  });
  return keys;
}
function tcSelectAll(){
  var allChecked = CUR_ROWS.length > 0 && CUR_ROWS.every(function(r){ return tcAllChecked(r.key); });
  tcVisibleKeys().forEach(function(k){ if (allChecked) delete CHECKED[k]; else CHECKED[k] = true; });
  render();
}
function tcHeaderBoxHTML(){
  var allChecked = CUR_ROWS.length > 0 && CUR_ROWS.every(function(r){ return tcAllChecked(r.key); });
  var someChecked = !allChecked && CUR_ROWS.some(function(r){ return CHECKED[r.key] || tcHasDesc(r.key); });
  return boxHTML(allChecked, someChecked);
}`
    : "";

  /* 单元格格式化取值（P0-格式，2026-10-21）：与编辑区 treeCellText 同口径。
     仅当 cellNeedsFormat=true（存在非文本类型或非空 format 的列）才注入格式化函数
     cellDisp；老实例无此类列 → cellDispFn="" → 不注入 → cellText 原样保留、产物逐字节不变。 */
  const cellDispFn = cellNeedsFormat
    ? `function cellDisp(node, field, fmt, typ){
  if (STRUCT[field]) return '';
  var v = node[field];
  if (v == null) return '';
  if (typ === 'boolean') { return (v === true || v === 'true' || v === 1) ? "${i18n.t("codegen:cg.yes")}" : "${i18n.t("codegen:cg.no")}"; }
  var F = fmt ? String(fmt).trim() : '';
  if (F && typ === 'date' && typeof v === 'string') {
    var d = new Date(v);
    if (!isNaN(d.getTime())) {
      var pad = function(x){ return x < 10 ? '0' + x : '' + x; };
      var out = F;
      out = out.split('YYYY').join('' + d.getFullYear());
      out = out.split('MM').join(pad(d.getMonth() + 1));
      out = out.split('DD').join(pad(d.getDate()));
      out = out.split('HH').join(pad(d.getHours()));
      out = out.split('mm').join(pad(d.getMinutes()));
      out = out.split('ss').join(pad(d.getSeconds()));
      return out;
    }
  }
  if (F && typ === 'number') {
    var n = Number(v);
    if (!isNaN(n)) {
      if (/^\\d+$/.test(F)) return n.toFixed(parseInt(F, 10));
      if (F === 'percent') return (n * 100).toFixed(2) + '%';
      return n.toFixed(2);
    }
  }
  if (typeof v === 'object') {
    var inner = v.label != null ? v.label : (v.name != null ? v.name : (v.title != null ? v.title : v.text));
    return inner != null ? String(inner) : '';
  }
  return String(v);
}`
    : "";
  /* 富渲染取值（P2-c）：link→可点链接 / image→缩略图 / status→徽标。仅 richOn 时注入；
     老实例/纯文本列 → richFn="" → 不注入 → buildRow 走原路径，产物逐字节不变。
     口径对齐表格家族 renderCellHtml（cellEditing.ts）：
       ① 非富类型列**不得绕过 P0 格式化** —— 回落 cellDisp（此前直接 esc(String(v))
          会把 date/number 列的 format 吃掉，出现"配了格式化不生效"）。
          注：richOn ⟹ cellNeedsFormat（link/image/status 均 ≠ "text"）→ 回落恒为 cellDisp，
          无需三元（false 分支不可达，写了就是死代码）；
       ② href/src 过 safeUrl 协议白名单（http/https/data，其余 #unsafe/不渲染）——
          防 javascript: 等协议 XSS（与 renderCellHtml 的 safeUrl 同口径，自包含内联）。 */
  const richFn = richOn
    ? `function safeUrl(u){
  try { var p = new URL(u, 'http://localhost').protocol; return (p === 'http:' || p === 'https:' || p === 'data:') ? u : null; } catch (e) { return null; }
}
function cellRich(node, m){
  var v = node[m.field];
  if (v == null) return '';
  var raw = String(v);
  var s = esc(raw);
  if (raw) {
    if (m.type === 'image') { var ok = safeUrl(raw); return ok ? '<img class="${uid}-cimg" src="' + esc(ok) + '" alt="" />' : ''; }
    if (m.type === 'link') return '<a class="${uid}-clink" href="' + esc(safeUrl(raw) || '#unsafe') + '"' + (${openNewTab} ? ' target="_blank" rel="noopener"' : '') + '>' + s + '</a>';
    if (m.type === 'status') return '<span class="${uid}-cstatus">' + s + '</span>';
  }
  return cellDisp(node, m.field, m.format, m.type);
}`
    : "";
  /* ── 动态列运行时（P2，2026-10-21：仅接口模式注入；静态 → 空串，产物逐字节不变）──
     自包含 JS（不得引用模块作用域标识符）：inferColumnDefs/inferTreeColumnDefs/
     mergeColumnDefs 的产物内联版（与编辑器数据层 tree.ts/columns.ts 同口径）。
     刻意 regex-free（indexOf/charAt 代替），规避模板字符串内反斜杠转义坑。
     时序：refreshDynamicCols 在 __renderAll 里、render() 之前调用 —— TREE 就绪后
     重算 COLS，render 内的表头重建（sortEnabled || isApi 门控）随即吐新表头。 */
  const dynColsRuntime = isApi ? `
var PANEL_COLS = ${JSON.stringify(panelColsBaked)};
var DYN_FMAP = ${JSON.stringify(fmap ?? {})};
function dynIsIsoDate(s){
  if (typeof s !== 'string' || s.length < 10) return false;
  for (var di = 0; di < 10; di++) {
    var dch = s.charAt(di);
    if (di === 4 || di === 7) { if (dch !== '-') return false; }
    else if (dch < '0' || dch > '9') return false;
  }
  return true;
}
function dynInferColumnDefs(sample){
  if (!sample || typeof sample !== 'object') return [];
  var out = [];
  var keys = Object.keys(sample);
  for (var i = 0; i < keys.length; i++) {
    var field = keys[i];
    var val = sample[field];
    var type = 'text';
    if (typeof val === 'boolean') type = 'boolean';
    else if (typeof val === 'number') type = 'number';
    else if (typeof val === 'string') {
      var isHttp = val.indexOf('http://') === 0 || val.indexOf('https://') === 0;
      if (isHttp || val.charAt(0) === '/') {
        var lower = val.toLowerCase();
        var qAt = lower.indexOf('?');
        var noQuery = qAt >= 0 ? lower.slice(0, qAt) : lower;
        var dotAt = noQuery.lastIndexOf('.');
        var ext = dotAt >= 0 ? noQuery.slice(dotAt + 1) : '';
        if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].indexOf(ext) >= 0) type = 'image';
        else type = 'link';
      } else if (dynIsIsoDate(val)) type = 'date';
    }
    out.push({ field: field, header: field, type: type, align: type === 'number' ? 'right' : 'left' });
  }
  return out;
}
function dynInferTreeColumnDefs(nodes, fmap){
  var excluded = { label:1, children:1, nodes:1, items:1, isLeaf:1, loaded:1, value:1, icon:1, menuIcon:1, href:1, target:1, linkType:1, disabled:1 };
  if (fmap) {
    if (fmap.label) excluded[fmap.label] = 1;
    if (fmap.value) excluded[fmap.value] = 1;
    if (fmap.children) excluded[fmap.children] = 1;
    if (fmap.isLeaf) excluded[fmap.isLeaf] = 1;
  }
  var ordered = [], sampleMap = {};
  function walk(list){
    for (var i = 0; i < list.length; i++) {
      var node = list[i];
      for (var k in node) {
        if (!node.hasOwnProperty(k)) continue;
        if (excluded[k]) continue;
        var v = node[k];
        if (ordered.indexOf(k) < 0) { ordered.push(k); if (v != null && v !== '') sampleMap[k] = v; }
        else if (sampleMap[k] === undefined && v != null && v !== '') sampleMap[k] = v;
      }
      if (node.children && node.children.length) walk(node.children);
    }
  }
  walk(nodes);
  var out = [];
  for (var oi = 0; oi < ordered.length; oi++) {
    var field = ordered[oi];
    var rec = null;
    if (sampleMap[field] !== undefined) { rec = {}; rec[field] = sampleMap[field]; }
    var inferred = dynInferColumnDefs(rec);
    out.push(inferred.length ? inferred[0] : { field: field, header: field, type: 'text', align: 'left' });
  }
  return out;
}
function dynMergeColumnDefs(apiCols, panelCols){
  var panelMap = {};
  for (var pi = 0; pi < panelCols.length; pi++) panelMap[panelCols[pi].field] = panelCols[pi];
  var apiFields = {};
  for (var ai = 0; ai < apiCols.length; ai++) apiFields[apiCols[ai].field] = 1;
  var merged = [];
  for (var mi = 0; mi < apiCols.length; mi++) {
    var apiCol = apiCols[mi];
    var pc = panelMap[apiCol.field];
    if (!pc) { merged.push(apiCol); continue; }
    merged.push({
      field: apiCol.field,
      header: pc.header != null ? pc.header : apiCol.header,
      type: pc.type != null ? pc.type : apiCol.type,
      align: pc.align != null ? pc.align : apiCol.align,
      width: pc.width != null ? pc.width : apiCol.width,
      format: pc.format != null ? pc.format : apiCol.format,
      sortable: pc.sortable != null ? pc.sortable : apiCol.sortable,
      visible: pc.visible !== undefined ? pc.visible : (apiCol.visible !== undefined ? apiCol.visible : true)
    });
  }
  var extra = [];
  for (var ei = 0; ei < panelCols.length; ei++) { if (!apiFields[panelCols[ei].field]) extra.push(panelCols[ei]); }
  return merged.concat(extra);
}
function refreshDynamicCols(){
  if (!TREE || !TREE.length) return;
  var inferred = dynInferTreeColumnDefs(TREE, DYN_FMAP);
  var merged = dynMergeColumnDefs(inferred, PANEL_COLS);
  var vis = [];
  for (var i = 0; i < merged.length; i++) { if (merged[i].visible !== false) vis.push(merged[i]); }
  COLS = vis;${searchEnabled ? "\n  COLFIELDS = COLS.map(function(m){ return m.field; });" : ""}
}`
    : "";

  const runtimeBody = `
var TREE = __TREE__;
var EXPAND = __EXPAND__;
var COLS = ${JSON.stringify(colMeta)};
var STRUCT = { label:1, children:1, nodes:1, items:1, isLeaf:1, loaded:1 };
${sharedRuntime}${lazyRuntime}${iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : ""}
var EXPAND_LEVEL = ${expandLevel};
var DISABLED = ${s.disabled};${searchEnabled ? `
var SEARCH = '';
var CUR_KW = '';
var body = root.querySelector('.${uid}-body');` : ""}
/* 选中键（单选：点击/键盘共用同一真源，buildRow 按它吐 is-sel / aria-selected） */
var SEL = '';
/* 扁平化全量可见行（当前 EXPAND 决定），键盘导航用模型而非 DOM 查询 */
var CUR_ROWS = [];
/* 单元格取值：与编辑区 treeCellText 同口径（对象取内层 label/name/title/text兜底） */
function cellText(node, field){
  if (STRUCT[field]) return '';
  var v = node[field];
  if (v == null) return '';
  if (typeof v === 'object') {
    var inner = v.label != null ? v.label : (v.name != null ? v.name : (v.title != null ? v.title : v.text));
    return inner != null ? String(inner) : '';
  }
  return String(v);
}${cellDispFn ? "\n" + cellDispFn : ""}${richFn ? "\n" + richFn : ""}
function flatten(nodes, expanded, prefix, level, out){
  prefix = prefix || ''; level = level || 0; out = out || [];
  for (var i = 0; i < nodes.length; i++) {
    var n = nodes[i];
    var key = prefix + i;
    var hasKids = !!(n.children && n.children.length);${lazyCanExpandLine}
    var isOpen = !!expanded[key];
    out.push({ node: n, key: key, level: level, hasKids: hasKids${lazyPush}, isOpen: isOpen });
    if (hasKids && isOpen) flatten(n.children, expanded, key + '-', level + 1, out);
  }
  return out;
}
function expandedSet(list){ var o = {}; (list || []).forEach(function(k){ o[k] = true; }); return o; }
${virtualRuntime}
/* 接口模式首渲染种子：与 collectKeysByLevel 同口径（depth 从 1 起；>=99 全展开）；静态模式不调用 */
function seedExpand(list, depth, prefix){
  var keys = [];
  for (var i = 0; i < list.length; i++) {
    var kids = list[i].children;
    if (kids && kids.length && (EXPAND_LEVEL >= 99 || (EXPAND_LEVEL > 0 && depth <= EXPAND_LEVEL))) {
      var key = prefix + i;
      keys.push(key);
      keys = keys.concat(seedExpand(kids, depth + 1, key + '-'));
    }
  }
  return keys;
}
function colStyle(m){
  var justify = m.align === 'right' ? 'flex-end' : (m.align === 'center' ? 'center' : 'flex-start');
  var flex = m.width ? '0 0 auto' : '0 1 120px';
  return 'flex:' + flex + ';width:' + (m.width || 'auto') + ';justify-content:' + justify + ';';
}
${sortRuntime}${checkRuntime}${searchEnabled ? `
/* ── 内置搜索过滤（2026-10-20 P1-4：仅 searchable 开启时注入；无 → 空串，产物逐字节不变）──
   过滤内核与编辑区 filterTreeNodes / collectMatchedKeys 同口径
   （命中项保留整棵子树 + 父链保留 + 无关分支剪枝）。
   跨列（2026-10-21 P1-搜索）：命中判据 = label 命中或任一数据列字段命中（fieldHit，字段取自 COLS）。 */
var COLFIELDS = COLS.map(function(m){ return m.field; });
function fieldHit(n, kw){
  for (var fi = 0; fi < COLFIELDS.length; fi++) {
    var fv = n[COLFIELDS[fi]];
    if (fv != null && String(fv).toLowerCase().indexOf(kw) >= 0) return true;
  }
  return false;
}
function filterTree(list, kw){
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var n = list[i];
    var self = n.label.toLowerCase().indexOf(kw) >= 0 || fieldHit(n, kw);
    var kids = n.children ? filterTree(n.children, kw) : null;
    if (self) out.push(n);
    else if (kids && kids.length) out.push({ label:n.label, value:n.value, icon:n.icon, disabled:n.disabled, isLeaf:n.isLeaf, loaded:n.loaded, children:kids });
  }
  return out;
}
function matchedKeys(list, kw, prefix){
  var keys = [];
  list.forEach(function(n, i){
    var key = prefix + i;
    if (n.label.toLowerCase().indexOf(kw) >= 0 || fieldHit(n, kw)) {
      keys.push(key);
      if (n.children) keys = keys.concat(matchedKeys(n.children, kw, key + '-'));
    } else if (n.children) {
      var sub = matchedKeys(n.children, kw, key + '-');
      if (sub.length) { keys.push(key); keys = keys.concat(sub); }
    }
  });
  return keys;
}
function labelHTML(label, kw){
  if (!kw) return esc(label);
  var lower = label.toLowerCase(), out = '', i = 0;
  for(;;){
    var at = lower.indexOf(kw, i);
    if (at < 0) { out += esc(label.slice(i)); break; }
    out += esc(label.slice(i, at));
    out += '<span class="${uid}-hl">' + esc(label.slice(at, at + kw.length)) + '</span>';
    i = at + kw.length;
  }
  return out;
}` : ""}${isApi ? dynColsRuntime : ""}
function buildRow(row){
  var actAttrs = actAttrsOf(row.node);${checkEnabled ? `
  /* 勾选态派生（半选不存储）：全勾行 is-checked / 半选行 is-half */
  var isChecked = tcAllChecked(row.key);
  var isHalf = !isChecked && tcHasDesc(row.key);` : ""}
  var arrow = ${RK}
    ? '${s.showIcon ? `<span class="${uid}-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>` : ""}'
    : '<span class="${uid}-leaf" style="display:inline-flex;width:6px;height:6px;margin-left:5px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
  return '<div class="${uid}-row' + (${RK} && row.isOpen ? ' is-open' : '') + (SEL === row.key ? ' is-sel' : '')${stripeOn ? " + (row.__ri % 2 === 1 ? ' is-stripe' : '')" : ""}${checkEnabled ? " + (isChecked ? ' is-checked' : '') + (isHalf ? ' is-half' : '')" : ""}${s.disabled ? " + ' is-ro'" : ""} + '"'${freezeOn ? " + ' style=\"--ttrowbg:' + " + rowBgExpr + " + '\"'" : ""}
    + ' role="treeitem" id="${uid}-node-' + row.key + '"'
    + ' aria-expanded="' + (${RK} ? (row.isOpen ? 'true' : 'false') : 'false') + '"'
    + ' aria-selected="' + (SEL === row.key ? 'true' : 'false') + '"'${checkEnabled ? `
    + ' aria-checked="' + (isChecked ? 'true' : (isHalf ? 'mixed' : 'false')) + '"'` : ""}
    + ' data-key="' + row.key + '"' + (${RK} ? ' data-branch="1"' : '') + ${lazyRowAttrs} + actAttrs + '>'
    + '<div class="${uid}-cell ${uid}-tree' + ${showLine ? lineClsExpr : "''"} + '" style="padding-left:' + (6 + row.level * ${s.indent}) + 'px' + ${showLine ? lineRailExpr : "''"} + '">'
    + ${checkEnabled ? "boxHTML(isChecked, isHalf) + " : ""}arrow${iconEnabled ? " + nodeIcon(row.node)" : ""} + '<span class="${uid}-lbl">' + ${searchEnabled ? "labelHTML(row.node.label, CUR_KW)" : "esc(row.node.label)"} + '</span>'${lazyHint} + '</div>'
    + COLS.map(function(m){ return '<div class="${uid}-cell" style="' + colStyle(m) + '">' + ${richOn ? "cellRich(row.node, m)" : `esc(${cellNeedsFormat ? "cellDisp(row.node, m.field, m.format, m.type)" : "cellText(row.node, m.field)"})`} + '</div>'; }).join('')
    + '</div>';
}
function render(){
  var body = root.querySelector('.${uid}-body');
  var box = root.querySelector('.${uid}-rows');
  if (!body || !box) return;${sortEnabled || isApi ? `
  /* 表头重建：排序指示器随 SORT_FIELD/SORT_ORDER 变（innerHTML 换元素 → bindHead 重绑无泄漏）；
     P2 动态列：接口模式 COLS 由 refreshDynamicCols 重算，表头必须随之重建 */
  var head = root.querySelector('.${uid}-head');
  if (head) { head.innerHTML = buildHead(); bindHead(head); }` : ""}
  if (!TREE.length) {
    box.innerHTML = '<div class="${uid}-empty">' + esc(${JSON.stringify(s.emptyText)}) + '</div>';
    return;
  }${searchEnabled ? `
  /* 搜索过滤：关键字为空 → 原树 + 用户手动展开态；非空 → 过滤树 + 命中键自动展开 */
  var kw = SEARCH.trim().toLowerCase();
  CUR_KW = kw;
  var srcTree = kw ? filterTree(TREE, kw) : TREE;
  var expandForRender = kw ? expandedSet(matchedKeys(TREE, kw, '')) : expandedSet(EXPAND);
  if (!srcTree.length) {
    /* 无匹配：清空键盘导航模型（残留旧行会让方向键操作不可见行） */
    CUR_ROWS = [];
    box.innerHTML = '<div class="${uid}-empty">' + esc(${JSON.stringify(noMatchText)}) + '</div>';
    return;
  }` : ""}
  var rows = flatten(${searchEnabled ? "srcTree" : "TREE"}, ${searchEnabled ? "expandForRender" : "expandedSet(EXPAND)"});${sortEnabled || isApi ? `
  /* 排序为纯行视图操作：row.key 不变 → EXPAND/SEL/懒状态零漂移。
     P2 动态列：接口模式推断列可排序（buildHead 已按 m.sortable!==false 吐指示器）→ 必须排序 */
  rows = sortRows(rows, SORT_FIELD, SORT_ORDER);` : ""}${stripeOn ? `
  /* 斑马纹用全局行索引（排序后编号）：滚动/搜索过滤时不跳变（切片内索引会随窗口漂移） */
  for (var __i = 0; __i < rows.length; __i++) rows[__i].__ri = __i;` : ""}
  CUR_ROWS = rows;${checkEnabled ? `
  /* 表头全选框态随可见行/勾选态刷新（P2-b；静态表头与排序重建表头都走这里） */
  var __hb = root.querySelector('.${uid}-headbox');
  if (__hb) __hb.innerHTML = tcHeaderBoxHTML();` : ""}
  box.innerHTML = rows.length
    ? ${virtualEnabled ? "vpaint(rows)" : "rows.map(buildRow).join('')"}
    : '<div class="${uid}-empty">' + esc(${JSON.stringify(s.emptyText)}) + '</div>';
  if (DISABLED) return;
  body.querySelectorAll('.${uid}-row').forEach(function(row){${checkEnabled ? `
    /* 复选框区点击只走勾选（box 自己 stopPropagation；双保险防边缘冒泡） */
    var __box = row.querySelector('.${uid}-box');
    if (__box) __box.addEventListener('click', function(e){
      e.stopPropagation();
      tcToggle(row.getAttribute('data-key'));
    });` : ""}
    row.addEventListener('click', function(e){${checkEnabled ? `
      if (e.target && e.target.closest && e.target.closest('.${uid}-box')) return;` : ""}${linkEnabled ? `
      /* 链接单元格（P2-c）：点链接只导航，不连带选中/展开 */
      if (e.target && e.target.closest && e.target.closest('a')) return;` : ""}
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      /* SEL = 选中唯一真源：落位后由 render 重吐 is-sel / aria-selected（点击与键盘同口径） */
      SEL = row.getAttribute('data-key');
      // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
      if (fire(row)) { render(); return; }${lazyEnabled ? "\n      if (retryIfFailed(row)) return;" : ""}
      if (row.getAttribute('data-branch') === '1') {
        var key = row.getAttribute('data-key');
        var at = EXPAND.indexOf(key);${lazyEnabled ? "\n        var willOpen = at < 0;" : ""}
        if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(key);
        render();
      }${lazyEnabled ? "\n      /* 重建型：render() 后旧 row 已 detached → 按 key 现查当前行再加载 */\n      if (willOpen) { var fresh = root.querySelector('." + uid + "-row[data-key=\"' + key + '\"]'); if (fresh) loadInto(fresh); }" : ""}
    });
  });
}
render();
${kbRuntime}
${virtualWiring}${searchEnabled ? `
/* 搜索框（置于键盘容器外）：输入即过滤 + 命中展开 + 高亮 */
(function(){
  var input = root.querySelector('.${uid}-search');
  if (input) input.addEventListener('input', function(e){ SEARCH = String(e.target.value || ''); render(); });
})();` : ""}${barEnabled ? `
/* 展开/折叠全部工具条（P2-a）：allBranchKeys 收集当前 TREE 全部分支键 */
(function(){
  function allBranchKeys(){
    var keys = [];
    var walk = function(list, prefix){
      for (var i = 0; i < list.length; i++){
        var k = prefix + i;
        if (list[i].children && list[i].children.length){ keys.push(k); walk(list[i].children, k + '-'); }
      }
    };
    walk(TREE, '');
    return keys;
  }
  var bar = root.querySelector('.${uid}-bar');
  if (!bar) return;
  var eb = bar.querySelector('[data-act="expand-all"]');
  var cb = bar.querySelector('[data-act="collapse-all"]');
  if (eb) eb.addEventListener('click', function(){ if (DISABLED) return; EXPAND = allBranchKeys(); render(); });
  if (cb) cb.addEventListener('click', function(){ if (DISABLED) return; EXPAND = []; render(); });
})();` : ""}${checkEnabled ? `
/* 表头全选框（P2-b）：事件委托绑在 .${uid}-head 容器上（innerHTML 重建不丢监听） */
(function(){
  var head = root.querySelector('.${uid}-head');
  if (!head) return;
  head.addEventListener('click', function(e){
    var box = e.target && e.target.closest ? e.target.closest('[data-act="select-all"]') : null;
    if (box) { e.stopPropagation(); if (!DISABLED) tcSelectAll(); }
  });
})();` : ""}
`;

  const initialExpand = JSON.stringify(
    expandLevel >= 99 ? [...collectBranchKeys(data)] : [...collectKeysByLevel(data, expandLevel)],
  );
  const staticRuntime = runtimeBody
    .replace("__TREE__", JSON.stringify(data))
    .replace("__EXPAND__", initialExpand);

  // 搜索开启：搜索框置于 #uid 内、.-body（role=tree 键盘容器）外，避免打字误触导航；
  // 键盘挂 .-body（container="body"）。未开启：结构与原先逐字节一致（role/tabindex 在 #uid）。
  const bodyHTML = searchEnabled
    ? `<div id="${uid}" class="${uid}-wrap" style="${wrapStyle}">`
      + `<input class="${uid}-search" type="text" placeholder="${escapeHTML(s.searchPlaceholder)}"${s.disabled ? " disabled" : ""}>`
      + `${barHtml}`
      + `<div class="${uid}-body" role="tree" tabindex="0"><div class="${uid}-inner">${headHtml}<div class="${uid}-rows"></div></div></div></div>`
    : `<div id="${uid}" role="tree" tabindex="0" class="${uid}-wrap" style="${wrapStyle}">${barHtml}<div class="${uid}-body"><div class="${uid}-inner">${headHtml}<div class="${uid}-rows"></div></div></div></div>`;

  if (!isApi) {
    return `${styleTag}${bodyHTML}<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  ${staticRuntime}
})();
</script>`;
  }

  /* ── 接口模式：loader 归一后挂到 root.__tree，再跑同一段 render ── */
  const renderBody = `
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var FMAP = ${JSON.stringify(fmap ?? {})};
function normalize(arr){
  var out = [];
  if (!Array.isArray(arr)) return out;
  for (var i = 0; i < arr.length; i++) {
    var raw = arr[i];
    if (raw == null) continue;
    if (typeof raw === 'string' || typeof raw === 'number') { out.push({ label: String(raw) }); continue; }
    if (typeof raw !== 'object') continue;
    var lb = FMAP.label ? raw[FMAP.label] : (raw.label != null ? raw.label : (raw.title != null ? raw.title : (raw.text != null ? raw.text : raw.name)));
    if (lb == null) lb = '';
    var node = { label: String(lb) };
    var v = FMAP.value ? raw[FMAP.value] : raw.value;
    if (v != null) node.value = String(v);
    /* 拷贝其余业务字段（树形表格按任意列字段取值，必须保留） */
    for (var kx in raw) {
      if (!raw.hasOwnProperty(kx)) continue;
      if (kx === 'label' || kx === 'title' || kx === 'text' || kx === 'name') continue;
      if (kx === 'children' || kx === 'nodes' || kx === 'items') continue;
      if (FMAP.label && kx === FMAP.label) continue;
      if (FMAP.value && kx === FMAP.value) continue;
      if (FMAP.children && kx === FMAP.children) continue;
      node[kx] = raw[kx];
    }
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}
root.__tree = normalize(data);
/* 数据到达即重建 DOM（__renderAll 由后续交互脚本定义；若缓存命中先到，那边会补首渲染） */
if (typeof root.__renderAll === 'function') root.__renderAll();
if (!root.__tree.length) {
  var b = root.querySelector('.${uid}-rows');
  if (b) b.innerHTML = '<div class="${uid}-empty">' + EMPTY_TEXT + '</div>';
}
`;

  const loader = dataLoaderScript({
    container: `var el = document.getElementById("${uid}");var root = el;`,
    apiUrl: String(eff.apiUrl ?? ""),
    apiPath: String(eff.apiPath ?? ""),
    apiMethod: String(eff.apiMethod ?? "GET"),
    apiHeaders: String(eff.apiHeaders ?? ""),
    apiBody: String(eff.apiBody ?? ""),
    apiInterval: Number(eff.apiInterval ?? 0),
    apiDataPath: String(eff.apiDataPath ?? ""),
    apiMapping: normalizeResponseMapping(eff.responseMapping),
    authEnabled: readAuthEnabled(eff.authEnabled),
    renderBody,
  });

  // loader 写完 __tree 后经 __renderAll 重跑 render（此前 apiRuntime 一次取空 __tree → 永远空态）
  const apiRuntime = (runtimeBody + `
/* ── 接口模式：JS 侧重建入口 ── */
var SEEDED = false;
root.__renderAll = function(){
  TREE = root.__tree || [];
  /* P2 动态列：数据就绪后先重算 COLS（infer 全树业务字段 + panel 优先合并），
     再 render —— render 内表头重建（sortEnabled || isApi 门控）吐出跟随数据的表头。
     轮询（apiInterval）再次到达时同样重算 → 列随接口演进。 */
  refreshDynamicCols();
  if (!SEEDED) { SEEDED = true; EXPAND = seedExpand(TREE, 1, ''); }
  render();
};
/* 时序兜底：loader 若先于本脚本完成（缓存命中），__renderAll 尚未定义时数据已挂载 → 此处补首渲染 */
if (root.__tree && root.__tree.length) root.__renderAll();${searchEnabled ? `
/* 搜索框（置于键盘容器外）：输入即过滤 + 命中展开 + 高亮 */
(function(){
  var input = root.querySelector('.${uid}-search');
  if (input) input.addEventListener('input', function(e){ SEARCH = String(e.target.value || ''); render(); });
})();` : ""}
`)
    .replace("__TREE__", "(root.__tree || [])")
    .replace("__EXPAND__", JSON.stringify(
      expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel),
    ));

  return `${styleTag}${bodyHTML}${loader}<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  ${apiRuntime}
})();
</script>`;
};