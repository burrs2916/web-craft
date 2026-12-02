import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import { treeActionRuntime, nodeLinkOf, treeLazyRuntime, treeIconCss, treeIconHtml, treeIconJs, treeHasIcon, treeCustomIconMap } from "./treeRuntime";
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
// 虚拟滚动下沉（2026-10-19）：virtual:true 委托共享虚拟内核的多选模式
// （SEL 映射 + FOC 焦点分离，与 tree+virtual 共享同一份窗口化实现，不抄第二遍骨架）。
import { treeVirtualCodegen } from "./tree-virtual";

/**
 * 多选树键盘导航运行时（2026-10-14 补，对齐基础树 tree.ts 但改成**多选语义**）：
 * 焦点与选中分离 —— 方向键只移焦点（aria-activedescendant），空格/回车才 toggle 选中（is-sel 可多个）。
 *  - container：容器变量名（静态 'root' / 接口 'el'）；
 *  - 依赖同作用域已定义的 `fire`、（showCount 时）`refreshCount`、（lazyEnabled 时）`loadInto` / `retryIfFailed`；
 *    （persist 时）`syncSel` —— 把 toggle 结果同步回跨 poll 驻留的 selectedSet；
 *  - 挂载带 `__mtkb` 哨兵：dataLoader 每次 poll 重跑 renderBody → bind() 重复执行，
 *    重复 addEventListener = 方向键一次跳多格（对齐 tree.ts 的 `__kb` 判据）。
 */
function treeMultipleKeyboardRuntime(
  uid: string,
  container: "root" | "el",
  showCount: boolean,
  lazyEnabled: boolean,
  persist: boolean,
): string {
  const R = container;
  return `
  function mtVisible(){
    var all = ${R}.querySelectorAll('.${uid}-lbl');
    var out = [];
    for (var i = 0; i < all.length; i++) {
      var p = all[i].parentElement, ok = true;
      while (p && p !== ${R}) {
        if (p.classList.contains('${uid}-kids') && !p.classList.contains('is-open')) { ok = false; break; }
        p = p.parentElement;
      }
      if (ok) out.push(all[i]);
    }
    return out;
  }
  function mtSetVisible(lbl, open){
    var kids = ${R}.querySelector('.${uid}-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
    if (kids) kids.classList.toggle('is-open', open);
    lbl.classList.toggle('is-open', open);
    lbl.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  /* 键盘导航挂容器上只绑一次（API poll 重建会重复 bind，静态只跑一次无害） */
  if (!${R}.__mtkb) {
  ${R}.__mtkb = true;
  ${R}.addEventListener('keydown', function(e){
    var items = mtVisible();
    if (!items.length) return;
    var activeId = ${R}.getAttribute('aria-activedescendant');
    var cur = -1;
    for (var i = 0; i < items.length; i++) { if (items[i].getAttribute('id') === activeId) cur = i; }
    var clamp = function(n){ return Math.max(0, Math.min(items.length - 1, n)); };
    var focusAt = function(n){ var l = items[clamp(n)]; ${R}.setAttribute('aria-activedescendant', l.getAttribute('id') || ''); };
    var lbl = cur >= 0 ? items[cur] : null;
    var isBranch = !!(lbl && lbl.getAttribute('data-branch') === '1');
    var isOpenB = isBranch && lbl.classList.contains('is-open');
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); focusAt(cur + 1); break;
      case 'ArrowUp': e.preventDefault(); focusAt(cur - 1); break;
      case 'ArrowRight':
        e.preventDefault();
        if (lbl && isBranch && !isOpenB) { mtSetVisible(lbl, true); ${lazyEnabled ? "loadInto(lbl);" : ""} }
        else focusAt(cur + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (lbl && isBranch && isOpenB) mtSetVisible(lbl, false);
        else focusAt(cur - 1);
        break;
      case 'Enter': case ' ':
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        ${lazyEnabled ? "if (retryIfFailed(lbl)) return;" : ""}
        if (fire(lbl)) return;
        lbl.classList.toggle('is-sel');
        ${persist ? "syncSel(lbl);" : ""}
        lbl.setAttribute('aria-selected', lbl.classList.contains('is-sel') ? 'true' : 'false');
        ${showCount ? "refreshCount();" : ""}
        if (isBranch) { var willOpen = !isOpenB; mtSetVisible(lbl, willOpen); ${lazyEnabled ? "if (willOpen) loadInto(lbl);" : ""} }
        break;
    }
  });
  }
`;
}

/**
 * tree-multiple 多选树 → HTML（与编辑区 TreeMultipleRenderer 结构同构）
 *
 * 与 tree / tree-checkbox 的状态铁律一致：展开/选中全由**类规则**承载，inline 只给恒定属性。
 *  - `.…-lbl.is-sel` → 选中底色+文字色（多选：可同时存在多个，不互斥）
 *  - `.…-kids`/`.is-open` → 展开折叠
 *
 * 与 tree-checkbox 的差异：点击是**切换**选中（classList.toggle），不做父子级联。
 */
export const treeMultipleCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  // 虚拟滚动下沉：virtual:true 委托共享虚拟内核（多选模式；计数/初始选中随多选语义透传）
  if (c.virtual === true) {
    return treeVirtualCodegen(component, ctx, {
      multiSelect: true,
      showCount: c.showSelectedCount === true,
      defaultSelected: String(c.defaultSelectedKeys ?? "").split(",").map((k) => k.trim()).filter(Boolean),
    });
  }
  const s = resolveTreeStyle(c);
  const uid = `tree-mt-${Math.random().toString(36).slice(2, 9)}`;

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
  const defaultSelected = String(c.defaultSelectedKeys ?? "")
    .split(",").map((k) => k.trim()).filter(Boolean);
  const showCount = c.showSelectedCount === true;

  // 连接线几何（与 tree.ts / tree-editable.ts 同口径）：
  //   RAIL = 竖轨相对行左缘的 x：子节点父导轨 = 箭头中心（padding-left 6 + 箭头宽 16 的一半 8 = 14）→ 线与图标对齐；indent<14 退化到行左缘；
  //   父节点子女导轨（stub 用）= RAIL。行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确，无运行时测量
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
    // 连接线（showLine）几何：竖轨锚 .node.ln（覆盖整棵子树）、横 tick 锚 .lbl.is-child、父节点下行短轨 .stub（Ant/Element 同款）。
    //  · .node.ln::before 竖轨：left=var(--rail-x)（内联 =(level-1)*indent+RAIL，按深度递进）；top:-gap、
    //    非末 height:calc(100%+gap) 跨过兄弟间隙、覆盖整棵子树；末段(.ln-last) height:calc(50%+gap) → 精确收在自身行心，节点下方永不出线
    //  · .lbl.is-child::after 横 tick：left=RAIL-indent、top:50%（行心）、width=indent-RAIL → 父导轨连到本行左缘
    //  · .stub 父节点下行短轨：left=RAIL（= 子女导轨相对父行左缘的 x）、top:50%;height:50% → 父行心→父行底，仅 .is-open 显示
    //  位置全用行盒 %/calc → rowHeight=0（自动行高）亦精确；无 --half/--parent-rail 运行时变量
    `.${uid}-stub{display:none;position:absolute;left:${RAIL}px;top:50%;height:50%;width:1px;background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
    `.${uid}-lbl.is-open .${uid}-stub{display:block;}`,
    `.${uid}-node.ln::before{content:'';position:absolute;left:var(--rail-x);top:${-s.gap}px;width:1px;height:calc(100% + ${s.gap}px);background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
    `.${uid}-node.ln.ln-last::before{height:calc(50% + ${s.gap}px);}`,
    `.${uid}-lbl.is-child::after{content:'';position:absolute;left:${RAIL - s.indent}px;top:50%;width:${s.indent - RAIL}px;height:1px;background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
    `.${uid}-count{margin-top:6px;padding-top:6px;color:${s.textColor};font-size:${Math.max(11, s.fontSize - 2)}px;opacity:0.7;}`,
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

  const buildNode = (
    node: TreeNodeModel,
    key: string,
    level: number,
    openKeys: Set<string>,
    selected: Set<string>,
    isLast = false,
  ): string => {
    // 节点动作：独占点击（有动作时不连带展开折叠）—— 只输出有值的属性
    // 节点链接（导航栏同款 linkType）：属性烘制单源 nodeLinkOf，与运行时 actAttrsOf 同判据
    const actAttrs = nodeLinkOf(node, linkCtx).attrs;
    const hasChildren = !!(node.children && node.children.length > 0);
    // 懒加载箭头判据（与编辑区 canExpand 同口径）；未配 lazyUrl 时恒等于 hasChildren → 产物零变化
    const canExpand = hasChildren || (lazyEnabled && !node.isLeaf);
    const isOpen = openKeys.has(key);
    const isSel = selected.has(key);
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
        + node.children!.map((child, i) => buildNode(child, `${key}-${i}`, level + 1, openKeys, selected, i === node.children!.length - 1)).join("")
        + `</div>`
      : "";
    // 连接线：子节点(level>0)按兄弟序画竖线段（is-child；末段 is-last 收在自身行中心、首段 is-first 上探接父中心），横 tick 由 .lbl.is-child::after 画
    const lineOn = s.showLine && level > 0;
    // 连接线（lbl 锚定纯 CSS 几何）：子节点行(level>0)挂 is-child（::before 竖线段 + ::after 横 tick），
    // 末行加 is-last（竖段 height:calc(50%+gap) 精确收在自身行心 → 节点下方永不出线）；
    // 可展开行内烘 <i class=stub>（父行心→父行底下行短轨，CSS 仅 .is-open 时显示 → 折叠态不出线）
    const lblLineCls = lineOn ? ` is-child${isLast ? " is-last" : ""}` : "";
    const nodeLineCls = lineOn ? ` ln${isLast ? " ln-last" : ""}` : "";
    const railStyle = lineOn ? ` style="--rail-x:${(level - 1) * s.indent + RAIL}px"` : "";
    const stub = s.showLine && canExpand ? `<i class="${uid}-stub"></i>` : "";
    return `<div class="${uid}-node${nodeLineCls}"${railStyle}>`
      + `<div class="${uid}-lbl${isOpen && canExpand ? " is-open" : ""}${isSel ? " is-sel" : ""}${s.disabled ? " is-ro" : ""}${lblLineCls}" `
      + `role="treeitem" aria-expanded="${canExpand ? isOpen : false}" aria-selected="${isSel}" id="${uid}-node-${key}" `
      + `data-key="${key}"${canExpand ? ' data-branch="1"' : ""}`
      // 懒加载 {value} 占位符取值源（未配 lazyUrl 不产出；actAttrs 已带的 actionable 节点值相同，浏览器取首个）
      + (lazyEnabled && node.value != null ? ` data-value="${escapeHTML(String(node.value))}"` : "")
      + ` style="${lblSx}"${actAttrs}>`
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

  const openKeys = new Set<string>(
    expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel),
  );
  const selectedSet = new Set<string>(defaultSelected);

  const countHtml = showCount
    ? `<div class="${uid}-count" data-count>已选 ${selectedSet.size} 项</div>`
    : "";

  const staticBody = data.length === 0
    ? `<div class="${uid}-empty">${escapeHTML(s.emptyText)}</div>`
    : `<div style="display:flex;flex-direction:column;gap:${s.gap}px">`
      + data.map((n, i) => buildNode(n, String(i), 0, openKeys, selectedSet, i === data.length - 1)).join("")
      + `</div>`
      + countHtml;

  /** 交互脚本：点击切换选中（toggle，可多选）+ 分支展开；计数随之更新 */
  const interactScript = `
<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  if (${s.disabled}) return;
  ${sharedRuntime}${lazyRuntime}
  ${showCount ? `
  function refreshCount(){
    var el=root.querySelector('.${uid}-count');
    if(!el) return;
    el.textContent = '已选 ' + root.querySelectorAll('.${uid}-lbl.is-sel').length + ' 项';
  }` : ""}
${lazyEnabled
      ? `  /* 懒加载模式：事件委托 —— paintKids 动态子节点天然获得点击能力，无需逐个重绑 */
  root.addEventListener('click', function(e){
    var lbl = e.target.closest ? e.target.closest('.${uid}-lbl') : null;
    if (!lbl || !root.contains(lbl)) return;
    /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
    // ⚠️ 独占：带动作的节点只执行动作，不连带选中/展开折叠
    if (fire(lbl)) return;
    if (retryIfFailed(lbl)) return;
    lbl.classList.toggle('is-sel');
    ${showCount ? "refreshCount();" : ""}
    if (lbl.getAttribute('data-branch') === '1') {
      var key = lbl.getAttribute('data-key');
      var kids = root.querySelector('.${uid}-kids[data-kids="' + key + '"]');
      if (kids) kids.classList.toggle('is-open');
      lbl.classList.toggle('is-open');
      if (lbl.classList.contains('is-open')) loadInto(lbl);
    }
  });`
      : `  root.querySelectorAll('.${uid}-lbl').forEach(function(lbl){
    lbl.addEventListener('click', function(e){
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
      if (fire(lbl)) return;
      lbl.classList.toggle('is-sel');
      ${showCount ? "refreshCount();" : ""}
      if (lbl.getAttribute('data-branch') === '1') {
        var key = lbl.getAttribute('data-key');
        var kids = root.querySelector('.${uid}-kids[data-kids="' + key + '"]');
        if (kids) kids.classList.toggle('is-open');
        lbl.classList.toggle('is-open');
      }
    });
  });`}
  ${treeMultipleKeyboardRuntime(uid, "root", showCount, lazyEnabled, false)}
  ${showCount ? "refreshCount();" : ""}
})();
</script>`;

  const bodyHTML = `<div id="${uid}" role="tree" tabindex="0" style="${bodyStyle}">${staticBody}</div>`;

  if (!isApi) return `${styleTag}${bodyHTML}${interactScript}`;

  /* ── 接口模式：运行时归一 + 重建，复用同一套类规则与多选交互 ── */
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
var SHOW_COUNT = ${showCount};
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
function buildNode(node, key, level, openSet, selectedSet, isLast){
  var hasKids = !!(node.children && node.children.length);
${lazyEnabled ? "  var canExpand = hasKids || (LAZY_ON && !node.isLeaf);" : ""}
  var isOpen = !!openSet[key];
  var isSel = !!selectedSet[key];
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
    ? '<div class="' + UID + '-kids' + (isOpen ? ' is-open' : '') + '" data-kids="' + key + '">' + node.children.map(function(ch, i){ return buildNode(ch, key + '-' + i, level + 1, openSet, selectedSet, i === node.children.length - 1); }).join('') + '</div>'
    : '';
  return '<div class="' + UID + '-node' + nodeLineCls + '"' + railStyle + '>'
    + '<div class="' + UID + '-lbl' + (${K} && isOpen ? ' is-open' : '') + (isSel ? ' is-sel' : '') + (DISABLED ? ' is-ro' : '') + childCls + '" '
    + 'role="treeitem" aria-expanded="' + (${K} ? isOpen : false) + '" aria-selected="' + isSel + '" id="' + UID + '-node-' + key + '" '
    + 'data-key="' + key + '"' + (${K} ? ' data-branch="1"' : '')${lazyEnabled ? "\n    + (node.value != null ? ' data-value=\"' + esc(String(node.value)) + '\"' : '')" : ""} + actAttrs + ' style="' + sx + '">'
    + arrow${iconEnabled ? " + nodeIcon(node)" : ""} + stub + '<span class="' + UID + '-txt">' + escapeHtml(node.label) + '</span>'${lazyEnabled ? "\n    + '<span class=\"' + UID + '-hint\"></span>'" : ""} + '</div>'
    + kids + '</div>';
}
function bind(){
  if (DISABLED) return;
  ${showCount ? `
  function refreshCount(){
    var cnt = el.querySelector('.'+UID+'-count');
    if (cnt) cnt.textContent = '已选 ' + el.querySelectorAll('.'+UID+'-lbl.is-sel').length + ' 项';
  }` : ""}
  /* 把一次 toggle 的结果同步回跨 poll 驻留的 selectedSet（驻留本尊见下方 el.__mtSel） */
  function syncSel(lbl){
    var k = lbl.getAttribute('data-key');
    if (lbl.classList.contains('is-sel')) selectedSet[k] = true; else delete selectedSet[k];
  }
${lazyEnabled
      ? `  /* 懒加载模式：事件委托 —— paintKids 动态子节点天然获得点击能力，无需逐个重绑 */
  el.addEventListener('click', function(e){
    var lbl = e.target.closest ? e.target.closest('.'+UID+'-lbl') : null;
    if (!lbl || !el.contains(lbl)) return;
    /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
    // ⚠️ 独占：带动作的节点只执行动作，不连带勾选/展开折叠（与静态/编辑区同判据）
    if (fire(lbl)) return;
    if (retryIfFailed(lbl)) return;
    lbl.classList.toggle('is-sel');
    syncSel(lbl);
    ${showCount ? "refreshCount();" : ""}
    if(lbl.getAttribute('data-branch')==='1'){
      var key=lbl.getAttribute('data-key');
      var kids=el.querySelector('.'+UID+'-kids[data-kids="'+key+'"]');
      if(kids) kids.classList.toggle('is-open');
      lbl.classList.toggle('is-open');
      if (lbl.classList.contains('is-open')) loadInto(lbl);
    }
  });`
      : `  el.querySelectorAll('.' + UID + '-lbl').forEach(function(lbl){
    lbl.addEventListener('click', function(e){
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      // ⚠️ 独占：带动作的节点只执行动作，不连带勾选/展开折叠（与静态/编辑区同判据）
      if (fire(lbl)) return;
      lbl.classList.toggle('is-sel');
      syncSel(lbl);
      ${showCount ? "refreshCount();" : ""}
      if(lbl.getAttribute('data-branch')==='1'){
        var key=lbl.getAttribute('data-key');
        var kids=el.querySelector('.'+UID+'-kids[data-kids="'+key+'"]');
        if(kids) kids.classList.toggle('is-open');
        lbl.classList.toggle('is-open');
      }
    });
  });`}
  ${treeMultipleKeyboardRuntime(uid, "el", showCount, lazyEnabled, true)}
  ${showCount ? "refreshCount();" : ""}
}
var nodes = normalize(data);
if (!nodes.length) { el.innerHTML = '<div class="' + UID + '-empty">' + EMPTY_TEXT + '</div>'; return; }
var openList = EXPAND_LEVEL >= 99 ? allBranchKeys(nodes, '') : openKeysFor(nodes, EXPAND_LEVEL, '', 1);
var openSet = {}; openList.forEach(function(k){ openSet[k] = true; });
/* 已选集合跨 poll 驻留（2026-10-14 修）：dataLoader 每次轮询 / auth-state-change 整体重跑
   renderBody，旧写法 selectedSet 每次从 defaultSelected 重建 → 用户已选被轮询清掉。
   挂 el.__mtSel（与键盘 __mtkb 哨兵同范式）；defaultSelected 只在首次播种。 */
var selectedSet = el.__mtSel;
if (!selectedSet) { selectedSet = el.__mtSel = {}; ${JSON.stringify(defaultSelected)}.forEach(function(k){ selectedSet[k] = true; }); }
el.innerHTML = '<div style="display:flex;flex-direction:column;gap:' + GAP + 'px">' + nodes.map(function(n, i){ return buildNode(n, String(i), 0, openSet, selectedSet, i === nodes.length - 1); }).join('') + '</div>'
  + (SHOW_COUNT ? '<div class="' + UID + '-count">已选 ' + Object.keys(selectedSet).length + ' 项</div>' : '');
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
