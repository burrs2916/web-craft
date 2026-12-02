import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import {
  collectBranchKeys,
  collectKeysByLevel,
  resolveTreeData,
  buildTreeFieldMap,
  type TreeNodeModel,
} from "../../editor/data/tableData";
import { resolveTreeStyle, cssText } from "../../editor/data/tableStyle";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";
import { treeActionRuntime, nodeLinkOf, treeLazyRuntime, treeIconCss, treeIconHtml, treeIconJs, treeHasIcon, treeCustomIconMap } from "./treeRuntime";
// 虚拟滚动下沉：tree + virtual:true 复用 tree-virtual 的渲染内核（同一函数 → 产物逐字节一致）。
// 虚拟滚动不再是独立组件（tree-virtual），而是 tree 的渲染层能力（参照 ExtJS BufferedRenderer 范式）。
import { treeVirtualCodegen } from "./tree-virtual";

/**
 * tree 树形控件 → HTML（与编辑区 TreeRenderer 结构同构）
 *
 * 状态承载铁律：展开/折叠、选中、悬浮**全部由类规则承载**，inline 只给"恒定"属性。
 *  - `.tree-<uid>-kids`       → `display:none`；`.is-open` → `display:flex`
 *  - `.tree-<uid>-arrow`      → `rotate(0)`；父级 `.is-open` → `rotate(90deg)`
 *  - `.tree-<uid>-lbl.is-sel` → 选中配色；`:hover` → 悬浮底色
 * 旧实现用 `el.querySelectorAll('.tree-text').forEach(... t.style.color=...)` 逐个改 inline，
 * 属于本仓库明令禁止的写法（inline 恒胜过类规则），且多个树实例会串扰。
 * 现在所有选择器都限定在自身 uid 容器内。
 */
export const treeCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  // 虚拟化下沉：tree + virtual:true 直接委托给 tree-virtual 的渲染内核。
  // 同一函数 → 产物逐字节一致，零回归（详见下方 tree-virtual.ts）。
  if (c.virtual === true) return treeVirtualCodegen(component, ctx);
  const s = resolveTreeStyle(c);
  const uid = `tree-${Math.random().toString(36).slice(2, 9)}`;

  // 绑定全局数据源后取数口径由那个源接管（与 metric/pagination 同源）：
  // 树在接口模式下的数据来自接口，读裸 c 就是拿空地址请求、页面永远一片空白。
  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
  const expandLevel = Number(c.defaultExpandLevel ?? 99);

  // 懒加载配置（与编辑区 useTreeLazyLoad 同口径）：lazyUrl 为空 → 整棵树下文零变化
  const lazyUrl = String(c.lazyUrl ?? "");
  const lazyEnabled = lazyUrl.trim().length > 0;
  const lazyMethod = String(c.lazyMethod ?? "GET").toUpperCase();
  const lazyHeaders = typeof c.lazyHeaders === "string" ? c.lazyHeaders : (c.lazyHeaders ? JSON.stringify(c.lazyHeaders) : "");
  const lazyAuth = readAuthEnabled(eff.authEnabled) === true;

  // 节点图标（导航栏菜单项同款范式：数据里配 icon 才渲染；静态模式无图标 → 产物逐字节一致）
  const iconEnabled = isApi || treeHasIcon(data);

  // 连接线几何（与 tree-editable.ts / 编辑区 TreeRenderer 同口径）：
  // 连接线几何（lbl 锚定纯 CSS，与 JS buildNode / 编辑区 Renderer 同口径）：
  //   RAIL = 竖轨相对行左缘的 x：子节点的父导轨 = 箭头中心（padding-left 6 + 箭头宽 16 的一半 8 = 14）→ 线与图标对齐；indent<14 退化到行左缘
  //   子女导轨（父节点 stub 用）= RAIL；行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确，无运行时测量
  const RAIL = Math.min(14, s.indent);

  const rules = [
    `.${uid}-node{display:flex;flex-direction:column;position:relative;}`,
    `.${uid}-lbl{display:flex;align-items:center;gap:4px;padding:3px 6px;user-select:none;position:relative;z-index:1;}`,
    `.${uid}-lbl:not(.is-ro){cursor:pointer;}`,
    `.${uid}-lbl:not(.is-ro):not(.is-sel):hover{background-color:${s.hoverBg};}`,
    `.${uid}-lbl.is-sel{background-color:${s.activeBg};}`,
    `.${uid}-lbl.is-sel .${uid}-txt{color:${s.activeColor};}`,
    `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.2s;transform:rotate(0deg);}`,
    `.${uid}-lbl.is-open .${uid}-arrow{transform:rotate(90deg);}`,
    `.${uid}-leaf{flex-shrink:0;line-height:0;color:${s.leafIconColor};margin-left:5px;}`,
    `.${uid}-txt{font-size:${s.fontSize}px;color:${s.textColor};line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
    `.${uid}-kids{display:none;flex-direction:column;gap:${s.gap}px;}`,
    `.${uid}-kids.is-open{display:flex;}`,
    // 连接线（showLine）几何：竖轨/横 tick 详见下方 .node.ln::before / .lbl.is-child::after 规则；
    //  · .stub 父节点下行短轨：left=RAIL（= 子女导轨相对父行左缘的 x）、top:50%;height:50% → 父行心→父行底，仅 .is-open 显示
    //  位置全用行盒 %/calc → rowHeight=0（自动行高）亦精确；无 --half/--parent-rail 运行时变量
    `.${uid}-stub{display:none;position:absolute;left:${RAIL}px;top:50%;height:50%;width:1px;background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
    `.${uid}-lbl.is-open .${uid}-stub{display:block;}`,
    // 竖轨锚定 .node（覆盖整棵子树：行 + 全部展开后代），相邻兄弟段在 gap 处精确搭接 → 展开节点后再无断裂；
    // 位置用内联 --rail-x（=(level-1)*indent+RAIL，按深度递进），CSS 仅消费该变量，无 --half/--parent-rail 运行时变量。
    `.${uid}-node.ln::before{content:'';position:absolute;left:var(--rail-x);top:${-s.gap}px;width:1px;height:calc(100% + ${s.gap}px);background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
    `.${uid}-node.ln.ln-last::before{height:calc(50% + ${s.gap}px);}`,
    // 横 tick 仍锚定 .lbl（行心，连接父导轨到本行左缘）：is-child 留在 lbl（不污染约定）
    `.${uid}-lbl.is-child::after{content:'';position:absolute;left:${RAIL - s.indent}px;top:50%;width:${s.indent - RAIL}px;height:1px;background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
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
  ].join("");
  const styleTag = `<style>${rules}</style>`;

  const bodyStyle = cssText(s.outer);

  /** 节点 HTML 生成（TS 侧，静态模式；与 JS 侧 buildNode 逐条对应） */
  const buildNode = (node: TreeNodeModel, key: string, level: number, openKeys: Set<string>, isLast = false): string => {
    const hasChildren = !!(node.children && node.children.length > 0);
    // 懒加载箭头判据（与编辑区 canExpand 同口径）：有 children 一定可展开；
    // 配了 lazyUrl 时「无 children 且非 isLeaf」也可展开（展开即请求子层）。
    // 未配 lazyUrl 时 canExpand 恒等于 hasChildren → 产物零变化。
    const canExpand = hasChildren || (lazyEnabled && !node.isLeaf);
    const isOpen = openKeys.has(key);
    const arrow = canExpand
      ? (s.showIcon
        ? `<span class="${uid}-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>`
        : "")
      : `<span class="${uid}-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>`;
    const lblSx = `margin-left:${level * s.indent}px;`
      + (s.rowHeight > 0 ? `height:${s.rowHeight}px;` : "")
      + `border-radius:${s.radius}px;`;
    const kids = hasChildren
      ? `<div class="${uid}-kids${isOpen ? " is-open" : ""}" data-kids="${key}">`
        + node.children!.map((child, i) => buildNode(child, `${key}-${i}`, level + 1, openKeys, i === node.children!.length - 1)).join("")
        + `</div>`
      : "";
    // 连接线（lbl 锚定纯 CSS 几何）：子节点行(level>0)挂 is-child（::before 竖线段 + ::after 横 tick），
    // 末行加 is-last（竖段 height:calc(50%+gap) 精确收在自身行心 → 节点下方永不出线）；
    // 可展开行内烘 <i class=stub>（父行心→父行底下行短轨，CSS 仅 .is-open 时显示 → 折叠态不出线）
    const lineOn = s.showLine && level > 0;
    const lblLineCls = lineOn ? ` is-child${isLast ? " is-last" : ""}` : "";
    const nodeLineCls = lineOn ? ` ln${isLast ? " ln-last" : ""}` : "";
    const railStyle = lineOn ? ` style="--rail-x:${(level - 1) * s.indent + RAIL}px"` : "";
    const stub = s.showLine && canExpand ? `<i class="${uid}-stub"></i>` : "";
    // 节点链接（导航栏同款 linkType）：独占点击 —— 有链接时不再连带展开折叠
    // ⚠️ 属性烘制单源 nodeLinkOf（与运行时 actAttrsOf 同判据），不许手写属性串
    const nl = nodeLinkOf(node, linkCtx);
    return `<div class="${uid}-node${nodeLineCls}"${railStyle}>`
      + `<div class="${uid}-lbl${isOpen && canExpand ? " is-open" : ""}${s.disabled ? " is-ro" : ""}${nl.actionable ? " is-act" : ""}${lblLineCls}" `
      + `role="treeitem" aria-expanded="${canExpand ? isOpen : false}" aria-selected="false" id="${uid}-node-${key}" `
      + `data-key="${key}"${canExpand ? ' data-branch="1"' : ""}`
      // 懒加载行属性：已有 children（或服务端声明 loaded）→ 烘 data-loaded（needsLoad 直接跳过，不重复请求）；
      // data-value 供 URL 模板 {value} 占位（与编辑区 buildLazyUrl 同口径）
      + (lazyEnabled && (node.loaded || hasChildren) ? ' data-loaded="1"' : "")
      + (lazyEnabled && node.value != null ? ` data-value="${escapeHTML(String(node.value))}"` : "")
      + `${nl.attrs} style="${lblSx}">`
      + arrow
      // 连接线下行短轨（可展开行才烘；CSS 仅展开态显示 → 折叠态不出线）
      + stub
      // 节点图标（无图标节点 treeIconHtml 返回空串 → 未配图标时零字节差）
      + treeIconHtml(uid, node, s.nodeIconSize, ctx.iconData)
      + `<span class="${uid}-txt">${escapeHTML(node.label)}</span>`
      // 懒加载行内提示（加载中/失败重试文案落点；未配 lazyUrl 不产出）
      + (lazyEnabled ? `<span class="${uid}-hint"></span>` : "")
      + `</div>`
      + kids
      + `</div>`;
  };

  const openNewTab = c.openNewTab === true;
  const linkCtx = { openNewTab, preview: ctx.preview, pages: ctx.scene?.views ?? [] };
  const sharedRuntime = treeActionRuntime(linkCtx, buildTreeFieldMap(c));
  // 懒加载内核（lazyUrl 为空 → 空串；配了才产出，未配时产物与接入前逐字节一致）
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
    showLine: s.showLine === true,
  });
  const openKeys = new Set<string>(
    expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel),
  );

  const staticBody = data.length === 0
    ? `<div class="${uid}-empty">${escapeHTML(s.emptyText)}</div>`
    : `<div style="display:flex;flex-direction:column;gap:${s.gap}px">`
      + data.map((n, i) => buildNode(n, String(i), 0, openKeys, i === data.length - 1)).join("")
      + `</div>`;

  /** 交互脚本（静态模式）：只切类，不改 inline；键盘导航与编辑区同模型 */
  const interactScript = `
<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  if (${s.disabled}) return;
${sharedRuntime}${lazyRuntime}
  function paintSel(sel){
    var all = root.querySelectorAll('.${uid}-lbl');
    for (var i = 0; i < all.length; i++) {
      var on = all[i] === sel;
      all[i].classList.toggle('is-sel', on);
      all[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (sel) root.setAttribute('aria-activedescendant', sel.getAttribute('id') || '');
  }
  function setVisible(lbl, open){
    var kids = root.querySelector('.${uid}-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
    if (kids) kids.classList.toggle('is-open', open);
    lbl.classList.toggle('is-open', open);
    lbl.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function activate(lbl){
    paintSel(lbl);
    // ⚠️ 独占：带动作的节点只执行动作，不连带展开/折叠
    if (fire(lbl)) return;
${lazyEnabled ? "    if (retryIfFailed(lbl)) return;" : ""}
    if (lbl.getAttribute('data-branch') === '1') {
      var kids = root.querySelector('.${uid}-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
${lazyEnabled
      ? `      var willOpen = !(kids && kids.classList.contains('is-open'));
      setVisible(lbl, willOpen);
      if (willOpen) loadInto(lbl);`
      : `      setVisible(lbl, !(kids && kids.classList.contains('is-open')));`}
    }
  }
${lazyEnabled
      ? `  /* 懒加载模式：事件委托 —— paintKids 动态子节点天然获得点击能力，无需逐个重绑 */
  root.addEventListener('click', function(e){
    var t = e.target;
    while (t && t !== root) {
      if (t.classList && t.classList.contains('${uid}-lbl')) { activate(t); return; }
      t = t.parentElement;
    }
  });`
      : `  root.querySelectorAll('.${uid}-lbl').forEach(function(lbl){
    lbl.addEventListener('click', function(e){
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      activate(lbl);
    });
  });`}
  /* 键盘导航：焦点恒在容器（tabindex=0），可见项按「祖先 -kids 容器是否展开」推导 */
  function visibleItems(){
    var all = root.querySelectorAll('.${uid}-lbl');
    var out = [];
    for (var i = 0; i < all.length; i++) {
      var p = all[i].parentElement, ok = true;
      while (p && p !== root) {
        if (p.classList.contains('${uid}-kids') && !p.classList.contains('is-open')) { ok = false; break; }
        p = p.parentElement;
      }
      if (ok) out.push(all[i]);
    }
    return out;
  }
  root.addEventListener('keydown', function(e){
    var items = visibleItems();
    if (!items.length) return;
    var cur = -1;
    for (var i = 0; i < items.length; i++) {
      if (items[i].classList.contains('is-sel')) cur = i;
    }
    var clamp = function(n){ return Math.max(0, Math.min(items.length - 1, n)); };
    var move = function(n){ paintSel(items[clamp(n)]); };
    var lbl = cur >= 0 ? items[cur] : null;
    var isBranch = !!(lbl && lbl.getAttribute('data-branch') === '1');
    var isOpenB = isBranch && lbl.classList.contains('is-open');
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); move(cur + 1); break;
      case 'ArrowUp': e.preventDefault(); move(cur - 1); break;
      case 'ArrowRight':
        e.preventDefault();
${lazyEnabled
          ? `        if (isBranch && !isOpenB) { setVisible(lbl, true); loadInto(lbl); }`
          : `        if (isBranch && !isOpenB) setVisible(lbl, true);`}
        else move(cur + 1); /* 已展开 → 进入第一个子节点 */
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (isBranch && isOpenB) setVisible(lbl, false);
        else move(cur - 1); /* 已折叠 → 回到父节点 */
        break;
      case 'Enter': case ' ':
        e.preventDefault();
        if (cur < 0) move(0);
        else activate(lbl);
        break;
    }
  });
})();
</script>`;

  const bodyHTML = `<div id="${uid}" role="tree" tabindex="0" style="${bodyStyle}">${staticBody}</div>`;

  if (!isApi) return `${styleTag}${bodyHTML}${interactScript}`;

  /* ── 接口模式：运行时归一 + 重建树，随后复用同一套类规则与交互 ── */
  // 懒加载内核（API 模式容器是 el；合并进 nodes 防 poll 重绘丢子节点）
  const lazyRuntimeApi = treeLazyRuntime(uid, {
    container: "el",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    emitMerge: true,
    onLoaded: "mergeLazyKids(nodes, key, kids); paintKids(key, kids);",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
    showLine: s.showLine === true,
  });
  // JS 侧 buildNode 的展开判据标识符（未配 lazyUrl 时恒为 hasKids → 产物逐字节一致）
  const K = lazyEnabled ? "canExpand" : "hasKids";
  const renderBody = `
${sharedRuntime}${lazyRuntimeApi}
var FONT = ${s.fontSize};
var INDENT = ${s.indent};
var GAP = ${s.gap};
var RADIUS = ${s.radius};
var ROW_H = ${s.rowHeight};
var SHOW_ICON = ${s.showIcon};
var SHOW_LINE = ${s.showLine};
var DISABLED = ${s.disabled};
var EXPAND_LEVEL = ${expandLevel};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var UID = ${JSON.stringify(uid)};${iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : ""}

function openKeysFor(nodes, level, prefix, depth){
  var keys = [];
  if (level <= 0) return keys;
  (nodes || []).forEach(function(n, i){
    var key = prefix + i;
    if (n.children && n.children.length && depth <= level) {
      keys.push(key);
      keys = keys.concat(openKeysFor(n.children, level, key + '-', depth + 1));
    }
  });
  return keys;
}
function allBranchKeys(nodes, prefix){
  var keys = [];
  (nodes || []).forEach(function(n, i){
    var key = prefix + i;
    if (n.children && n.children.length) { keys.push(key); keys = keys.concat(allBranchKeys(n.children, key + '-')); }
  });
  return keys;
}
// 连接线几何（与 TS buildNode / 编辑区同口径）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心 14；父节点子女导轨 stub 用）
var RAIL = Math.min(14, INDENT);
function buildNode(node, key, level, openSet, isLast){
  var hasKids = !!(node.children && node.children.length);
${lazyEnabled ? "  var canExpand = hasKids || (LAZY_ON && !node.isLeaf);" : ""}
  var isOpen = !!openSet[key];
  var act = resolveNodeLink2(node, OPEN_NEW_TAB);
  var actAttrs = actAttrsOf(node);
  var arrow = ${K}
    ? (SHOW_ICON ? '<span class="' + UID + '-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>' : '')
    : '<span class="' + UID + '-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
  var sx = 'margin-left:' + (level * INDENT) + 'px;' + (ROW_H > 0 ? ('height:' + ROW_H + 'px;') : '') + 'border-radius:' + RADIUS + 'px;';
  var lineOn = SHOW_LINE && level > 0;
  var childCls = lineOn ? ' is-child' + (isLast ? ' is-last' : '') : '';
  var nodeLineCls = lineOn ? ' ln' + (isLast ? ' ln-last' : '') : '';
  var railStyle = lineOn ? ' style="--rail-x:' + ((level-1)*INDENT + RAIL) + 'px"' : '';
  var stub = SHOW_LINE && ${K} ? '<i class="' + UID + '-stub"></i>' : '';
  var kids = hasKids
    ? '<div class="' + UID + '-kids' + (isOpen ? ' is-open' : '') + '" data-kids="' + key + '">' + node.children.map(function(ch, i){ return buildNode(ch, key + '-' + i, level + 1, openSet, i === node.children.length - 1); }).join('') + '</div>'
    : '';
  return '<div class="' + UID + '-node' + nodeLineCls + '"' + railStyle + '>'
    + '<div class="' + UID + '-lbl' + (${K} && isOpen ? ' is-open' : '') + (DISABLED ? ' is-ro' : '') + (act.actionable ? ' is-act' : '') + childCls + '" '
    + 'role="treeitem" aria-expanded="' + (${K} ? isOpen : false) + '" aria-selected="false" id="' + UID + '-node-' + key + '" '
    + 'data-key="' + key + '"' + (${K} ? ' data-branch="1"' : '')${lazyEnabled ? "\n    + (node.loaded || hasKids ? ' data-loaded=\"1\"' : '') + (node.value != null ? ' data-value=\"' + escapeHtml(String(node.value)) + '\"' : '')" : ""} + actAttrs + ' style="' + sx + '">'
    + arrow${iconEnabled ? " + nodeIcon(node)" : ""} + stub + '<span class="' + UID + '-txt">' + escapeHtml(node.label) + '</span>'${lazyEnabled ? "\n    + '<span class=\"' + UID + '-hint\"></span>'" : ""} + '</div>'
    + kids + '</div>';
}
function paintSel(sel){
  var all = el.querySelectorAll('.' + UID + '-lbl');
  for (var i = 0; i < all.length; i++) {
    var on = all[i] === sel;
    all[i].classList.toggle('is-sel', on);
    all[i].setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (sel) el.setAttribute('aria-activedescendant', sel.getAttribute('id') || '');
}
function setVisible(lbl, open){
  var kids = el.querySelector('.' + UID + '-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
  if (kids) kids.classList.toggle('is-open', open);
  lbl.classList.toggle('is-open', open);
  lbl.setAttribute('aria-expanded', open ? 'true' : 'false');
}
function activate(lbl){
  paintSel(lbl);
  // ⚠️ 独占：带动作的节点只执行动作，不连带展开/折叠
  if (fire(lbl)) return;
${lazyEnabled ? "  if (retryIfFailed(lbl)) return;" : ""}
  if (lbl.getAttribute('data-branch') === '1') {
    var kids = el.querySelector('.' + UID + '-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
${lazyEnabled
      ? `    var willOpen = !(kids && kids.classList.contains('is-open'));
    setVisible(lbl, willOpen);
    if (willOpen) loadInto(lbl);`
      : `    setVisible(lbl, !(kids && kids.classList.contains('is-open')));`}
  }
}
function visibleItems(){
  var all = el.querySelectorAll('.' + UID + '-lbl');
  var out = [];
  for (var i = 0; i < all.length; i++) {
    var p = all[i].parentElement, ok = true;
    while (p && p !== el) {
      if (p.classList.contains(UID + '-kids') && !p.classList.contains('is-open')) { ok = false; break; }
      p = p.parentElement;
    }
    if (ok) out.push(all[i]);
  }
  return out;
}
function bind(){
  if (DISABLED) return;
${lazyEnabled
      ? `  /* 懒加载模式：事件委托 —— paintKids 动态子节点天然获得点击能力，无需逐个重绑 */
  el.addEventListener('click', function(e){
    var t = e.target;
    while (t && t !== el) {
      if (t.classList && t.classList.contains(UID + '-lbl')) { activate(t); return; }
      t = t.parentElement;
    }
  });`
      : `  el.querySelectorAll('.' + UID + '-lbl').forEach(function(lbl){
    lbl.addEventListener('click', function(e){
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      activate(lbl);
    });
  });`}
  /* 键盘导航挂容器上只绑一次（poll 重建会重复 bind，per-lbl 监听随元素替换自然回收） */
  if (!el.__kb) {
    el.__kb = true;
    el.addEventListener('keydown', function(e){
      var items = visibleItems();
      if (!items.length) return;
      var cur = -1;
      for (var i = 0; i < items.length; i++) {
        if (items[i].classList.contains('is-sel')) cur = i;
      }
      var clamp = function(n){ return Math.max(0, Math.min(items.length - 1, n)); };
      var move = function(n){ paintSel(items[clamp(n)]); };
      var lbl = cur >= 0 ? items[cur] : null;
      var isBranch = !!(lbl && lbl.getAttribute('data-branch') === '1');
      var isOpenB = isBranch && lbl.classList.contains('is-open');
      switch (e.key) {
        case 'ArrowDown': e.preventDefault(); move(cur + 1); break;
        case 'ArrowUp': e.preventDefault(); move(cur - 1); break;
      case 'ArrowRight':
        e.preventDefault();
${lazyEnabled
          ? `        if (isBranch && !isOpenB) { setVisible(lbl, true); loadInto(lbl); }`
          : `        if (isBranch && !isOpenB) setVisible(lbl, true);`}
        else move(cur + 1);
        break;
        case 'ArrowLeft':
          e.preventDefault();
          if (isBranch && isOpenB) setVisible(lbl, false);
          else move(cur - 1);
          break;
        case 'Enter': case ' ':
          e.preventDefault();
          if (cur < 0) move(0);
          else activate(lbl);
          break;
      }
    });
  }
}
var nodes = normalize(data);
if (!nodes.length) { el.innerHTML = '<div class="' + UID + '-empty">' + EMPTY_TEXT + '</div>'; return; }
var openList = EXPAND_LEVEL >= 99 ? allBranchKeys(nodes, '') : openKeysFor(nodes, EXPAND_LEVEL, '', 1);
var openSet = {};
openList.forEach(function(k){ openSet[k] = true; });
el.innerHTML = '<div style="display:flex;flex-direction:column;gap:' + GAP + 'px">' + nodes.map(function(n, i){ return buildNode(n, String(i), 0, openSet, i === nodes.length - 1); }).join('') + '</div>';
bind();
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

  return `${styleTag}${bodyHTML}${loader}`;
};
