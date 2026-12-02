import type { ComponentCodegenFn } from "../types";
import { dataLoaderScript } from "../dataLoader";import { treeActionRuntime, treeLazyRuntime, treeIconCss, treeIconJs, treeHasIcon, treeCustomIconMap, treeKeyboardRuntime } from "./treeRuntime";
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

/**
 * tree 虚拟滚动内核（virtual:true 时由 tree.ts 委托复用；2026-10-19 起不再是独立组件类型）→ HTML
 * （与编辑区 TreeVirtualRenderer 结构同构）
 *
 * 面向大树：只渲染可视窗口内的行，上下用占位 div 撑开滚动条。
 * 算法与编辑区共用数据层同一套口径：
 *  - flattenTree：按展开集合压成一维可见行
 *  - virtualSlice：scrollTop/视口高 → [start,end) + 上下占位高度
 *
 * 状态铁律：展开/选中走类规则（is-open / is-sel）；占位高度是**布局必需**，
 * 与"状态写 inline"不同 —— 它是内容盒尺寸，必须 inline。
 */
/** 虚拟滚动内核变体选项（2026-10-19 多选树虚拟化接入新增；缺省 = 基础树单选语义，产物不变） */
export interface TreeVirtualOpts {
  /** 多选语义：SEL 为映射表（可多个）、焦点 FOC 与选中分离、行烘 aria-selected + id */
  multiSelect?: boolean;
  /** 已选计数条（仅 multiSelect 有意义，对齐 tree-multiple showSelectedCount） */
  showCount?: boolean;
  /** 初始选中键（tree-multiple defaultSelectedKeys） */
  defaultSelected?: string[];
}

export const treeVirtualCodegen = (
  component: Parameters<ComponentCodegenFn>[0],
  ctx: Parameters<ComponentCodegenFn>[1],
  opts?: TreeVirtualOpts,
): string => {
  const c = component.config;
  const multi = opts?.multiSelect === true;
  const showCount = multi && opts?.showCount === true;
  const defaultSelected = opts?.defaultSelected ?? [];
  const s = resolveTreeStyle(c);
  const uid = `tree-vt-${Math.random().toString(36).slice(2, 9)}`;

  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
  const expandLevel = Number(c.defaultExpandLevel ?? 99);
  const openNewTab = c.openNewTab === true;
  const linkCtx = { openNewTab, preview: ctx.preview, pages: ctx.scene?.views ?? [] };
  const sharedRuntime = treeActionRuntime(linkCtx, buildTreeFieldMap(c));
  // 懒加载配置（与编辑区 useTreeLazyLoad 同口径）：lazyUrl 为空 → 整棵树下文零变化
  const lazyUrl = String(c.lazyUrl ?? "");
  const lazyEnabled = lazyUrl.trim().length > 0;

  // 节点图标（导航栏菜单项同款范式：数据里配 icon 才渲染；静态模式无图标 → 产物逐字节一致）
  const iconEnabled = isApi || treeHasIcon(data);
  const lazyMethod = String(c.lazyMethod ?? "GET").toUpperCase();
  const lazyHeaders = typeof c.lazyHeaders === "string" ? c.lazyHeaders : (c.lazyHeaders ? JSON.stringify(c.lazyHeaders) : "");
  const lazyAuth = readAuthEnabled(eff.authEnabled) === true;

  const rules = [
    `.${uid}-scroll{width:100%;height:100%;overflow-y:auto;overflow-x:hidden;padding:4px;box-sizing:border-box;}`,
    `.${uid}-scroll:focus{outline:1px solid ${s.activeColor};outline-offset:-1px;}`,
    `.${uid}-lbl{display:flex;align-items:center;gap:4px;padding:0 6px;box-sizing:border-box;user-select:none;border-radius:${s.radius}px;}`,
    `.${uid}-lbl:not(.is-ro){cursor:pointer;}`,
    `.${uid}-lbl:not(.is-ro):not(.is-sel):hover{background-color:${s.hoverBg};}`,
    `.${uid}-lbl.is-sel{background-color:${s.activeBg};}`,
    `.${uid}-lbl.is-sel .${uid}-txt{color:${s.activeColor};}`,
    `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.15s;transform:rotate(0deg);}`,
    `.${uid}-lbl.is-open .${uid}-arrow{transform:rotate(90deg);}`,
    `.${uid}-leaf{flex-shrink:0;line-height:0;color:${s.leafIconColor};}`,
    `.${uid}-txt{font-size:${s.fontSize}px;color:${s.textColor};line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
    `.${uid}-empty{color:${s.textColor};font-size:${s.fontSize}px;padding:8px;text-align:center;opacity:0.6;}`,
    // 节点图标（仅数据里真有图标才产出规则；未配时与接入前逐字节一致）
    ...(iconEnabled ? [treeIconCss(uid, s, "lbl")] : []),
    // 懒加载行内提示（仅配了 lazyUrl 才产出；未配时与接入前逐字节一致）
    ...(lazyEnabled
      ? [
        `.${uid}-hint{margin-left:6px;font-size:${Math.max(10, s.fontSize - 3)}px;color:${s.loadingColor};white-space:nowrap;flex-shrink:0;}`,
        `.${uid}-hint.is-error{color:${s.errorColor};}`,
      ]
      : []),
    // 已选计数条（仅多选 + showCount 才产出；未配时与接入前逐字节一致）
    ...(showCount
      ? [`.${uid}-count{margin-top:6px;padding-top:6px;border-top:1px solid ${s.lineColor};color:${s.textColor};font-size:${Math.max(11, s.fontSize - 2)}px;opacity:0.7;}`]
      : []),
  ].join("");
  const styleTag = `<style>${rules}</style>`;

  const scrollStyle = cssText({
    width: "100%",
    height: "100%",
    overflowY: "auto",
    overflowX: "hidden",
    padding: "4px",
    boxSizing: "border-box",
  });

  /**
   * 虚拟滚动脚本（两端同口径的 flatten + slice 实现）。
   * 占位高度守恒是正确性关键：padTop + 渲染行高 + padBottom 必须等于总高，
   * 否则滚动条长度与内容对不上会出现跳动/空白。
   */
  // 懒加载内核（lazyUrl 为空 → 空串；sharedRuntime 已提供 esc/normalize → 非自给；
  // 重建型流程：加载成功 → mergeLazyKids 合入 TREE → render() 重绘）
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    emitMerge: true,
    usePaint: false,
    onLoaded: "mergeLazyKids(TREE, key, kids); render();",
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
  /* ── P1：键盘导航（收口到 treeRuntime 共享生成器，全族唯一模型基准）──
     虚拟树用扁平化后的 CUR_ROWS（全量可见行）做导航，而非 DOM 查询，
     因为只渲染了可视窗口，DOM 里只有切片内的行。RK 复用同一个表达式
     （懒加载=row.canExpand / 非懒=row.hasKids），与 buildRow 的展开判据同源。 */
  const kbRuntime = treeKeyboardRuntime(uid, {
    expandableExpr: RK,
    lazyEnabled,
    multiSelect: multi,
    afterToggle: showCount ? "refreshCount();" : undefined,
  });
  const virtualScript = `
var ROW_H = ${s.virtualRowHeight};
var OVERSCAN = ${s.overscan};
var DISABLED = ${s.disabled};
var TREE = null;
var EXPAND = [];
var SEL = ${multi ? "{}" : "''"};
/* 扁平化后的全量可见行（当前 EXPAND 决定），供键盘导航用模型而非 DOM 查询
   —— 虚拟树只渲染可视窗口，DOM 里只有切片内的行，必须用这把全量数组导航 */
var CUR_ROWS = [];${multi ? `
var FOC = -1;
/* 初始选中播种（tree-multiple defaultSelectedKeys；多选 SEL 是映射表） */
var __selSeed = ${JSON.stringify(defaultSelected)};
for (var __si = 0; __si < __selSeed.length; __si++) SEL[__selSeed[__si]] = true;${showCount ? `

function refreshCount(){
  var __c = root.parentElement ? root.parentElement.querySelector('.${uid}-count') : null;
  if (__c) __c.textContent = '已选 ' + Object.keys(SEL).length + ' 项';
}` : ""}` : ""}
${sharedRuntime}${lazyRuntime}${iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : ""}
/* 扁平化：按展开集合压成一维可见行（键路径与展开集同源） */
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
function expandedSet(list){
  var o = {}; (list || []).forEach(function(k){ o[k] = true; }); return o;
}
function buildRow(row){
  var n = row.node;
  var arrow = ${RK}
    ? '${s.showIcon ? `<span class="${uid}-arrow" style="display:inline-flex;width:14px;height:14px"><svg width="14" height="14" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>` : ""}'
    : '<span class="${uid}-leaf" style="display:inline-flex;width:5px;height:5px' + (${RK} ? '' : ';margin-left:4px') + '"><svg width="5" height="5" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
  /* 节点链接（导航栏同款 linkType）：属性烘制收口共享片段 actAttrsOf */
  var actAttrs = actAttrsOf(row.node);
  return '<div class="${uid}-lbl' + (${RK} && row.isOpen ? ' is-open' : '') + ${multi ? "(SEL[row.key] ? ' is-sel' : '')" : "(SEL === row.key ? ' is-sel' : '')"} + '" data-key="' + row.key + '"'
    + (${RK} ? ' data-branch="1"' : '')${multi ? `\n    + ' aria-selected="' + (SEL[row.key] ? 'true' : 'false') + '" id="${uid}-node-' + row.key + '"'` : ""}
    + ${lazyRowAttrs} + actAttrs
    + ' style="height:' + ROW_H + 'px;margin-left:' + (row.level * ${s.indent}) + 'px">'
    + arrow${iconEnabled ? " + nodeIcon(n)" : ""} + '<span class="${uid}-txt">' + esc(n.label) + '</span>'${lazyHint} + '</div>';
}
function render(){
  /* 根元素自身即滚动容器（bodyHTML 把 id/scroll 类都烘在同一 div 上），
     不能用 root.querySelector('.${uid}-scroll') —— querySelector 只匹配后代、不匹配自身，
     真实浏览器里会返回 null → 整棵树永不渲染（仅踩在 DOM 桩恒返回非空元素的测试上）。 */
  var scroll = root;
  if (!scroll || !TREE) return;
  var rows = flatten(TREE, expandedSet(EXPAND));
  CUR_ROWS = rows;
  if (!rows.length) {
    scroll.innerHTML = '<div class="${uid}-empty">' + esc(${JSON.stringify(s.emptyText)}) + '</div>';
    return;
  }
  var h = ROW_H > 0 ? ROW_H : 1;
  var total = rows.length * h;
  var st = scroll.scrollTop;
  var vh = scroll.clientHeight || h * 6;
  var first = Math.max(0, Math.min(Math.floor(st / h) - OVERSCAN, Math.max(0, rows.length - 1)));
  var count = Math.ceil(vh / h) + OVERSCAN * 2;
  var end = Math.min(rows.length, first + count);
  var padTop = first * h;
  var padBottom = Math.max(0, (rows.length - end) * h);
  var html = '<div style="height:' + total + 'px;position:relative">'
    + '<div style="height:' + padTop + 'px"></div>'
    + rows.slice(first, end).map(buildRow).join('')
    + '<div style="height:' + padBottom + 'px"></div></div>';
  scroll.innerHTML = html;
  bind();${showCount ? "\n  refreshCount();" : ""}
}
function bind(){
  root.querySelectorAll('.${uid}-lbl').forEach(function(lbl){
    lbl.addEventListener('click', function(e){
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      if (DISABLED) return;
      var key = lbl.getAttribute('data-key');
      ${multi ? `if (SEL[key]) delete SEL[key]; else SEL[key] = true;${showCount ? "\n      refreshCount();" : ""}` : "SEL = key;"}
      // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠（虚拟树重绘成本高，更不能顺带触发）
      if (fire(lbl)) { render(); return; }${lazyEnabled ? "\n      if (retryIfFailed(lbl)) { render(); return; }" : ""}
      if (lbl.getAttribute('data-branch') === '1') {
        var at = EXPAND.indexOf(key);${lazyEnabled ? "\n        var willOpen = at < 0;" : ""}
        if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(key);
      }
      render();${lazyEnabled ? "\n      /* 虚拟树重绘后旧 lbl 已 detached → 按 key 现查当前元素再加载 */\n      if (willOpen) { var fresh = root.querySelector('." + uid + "-lbl[data-key=\"' + key + '\"]'); if (fresh) loadInto(fresh); }" : ""}
    });
  });
}
root.addEventListener('scroll', render);
/* P0：容器尺寸变化 / 从隐藏态（display:none）切回可见 —— clientHeight 由 0 变实值后必须重绘，
   否则隐藏 tab 首渲 clientHeight=0 回落 6 行、显隐后不重绘 → 大片空白。
   ResizeObserver 同时覆盖 resize 与 display:none→可见两种场景（编辑器端已有，发布端补齐） */
if (typeof ResizeObserver !== 'undefined') {
  try { var __ro = new ResizeObserver(function(){ render(); }); __ro.observe(root); } catch (e) {}
}
${kbRuntime}
`;

  /* 多选 + showCount：计数条必须在滚动容器**外**（render() 会整体重写容器 innerHTML），
     故多选模式包一层 outer 承载滚动容器 + 计数条兄弟节点 */
  const countHtml = showCount
    ? `<div class="${uid}-count" data-count>已选 ${defaultSelected.length} 项</div>`
    : "";
  const bodyHTML = multi
    ? `<div style="${cssText(s.outer)}"><div id="${uid}" class="${uid}-scroll" role="tree" tabindex="0" style="${scrollStyle}"></div>${countHtml}</div>`
    : `<div id="${uid}" class="${uid}-scroll" role="tree" tabindex="0" style="${scrollStyle}"></div>`;

  const staticScript = `
<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  ${virtualScript}
  TREE = ${JSON.stringify(data)};
  EXPAND = ${JSON.stringify(
    expandLevel >= 99 ? [...collectBranchKeys(data)] : [...collectKeysByLevel(data, expandLevel)],
  )};
  render();
})();
</script>`;

  if (!isApi) return `${styleTag}${bodyHTML}${staticScript}`;

  /* ── 接口模式：运行时归一后交给同一套虚拟滚动 ── */
  const renderBody = `
${sharedRuntime}
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
/* normalize 收口到 treeActionRuntime 共享片段（含 linkType/href/target 透传） */
var nodes = normalize(data);
if (!nodes.length) { el.innerHTML = '<div class="${uid}-empty">' + EMPTY_TEXT + '</div>'; return; }
el.__tree = nodes;
`;

  const loader = dataLoaderScript({
    container: `var el = document.getElementById("${uid}");`,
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

  // 接口模式：先由 loader 填数据，再挂虚拟滚动脚本（脚本读 el.__tree）
  return `${styleTag}${bodyHTML}${loader}<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  function boot(){
    if (!root.__tree && !root.querySelector('.'+'${uid}'+'-scroll')) return;
    ${virtualScript}
    TREE = root.__tree || [];
    EXPAND = [];
    render();
  }
  if (root.__tree) { boot(); return; }
  var iv = setInterval(function(){
    if (root.__tree) { clearInterval(iv); boot(); }
  }, 30);
  setTimeout(function(){ clearInterval(iv); }, 5000);
})();
</script>`;
};
