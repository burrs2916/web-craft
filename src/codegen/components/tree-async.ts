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

/**
 * tree-async 异步懒加载树 → HTML（与编辑区 TreeAsyncRenderer 结构同构）
 *
 * 状态铁律（同 tree）：展开/选中/加载态全由**类规则**承载，inline 只给恒定属性。
 *  - `.…-kids`/`.is-open`→ 展开折叠
 *  - `.…-lbl.is-sel`     → 选中高亮（含 aria-selected 同步）
 *  - `.…-hint`/`.is-error`→ 加载中/失败提示（行内）
 *
 * 懒加载契约（与编辑区 useTreeLazyLoad / 数据层 needsLazyLoad 同一套判定）：
 *  - isLeaf=true → 不显示箭头、永不请求
 *  - 无 children 且非 isLeaf → 展开时按 lazyUrl 模板请求（未配 URL 时 loadInto 内短路，仍可开合）
 *  - 请求回空也算"已加载" → 不重复请求；并把该节点标记为叶子
 *
 * a11y / 键盘（2026-10-16 补，与基础树 tree 同口径）：
 *  - 容器 role=tree + tabindex=0；行 role=treeitem + aria-expanded/aria-selected + id
 *  - 方向键导航（可见项按祖先 -kids 展开态推导）、Enter/Space=激活、aria-activedescendant 同步
 *  - 懒加载语义差异：右折叠分支的展开必带 loadInto（与 activate 同判据）
 *
 * 交互覆盖（静态 + 接口两端同口径，2026-10-16 补接口模式）：
 *  - 接口模式此前只渲染初始结构、零交互（不能展开/懒加载/选中/跳转）—— 现注入
 *    lazyRuntimeApi（emitMerge 防 poll 重绘丢子节点）+ 同一套 activate/bind 脚本。
 */
export const treeAsyncCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const s = resolveTreeStyle(c);
  const uid = `tree-as-${Math.random().toString(36).slice(2, 9)}`;

  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
  const expandLevel = Number(c.defaultExpandLevel ?? 0);
  const openNewTab = c.openNewTab === true;
  const linkCtx = { openNewTab, preview: ctx.preview, pages: ctx.scene?.views ?? [] };
  const sharedRuntime = treeActionRuntime(linkCtx, buildTreeFieldMap(c));
  // 默认选中键路径（单选语义：只取第一个有效键，多键=用户笔误首键生效；与编辑区初值同口径）
  const defaultSelected = String(c.defaultSelectedKeys ?? "")
    .split(",").map((k) => k.trim()).filter(Boolean).slice(0, 1);
  const lazyUrl = String(c.lazyUrl ?? "");
  const lazyMethod = String(c.lazyMethod ?? "GET").toUpperCase();
  const lazyHeaders = typeof c.lazyHeaders === "string" ? c.lazyHeaders : (c.lazyHeaders ? JSON.stringify(c.lazyHeaders) : "");
  const lazyAuth = readAuthEnabled(eff.authEnabled) === true;

  // 节点图标（导航栏菜单项同款范式：数据里配 icon 才渲染；静态模式无图标 → 产物逐字节一致）
  const iconEnabled = isApi || treeHasIcon(data);
  // 懒加载内核（共享段 treeLazyRuntime）：本变体身份即懒加载 → force 跳过空 URL 门控
  // （未配 URL 时 loadInto 内 !LAZY_URL 短路，与迁移前手写版同口径；buildNode 恒按 !isLeaf 判可展开）。
  // sharedRuntime 已提供 esc/normalize/actAttrsOf → 非自给；DOM 切换型 → paintKids 绘制 + 事件委托。
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl,
    apiBase: String(eff.apiUrl ?? ""),
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    force: true,
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
    showLine: s.showLine === true,
    // 行内文案可配（缺省 = 迁移前硬编码值，未配时产物逐字节不变）
    loadingText: s.loadingText,
    errorText: s.errorText,
  });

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
    `.${uid}-hint{margin-left:6px;font-size:${Math.max(10, s.fontSize - 3)}px;color:${s.loadingColor};white-space:nowrap;flex-shrink:0;}`,
    `.${uid}-hint.is-error{color:${s.errorColor};}`,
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
    `.${uid}-empty{color:${s.textColor};font-size:${s.fontSize}px;padding:8px;text-align:center;opacity:0.6;}`,
    // 节点图标（仅数据里真有图标才产出规则；未配时与接入前逐字节一致）
    ...(iconEnabled ? [treeIconCss(uid, s, "lbl")] : []),
  ].join("");
  const styleTag = `<style>${rules}</style>`;

  const bodyStyle = cssText(s.outer);

  const buildNode = (
    node: TreeNodeModel,
    key: string,
    level: number,
    openKeys: Set<string>,
    selectedKeys: Set<string>,
    isLast = false,
  ): string => {
    // 节点动作：独占点击（有动作时不连带展开折叠）—— 只输出有值的属性
    // 节点链接（导航栏同款 linkType）：属性烘制单源 nodeLinkOf，与运行时 actAttrsOf 同判据
    const actAttrs = nodeLinkOf(node, linkCtx).attrs;
    // 判定与数据层 isTreeExpandable 同口径：isLeaf → 叶子；否则可展开（异步树恒语义）
    const canExpand = !node.isLeaf;
    const isOpen = openKeys.has(key);
    const isSel = selectedKeys.has(key);
    const arrow = canExpand
      ? (s.showIcon
        ? `<span class="${uid}-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>`
        : "")
      : `<span class="${uid}-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>`;
    const lblSx = `margin-left:${level * s.indent}px;`
      + (s.rowHeight > 0 ? `height:${s.rowHeight}px;` : "")
      + `border-radius:${s.radius}px;`;
    // 懒加载标记写进 data-，供运行时判定（isLeaf 永不可展开；loaded 免重复请求）
    const leafAttr = node.isLeaf ? " data-leaf=\"1\"" : "";
    const loadedAttr = node.loaded === true ? " data-loaded=\"1\"" : "";
    const valueAttr = node.value != null ? ` data-value="${escapeHTML(String(node.value))}"` : "";
    const kidsArr = node.children;
    const kids = canExpand && kidsArr
      ? `<div class="${uid}-kids${isOpen ? " is-open" : ""}" data-kids="${key}">`
        + kidsArr.map((child, i) => buildNode(child, `${key}-${i}`, level + 1, openKeys, selectedKeys, i === kidsArr.length - 1)).join("")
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
    return `<div class="${uid}-node${nodeLineCls}"${railStyle}>`
      + `<div class="${uid}-lbl${isOpen && canExpand ? " is-open" : ""}${isSel ? " is-sel" : ""}${s.disabled ? " is-ro" : ""}${lblLineCls}" `
      + `role="treeitem" aria-expanded="${canExpand ? isOpen : false}" aria-selected="${isSel}" id="${uid}-node-${key}" `
      + `data-key="${key}"${canExpand ? ' data-branch="1"' : ""}${leafAttr}${loadedAttr}${valueAttr}${actAttrs} style="${lblSx}">`
      + arrow
      // 连接线下行短轨（可展开行才烘；CSS 仅展开态显示 → 折叠态不出线）
      + stub
      // 节点图标（无图标节点 treeIconHtml 返回空串 → 未配图标时零字节差）
      + treeIconHtml(uid, node, s.nodeIconSize, ctx.iconData)
      + `<span class="${uid}-txt">${escapeHTML(node.label)}</span>`
      + `<span class="${uid}-hint"></span>`
      + `</div>`
      + kids
      + `</div>`;
  };

  const openKeys = new Set<string>(
    expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel),
  );
  const selectedKeys = new Set<string>(defaultSelected);

  const staticBody = data.length === 0
    ? `<div class="${uid}-empty">${escapeHTML(s.emptyText)}</div>`
    : `<div style="display:flex;flex-direction:column;gap:${s.gap}px">`
      + data.map((n, i) => buildNode(n, String(i), 0, openKeys, selectedKeys, i === data.length - 1)).join("")
      + `</div>`;

  // a11y / 键盘 / 选中 / 懒加载交互（静态与接口两端同源，防漂移）：
  //   activate = paintSel（is-sel + aria-selected + aria-activedescendant）→ fire 独占 → retryIfFailed → 分支开合 + loadInto
  //   键盘挂容器只绑一次（__kb 哨兵防 poll 重绘重复绑）；点击走事件委托（paintKids 动态子节点天然获得能力）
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
    /* 失败态 → 点击重试 */
    if (retryIfFailed(lbl)) return;
    if (lbl.getAttribute('data-branch') === '1') {
      var kids = root.querySelector('.${uid}-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
      var willOpen = !(kids && kids.classList.contains('is-open'));
      setVisible(lbl, willOpen);
      if (willOpen) loadInto(lbl);
    }
  }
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
  /* 事件委托：paintKids 动态子节点天然获得点击能力，无需逐个重绑 */
  root.addEventListener('click', function(e){
    var t = e.target;
    while (t && t !== root) {
      if (t.classList && t.classList.contains('${uid}-lbl')) { activate(t); return; }
      t = t.parentElement;
    }
  });
  if (!root.__kb) {
    root.__kb = true;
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
          if (isBranch && !isOpenB) { setVisible(lbl, true); loadInto(lbl); }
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
  }
  /* 默认选中键：首屏即同步 aria-activedescendant（键盘导航从选区开始） */
  var initSel = root.querySelector('.${uid}-lbl.is-sel');
  if (initSel) root.setAttribute('aria-activedescendant', initSel.getAttribute('id') || '');
})();
</script>`;

  const bodyHTML = `<div id="${uid}" role="tree" tabindex="0" style="${bodyStyle}">${staticBody}</div>`;

  if (!isApi) return `${styleTag}${bodyHTML}${interactScript}`;

  /* ── 接口模式：运行时归一 + 重建 + 同一套交互（懒加载内核 + activate/bind） ── */
  // 懒加载内核（API 模式容器是 el；合并进 nodes 防 poll 重绘丢子节点）
  const lazyRuntimeApi = treeLazyRuntime(uid, {
    container: "el",
    lazyUrl,
    apiBase: String(eff.apiUrl ?? ""),
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    force: true,
    emitMerge: true,
    onLoaded: "mergeLazyKids(nodes, key, kids); paintKids(key, kids);",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
    showLine: s.showLine === true,
    loadingText: s.loadingText,
    errorText: s.errorText,
  });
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
/* normalize / esc / actAttrsOf / fire / resolveNodeLink2 由开头 sharedRuntime 单源提供
   （含 linkType/href/target/icon/menuIcon/disabled 透传 + children|nodes|items 别名回落）——
   ⚠️ 不许在此再抄一份 normalize：旧版自抄收窄版曾导致接口模式节点链接/图标静默失效（漂移点） */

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
  var canExpand = !node.isLeaf;
  var isOpen = !!openSet[key];
  var isSel = !!selectedSet[key];
  var actAttrs = actAttrsOf(node);
  var arrow = canExpand
    ? (SHOW_ICON ? '<span class="' + UID + '-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>' : '')
    : '<span class="' + UID + '-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
  var sx = 'margin-left:' + (level * INDENT) + 'px;' + (ROW_H > 0 ? ('height:' + ROW_H + 'px;') : '') + 'border-radius:' + RADIUS + 'px;';
  var lineOn = SHOW_LINE && level > 0;
  var childCls = lineOn ? ' is-child' + (isLast ? ' is-last' : '') : '';
  var nodeLineCls = lineOn ? ' ln' + (isLast ? ' ln-last' : '') : '';
  var railStyle = lineOn ? ' style="--rail-x:' + ((level-1)*INDENT + RAIL) + 'px"' : '';
  var stub = SHOW_LINE && canExpand ? '<i class="' + UID + '-stub"></i>' : '';
  var kids = canExpand && node.children
    ? '<div class="' + UID + '-kids' + (isOpen ? ' is-open' : '') + '" data-kids="' + key + '">' + node.children.map(function(ch, i){ return buildNode(ch, key + '-' + i, level + 1, openSet, selectedSet, i === node.children.length - 1); }).join('') + '</div>'
    : '';
  return '<div class="' + UID + '-node' + nodeLineCls + '"' + railStyle + '>'
    + '<div class="' + UID + '-lbl' + (canExpand && isOpen ? ' is-open' : '') + (isSel ? ' is-sel' : '') + childCls + '" '
    + 'role="treeitem" aria-expanded="' + (canExpand ? isOpen : false) + '" aria-selected="' + (isSel ? 'true' : 'false') + '" id="' + UID + '-node-' + key + '" '
    + 'data-key="' + key + '"' + (canExpand ? ' data-branch="1"' : ' data-leaf="1"')
    + (node.loaded === true ? ' data-loaded="1"' : '') + (node.value != null ? ' data-value="' + escapeHtml(String(node.value)) + '"' : '')
    + actAttrs + ' style="' + sx + '">'
    + arrow${iconEnabled ? " + nodeIcon(node)" : ""} + stub + '<span class="' + UID + '-txt'>' + escapeHtml(node.label) + '</span>'
    + '<span class="' + UID + '-hint"></span></div>' + kids + '</div>';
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
  /* 失败态 → 点击重试 */
  if (retryIfFailed(lbl)) return;
  if (lbl.getAttribute('data-branch') === '1') {
    var kids = el.querySelector('.' + UID + '-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
    var willOpen = !(kids && kids.classList.contains('is-open'));
    setVisible(lbl, willOpen);
    if (willOpen) loadInto(lbl);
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
  /* 懒加载模式：事件委托 —— paintKids 动态子节点天然获得点击能力，无需逐个重绑 */
  el.addEventListener('click', function(e){
    var t = e.target;
    while (t && t !== el) {
      if (t.classList && t.classList.contains(UID + '-lbl')) { activate(t); return; }
      t = t.parentElement;
    }
  });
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
          if (isBranch && !isOpenB) { setVisible(lbl, true); loadInto(lbl); }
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
  /* 默认选中键：首屏即同步 aria-activedescendant */
  var initSel = el.querySelector('.' + UID + '-lbl.is-sel');
  if (initSel) el.setAttribute('aria-activedescendant', initSel.getAttribute('id') || '');
}
var nodes = normalize(data);
if (!nodes.length) { el.innerHTML = '<div class="' + UID + '-empty">' + EMPTY_TEXT + '</div>'; return; }
var openList = EXPAND_LEVEL >= 99 ? allBranchKeys(nodes, '') : openKeysFor(nodes, EXPAND_LEVEL, '', 1);
var openSet = {}; openList.forEach(function(k){ openSet[k] = true; });
var selectedSet = {}; ${JSON.stringify(defaultSelected)}.forEach(function(k){ selectedSet[k] = true; });
el.innerHTML = '<div style="display:flex;flex-direction:column;gap:' + GAP + 'px">' + nodes.map(function(n, i){ return buildNode(n, String(i), 0, openSet, selectedSet, i === nodes.length - 1); }).join('') + '</div>';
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
