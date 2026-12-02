import type { ComponentCodegenFn } from "../types";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import {
  collectBranchKeys,
  collectKeysByLevel,
  resolveTreeData,
  buildTreeFieldMap,
} from "../../editor/data/tableData";
import { resolveTreeStyle, cssText } from "../../editor/data/tableStyle";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";
import { treeActionRuntime, treeLazyRuntime, treeKeyboardRuntime, treeWindowRuntime, treeCustomIconMap } from "./treeRuntime";
import { MUI_FONT } from "../../editor/data/fieldStyle";
import { MATERIAL_ICON_PATHS, MATERIAL_FALLBACK_PATH } from "../materialIcons";

/**
 * 树形视觉增强三件套 → HTML
 *   tree-icon   图标树（Material 几何表，未知名 fallback）
 *   tree-badge  徽标树（计数、超阈值 99+、告警阈值分档）
 *   tree-rich   富文本树（节点 + 描述项）
 *
 * 三者共用一份骨架（`buildRuntime`），差异只在 `extra` 段 —— 与编辑区
 * TreeVisualRenderers 的共享 `useTreeBase` 同构，保证两端行为一致。
 */
type Kind = "icon" | "badge" | "rich";

function makeCodegen(kind: Kind): ComponentCodegenFn {
  return (component, ctx) => {
    const c = component.config;
  const fmap = buildTreeFieldMap(c);
    const s = resolveTreeStyle(c);
    const uid = `tree-${kind}-${Math.random().toString(36).slice(2, 9)}`;

    const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
    const eff = bound.effective;
    const isApi = bound.isApi;
    const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
    const expandLevel = Number(c.defaultExpandLevel ?? 99);
    const openNewTab = c.openNewTab === true;
    const descColumns = c.descColumns === true;
    // ══ 图标树独占：图标芯片（与导航菜单树的裸点缀区分） ══
    // shape=none（默认/老实例）→ 回落裸图标，产物与接入前逐字节一致；其余形状包成带底色芯片。
    const iconShape = typeof c.iconShape === "string" && c.iconShape ? c.iconShape : "none";
    const iconBgColor = typeof c.iconBgColor === "string" && c.iconBgColor ? c.iconBgColor : "transparent";
    // 仅图标树（kind==="icon"）且形状非 none 时注入芯片；徽标树/富文本树恒不注入（与 schema 同口径）
    const iconChipOn = kind === "icon" && iconShape !== "none";
    // 自定义图标表（编译期收集，与 tree-virtual 同款穿参）：三件套的 buildRow 都渲染节点图标
    //（icon 恒渲/rich·badge 配了才渲）→ custom-* 统一烘 CUST_ICONS 渲 <img>。
    // 「编辑可见发布消失」教训（十九/二十四轮）：接图标渲染的 kind 必须同步进收集门控。
    // API 模式数据运行时才到 = 无法预解析（硬边界，与树族同口径）→ 空表零注入。
    const custIcons = treeCustomIconMap(data, ctx.iconData);
    const hasCust = Object.keys(custIcons).length > 0;
    const linkCtx = { openNewTab, preview: ctx.preview, pages: ctx.scene?.views ?? [] };
  const sharedRuntime = treeActionRuntime(linkCtx, buildTreeFieldMap(c));
  // 懒加载配置（与编辑区 useTreeLazyLoad 同口径）：显式 lazyUrl 优先；接口模式未配时
  // 自动派生根层 apiBase + "?value={value}"（整树接口单地址场景）—— 此前发布端不认派生，
  // 编辑区有懒行为、发布端没有（两端口径不一致）。派生由 treeLazyRuntime 内部做，
  // 这里只把 apiBase 透传 + 把懒门控判据补全（tree-table 先例同款）。
  const lazyUrl = String(c.lazyUrl ?? "");
  const lazyBaseApi = isApi ? String(eff.apiUrl ?? "") : "";
  const lazyEnabled = lazyUrl.trim().length > 0 || lazyBaseApi.trim().length > 0;
  const lazyMethod = String(c.lazyMethod ?? "GET").toUpperCase();
  const lazyHeaders = typeof c.lazyHeaders === "string" ? c.lazyHeaders : (c.lazyHeaders ? JSON.stringify(c.lazyHeaders) : "");
  const lazyAuth = readAuthEnabled(eff.authEnabled) === true;

  // 虚拟滚动（树家族通用属性）：开启后行高固定、只渲染可视窗口。
  // rich 的描述项块高可确定（虚拟态 CSS 强制行高确定性）→ 变高窗口化。
  const virtual = c.virtual === true;
  const vRowH = Number(c.virtualRowHeight ?? 28);
  const overscan = Number(c.overscan ?? 3);

    const rules = [
      `.${uid}-wrap{width:100%;height:100%;overflow-y:auto;font-family:${MUI_FONT};}`,
      `.${uid}-node{display:flex;flex-direction:column;}`,
      `.${uid}-row{display:flex;align-items:center;gap:6px;padding:3px 6px;border-radius:${s.radius}px;cursor:${s.disabled ? "default" : "pointer"};user-select:none;}`,
      `.${uid}-row:not(.is-ro):not(.is-sel):hover{background-color:${s.hoverBg};}`,
      `.${uid}-row.is-sel{background-color:${s.activeBg};}`,
      `.${uid}-row.is-sel .${uid}-tx{color:${s.activeColor};}`,
      `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.15s;transform:rotate(0deg);display:inline-flex;width:14px;}`,
      `.${uid}-row.is-open .${uid}-arrow{transform:rotate(90deg);}`,
      `.${uid}-sp{flex-shrink:0;width:14px;display:inline-flex;}`,
      `.${uid}-ico{flex-shrink:0;line-height:0;display:inline-flex;color:${s.iconColor};}`,
      `.${uid}-row.is-sel .${uid}-ico{color:${s.activeColor};}`,
      // 图标树独占：图标芯片（仅 shape≠none 时产出，与裸图标态逐字节一致）
      ...(iconChipOn
        ? [
          `.${uid}-icochip{display:inline-flex;color:${s.iconColor};}`,
          `.${uid}-row.is-sel .${uid}-icochip{color:${s.activeColor};}`,
        ]
        : []),
      `.${uid}-tx{flex:1;min-width:0;font-size:${s.fontSize}px;color:${s.textColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
      // 徽标
      `.${uid}-bg{flex-shrink:0;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:9px;background-color:${s.badgeBg};color:${s.badgeColor};font-size:11px;line-height:18px;text-align:center;}`,
      // 富文本描述项
      `.${uid}-descs{display:flex;flex-direction:column;gap:${s.descGap}px;padding:2px 0 4px;}`,
      `.${uid}-desc{display:flex;gap:6px;font-size:${Math.max(10, s.fontSize - 2)}px;}`,
      `.${uid}-desc.is-col{flex-direction:column;gap:1px;}`,
      `.${uid}-dl{color:${s.descLabelColor};flex-shrink:0;}`,
      `.${uid}-dv{color:${s.descValueColor};min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
      `.${uid}-empty{color:${s.textColor};font-size:${s.fontSize}px;padding:8px;text-align:center;opacity:0.6;}`,
      // 懒加载行内提示（仅配了 lazyUrl 才产出；未配时与接入前逐字节一致）
      ...(lazyEnabled
        ? [
          `.${uid}-hint{margin-left:6px;font-size:${Math.max(10, s.fontSize - 3)}px;color:${s.loadingColor};white-space:nowrap;flex-shrink:0;}`,
          `.${uid}-hint.is-error{color:${s.errorColor};}`,
        ]
        : []),
      // 虚拟滚动：行高固定（高度参与占位计算，必须可确定）；rich 描述项行高强制确定
      //（is-col 单项 = 标签 18 + 间距 1 + 值 18 = 37px，__hOf 与此对齐）
      ...(virtual
        ? [
          `.${uid}-row{height:${vRowH}px;box-sizing:border-box;}`,
          ...(kind === "rich"
            ? [`.${uid}-desc{height:18px;line-height:18px;white-space:nowrap;}`]
            : []),
        ]
        : []),
    ].join("");
    const styleTag = `<style>${rules}</style>`;

    const wrapStyle = cssText({ width: "100%", height: "100%", overflowY: "auto" });

    // 懒加载内核（lazyUrl 为空 → 空串；sharedRuntime 已提供 esc/normalize/actAttrsOf → 非自给；
  // 重建型流程：加载成功 → mergeLazyKids 合入 TREE → render() 重绘）。
  // ⚠️ 行类名是 -row、文本是 -tx（非默认 -lbl/-txt）→ rowClass/textClass 参数化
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
    textClass: "tx",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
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

  /** 骨架的公共部分：flatten/展开/选中，三组件完全一致 */
    const baseRuntime = `
/* ⚠️ root 必须先于 TREE 取值：接口模式的树数据占位符折算成 (root.__tree || [])，引用发生在首行 */
var root = document.getElementById(${JSON.stringify(uid)});
var TREE = __TREE__;
var EXPAND = __EXPAND__;
var SEL = '';
var DISABLED = ${s.disabled};
var INDENT = ${s.indent};
var FONT = ${s.fontSize};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var ICONS = ${JSON.stringify(MATERIAL_ICON_PATHS)};
var ICON_FALLBACK = ${JSON.stringify(MATERIAL_FALLBACK_PATH)};
var BADGE_MAX = ${s.badgeMax};
var WARN_AT = ${s.badgeWarnAt};
var WARN_COLOR = ${JSON.stringify(s.badgeWarnColor)};
var BASE_BADGE_BG = ${JSON.stringify(s.badgeBg)};
var DESC_COLS = ${descColumns};
var ICON_SIZE = ${s.nodeIconSize};
var SHOW_ICON = ${s.showIcon};
var EXPAND_LEVEL = ${expandLevel};

${sharedRuntime}${lazyRuntime}
/* 未知图标名必须 fallback，不能报错也不能空；值带 material: 前缀先归一（与 materialIconKey 同口径） */
${iconChipOn
  ? `var ICON_SHAPE = ${JSON.stringify(iconShape)};
var ICON_BG = ${JSON.stringify(iconBgColor)};
`
  : ""}${hasCust ? `var CUST_ICONS = ${JSON.stringify(custIcons).replace(/</g, "\\u003c")};
function escIco(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
` : ""}function iconSvg(name){
  var k = name && name.indexOf('material:')===0 ? name.slice(9) : name;
  var inner = k && ICONS[k] ? ICONS[k] : ICON_FALLBACK;${iconChipOn
    ? `
  var r = ICON_SHAPE === 'circle' ? '50%' : (ICON_SHAPE === 'square' ? '0' : '6px');
  var d = ICON_SIZE + 6;${hasCust ? `
  if (name && name.indexOf('custom-') === 0) {
    var __cu = CUST_ICONS[name] || '';
    if (!__cu) return '';
    return '<span class="${uid}-icochip" style="width:' + d + 'px;height:' + d + 'px;background-color:' + ICON_BG + ';border-radius:' + r + ';display:inline-flex;align-items:center;justify-content:center"><img src="' + escIco(__cu) + '" alt="" style="width:' + ICON_SIZE + 'px;height:' + ICON_SIZE + 'px;object-fit:contain;flex-shrink:0"></span>';
  }` : ""}
  return '<span class="${uid}-icochip" style="width:' + d + 'px;height:' + d + 'px;background-color:' + ICON_BG + ';border-radius:' + r + ';display:inline-flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:' + ICON_SIZE + 'px;height:' + ICON_SIZE + 'px;fill:currentColor;flex-shrink:0" aria-hidden="true">' + inner + '</svg></span>';`
    : hasCust
    ? `
  if (name && name.indexOf('custom-') === 0) {
    var __cu = CUST_ICONS[name] || '';
    if (!__cu) return '';
    return '<img src="' + escIco(__cu) + '" alt="" style="width:' + ICON_SIZE + 'px;height:' + ICON_SIZE + 'px;object-fit:contain;flex-shrink:0">';
  }
  return '<span class="${uid}-ico" style="width:' + ICON_SIZE + 'px;height:' + ICON_SIZE + 'px">'
    + '<svg viewBox="0 0 24 24" style="width:' + ICON_SIZE + 'px;height:' + ICON_SIZE + 'px;fill:currentColor;flex-shrink:0" aria-hidden="true">'
    + inner + '</svg></span>';`
    : `
  return '<span class="${uid}-ico" style="width:' + ICON_SIZE + 'px;height:' + ICON_SIZE + 'px">'
    + '<svg viewBox="0 0 24 24" style="width:' + ICON_SIZE + 'px;height:' + ICON_SIZE + 'px;fill:currentColor;flex-shrink:0" aria-hidden="true">'
    + inner + '</svg></span>';`}
}
/* 徽标：超阈值显示 99+，负数归零 */
function badgeText(node){
  var raw = node.badge != null ? node.badge : node.count;
  if (raw == null) return '';
  var n = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof n !== 'number' || !isFinite(n)) return '';
  if (n <= 0) return '0';
  return n > BADGE_MAX ? BADGE_MAX + '+' : String(Math.floor(n));
}
function badgeBg(node){
  var raw = node.badge != null ? node.badge : node.count;
  var n = typeof raw === 'string' ? Number(raw) : raw;
  if (WARN_AT > 0 && typeof n === 'number' && isFinite(n) && n >= WARN_AT) return WARN_COLOR;
  if (node.badgeColor) return node.badgeColor;
  return BASE_BADGE_BG;
}
/* 富文本描述项：对象取内层 label/name 兜底，不出 [object Object] */
function descsOf(node){
  var raw = node.descs != null ? node.descs : (node.descriptions != null ? node.descriptions : node.extra);
  if (!Array.isArray(raw)) return [];
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var it = raw[i];
    if (it == null) continue;
    if (typeof it === 'string' || typeof it === 'number') { out.push({ label: '', value: String(it) }); continue; }
    if (typeof it !== 'object') continue;
    var lbl = it.label != null ? it.label : (it.title != null ? it.title : it.name);
    var val = it.value != null ? it.value : (it.text != null ? it.text : it.content);
    if (val == null) continue;
    out.push({ label: lbl != null ? String(lbl) : '', value: String(val) });
  }
  return out;
}
/* 组件差异：icon → 标签前插图标；badge → 标签后挂徽标 */
function extraFor(row){
  var n = row.node;
  var name = n.icon != null ? n.icon : (n.menuIcon != null ? n.menuIcon : '');
  return iconSvg(String(name || ''));
}
function badgeFor(row){
  var t = badgeText(row.node);
  return t ? '<span class="${uid}-bg" style="background-color:' + badgeBg(row.node) + '">' + esc(t) + '</span>' : '';
}
/* 节点判据（运行时自包含：行由 JS 生成，不能用编译期函数）——
   与数据层 resolveNodeLink 同口径：**导航栏同款 linkType，纯节点级声明**。
   resolveNodeLink2 / fire / actAttrsOf / esc 均由共享片段 treeRuntime 提供（注入于 baseRuntime 顶部） */
function flatten(nodes, expanded, prefix, level, out){
  prefix = prefix || ''; level = level || 0; out = out || [];
  for (var i = 0; i < nodes.length; i++) {
    var n = nodes[i], key = prefix + i;
    var hasKids = !!(n.children && n.children.length);${lazyCanExpandLine}
    var isOpen = !!expanded[key];
    out.push({ node: n, key: key, level: level, hasKids: hasKids${lazyPush}, isOpen: isOpen });
    if (hasKids && isOpen) flatten(n.children, expanded, key + '-', level + 1, out);
  }
  return out;
}
function expandedSet(){ var o = {}; EXPAND.forEach(function(k){ o[k] = true; }); return o; }
/* 接口模式首渲染种子：与 collectKeysByLevel 同口径（depth 从 1 起；>=99 全展开）；静态模式不调用 */
function seedExpand(list, depth, prefix){
  for (var i = 0; i < list.length; i++) {
    var kids = list[i].children;
    if (kids && kids.length && (EXPAND_LEVEL >= 99 || (EXPAND_LEVEL > 0 && depth <= EXPAND_LEVEL))) {
      var key = prefix + i;
      EXPAND.push(key);
      seedExpand(kids, depth + 1, key + '-');
    }
  }
}
`;

    /**
     * 组件差异段。
     * ⚠️ iconSvg / badgeText / badgeBg 都是**运行时**函数（定义在脚本里），
     * 不能在编译期当模板表达式调用 —— 这里只决定"要不要挂 EXTRA"，
     * 具体 HTML 由运行时的 extraFor(row) 生成。
     */
    const useExtra = kind === "icon" || kind === "badge";

  /* ── 虚拟滚动段（virtual=false 时整段为空串 → 产物与接入前逐字节一致）──
   * 行模型 CUR_ROWS/HS 对齐 treeWindowRuntime 契约；键盘导航复用 treeKeyboardRuntime
   * （同名 CUR_ROWS 模型）；点击改事件委托（窗口重绘不重绑，per-row 绑定会漂移）。
   * rich：描述项块高确定（虚拟态 CSS 已锁 desc 行高 18px）→ HS 填真实块高。 */
  const virtualRuntime = virtual
    ? `
/* ── 虚拟滚动：行模型 + 窗口化内核 + 键盘导航（树家族通用属性） ── */
var VIRTUAL = true;
var ROW_H = ${vRowH};
var OVERSCAN = ${overscan};
var CUR_ROWS = [];
var HS = [];
${kind === "rich" ? `var RICH_COLS = ${descColumns};
var RICH_GAP = ${s.descGap};
function __hOf(row){
  var list = descsOf(row.node);
  var n = list.length;
  if (!n) return ROW_H;
  return ROW_H + n * (RICH_COLS ? 37 : 18) + (n - 1) * RICH_GAP + 6;
}` : `function __hOf(row){ return ROW_H; }`}
${treeWindowRuntime({ scrollVar: "root", bodyVar: "root", emptyHtml: `'` + `<div class="${uid}-empty">' + esc(EMPTY_TEXT) + '</div>'` })}
${treeKeyboardRuntime(uid, { expandableExpr: RK, lazyEnabled, ensureVisible: true })}/* 点击委托：窗口重绘不重绑（per-row 绑定在滚动重绘下会漂移） */
root.addEventListener('click', function(e){
  if (DISABLED) return;
  var row = ${kind === "rich"
    ? `/* rich：点击描述项也要落到行交互 → 命中域放宽到 -node 再定位行 */
    (function(el){ var n = el.closest ? el.closest('.${uid}-node') : null; return n ? n.querySelector('.${uid}-row') : null; })(e.target)`
    : `(e.target.closest ? e.target.closest('.${uid}-row') : null)`};
  if (!row || !root.contains(row)) return;
  SEL = row.getAttribute('data-key');
  /* ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠（与非虚拟路径同判据） */
  if (fire(row)) { render(); return; }${lazyEnabled ? "\n  if (retryIfFailed(row)) return;" : ""}
  if (row.getAttribute('data-branch') === '1') {
    var key = SEL;
    var at = EXPAND.indexOf(key);${lazyEnabled ? "\n    var willOpen = at < 0;" : ""}
    if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(key);
  }
  render();${lazyEnabled ? `\n  if (willOpen) { var fresh = root.querySelector('.${uid}-row[data-key="' + key + '"]'); if (fresh) loadInto(fresh); }` : ""}
});
`
    : "";

    const runtimeBody = `${baseRuntime}
/* 组件差异段 */
var USE_EXTRA = ${useExtra};
${kind === "rich" ? `
function descHtml(node){
  var list = descsOf(node);
  if (!list.length) return '';
  var inner = list.map(function(d){
    return '<div class="${uid}-desc' + (DESC_COLS ? ' is-col' : '') + '">'
      + (d.label ? '<span class="${uid}-dl">' + esc(d.label) + '</span>' : '')
      + '<span class="${uid}-dv">' + esc(d.value) + '</span></div>';
  }).join('');
  return '<div class="${uid}-descs" style="margin-left:' + INDENT * 0 + 'px">' + inner + '</div>';
}
` : ""}
function buildRow(row){
  var n = row.node;
  var actAttrs = actAttrsOf(n);
  var arrow = ${RK}
    ? (SHOW_ICON ? '<span class="${uid}-arrow" style="display:inline-flex;width:14px;height:14px"><svg width="14" height="14" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>' : '<span class="${uid}-sp"></span>')
    : '<span class="${uid}-sp"></span>';
  /* 三组件的位置差异（只此一处分叉，避免 badge 被输出两次）：
     icon → 图标在标签**前**；badge → 徽标在标签**后**；rich → 无行内装饰 */
  ${kind === "rich" || kind === "badge" ? `
  /* rich/badge 节点图标（公用属性，2026-10-26）：数据配了 icon/menuIcon 才渲染
     （裸图标，chip 门控恒关——芯片是图标树独占）；无图标不落 fallback 圆点
     （与图标树的恒渲染圆点兜底不同） */` : ""}
  var before = ${kind === "icon" ? "(USE_EXTRA ? extraFor(row) : '')" : "''"};${kind === "rich" || kind === "badge" ? `
  var nodeIcon = n.icon != null ? n.icon : (n.menuIcon != null ? n.menuIcon : '');
  var before = nodeIcon ? iconSvg(String(nodeIcon)) : '';` : ""}
  var after = ${kind === "badge" ? "(USE_EXTRA ? badgeFor(row) : '')" : "''"};
  var descs = ${kind === "rich" ? "descHtml(n)" : "''"};
  return '<div class="${uid}-node">'
    + '<div class="${uid}-row' + (${RK} && row.isOpen ? ' is-open' : '') + (SEL === row.key ? ' is-sel' : '') + '"'
    + ' data-key="' + row.key + '"' + (${RK} ? ' data-branch="1"' : '')
    + ${lazyRowAttrs} + actAttrs
    + ' style="margin-left:' + (row.level * INDENT) + 'px">'
    + arrow
    + before
    + '<span class="${uid}-tx">' + esc(n.label) + '</span>'${lazyHint}
    + after
    + '</div>'
    + (descs ? '<div style="margin-left:20px">' + descs + '</div>' : '')
    + '</div>';
}
${virtualRuntime}
function render(){
  if (!TREE.length) {
    root.innerHTML = '<div class="${uid}-empty">' + EMPTY_TEXT + '</div>';
    return;
  }
  var rows = flatten(TREE, expandedSet());${virtual ? `
  if (VIRTUAL) {
    /* 虚拟路径：只刷窗口（占位高度守恒，scrollTop 不跳） */
    CUR_ROWS = rows;
    HS = [];
    for (var __wi = 0; __wi < rows.length; __wi++) HS.push(__hOf(rows[__wi]));
    __wMeasure();
    paintRows();
    return;
  }` : ""}
  root.innerHTML = rows.map(buildRow).join('');
  if (DISABLED) return;${kind === "rich"
    ? `
  /* rich：描述项块在 -row 外（-node 下兄弟）→ 绑定节点域，点击描述项同样落到行交互 */
  root.querySelectorAll('.${uid}-node').forEach(function(host){
    var row = host.querySelector('.${uid}-row');
    if (!row) return;
    row.addEventListener('click', function(e){`
    : `
  root.querySelectorAll('.${uid}-row').forEach(function(row){
    row.addEventListener('click', function(e){`}
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      SEL = row.getAttribute('data-key');
      // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
      if (fire(row)) { render(); return; }${lazyEnabled ? "\n      if (retryIfFailed(row)) return;" : ""}
      if (row.getAttribute('data-branch') === '1') {
        var key = SEL;
        var at = EXPAND.indexOf(key);${lazyEnabled ? "\n        var willOpen = at < 0;" : ""}
        if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(key);
      }
      render();${lazyEnabled ? "\n      /* 重建型：render() 后旧 row 已 detached → 按 key 现查当前行再加载 */\n      if (willOpen) { var fresh = root.querySelector('." + uid + "-row[data-key=\"' + key + '\"]'); if (fresh) loadInto(fresh); }" : ""}
    });
  });
}
render();
`;

    const staticRuntime = runtimeBody
      .replace("__TREE__", JSON.stringify(data))
      .replace("__EXPAND__", JSON.stringify(
        expandLevel >= 99 ? [...collectBranchKeys(data)] : [...collectKeysByLevel(data, expandLevel)],
      ));

    const bodyHTML = `<div id="${uid}" class="${uid}-wrap" style="${wrapStyle}"></div>`;

    if (!isApi) {
      return `${styleTag}${bodyHTML}<script>(function(){ ${staticRuntime} })();</script>`;
    }

    /* ── 接口模式 ── */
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
    var lb2 = FMAP.label ? raw[FMAP.label] : (raw.label != null ? raw.label : (raw.title != null ? raw.title : (raw.text != null ? raw.text : raw.name)));
    if (lb2 == null || String(lb2) === '') continue;
    var node = { label: String(lb2) };
    var nval = FMAP.value ? raw[FMAP.value] : raw.value;
    if (nval != null) node.value = String(nval);
    if (raw.icon != null) node.icon = String(raw.icon);
    if (raw.menuIcon != null) node.menuIcon = String(raw.menuIcon);
    if (raw.badge != null) node.badge = raw.badge;
    if (raw.count != null) node.count = raw.count;
    if (raw.badgeColor != null) node.badgeColor = String(raw.badgeColor);
    if (raw.descs != null) node.descs = raw.descs;
    if (raw.descriptions != null) node.descriptions = raw.descriptions;
    if (raw.extra != null) node.extra = raw.extra;
    /* 节点链接透传：此前 API 模式丢弃 href/linkType/target → actAttrsOf 恒不可动作 */
    if (raw.linkType != null) node.linkType = String(raw.linkType);
    if (raw.href != null) node.href = String(raw.href);
    if (raw.target != null) node.target = String(raw.target);
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}
root.__tree = normalize(data);
/* 数据到达即重建 DOM（__renderAll 由后续交互脚本定义；若缓存命中先到，那边会补首渲染） */
if (typeof root.__renderAll === 'function') root.__renderAll();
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

    /* ── 接口模式：初始 render() 画空态；数据到达后经 __renderAll 重建（此前只挂 root.__tree 从不渲染 → 永远空态） ── */
    const apiRuntime = (runtimeBody + `
/* ── 接口模式：JS 侧重建入口 ── */
var SEEDED = false;
root.__renderAll = function(){
  TREE = root.__tree || [];
  if (!SEEDED) { SEEDED = true; seedExpand(TREE, 1, ''); }
  render();
};
/* 时序兜底：loader 若先于本脚本完成（缓存命中），__renderAll 尚未定义时数据已挂载 → 此处补首渲染 */
if (root.__tree && root.__tree.length) root.__renderAll();
`)
      .replace("__TREE__", "(root.__tree || [])")
      .replace("__EXPAND__", "[]");

    return `${styleTag}${bodyHTML}${loader}<script>(function(){ ${apiRuntime} })();</script>`;
  };
}

export const treeIconCodegen = makeCodegen("icon");
export const treeBadgeCodegen = makeCodegen("badge");
export const treeRichCodegen = makeCodegen("rich");
