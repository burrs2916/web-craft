import { NODE_CLICK_EVENT, resolveNodeLink, type TreeFieldMap } from "../../editor/data/tableData";
import { pageHref, type PageRef } from "../../editor/utils/menuItems";
import { escapeHTML } from "../layout";
import { MATERIAL_ICON_PATHS } from "../materialIcons";
import { renderMenuIcon } from "../iconPipeline";

/**
 * 树族共享运行时片段（产物内自包含 JS，不引用任何编译期标识符）。
 *
 * 所有树形态（standalone / visual / table / menu）的静态脚本与 API renderBody
 * 都从这里取「链接判据 + 属性烘制 + 归一」的唯一实现，避免 13× 复制漂移。
 * 收口到这一份后，改判据只改这里。
 *
 * 「导航栏同款 linkType」模型（与编辑区 NodeLinkSection / 数据层 resolveNodeLink 同构）：
 *   A. 节点点击派发 node-click 源事件（bubbles 冒泡到 [data-component-id]，
 *      事件 tab 绑定由 events 脚本接住，载荷含 label/value/key/href/blank/linkType）；
 *   B. 节点链接按 linkType 烘**导航栏同款 data-* 属性**（resolveMenuLink 口径）：
 *      - url        → data-href（fire 真跳转，树节点非 <a> 无原生行为）
 *      - page 预览  → data-view-link（页面既有视图切换委托接住）
 *      - page 发布  → data-href=PAGE_HREFS[viewId]（编译期注入页面→文件名映射）
 *      - pane       → data-pane-link（全局 paneSwitcher 委托接住）
 *      - modal      → data-modal-link（全局 modalSwitcher 委托接住）
 *      - drawer     → data-drawer-link（全局 drawerSwitcher 委托接住）
 *      - anchor     → data-anchor（fire 自带 scrollIntoView，树节点非 <a> 无原生锚点）
 *
 * ⚠️ 片段内硬约束（产物级）：
 *   - 禁反引号、禁 ${ 混乱体（除本文件 TS 模板插值外，JS 体内不得出现模板插值）
 *   - 禁闭合脚本标签字面量
 *   - 仅供字符串拼接进页面脚本，不得被 TS 直接调用（运行时环境无这些编译期函数）
 *
 * ⚠️ 转义口径：esc 走 5 字符集（& < > " '），覆盖 JSON 里的双引号与单引号。
 */
export interface TreeLinkCtx {
  /** 组件级「新窗口打开」兜底（节点未声明 target 时生效） */
  openNewTab: boolean;
  /** 预览模式：page 类型烘 data-view-link 交视图切换；发布模式解析 HTML 文件名 */
  preview: boolean;
  /** 站内页面表（ctx.scene.views），发布端 page 链接按它解析文件名 */
  pages: PageRef[];
}

/** TS 侧共享：节点链接解析 + 属性串（静态模式 buildNode 直接用，防两端漂移） */
export function nodeLinkOf(
  node: { linkType?: unknown; href?: unknown; target?: unknown; disabled?: boolean; value?: unknown; label?: unknown },
  ctx: TreeLinkCtx,
): { actionable: boolean; attrs: string } {
  const act = resolveNodeLink(node, ctx.openNewTab);
  if (!act.actionable) return { actionable: false, attrs: "" };
  const target = typeof node.href === "string" ? node.href.trim() : "";
  let attrs = ` data-link-type="${act.linkType}"`;
  if (act.linkType === "url") {
    attrs += ` data-href="${escapeHTML(act.href)}"`;
    if (act.blank) attrs += ' data-blank="1"';
  } else if (act.linkType === "anchor") {
    // act.href 已规范为 "#id"；data-anchor 存纯 id（scrollIntoView 按 id 查找）
    attrs += ` data-anchor="${escapeHTML(act.href.slice(1))}"`;
  } else if (act.linkType === "pane") {
    attrs += ` data-pane-link="${escapeHTML(target)}"`;
  } else if (act.linkType === "modal") {
    attrs += ` data-modal-link="${escapeHTML(target)}"`;
  } else if (act.linkType === "drawer") {
    attrs += ` data-drawer-link="${escapeHTML(target)}"`;
  } else if (act.linkType === "page") {
    if (ctx.preview) {
      attrs += ` data-view-link="${escapeHTML(target)}"`;
    } else {
      const file = pageHref(target, ctx.pages);
      // pageHref 找不到目标回 "#" —— 未配/目标已删不烘假链接，fire 侧诚实告警
      if (file && file !== "#") attrs += ` data-href="${escapeHTML(file)}"`;
    }
  }
  attrs += ` data-value="${escapeHTML(String(node.value ?? ""))}"`;
  attrs += ` data-label="${escapeHTML(String(node.label ?? ""))}"`;
  return { actionable: true, attrs };
}

export function treeFmapVar(fmap?: TreeFieldMap | null): string {
  return `var FMAP = ${JSON.stringify(fmap ?? {})};`;
}

/* ══════════════════════════════════════════════════════════════
 * 树族懒加载共享运行时（发布端产物内自包含 JS）
 *
 * 13 个树变体（tree / checkbox / multiple / search / editable / draggable /
 * virtual / table / select / menu / icon / badge / rich）的懒加载都从这里取
 * 同一段内核，与编辑区 useTreeLazyLoad + 数据层 needsLazyLoad /
 * mergeLazyChildren / buildLazyUrl 同口径，避免 13× 复制漂移。
 *
 * 交互契约（与编辑区一致）：
 *  - isLeaf=true        → 不显示箭头、永不请求
 *  - 有 children        → 直接展开，不请求（构建期对该节点烘 data-loaded="1"，
 *                         与数据层 needsLazyLoad 的 children 分支同口径）
 *  - 无 children 非叶子 → 展开时按 lazyUrl 模板请求（配了 lazyUrl 才启用）
 *  - 请求回空           → 标记 loaded + 认定叶子，不重复请求
 *  - 失败               → 行内提示，点击重试（loaded 未置位 → 天然可重试）
 *
 * ⚠️ 门控铁律：lazyUrl 为空时本函数返回空串 —— 未配懒加载的产物
 *    与接入前逐字节一致（零回归）。各变体的点击/箭头/样式改动同样
 *    以 lazyEnabled 为门控，详见各 codegen 内的 gated 注释。
 *
 * ⚠️ 片段内硬约束（产物级）：禁反引号、禁 ${ 混乱体、禁闭合脚本标签字面量；
 *    串进 <script> 的 JSON 必须转义 <（防 </script> 提前闭合）。
 * ══════════════════════════════════════════════════════════════ */
export interface TreeLazyOpts {
  /** IIFE 内容器变量名（静态模式多为 root；接口模式 el 或 root） */
  container: string;
  lazyUrl: string;
  lazyMethod: string;
  /** 原始 lazyHeaders 字符串（运行时 JSON.parse，非法忽略 —— 与编辑区同口径） */
  lazyHeaders?: string;
  /**
   * 根层接口地址（dataMode=api 时的 apiUrl）：用于「整树接口」单地址场景——
   * 未显式配 lazyUrl 时，子层自动派生为 apiBase + "?value={value}"。
   * 空 → 回落显式 lazyUrl；两者皆空 → 不注入懒加载内核（非 force 变体）。
   */
  apiBase?: string;
  /** 根层接口开了鉴权时，懒加载请求带 Bearer token（与编辑区同口径） */
  authEnabled?: boolean;
  /** 变体作用域内没有 normalize 时自给一份（select / editable 静态段） */
  selfContained?: boolean;
  /**
   * 只需 normalize、不需 esc 时置 true（tree-select：行内转义走自带 escapeHtml，
   * 再来一份 esc 就是双份转义函数）；FMAP 随 normalize 一起自给。
   */
  selfNormalize?: boolean;
  fmap?: TreeFieldMap | null;
  /** 成功取到子节点后的处理语句（key / kids 在作用域内）；缺省 paintKids(key, kids) */
  onLoaded?: string;
  /** 是否需要 paintKids（DOM 绘制型变体）；重建型变体传 false 免死代码 */
  usePaint?: boolean;
  /** paintKids 行内前缀表达式（节点变量 k，如复选框盒子） */
  rowPrefix?: string;
  /** paintKids 行附加属性表达式（如 draggable="true"） */
  rowAttrs?: string;
  /** paintKids 行后缀表达式（txt 之后、hint 之前） */
  rowSuffix?: string;
  /** 是否输出 mergeLazyKids（重建型变体：合并进数据数组，防重绘丢子节点） */
  emitMerge?: boolean;
  /** 行元素类名后缀（默认 "lbl"；tree-table 行是 -row、tree-menu 项是 -it、visual 行是 -row） */
  rowClass?: string;
  /** 行内文本元素类名后缀（默认 "txt"；tree-table 的文本 span 是 -lbl） */
  textClass?: string;
  /**
   * 变体身份即懒加载（tree-async）：跳过空 URL 门控。
   * 未配 lazyUrl 也产内核 —— loadInto 内 `!LAZY_URL` 短路（与迁移前手写版同口径），
   * buildNode 仍按 !isLeaf 判可展开（组件语义就是「非叶子皆可展开」）。
   */
  force?: boolean;
  indent: number;
  radius: number;
  rowHeight: number;
  showIcon: boolean;
  /**
   * 懒加载子节点是否画连接线（逐节点画法，与各变体 buildNode 同口径）。
   * 不传/false → paintKids 产物与改造前逐字节一致（15 变体零影响）；
   * 仅 DOM 绘制型且配了连接线的变体（tree）传 true。
   */
  showLine?: boolean;
  /**
   * 竖轨相对行左缘的 x（LAZY_RAIL，= 静态/接口 buildNode 的 RAIL）：
   * 缺省 14 = 箭头中心（基础树口径，padding-left 6 + 箭头宽 16 的一半 8）；
   * 复选框树传 6 = 复选框左缘（lbl padding-left）—— 行首是盒而非箭头，
   * 走盒中心会被 stub 穿透（未勾选时盒内透明 → 线从盒里伸出来）且随 checkSize 漂移。
   */
  rail?: number;
  /**
   * 懒加载行内「加载中」文案（缺省「加载中…」= 迁移前硬编码值，15 变体零影响）；
   * 仅 tree-async 的属性栏暴露配置，其余变体不传即回落缺省。
   */
  loadingText?: string;
  /**
   * 懒加载行内「加载失败」文案（缺省「加载失败，点击重试」= 迁移前硬编码值）；
   * 同 loadingText，仅 tree-async 暴露。
   */
  errorText?: string;
}

/** JSON 串进 <script> 的安全序列化（转义 < 防闭合标签） */
function jsonForScript(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c");
}

/**
 * 生成懒加载内核 JS（lazyUrl 为空 → 空串；force 时跳过门控，见 TreeLazyOpts.force）。
 * 依赖作用域（由各变体自行保证）：
 *  - `esc` / `normalize` / `actAttrsOf`：paintKids 路径需要（sharedRuntime 已提供）；
 *    selfContained 时本段自给 esc + normalize；selfNormalize 时只自给 normalize
 *  - 容器变量（opts.container）
 */
export function treeLazyRuntime(uid: string, o: TreeLazyOpts): string {
  if (!o.force && !o.lazyUrl.trim() && !(o.apiBase && o.apiBase.trim())) return "";
  const usePaint = o.usePaint !== false;
  const onLoaded = o.onLoaded ?? "paintKids(key, kids);";
  const rowPrefix = o.rowPrefix ?? "''";
  const rowAttrs = o.rowAttrs ?? "''";
  const rowSuffix = o.rowSuffix ?? "''";
  /* 行/文本类名后缀参数化（JS 渲染型变体行类名各异：-lbl / -row / -it，文本 -txt / -tx / -lbl） */
  const RC = o.rowClass ?? "lbl";
  const TC = o.textClass ?? "txt";
  const selfEsc = o.selfContained
    ? `
function esc(t){
  return String(t).replace(/[&<>"']/g, function(m){
    return m==='&'?'&amp;':m==='<'?'&lt;':m==='>'?'&gt;':m==='"'?'&quot;':'&#39;';
  });
}`
    : "";
  /* FMAP 随 normalize 一起自给（selfContained / selfNormalize 两种模式都需要，
     否则 normalize 里引用 FMAP 直接 ReferenceError） */
  const fmapLine = (o.selfContained || o.selfNormalize)
    ? `
var FMAP = ${jsonForScript(o.fmap ?? {})};`
    : "";
  const selfNormalize = (o.selfContained || o.selfNormalize)
    ? `
function normalize(arr){
  var out = [];
  if (!Array.isArray(arr)) return out;
  for (var i = 0; i < arr.length; i++) {
    var raw = arr[i];
    if (raw == null) continue;
    if (typeof raw === 'string' || typeof raw === 'number') { out.push({ label: String(raw) }); continue; }
    if (typeof raw !== 'object') continue;
    var lb = FMAP.label ? raw[FMAP.label] : (raw.label != null ? raw.label : (raw.title != null ? raw.title : (raw.text != null ? raw.text : raw.name)));
    if (lb == null || String(lb) === '') continue;
    var node = { label: String(lb) };
    var v = FMAP.value ? raw[FMAP.value] : raw.value;
    if (v != null) node.value = String(v);
    var lv = FMAP.isLeaf ? raw[FMAP.isLeaf] : raw.isLeaf;
    if (lv != null) node.isLeaf = !!lv;
    if (raw.loaded != null) node.loaded = !!raw.loaded;
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}`
    : "";
  const mergeFn = o.emitMerge
    ? `
/* 合并进数据数组（键路径定位，与数据层 mergeLazyChildren 同口径：空数组也标记 loaded + 认定叶子） */
function mergeLazyKids(list, key, kids){
  var parts = key.split('-'), idx = Number(parts[parts.length-1]);
  var cur = list;
  for (var i=0;i<parts.length-1;i++){ var n = cur[Number(parts[i])]; if(!n) return; cur = n.children || []; }
  var t = cur[idx];
  if (!t) return;
  t.children = kids;
  t.loaded = true;
  if (!kids.length && t.isLeaf == null) t.isLeaf = true;
}`
    : "";
  /* 连接线几何与类名（仅 showLine 才产；不传时行/节点不带类、stubHtml 为空 → 渲染 HTML 与无连接线一致）：
     懒加载子节点恒为 level≥1；竖轨锚定 .node.ln（覆盖整棵子树，CSS left:var(--rail-x)；--rail-x=(depth-1)*INDENT+RAIL 按深度递进），
     行仍挂 is-child（::after 横 tick 连父导轨到本行左缘）/ is-last（末行收自身行心 → 节点下方不出线），
     可展开行内烘 <i class=stub>（父行心→父行底下行短轨，CSS 仅 .is-open 显示）；
     几何全在 CSS（% / calc / 内联 --rail-x，与各变体 buildNode 同口径），此处零运行时测量 */
  const lineVars = o.showLine === true
    ? `
    var rowLineCls = ' is-child' + (i === kids.length - 1 ? ' is-last' : '');
    var nodeLineCls = ' ln' + (i === kids.length - 1 ? ' ln-last' : '');
    var nodeStyle = ' style="--rail-x:' + ((depth - 1) * LAZY_INDENT + LAZY_RAIL) + 'px"';
    var stubHtml = canExpand ? '<i class="${uid}-stub"></i>' : '';`
    : `
    var rowLineCls = '';
    var nodeLineCls = '';
    var nodeStyle = '';
    var stubHtml = '';`;
  const lineRowOpen = o.showLine === true
    ? `'<div class="${uid}-${RC}' + rowLineCls + '" data-key="' + key + '-' + i + '"'`
    : `'<div class="${uid}-${RC}" data-key="' + key + '-' + i + '"'`;
  const paintFn = usePaint
    ? `
/* 子节点绘制（DOM 型变体）：holder 缺省时创建并直接展开，避免"加载完却看不见" */
function paintKids(key, kids){
  var C = ${o.container};
  var lbl = C.querySelector('.${uid}-${RC}[data-key="' + key + '"]');
  if (!lbl) return;
  var holder = C.querySelector('.${uid}-kids[data-kids="' + key + '"]');
  if (!holder) {
    holder = document.createElement('div');
    holder.className = '${uid}-kids is-open';
    holder.setAttribute('data-kids', key);
    lbl.parentNode.appendChild(holder);
  } else {
    holder.classList.add('is-open');
  }
  /* 子级缩进 = 父键深度（键 "0-2" 的子是 "0-2-0" → 深度 2 → 2 层缩进） */
  var depth = key.split('-').length;
  holder.innerHTML = kids.map(function(k, i){
    var canExpand = !k.isLeaf;${lineVars}
    var arrow = canExpand
      ? (LAZY_SHOW_ICON ? '<span class="${uid}-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>' : '')
      : '<span class="${uid}-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
    return '<div class="${uid}-node' + nodeLineCls + '"' + nodeStyle + '>'
      + ${lineRowOpen}
      + (canExpand ? ' data-branch="1"' : ' data-leaf="1"')
      + (k.loaded || (k.children && k.children.length) ? ' data-loaded="1"' : '')
      + ${rowAttrs}
      + actAttrsOf(k)
      + ' style="margin-left:' + (depth * LAZY_INDENT) + 'px' + (LAZY_ROW_H > 0 ? ';height:' + LAZY_ROW_H + 'px' : '') + ';border-radius:' + LAZY_RADIUS + 'px">'
      + ${rowPrefix}
      + arrow + stubHtml + '<span class="${uid}-txt">' + esc(k.label) + '</span>'
      + ${rowSuffix}
      + '<span class="${uid}-hint"></span></div></div>';
  }).join('');
}`
    : "";
  return `
/* ── 懒加载内核（treeLazyRuntime 共享段：与编辑区 useTreeLazyLoad 同口径） ── */
var LAZY_ON = true;
var LAZY_URL = ${jsonForScript(o.lazyUrl)};
var API_BASE = ${jsonForScript(o.apiBase ?? "")};
var LAZY_METHOD = ${jsonForScript(o.lazyMethod)};
var LAZY_HEADERS = ${o.lazyHeaders ? jsonForScript(o.lazyHeaders) : "null"};
var LAZY_AUTH = ${o.authEnabled === true};
var LAZY_INDENT = ${o.indent};
var LAZY_RAIL = ${Math.min(o.rail ?? 14, o.indent)};
var LAZY_LOADING_TEXT = ${jsonForScript(o.loadingText ?? "加载中…")};
var LAZY_ERROR_TEXT = ${jsonForScript(o.errorText ?? "加载失败，点击重试")};
var LAZY_RADIUS = ${o.radius};
var LAZY_ROW_H = ${o.rowHeight};
var LAZY_SHOW_ICON = ${o.showIcon};${fmapLine}${selfEsc}${selfNormalize}${mergeFn}${paintFn}
function setHint(lbl, text, isError){
  /* lbl 可为元素或 key 字符串：重建型变体（editable/draggable/search）加载期间会重绘，
     旧元素或已 detached —— 按 key 现查当前元素，保证提示落在可见行上 */
  var el = lbl;
  if (typeof lbl === 'string') {
    el = ${o.container}.querySelector('.${uid}-${RC}[data-key="' + lbl + '"]');
  }
  if (!el) return;
  var hint = el.querySelector('.${uid}-hint');
  if (!hint) return;
  hint.textContent = text || '';
  hint.classList.toggle('is-error', !!isError);
}
function needsLoad(lbl){
  if (lbl.getAttribute('data-leaf') === '1') return false;
  if (lbl.getAttribute('data-loaded') === '1') return false;
  return true;
}
/* URL 模板占位（与数据层 buildLazyUrl 同口径：{key}/{value}/{label}，自动 URL 编码） */
function buildUrl(tpl, label, value, key){
  return String(tpl)
    .replace(/\\{key\\}/g, encodeURIComponent(key))
    .replace(/\\{value\\}/g, encodeURIComponent(value == null ? '' : value))
    .replace(/\\{label\\}/g, encodeURIComponent(label));
}
/* 失败态点击重试：hint 带 is-error 即上次失败（loaded 未置位 → 主流程也会重发，这里是显式通道） */
function retryIfFailed(lbl){
  var hint = lbl.querySelector('.${uid}-hint');
  if (hint && hint.classList.contains('is-error')) { loadInto(lbl); return true; }
  return false;
}
function loadInto(lbl){
  var key = lbl.getAttribute('data-key');
  // 子层地址：显式 lazyUrl 优先；否则根层 apiBase 自动派生 ?value={value}（整树接口单地址场景）
  var tpl = LAZY_URL;
  if (!tpl && API_BASE) { tpl = API_BASE + (API_BASE.indexOf('?') >= 0 ? '&' : '?') + 'value={value}'; }
  if (!tpl || !needsLoad(lbl)) return;
  var txt = lbl.querySelector('.${uid}-${TC}');
  setHint(key, LAZY_LOADING_TEXT, false);
  var url = buildUrl(tpl, txt ? txt.textContent : '', lbl.getAttribute('data-value') || '', key);
  var headers = {};
  if (LAZY_HEADERS) {
    try { var h = JSON.parse(LAZY_HEADERS); if (h && typeof h === 'object') { for (var hk in h) headers[hk] = h[hk]; } } catch (e) {}
  }
  if (LAZY_METHOD !== 'GET') headers['Content-Type'] = 'application/json';
  var bodyObj = LAZY_METHOD !== 'GET' ? { key: key, value: lbl.getAttribute('data-value') || '', label: txt ? txt.textContent : '' } : undefined;
  /* 三层分离：window.__wc_http.request 是首选（http.ts 内部处理 auth 三态/拼 base/JSON 序列化）。
     若 http.js 未加载（纯内联 IIFE/沙箱 eval 场景），降级到内联 fetch 保持兼容（自带鉴权头）。 */
  var reqApi = window.__wc_http;
  var p;
  if (reqApi && typeof reqApi.request === 'function') {
    p = reqApi.request(url, { method: LAZY_METHOD, headers: headers, data: bodyObj, auth: LAZY_AUTH === null ? undefined : LAZY_AUTH })
      .then(function(res){ return res.data; });
  } else {
    var init = { method: LAZY_METHOD, headers: headers };
    if (LAZY_AUTH) {
      try { var tk = localStorage.getItem('token') || ''; if (tk) headers['Authorization'] = 'Bearer ' + tk; } catch (e) {}
    }
    if (LAZY_METHOD !== 'GET') init.body = JSON.stringify(bodyObj);
    p = fetch(url, init).then(function(r){
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  p.then(function(json){
    var kids = normalize(json);
    lbl = ${o.container}.querySelector('.${uid}-${RC}[data-key="' + key + '"]') || lbl;
    lbl.setAttribute('data-loaded', '1');
    if (!kids.length) {
      /* 空结果 → 认定叶子：不再显示箭头、不再请求 */
      lbl.setAttribute('data-leaf', '1');
      lbl.removeAttribute('data-branch');
      setHint(key, '', false);
      return;
    }
    setHint(key, '', false);
    ${onLoaded}
  }).catch(function(){
    setHint(key, LAZY_ERROR_TEXT, true);
  });
}`;
}

export function treeActionRuntime(ctx: TreeLinkCtx, fmap?: TreeFieldMap | null): string {
  const pageHrefs: Record<string, string> = {};
  for (const p of ctx.pages) pageHrefs[p.id] = pageHref(p.id, ctx.pages);
  return `
var FMAP = ${JSON.stringify(fmap ?? {})};
function esc(t){
  return String(t).replace(/[&<>"']/g, function(m){
    return m==='&'?'&amp;':m==='<'?'&lt;':m==='>'?'&gt;':m==='"'?'&quot;':'&#39;';
  });
}
var NODE_CLICK_EVENT = ${JSON.stringify(NODE_CLICK_EVENT)};
var OPEN_NEW_TAB = ${ctx.openNewTab};
var PREVIEW = ${ctx.preview};
var PAGE_HREFS = ${JSON.stringify(pageHrefs)};
/* 节点链接判据（运行时自包含）：与数据层 resolveNodeLink 同口径 —— linkType 显式声明优先，
   未声明按 href 推断（#开头=anchor 否则=url）；目标为空 = 未配，不存在"配了不生效"的中间态。 */
function resolveNodeLink2(node, openNewTab){
  if (node.disabled) return { actionable: false, linkType: 'none', href: '', blank: false };
  var raw = node.href != null ? String(node.href).trim() : '';
  var lt = node.linkType;
  var known = lt === 'page' || lt === 'url' || lt === 'pane' || lt === 'anchor' || lt === 'modal' || lt === 'drawer';
  if (!known) lt = raw ? (raw.charAt(0) === '#' ? 'anchor' : 'url') : 'none';
  var blank = node.target === '_blank' ? true : node.target === '_self' ? false : !!openNewTab;
  if (lt === 'url' && raw) return { actionable: true, linkType: 'url', href: raw, blank: blank };
  if (lt === 'anchor' && raw) {
    var anchorId = raw.charAt(0) === '#' ? raw.slice(1) : raw;
    return { actionable: true, linkType: 'anchor', href: '#' + anchorId, blank: false };
  }
  if ((lt === 'page' || lt === 'pane' || lt === 'modal' || lt === 'drawer') && raw) {
    return { actionable: true, linkType: lt, href: '', blank: false };
  }
  return { actionable: false, linkType: 'none', href: '', blank: false };
}
/* 链接属性烘制（与 TS 侧 nodeLinkOf 同构 —— 导航栏 resolveMenuLink 同款 data-* 属性） */
function actAttrsOf(node){
  var act = resolveNodeLink2(node, OPEN_NEW_TAB);
  if (!act.actionable) return '';
  var target = node.href != null ? String(node.href).trim() : '';
  var attrs = ' data-link-type="' + act.linkType + '"';
  if (act.linkType === 'url') {
    attrs += ' data-href="' + esc(act.href) + '"';
    if (act.blank) attrs += ' data-blank="1"';
  } else if (act.linkType === 'anchor') {
    attrs += ' data-anchor="' + esc(act.href.slice(1)) + '"';
  } else if (act.linkType === 'pane') {
    attrs += ' data-pane-link="' + esc(target) + '"';
  } else if (act.linkType === 'modal') {
    attrs += ' data-modal-link="' + esc(target) + '"';
  } else if (act.linkType === 'drawer') {
    attrs += ' data-drawer-link="' + esc(target) + '"';
  } else if (act.linkType === 'page') {
    if (PREVIEW) {
      attrs += ' data-view-link="' + esc(target) + '"';
    } else {
      var file = PAGE_HREFS[target];
      if (file) attrs += ' data-href="' + esc(file) + '"';
    }
  }
  attrs += ' data-value="' + esc(String(node.value == null ? '' : node.value)) + '"';
  attrs += ' data-label="' + esc(String(node.label == null ? '' : node.label)) + '"';
  /* P3 record（2026-10-21）：完整业务字段（剔除 children，与编辑端 nodeClickRecord 同语义）
     烘进 data-record —— fire 时解析进 detail.record，事件编排可取任意列值（如 detail.record.size）。
     仅可行动节点携带（无链接节点 actAttrsOf 早退 → 零字节，老实例产物不变）。 */
  var rec = {};
  for (var rk in node) { if (node.hasOwnProperty(rk) && rk !== 'children') rec[rk] = node[rk]; }
  attrs += ' data-record="' + esc(JSON.stringify(rec)) + '"';
  return attrs;
}
function fire(el){
  var href = el.getAttribute('data-href') || '';
  var anchorId = el.getAttribute('data-anchor') || '';
  var detail = {
    label: el.getAttribute('data-label') || '',
    value: el.getAttribute('data-value') || '',
    key: el.getAttribute('data-key') || '',
    href: href || (anchorId ? '#' + anchorId : ''),
    blank: el.getAttribute('data-blank') === '1',
    linkType: el.getAttribute('data-link-type') || 'none'
  };
  /* P3 record：data-record → detail.record（与编辑端 NodeClickDetail 同构）；
     解析失败诚实回落空对象，绝不崩事件编排。 */
  try { detail.record = JSON.parse(el.getAttribute('data-record') || '{}'); }
  catch (recErr) { detail.record = {}; }
  /* 通道 A：派发 node-click 源事件（bubbles 冒泡到组件根，事件 tab 绑定可观测/编排）。
     try 抛错 ≠ 只有老浏览器：Node 测试环境（无 CustomEvent/document）也会进 catch，
     兜底前必须探测 document 存在，否则沙箱 eval 里把 catch 变成二次 ReferenceError。 */
  try { el.dispatchEvent(new CustomEvent(NODE_CLICK_EVENT, { detail: detail, bubbles: true })); }
  catch (err) {
    if (typeof document !== "undefined") {
      var ev = document.createEvent('CustomEvent');
      ev.initCustomEvent(NODE_CLICK_EVENT, true, false, detail);
      el.dispatchEvent(ev);
    }
  }
  /* 真跳转：url 与（发布端解析成功的）page —— 树节点非 <a>，无原生导航行为 */
  if (href) {
    if (detail.blank) window.open(href, '_blank', 'noopener');
    else window.location.href = href;
    return true;
  }
  /* 锚点：树节点非 <a> 无原生锚点行为，自带平滑滚动 */
  if (anchorId) {
    var t = document.getElementById(anchorId);
    if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }
  /* 发布端 page 目标缺失：诚实告警，绝不静默失效 */
  if (detail.linkType === 'page' && !PREVIEW) {
    console.warn('[web-craft] 树节点页面链接目标未找到（页面未发布或目标已删除）');
    return true;
  }
  /* pane/modal/drawer 与预览 page：native click 冒泡到 document，
     由页面既有全局委托接住执行（paneSwitcher/modalSwitcher/drawerSwitcher/视图切换） */
  if (el.getAttribute('data-pane-link') || el.getAttribute('data-modal-link')
    || el.getAttribute('data-drawer-link') || el.getAttribute('data-view-link')) return true;
  return false;
}
/* 数据归一（含 linkType/href/target 透传 —— 多形态 API 模式漏透传 → fire 恒 false 的历史漂移点）。
   字段映射（FMAP）：后端返回字段名 ≠ 规范键（label/value/children/isLeaf）时，按 FMAP 解映射，
   否则回落别名兼容（label|title|text|name、children|nodes|items）。FMAP 全空 = 零影响。 */
function normalize(arr){
  var out = [];
  if (!Array.isArray(arr)) return out;
  for (var i = 0; i < arr.length; i++) {
    var raw = arr[i];
    if (raw == null) continue;
    if (typeof raw === 'string' || typeof raw === 'number') { out.push({ label: String(raw) }); continue; }
    if (typeof raw !== 'object') continue;
    var lb = FMAP.label ? raw[FMAP.label] : (raw.label != null ? raw.label : (raw.title != null ? raw.title : (raw.text != null ? raw.text : raw.name)));
    if (lb == null || String(lb) === '') continue;
    var node = { label: String(lb) };
    var v = FMAP.value ? raw[FMAP.value] : raw.value;
    if (v != null) node.value = String(v);
    var lv = FMAP.isLeaf ? raw[FMAP.isLeaf] : raw.isLeaf;
    if (lv != null) node.isLeaf = !!lv;
    if (raw.loaded != null) node.loaded = !!raw.loaded;
    if (raw.linkType != null) node.linkType = String(raw.linkType);
    if (raw.href != null) node.href = String(raw.href);
    if (raw.target != null) node.target = String(raw.target);
    /* 图标透传（与 TS 侧 normalizeTreePayload 同口径：此前 JS 侧漏了 icon/menuIcon，
       接口模式下编辑区有图标、发布端没有 —— 双端漂移点，在此对齐） */
    if (raw.icon != null) node.icon = String(raw.icon);
    if (raw.menuIcon != null) node.menuIcon = String(raw.menuIcon);
    if (raw.disabled != null) node.disabled = !!raw.disabled;
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}
`;
}

/* ══════════════════════════════════════════════════════════════
 * 树族节点图标共享（发布端产物内自包含）
 *
 * 对齐导航栏菜单项图标范式（MenuItemsEditor：IconTriggerRow 逐项配 icon）
 * 与树家族内部标杆 tree-icon：节点数据配 icon（Material 名，menuIcon 兼容），
 * 编辑区 renderMaterialPathSvg / 发布端 MATERIAL_ICON_PATHS 几何表双端同源，
 * 未知名回落 circle 实心点（与数据层 nodeIconName + materialIcons fallback 同口径）。
 *
 * 门控铁律（与懒加载同范式）：
 *  - 静态模式：数据里没有任何节点配图标 → CSS 规则不产出、JS 几何表不烘焙、
 *    调用点虽在但 treeIconHtml 对无图标节点恒返回空串 → 产物逐字节一致；
 *  - 接口模式：编译期看不到数据 → 几何表恒烘焙（carousel.ts / icon.ts 同款先例），
 *    normalize 已透传 icon/menuIcon（见上方），运行时按节点有无图标条件渲染。
 *
 * ⚠️ 片段内硬约束（产物级）：禁反引号、禁 ${ 混乱体、禁闭合脚本标签字面量；
 *    串进 <script> 的 JSON 必须转义 <（防 </script> 提前闭合）。
 * ══════════════════════════════════════════════════════════════ */

/** 递归判定数据里是否存在配了图标的节点（静态模式门控；与 nodeIconName 同口径：空白视为无图标） */
export function treeHasIcon(nodes: unknown): boolean {
  const walk = (list: unknown): boolean => {
    if (!Array.isArray(list)) return false;
    for (const n of list) {
      if (!n || typeof n !== "object") continue;
      const rec = n as { icon?: unknown; menuIcon?: unknown; children?: unknown };
      const raw = rec.icon ?? rec.menuIcon;
      if (typeof raw === "string" && raw.trim()) return true;
      if (walk(rec.children)) return true;
    }
    return false;
  };
  return walk(nodes);
}

/**
 * 收集树数据里引用的自定义图标映射（custom-{id} → data URL），供 treeIconJs 烘进运行时。
 * key 与数据里的 icon 值同形（renderTreeIcon 直接查表）；iconData 未命中 / 无 custom- 引用 → 空表
 * （调用方空表 → treeIconJs 零注入，产物与旧行为逐字节一致）。API 模式数据运行时才到，无法预解析
 * （与 renderMenuIcon 编译期管线同一边界）。
 */
export function treeCustomIconMap(
  nodes: unknown,
  iconData?: Record<string, string>,
): Record<string, string> {
  if (!iconData) return {};
  const out: Record<string, string> = {};
  const walk = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const n of list) {
      if (!n || typeof n !== "object") continue;
      const rec = n as { icon?: unknown; menuIcon?: unknown; children?: unknown };
      const raw = rec.icon ?? rec.menuIcon;
      if (typeof raw === "string" && raw.indexOf("custom-") === 0 && iconData[raw]) out[raw] = iconData[raw];
      walk(rec.children);
    }
  };
  walk(nodes);
  return out;
}

/**
 * 节点图标 CSS（仅数据里真有图标时才拼进 rules）。
 * rowClass = 该变体的行类名（-lbl/-row/-it/-opt…），选中态图标色跟随行选中色。
 */
export function treeIconCss(
  uid: string,
  s: { iconColor: string; activeColor: string },
  rowClass: string,
): string {
  return `.${uid}-ico{flex-shrink:0;line-height:0;display:inline-flex;color:${s.iconColor};}`
    + `.${uid}-${rowClass}.is-sel .${uid}-ico{color:${s.activeColor};}`;
}

/**
 * 静态侧节点图标 span（TS buildNode 直接用；无图标 → 空串）。
 * 走 iconPipeline.renderMenuIcon 全类型管线：支持 custom- / material: / emoji / data: / http: / text:，
 * 与编辑区画布、导航栏菜单项图标同源。
 * ⚠️ 2026-10-13 修复：此前只查 Material 几何表，custom-/emoji 未命中回落圆点（「自定义图标不生效」根因）。
 * 外层保留 .${uid}-ico 包裹，使图标色跟随 iconColor 配置与选中态覆盖（与既有视觉一致）。
 */
export function treeIconHtml(
  uid: string,
  node: { icon?: unknown; menuIcon?: unknown },
  size: number,
  iconData?: Record<string, string>,
): string {
  const raw = node.icon ?? node.menuIcon;
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) return "";
  return `<span class="${uid}-ico">${renderMenuIcon(name, size, { iconData })}</span>`;
}

/**
 * JS 侧节点图标（静态 interactScript 与接口 renderBody 共用）：全类型渲染。
 * 产物自包含；无图标节点返回空串（静态字节一致 + 接口按数据条件渲染）。
 * 口径与 iconPipeline.renderMenuIcon 对齐：custom- 运行时无法解析 data URL（返回空串，
 * 与 list/carousel 一致）、其余支持 material: / emoji / data: / http: / text:。
 * ⚠️ 2026-10-13 修复：此前只查 Material 几何表，custom-/emoji 回落圆点（「自定义图标不生效」根因）。
 * ⚠️ 2026-10-23 修复：custom- 编译期查 ctx.iconData 烘成 CUST_ICONS 表（custom-{id} → data URL），
 *    运行时命中即渲染 <img>——此前恒返回空串（编辑区有 CustomIconImg 而发布端没有 = 用户实测
 *    「编辑时图标正常、发布/预览后消失」根因）。未传表/表为空时产物逐字节与旧行为一致。
 * ⚠️ 自带唯一命名 escIco，避免与 tree-transfer 等顶层 esc 重定义冲突；
 *    保留 .${uid}-ico 包裹与 circle 兜底，使图标色跟随 iconColor / 选中态。
 */
export function treeIconJs(uid: string, size: number, customIcons: Record<string, string> = {}): string {
  const table = JSON.stringify(MATERIAL_ICON_PATHS).replace(/</g, "\\u003c");
  const hasCustom = Object.keys(customIcons).length > 0;
  const custTable = JSON.stringify(customIcons).replace(/</g, "\\u003c");
  const customBranch = hasCustom
    ? `if (icon.indexOf("custom-") === 0) { var __cu = CUST_ICONS[icon] || ""; return __cu ? '<img src="' + escIco(__cu) + '" alt="" style="width:' + size + 'px;height:' + size + 'px;object-fit:contain;flex-shrink:0">' : ""; }`
    : `if (icon.indexOf("custom-") === 0) return "";`;
  return `
var ICONS = ${table};${hasCustom ? `\nvar CUST_ICONS = ${custTable};` : ""}
var ICO_SIZE = ${size};
function escIco(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
function renderTreeIcon(icon, size){
  icon = String(icon == null ? "" : icon);
  if (!icon) return "";
  ${customBranch}
  if (/^data:|^https?:/i.test(icon)) return '<img src="' + escIco(icon) + '" alt="" style="width:' + size + 'px;height:' + size + 'px;object-fit:contain;flex-shrink:0">';
  if (icon.indexOf("text:") === 0) return '<span style="font-size:' + size + 'px;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0">' + escIco(icon.slice(5)) + '</span>';
  var name = icon.indexOf("material:") === 0 ? icon.slice(9) : icon;
  if (ICONS[name]) return '<svg viewBox="0 0 24 24" style="width:' + size + 'px;height:' + size + 'px;fill:currentColor;flex-shrink:0" aria-hidden="true">' + ICONS[name] + '</svg>';
  if (!/\\p{Emoji}/u.test(name)) return '<svg viewBox="0 0 24 24" style="width:' + size + 'px;height:' + size + 'px;fill:currentColor;flex-shrink:0" aria-hidden="true">' + ICONS.circle + '</svg>';
  return '<span style="font-size:' + size + 'px;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0">' + escIco(name) + '</span>';
}
function nodeIcon(n){
  var raw = n.icon || n.menuIcon || '';
  if (!raw) return '';
  return '<span class="${uid}-ico">' + renderTreeIcon(raw, ICO_SIZE) + '</span>';
}`;
}

/* ══════════════════════════════════════════════════════════════
 * 树族键盘导航共享运行时（发布端产物内自包含 JS）
 *
 * 2026-10-19 键盘收口第一步：从 tree-virtual 的 kbRuntime 抽取为共享生成器，
 * 作为全族键盘导航的**唯一模型基准** —— 后续 tree / checkbox / multiple /
 * search / async / editable / menu / draggable 逐个迁移到本生成器，
 * 消灭 9 套平行实现。
 *
 * 模型选型（关键设计决策）：以**全量行模型（CUR_ROWS）**为基准，而非 DOM 查询。
 *   - DOM 查询式（querySelectorAll 现算可见集）在虚拟化下必死——窗口化后
 *     DOM 里只有切片内的行，方向键到窗口边界就失效；
 *   - 行模型式对虚拟化天然免疫（导航与渲染解耦），且与编辑区
 *     TreeVirtualRenderer 的 onKeyDown 同模型（CUR_ROWS + ensureVisible）。
 *   非虚拟类型迁移时改为维护 CUR_ROWS（render 内赋值一行），即获虚拟化就绪键盘。
 *
 * 消费方必须提供（产物脚本作用域内的 ambient 变量/函数）：
 *   - CUR_ROWS：扁平化全量可见行数组，元素 { key, isOpen, node, ... }
 *   - SEL：当前选中键（字符串）
 *   - EXPAND：展开键数组
 *   - render()：重绘函数
 *   - fire(el) / retryIfFailed(el) / loadInto(el)：sharedRuntime/lazyRuntime 提供
 *   - DISABLED：只读开关
 *   - ROW_H：固定行高（ensureVisible=true 时必须有，否则传 false）
 *   - root：组件根元素（container 默认 "root"，可传别的 JS 表达式）
 *
 * ⚠️ 2026-10-19 抽取时修复一处潜在 bug：__activateKey 懒加载分支原先引用
 *    未声明变量 key（函数参数是 row）→ 懒加载 + 键盘 Enter 展开分支节点时
 *    ReferenceError、loadInto 不执行。已改为 row.key。
 * ⚠️ 片段内硬约束（产物级）：禁反引号、禁 ${ 混乱体、禁闭合脚本标签字面量。
 * ══════════════════════════════════════════════════════════════ */
export interface TreeKeyboardOpts {
  /** 键盘挂载容器（JS 表达式，默认 "root"） */
  container?: string;
  /** 行元素 class 后缀（默认 "lbl" → '.${uid}-lbl'；menu 传 "it"、select 传 "opt"…） */
  rowClass?: string;
  /** 行对象作用域的「可展开」判据表达式（如 "row.hasKids" / "row.canExpand"） */
  expandableExpr: string;
  /** 懒加载门控：注入 willOpen 分支（配了 lazyUrl 才传 true） */
  lazyEnabled?: boolean;
  /** 滚动跟随（虚拟化树传 true；非虚拟树无 ROW_H 传 false，默认 true） */
  ensureVisible?: boolean;
  /** 滚动跟随读取的容器表达式（默认 = container）。
   *  滚动容器与键盘挂载容器不是同一个元素时传（如 tree-table：键盘挂 root、
   *  滚动在 .-body）—— 缺省时与历史逐字节一致 */
  scrollVar?: string;
  /** Home/End 跳首尾（默认 true） */
  homeEnd?: boolean;
  /** 多选模式（2026-10-19 tree-multiple 虚拟化接入）：焦点与选中分离 ——
   *  方向键只移 FOC 焦点索引（消费方声明 `var FOC = -1;`，重绘后按
   *  aria-activedescendant 报焦点），Enter/Space toggle SEL[row.key]（映射表，可多个）。
   *  单选模式（默认）：焦点=选中（SEL 跟随方向键移动），产物与抽取时逐字节一致。 */
  multiSelect?: boolean;
  /** 多选模式 __activateKey 在 toggle 选中后注入的语句（如 showCount 的 "refreshCount();"） */
  afterToggle?: string;
  /** 复选框模式（2026-10-20 tree-table P1-3，对齐 tree-checkbox 家族语义）：
   *  Space 键语义改为「级联勾选」—— 传入 toggle 表达式（如 "tcToggle(row.key)"，
   *  row 为焦点行对象），Enter 保持选中/展开语义不变；
   *  不传（默认）→ Enter/Space 合并分支，发射形状与历史逐字节一致 */
  spaceToggleExpr?: string;
}

export function treeKeyboardRuntime(uid: string, o: TreeKeyboardOpts): string {
  const container = o.container ?? "root";
  const rowSel = `.${uid}-${o.rowClass ?? "lbl"}`;
  const RK = o.expandableExpr;
  const lazy = o.lazyEnabled === true;
  const ensureVisible = o.ensureVisible !== false;
  const homeEnd = o.homeEnd !== false;
  const multi = o.multiSelect === true;
  const afterToggle = multi && o.afterToggle ? ` ${o.afterToggle}` : "";
  /* 焦点读法：单选=按 SEL 反查；多选=FOC 索引直读（消费方声明维护） */
  const curExpr = multi ? "FOC" : "__curOf(SEL)";
  /* 懒加载行尾拼接模式：独立成行会在未配置时留下空行 → 破坏逐字节一致 */
  const lazyToggleTail = lazy
    ? `\n  if (__willOpen) { var __f = ${container}.querySelector('${rowSel}[data-key="' + key + '"]'); if (__f) loadInto(__f); }`
    : "";
  const lazyActivateTail = lazy
    ? `\n  if (__willOpen) { var __f = ${container}.querySelector('${rowSel}[data-key="' + row.key + '"]'); if (__f) loadInto(__f); }`
    : "";
  const ensureVisibleFn = ensureVisible
    ? (o.scrollVar
      ? /* 滚动容器 ≠ 键盘容器：经 __sc 局部变量读取（tree-table：键盘挂 root、滚动在 .-body） */
        `function __ensureVisible(idx){
  var __h = ROW_H > 0 ? ROW_H : 1;
  var __off = idx * __h;
  var __sc = ${o.scrollVar};
  var __vh = __sc.clientHeight || __h * 6;
  if (__off < __sc.scrollTop) __sc.scrollTop = __off;
  else if (__off + __h > __sc.scrollTop + __vh) __sc.scrollTop = __off + __h - __vh;
}`
      : /* 缺省 = 直接用 container（历史发射形状，老产物逐字节不变） */
        `function __ensureVisible(idx){
  var __h = ROW_H > 0 ? ROW_H : 1;
  var __off = idx * __h;
  var __vh = ${container}.clientHeight || __h * 6;
  if (__off < ${container}.scrollTop) ${container}.scrollTop = __off;
  else if (__off + __h > ${container}.scrollTop + __vh) ${container}.scrollTop = __off + __h - __vh;
}`)
    : "";
  const ensureVisibleCall = ensureVisible ? "  __ensureVisible(__idx);\n" : "";
  const ensureVisibleCallCur = ensureVisible ? "  if (__idx >= 0) __ensureVisible(__idx);\n" : "";
  const homeEndCases = homeEnd
    ? "    case 'Home': e.preventDefault(); __focusKey(0); break;\n    case 'End': e.preventDefault(); __focusKey(__n - 1); break;\n"
    : "";
  /* 焦点落点：单选 SEL 跟随；多选只移 FOC（选中由 Enter/Space 显式 toggle） */
  const focusAssign = multi
    ? "  FOC = __idx;"
    : "  SEL = CUR_ROWS[__idx].key;";
  /* 多选焦点可见性：重绘后行元素带 id（buildRow 多选分支烘），aria-activedescendant 报给读屏 */
  const ariaTail = multi
    ? `\n  ${container}.setAttribute('aria-activedescendant', '${uid}-node-' + CUR_ROWS[FOC].key);`
    : "";
  /* 多选激活：fire 独占之后 toggle SEL 映射（单选模式的 SEL 已由焦点/点击落位，不动） */
  const toggleSel = multi
    ? `\n  if (SEL[row.key]) delete SEL[row.key]; else SEL[row.key] = true;${afterToggle}`
    : "";
  /* 复选框模式 Space 分支（条件发射：不传 → Enter/Space 合并，历史形状不变）。
     Space = 级联勾选（焦点行同步 SEL，勾完 render）；Enter 仍走 __activateKey。
     ⚠️ spaceToggleExpr 传**不带分号**的表达式（如 "tcToggle(row.key)"），分号由本模板补。 */
  const spaceCase = o.spaceToggleExpr
    ? `    case ' ': e.preventDefault(); if (__cur < 0) __focusKey(0); else { SEL = CUR_ROWS[__cur].key; ${o.spaceToggleExpr}; render(); } break;\n`
    : "";
  const enterCase = o.spaceToggleExpr
    ? `    case 'Enter': e.preventDefault(); if (__cur < 0) __focusKey(0); else __activateKey(row); break;\n`
    : `    case 'Enter': case ' ':
      e.preventDefault();
      if (__cur < 0) __focusKey(0);
      else __activateKey(row);
      break;
`;
  return `
function __curOf(k){ for (var __i = 0; __i < CUR_ROWS.length; __i++) if (CUR_ROWS[__i].key === k) return __i; return -1; }
${ensureVisibleFn}
function __focusKey(x){
  var __n = CUR_ROWS.length; if (!__n) return;
  var __idx = Math.max(0, Math.min(__n - 1, x));
${focusAssign}
${ensureVisibleCall}  render();${ariaTail}
}
function __toggleKey(key){
  var __at = EXPAND.indexOf(key);${lazy ? "\n  var __willOpen = __at < 0;" : ""}
  if (__at >= 0) EXPAND.splice(__at, 1); else EXPAND.push(key);
  render();${lazyToggleTail}
}
function __activateKey(row){
  var __idx = __curOf(row.key);
${ensureVisibleCallCur}  render();
  var __lbl = ${container}.querySelector('${rowSel}[data-key="' + row.key + '"]');
  if (!__lbl) return;
  if (fire(__lbl)) { render(); return; }${lazy ? "\n  if (retryIfFailed(__lbl)) { render(); return; }" : ""}${toggleSel}
  if (__lbl.getAttribute('data-branch') === '1') {
    var __at = EXPAND.indexOf(row.key);${lazy ? "\n    var __willOpen = __at < 0;" : ""}
    if (__at >= 0) EXPAND.splice(__at, 1); else EXPAND.push(row.key);
  }
  render();${lazyActivateTail}
}
${container}.addEventListener('keydown', function(e){
  if (DISABLED) return;
  var __n = CUR_ROWS.length; if (!__n) return;
  var __cur = ${curExpr};
  var row = __cur >= 0 ? CUR_ROWS[__cur] : null;
  var __isBranch = !!(row && ${RK});
  var __isOpen = !!(row && row.isOpen);
  switch (e.key) {
    case 'ArrowDown': e.preventDefault(); __focusKey(__cur < 0 ? 0 : __cur + 1); break;
    case 'ArrowUp': e.preventDefault(); __focusKey(__cur < 0 ? 0 : __cur - 1); break;
${homeEndCases}    case 'ArrowRight':
      e.preventDefault();
      if (__isBranch && !__isOpen) __toggleKey(row.key);
      else __focusKey(__cur < 0 ? 0 : __cur + 1);
      break;
    case 'ArrowLeft':
      e.preventDefault();
      if (__isBranch && __isOpen) __toggleKey(row.key);
      else __focusKey(__cur < 0 ? 0 : __cur - 1);
      break;
${spaceCase}${enterCase}  }
});
`;
}

/* ══════════════════════════════════════════════════════════════
 * treeWindowRuntime —— 树家族·发布端虚拟滚动窗口化共享内核
 * （2026-10-19 虚拟化全变体铺开：tree-icon/badge/rich、tree-menu、
 *  tree-select 等自持渲染的变体共用，不再各写一份滚动切片数学）
 *
 * 与 tree-virtual.ts 全量委托内核的差别：本内核**只管切片数学**，
 * 行 HTML 由调用方自己的 buildRow 生成（保留各变体 chrome：复选框/
 * 徽标/菜单项/浮层选项…），窗口化不改变行的外观语义。
 *
 * 调用方契约（产物级，缺一即 ReferenceError）：
 *  - `CUR_ROWS`：全量可见行数组（调用方在每次数据/展开变化后重建）；
 *  - `HS`：与 CUR_ROWS 对齐的行高数组（统一行高时每项都填 ROW_H）；
 *  - `ROW_H`：标称行高（__wMeasure 兜底 + __ensureVisible 用）；
 *  - `OVERSCAN`：缓冲行数；
 *  - `render()`：整树重绘函数（配合 treeKeyboardRuntime 的焦点移动）。
 * 变高窗口化：HS 各项不同即可（tree-rich 描述项块高可确定 → 填真实块高）。
 *
 * ⚠️ 片段内硬约束（产物级）：纯 ES5 单引号、禁反引号、禁 ${ 字面量。
 * ══════════════════════════════════════════════════════════════ */
export interface TreeWindowOpts {
  /** 滚动容器 JS 表达式（scrollTop/clientHeight 的读取源，如 "root" / "ob"） */
  scrollVar: string;
  /** 行内容器 JS 表达式（innerHTML 被整体重绘的元素；可与 scrollVar 相同） */
  bodyVar: string;
  /** buildRow 函数名（默认 "buildRow"，入参为行对象，返回行 HTML） */
  buildRowFn?: string;
  /** 空态 HTML 的 JS 表达式（如 "'<div class=\"x-msg\">无数据</div>'"） */
  emptyHtml: string;
  /** paintRows 重绘后追加语句（如 "paintActive();"） */
  afterPaint?: string;
  /** 延迟挂滚动监听（浮层类变体：滚动容器 build() 时才创建 → 调用方择机 __wAttach()） */
  deferAttach?: boolean;
}

export function treeWindowRuntime(o: TreeWindowOpts): string {
  const BR = o.buildRowFn ?? "buildRow";
  const tail = o.afterPaint ? `\n  ${o.afterPaint}` : "";
  return `
/* ── 虚拟滚动窗口化内核（treeRuntime 共享；HS 与 CUR_ROWS 对齐，__wPS 前缀和） ── */
var __wPS = [0];
function __wMeasure(){
  __wPS = [0];
  for (var __i = 0; __i < CUR_ROWS.length; __i++) __wPS.push(__wPS[__i] + (HS[__i] || ROW_H));
}
function __wUpper(x){
  var __lo = 0, __hi = CUR_ROWS.length;
  while (__lo < __hi) { var __mid = (__lo + __hi) >> 1; if (__wPS[__mid] > x) __hi = __mid; else __lo = __mid + 1; }
  return __lo;
}
var __wTick = false;
function paintRows(){
  var __n = CUR_ROWS.length;
  if (!__n) { ${o.bodyVar}.innerHTML = ${o.emptyHtml};${tail}
    return; }
  var __sc = ${o.scrollVar};
  var __st = __sc.scrollTop;
  var __vh = __sc.clientHeight || 200;
  var __i0 = __wUpper(__st) - 1; if (__i0 < 0) __i0 = 0;
  var __j0 = __wUpper(__st + __vh); if (__j0 > __n) __j0 = __n;
  var __s = __i0 - OVERSCAN; if (__s < 0) __s = 0;
  var __e = __j0 + OVERSCAN; if (__e > __n) __e = __n;
  var __padTop = __wPS[__s];
  var __padBot = __wPS[__n] - __wPS[__e];
  var __html = __padTop > 0 ? '<div style="height:' + __padTop + 'px"></div>' : '';
  for (var __k = __s; __k < __e; __k++) __html += ${BR}(CUR_ROWS[__k]);
  if (__padBot > 0) __html += '<div style="height:' + __padBot + 'px"></div>';
  ${o.bodyVar}.innerHTML = __html;${tail}
}
function __wAttach(){
  ${o.scrollVar}.addEventListener('scroll', function(){
    if (__wTick) return; __wTick = true;
    (window.requestAnimationFrame || function(f){ setTimeout(f, 16); })(function(){ __wTick = false; paintRows(); });
  });
}
${o.deferAttach ? "" : "__wAttach();"}
`;
}
