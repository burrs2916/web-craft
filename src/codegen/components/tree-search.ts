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
 * tree-search 搜索过滤树 → HTML（与编辑区 TreeSearchRenderer 结构同构）
 *
 * 状态铁律（同 tree）：展开/选中/命中全由**类规则**承载，inline 只给恒定属性。
 *  - `.…-box`         → 搜索框容器
 *  - `.…-lbl.is-hit`  → 命中底色 + 文字色 + 字重
 *  - `.…-kids`/`.is-open` → 展开折叠
 *
 * 过滤规则与编辑区共用数据层同一口径（命中项保留整棵子树 + 父链保留 + 无关分支剪枝）。
 */
/**
 * 搜索树键盘导航运行时（对齐多选树 treeMultipleKeyboardRuntime，2026-10-14 收官同款范式）
 *
 * 容器用 `.${uid}-root`（树本体），刻意**不用**外层 `root`/API 的 `el`——
 * 外层含搜索输入框，若把 keydown 绑在外层，用户打字时方向键/空格会误触树导航。
 * 树本体拿到 tabindex=0 时才接收键盘焦点，打字不冲突。
 *
 * 选中语义：搜索树是单选高亮（is-sel 单一），故 Enter/Space 先清他人 is-sel + aria-selected，
 * 再给当前 lbl 加 is-sel + aria-selected（与静态 interactScript 点击同判据）。
 * 挂 `__tskb` 哨兵防 API poll 重建重复 bind（对齐 `__mtkb`）。
 */
/**
 * 行内转义运行时 helper（复刻 tree-select.ts:220 同款）。
 * ⚠️ 曾漏注入产物：apply/labelHTML/buildNode 调 escapeHtml（小写·运行时），但 codegen 只
 * import 了编译期 escapeHTML（大写·编译期求值），运行时小写 escapeHtml 从没进产物 script →
 * 用户一输入搜索框即 ReferenceError、整个搜索崩（同 tree-select "buildOpt 曾缺 escapeHtml 白屏" 坑）。
 * 静态 interactScript 与 API renderBody 是两套独立 script，两处都必须注入。
 */
const searchEscapeHtml = `function escapeHtml(t){
  return String(t).replace(/[&<>"']/g, function(m){
    return m==='&'?'&amp;':m==='<'?'&lt;':m==='>'?'&gt;':m==='"'?'&quot;':'&#39;';
  });
}`;

function treeSearchKeyboardRuntime(uid: string, container: "tree", lazyEnabled: boolean): string {
  const R = container;
  return `
  function tsVisible(){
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
  function tsSetVisible(lbl, open){
    var kids = ${R}.querySelector('.${uid}-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
    if (kids) kids.classList.toggle('is-open', open);
    lbl.classList.toggle('is-open', open);
    lbl.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  /* 键盘导航挂树本体只绑一次（API poll 重建会重复 bind，哨兵防重复） */
  if (!${R}.__tskb) {
  ${R}.__tskb = true;
  ${R}.addEventListener('keydown', function(e){
    var items = tsVisible();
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
        if (lbl && isBranch && !isOpenB) { tsSetVisible(lbl, true); ${lazyEnabled ? "loadInto(lbl);" : ""} }
        else focusAt(cur + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (lbl && isBranch && isOpenB) tsSetVisible(lbl, false);
        else focusAt(cur - 1);
        break;
      case 'Enter': case ' ':
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        ${lazyEnabled ? "if (retryIfFailed(lbl)) return;" : ""}
        if (fire(lbl)) return;
        ${R}.querySelectorAll('.${uid}-lbl.is-sel').forEach(function(x){ x.classList.remove('is-sel'); x.setAttribute('aria-selected','false'); });
        lbl.classList.add('is-sel');
        lbl.setAttribute('aria-selected', 'true');
        if (isBranch) { var willOpen = !isOpenB; tsSetVisible(lbl, willOpen); ${lazyEnabled ? "if (willOpen) loadInto(lbl);" : ""} }
        break;
    }
  });
  }
`;
}

export const treeSearchCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const s = resolveTreeStyle(c);
  const uid = `tree-sr-${Math.random().toString(36).slice(2, 9)}`;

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
  // 容器是 .-root（tree）；合并进 window.__uid_data —— 否则 apply() 从原始数据重绘会丢掉懒加载子节点
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "tree",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    emitMerge: true,
    onLoaded: `mergeLazyKids(window["__${uid}_data"], key, kids); paintKids(key, kids);`,
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
    showLine: s.showLine === true,
  });
  const noMatchText = String(c.noMatchText ?? "无匹配结果");

  // 连接线几何（lbl 锚定纯 CSS，与 tree.ts / tree-editable.ts 同口径）：
  //   RAIL = 竖轨相对行左缘的 x：子节点父导轨 = 箭头中心（padding-left 6 + 箭头宽 16 的一半 8 = 14）→ 线与图标对齐；indent<14 退化到行左缘；
  //   父节点子女导轨（stub 用）= RAIL。行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确，无运行时测量
  const RAIL = Math.min(14, s.indent);

  const rules = [
    `.${uid}-root{display:flex;flex-direction:column;}`,
    `.${uid}-box{width:100%;box-sizing:border-box;margin-bottom:6px;padding:4px 8px;font-size:${Math.max(11, s.fontSize - 1)}px;color:${s.textColor};background-color:${s.searchBg};border:1px solid ${s.searchBorder};border-radius:${s.radius}px;outline:none;user-select:text;}`,
    `.${uid}-node{display:flex;flex-direction:column;position:relative;}`,
    `.${uid}-lbl{display:flex;align-items:center;gap:4px;padding:3px 6px;user-select:none;position:relative;z-index:1;}`,
    `.${uid}-lbl:not(.is-ro){cursor:pointer;}`,
    `.${uid}-lbl:not(.is-ro):hover{background-color:${s.hoverBg};}`,
    `.${uid}-lbl.is-hit{background-color:${s.hitBg};}`,
    `.${uid}-lbl.is-hit .${uid}-txt{color:${s.hitColor};font-weight:600;}`,
    `.${uid}-lbl.is-sel{background-color:${s.activeBg};}`,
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
    `.${uid}-msg{color:${s.textColor};font-size:${s.fontSize}px;padding:8px;text-align:center;opacity:0.6;}`,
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

  const bodyStyle = cssText({ ...s.outer, display: "flex", flexDirection: "column" });

  /**
   * 命中高亮：把标签里命中关键字的那段包进 `<span class="…-hl">`。
   * 与编辑区「整行命中底色」是两层叠加（行底色 is-hit + 文字段高亮 hl）。
   */
  const labelHtml = (label: string, kw: string): string => {
    if (!kw) return escapeHTML(label);
    const lower = label.toLowerCase();
    let out = "";
    let i = 0;
    for (;;) {
      const at = lower.indexOf(kw, i);
      if (at < 0) {
        out += escapeHTML(label.slice(i));
        break;
      }
      out += escapeHTML(label.slice(i, at));
      out += `<span class="${uid}-hl" style="color:${s.hitColor};font-weight:600">${escapeHTML(label.slice(at, at + kw.length))}</span>`;
      i = at + kw.length;
    }
    return out;
  };

  const buildNode = (
    node: TreeNodeModel,
    key: string,
    level: number,
    openKeys: Set<string>,
    hitKeys: Set<string>,
    kw: string,
    isLast = false,
  ): string => {
    // 节点动作：独占点击（有动作时不连带展开折叠）—— 只输出有值的属性
    // 节点链接（导航栏同款 linkType）：属性烘制单源 nodeLinkOf，与运行时 actAttrsOf 同判据
    const actAttrs = nodeLinkOf(node, linkCtx).attrs;
    const hasChildren = !!(node.children && node.children.length > 0);
    // 懒加载箭头判据（与编辑区 canExpand 同口径）；未配 lazyUrl 时恒等于 hasChildren → 产物零变化
    const canExpand = hasChildren || (lazyEnabled && !node.isLeaf);
    const isOpen = openKeys.has(key);
    // 命中 = 该节点标签本身包含关键字（父链/子树保留但标签未命中的不算命中行）
    const isHit = !!kw && node.label.toLowerCase().includes(kw);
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
        + node.children!.map((child, i) => buildNode(child, `${key}-${i}`, level + 1, openKeys, hitKeys, kw, i === node.children!.length - 1)).join("")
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
      + `<div class="${uid}-lbl${isOpen && canExpand ? " is-open" : ""}${isHit ? " is-hit" : ""}${s.disabled ? " is-ro" : ""}${lblLineCls}" `
      + `role="treeitem" aria-expanded="${canExpand && isOpen ? "true" : "false"}" aria-selected="false" id="${uid}-node-${key}" `
      + `data-key="${key}"${canExpand ? ' data-branch="1"' : ""}`
      // 懒加载 {value} 占位符取值源（未配 lazyUrl 不产出）
      + (lazyEnabled && node.value != null ? ` data-value="${escapeHTML(String(node.value))}"` : "")
      + ` style="${lblSx}"${actAttrs}>`
      + arrow
      // 连接线下行短轨（可展开行才烘；CSS 仅展开态显示 → 折叠态不出线）
      + stub
      // 节点图标（无图标节点 treeIconHtml 返回空串 → 未配图标时零字节差）
      + treeIconHtml(uid, node, s.nodeIconSize, ctx.iconData)
      + `<span class="${uid}-txt">${labelHtml(node.label, kw)}</span>`
      // 懒加载行内提示（加载中/失败重试文案落点；未配 lazyUrl 不产出）
      + (lazyEnabled ? `<span class="${uid}-hint"></span>` : "")
      + `</div>`
      + kids
      + `</div>`;
  };

  /** 编译期用不上搜索（keyword 只能运行时输入）→ 初始渲染等同基础树 */
  const openKeys = new Set<string>(
    expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel),
  );

  const searchBox = `<input class="${uid}-box" type="text" placeholder="${escapeHTML(s.searchPlaceholder)}"${s.disabled ? " disabled" : ""}>`;

  const staticBody = data.length === 0
    ? searchBox + `<div class="${uid}-msg">${escapeHTML(s.emptyText)}</div>`
    : searchBox
      + `<div class="${uid}-root" role="tree" tabindex="0" style="display:flex;flex-direction:column;gap:${s.gap}px">`
      + data.map((n, i) => buildNode(n, String(i), 0, openKeys, new Set(), "", i === data.length - 1)).join("")
      + `</div>`;

  /**
   * 交互脚本：搜索框输入 → 过滤 + 命中高亮 + 自动展开到命中项。
   * 过滤算法与编辑区 filterTreeNodes 同口径（命中整棵子树 / 父链保留 / 无关剪枝）。
   */
  const interactScript = `
<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  ${sharedRuntime}${lazyRuntime}
  var input = root.querySelector('.${uid}-box');
  var tree = root.querySelector('.${uid}-root');
  if (!input || !tree) return;
${searchEscapeHtml}

  /* ── 过滤内核（与编辑区 tableData/tree.filterTreeNodes 同口径） ──
     命中节点 → 保留整棵原子树；自身不命中但后代命中 → 保留为父链（只留命中分支）。 */
  function subtreeMatch(n, kw){ return n.label.toLowerCase().indexOf(kw) >= 0 || (n.children||[]).some(function(c){ return subtreeMatch(c, kw); }); }
  function filter(list, kw){
    var out = [];
    for (var i=0;i<list.length;i++){
      var n = list[i];
      var self = n.label.toLowerCase().indexOf(kw) >= 0;
      var kids = n.children ? filter(n.children, kw) : null;
      if (self) out.push({ label:n.label, value:n.value, icon:n.icon, children:n.children });
      else if (kids && kids.length) out.push({ label:n.label, value:n.value, icon:n.icon, children:kids });
    }
    return out;
  }
  /* 命中键 + 父链键 → 自动展开，保证"命中了看得见" */
  function matchedKeys(list, kw, prefix){
    var keys = [];
    list.forEach(function(n, i){
      var key = prefix + i;
      if (n.label.toLowerCase().indexOf(kw) >= 0) {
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
    if (!kw) return escapeHtml(label);
    var lower = label.toLowerCase(), out = '', i = 0;
    for(;;){
      var at = lower.indexOf(kw, i);
      if (at < 0) { out += escapeHtml(label.slice(i)); break; }
      out += escapeHtml(label.slice(i, at));
      out += '<span class="${uid}-hl" style="color:${s.hitColor};font-weight:600">' + escapeHtml(label.slice(at, at + kw.length)) + '</span>';
      i = at + kw.length;
    }
    return out;
  }
${lazyEnabled
      ? `  /* 懒加载模式：事件委托 —— apply() 重绘 / paintKids 动态子节点都自动覆盖，无需逐个重绑 */
  if (!tree.__lazyBound) {
    tree.__lazyBound = true;
    tree.addEventListener('click', function(e){
      var lbl = e.target.closest ? e.target.closest('.${uid}-lbl') : null;
      if (!lbl || !tree.contains(lbl)) return;
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      // ⚠️ 独占：带动作的节点只执行动作，不连带选中/展开折叠
      if (fire(lbl)) return;
      if (retryIfFailed(lbl)) return;
      tree.querySelectorAll('.${uid}-lbl.is-sel').forEach(function(x){ x.classList.remove('is-sel'); });
      lbl.classList.add('is-sel');
      if (lbl.getAttribute('data-branch') === '1') {
        var key = lbl.getAttribute('data-key');
        var kids = tree.querySelector('.${uid}-kids[data-kids="'+key+'"]');
        if (kids) kids.classList.toggle('is-open');
        lbl.classList.toggle('is-open');
        if (lbl.classList.contains('is-open')) loadInto(lbl);
      }
    });
  }`
      : ""}
  function bindLabels(){
${lazyEnabled
      ? "    /* 懒加载模式：委托已覆盖（见上方 tree.__lazyBound 注册处） */"
      : `    tree.querySelectorAll('.${uid}-lbl').forEach(function(lbl){
      lbl.addEventListener('click', function(e){
        /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
        // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
        if (fire(lbl)) return;
        tree.querySelectorAll('.${uid}-lbl.is-sel').forEach(function(x){ x.classList.remove('is-sel'); });
        lbl.classList.add('is-sel');
        if (lbl.getAttribute('data-branch') === '1') {
          var key = lbl.getAttribute('data-key');
          var kids = tree.querySelector('.${uid}-kids[data-kids="'+key+'"]');
          if (kids) kids.classList.toggle('is-open');
          lbl.classList.toggle('is-open');
        }
      });
    });`}
  }
  function apply(kwRaw){
    var kw = String(kwRaw||'').trim().toLowerCase();
    var ORIG = window["__${uid}_data"];
    if (!kw) {
      tree.innerHTML = ORIG.map(function(n,i){ return window["__${uid}_node"](n, String(i), 0, undefined, undefined, i === ORIG.length - 1); }).join('');
      bindLabels();
      return;
    }
    var list = filter(ORIG, kw);
    if (!list.length) {
      tree.innerHTML = '<div class="${uid}-msg">${escapeHTML(noMatchText)}</div>';
      return;
    }
    var keys = {}; matchedKeys(list, kw, '').forEach(function(k){ keys[k] = true; });
    tree.innerHTML = list.map(function(n,i){ return window["__${uid}_node"](n, String(i), 0, keys, kw, i === list.length - 1); }).join('');
    bindLabels();
  }
  /* 渲染单节点（挂到 window 便于 apply 复用，避免闭包重建） */
  // 连接线几何（与 TS buildNode / 编辑区同口径）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心 14；父节点子女导轨 stub 用）
  var RAIL = Math.min(14, ${s.indent});
  window["__${uid}_node"] = function(node, key, level, openKeys, kw, isLast){
    var hasKids = !!(node.children && node.children.length);
${lazyEnabled ? "    var canExpand = hasKids || (LAZY_ON && !node.isLeaf);" : ""}
    var isOpen = openKeys ? !!openKeys[key] : true;
    var isHit = !!kw && node.label.toLowerCase().indexOf(kw) >= 0;
    var arrow = ${lazyEnabled ? "canExpand" : "hasKids"}
      ? '${s.showIcon ? `<span class="${uid}-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>` : ""}'
      : '<span class="${uid}-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
    var sx = 'margin-left:' + (level * ${s.indent}) + 'px;' + (${s.rowHeight} > 0 ? ('height:' + ${s.rowHeight} + 'px;') : '') + 'border-radius:${s.radius}px;';
    var lineOn = ${s.showLine} && level > 0;
    var childCls = lineOn ? ' is-child' + (isLast ? ' is-last' : '') : '';
    var nodeLineCls = lineOn ? ' ln' + (isLast ? ' ln-last' : '') : '';
    var railStyle = lineOn ? ' style="--rail-x:' + ((level-1)*${s.indent} + RAIL) + 'px"' : '';
    var stub = ${s.showLine} && ${lazyEnabled ? "canExpand" : "hasKids"} ? '<i class="${uid}-stub"></i>' : '';
    var kids = hasKids
      ? '<div class="${uid}-kids' + (isOpen ? ' is-open' : '') + '" data-kids="' + key + '">' + node.children.map(function(ch, i){ return window["__${uid}_node"](ch, key + '-' + i, level + 1, openKeys, kw, i === node.children.length - 1); }).join('') + '</div>'
      : '';
    return '<div class="${uid}-node' + nodeLineCls + '"' + railStyle + '>'
      + '<div class="${uid}-lbl' + (isOpen && ${lazyEnabled ? "canExpand" : "hasKids"} ? ' is-open' : '') + (isHit ? ' is-hit' : '') + childCls + '" data-key="' + key + '"' + (${lazyEnabled ? "canExpand" : "hasKids"} ? ' data-branch="1"' : '')${lazyEnabled ? " + (node.loaded ? ' data-loaded=\"1\"' : '') + (node.value != null ? ' data-value=\"' + escapeHtml(String(node.value)) + '\"' : '')" : ""} + ' style="' + sx + '">'
      + arrow + stub + '<span class="${uid}-txt">' + labelHTML(node.label, kw) + '</span>'${lazyEnabled ? ` + '<span class="${uid}-hint"></span>'` : ""} + '</div>'
      + kids + '</div>';
  };
  window["__${uid}_data"] = ${JSON.stringify(data)};
  input.addEventListener('input', function(e){ apply(e.target.value); });
  bindLabels();
  ${treeSearchKeyboardRuntime(uid, "tree", lazyEnabled)}
  if (${s.disabled}) input.setAttribute('disabled', 'disabled');
})();
</script>`;

  const bodyHTML = `<div id="${uid}" style="${bodyStyle}">${staticBody}</div>`;

  if (!isApi) return `${styleTag}${bodyHTML}${interactScript}`;

  /* ── 接口模式：运行时归一 + 重建后绑定搜索（搜索逻辑与静态一致） ── */
  // 懒加载内核（API 模式容器是 tree；合并进 nodes 防 apply() 重绘丢子节点）
  const lazyRuntimeApi = treeLazyRuntime(uid, {
    container: "tree",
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
var EXPAND_LEVEL = ${expandLevel};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var PLACEHOLDER = ${JSON.stringify(s.searchPlaceholder)};
var UID = ${JSON.stringify(uid)};${iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : ""}
var NO_MATCH = ${JSON.stringify(noMatchText)};

/* normalize / resolveNodeAction2 / fire / actAttrsOf 已收口到 treeActionRuntime 共享片段 */
function allBranchKeys(nodes, prefix){
  var keys = [];
  (nodes || []).forEach(function(n, i){
    var key = prefix + i;
    if (n.children && n.children.length) { keys.push(key); keys = keys.concat(allBranchKeys(n.children, key + '-')); }
  });
  return keys;
}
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
el.innerHTML = '<input class="' + UID + '-box" type="text" placeholder="' + PLACEHOLDER + '" style="width:100%;box-sizing:border-box;margin-bottom:6px;padding:4px 8px;font-size:' + Math.max(11, FONT-1) + 'px;color:${s.textColor};background-color:${s.searchBg};border:1px solid ${s.searchBorder};border-radius:' + RADIUS + 'px;outline:none;">'
  + '<div class="' + UID + '-root" role="tree" tabindex="0" style="display:flex;flex-direction:column;gap:' + GAP + 'px"></div>';
var input = el.querySelector('.'+UID+'-box');
var tree = el.querySelector('.'+UID+'-root');
${searchEscapeHtml}

function filter(list, kw){
  var out = [];
  for (var i=0;i<list.length;i++){
    var n = list[i];
    var self = n.label.toLowerCase().indexOf(kw) >= 0;
    var kids = n.children ? filter(n.children, kw) : null;
    if (self) out.push({ label:n.label, value:n.value, icon:n.icon, children:n.children });
    else if (kids && kids.length) out.push({ label:n.label, value:n.value, icon:n.icon, children:kids });
  }
  return out;
}
function matchedKeys(list, kw, prefix){
  var keys = [];
  list.forEach(function(n, i){
    var key = prefix + i;
    if (n.label.toLowerCase().indexOf(kw) >= 0) {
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
  if (!kw) return escapeHtml(label);
  var lower = label.toLowerCase(), out = '', i = 0;
  for(;;){
    var at = lower.indexOf(kw, i);
    if (at < 0) { out += escapeHtml(label.slice(i)); break; }
    out += escapeHtml(label.slice(i, at));
    out += '<span style="color:${s.hitColor};font-weight:600">' + escapeHtml(label.slice(at, at + kw.length)) + '</span>';
    i = at + kw.length;
  }
  return out;
}
// 连接线几何（与 TS buildNode / 编辑区同口径）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心 14；父节点子女导轨 stub 用）
var RAIL = Math.min(14, INDENT);
function buildNode(node, key, level, openKeys, kw, isLast){
  var hasKids = !!(node.children && node.children.length);
${lazyEnabled ? "  var canExpand = hasKids || (LAZY_ON && !node.isLeaf);" : ""}
  var isOpen = openKeys ? !!openKeys[key] : true;
  var isHit = !!kw && node.label.toLowerCase().indexOf(kw) >= 0;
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
    ? '<div class="' + UID + '-kids' + (isOpen ? ' is-open' : '') + '" data-kids="' + key + '">' + node.children.map(function(ch, i){ return buildNode(ch, key + '-' + i, level + 1, openKeys, kw, i === node.children.length - 1); }).join('') + '</div>'
    : '';
  return '<div class="' + UID + '-node' + nodeLineCls + '"' + railStyle + '>'
    + '<div class="' + UID + '-lbl' + (${K} && isOpen ? ' is-open' : '') + (isHit ? ' is-hit' : '') + childCls + '"'
    + ' role="treeitem" aria-expanded="' + (${K} && isOpen ? 'true' : 'false') + '" aria-selected="false" id="' + UID + '-node-' + key + '"'
    + ' data-key="' + key + '"' + (${K} ? ' data-branch="1"' : '')${lazyEnabled ? "\n    + (node.loaded ? ' data-loaded=\"1\"' : '') + (node.value != null ? ' data-value=\"' + esc(String(node.value)) + '\"' : '')" : ""} + actAttrs + ' style="' + sx + '">'
    + arrow${iconEnabled ? " + nodeIcon(node)" : ""} + stub + '<span class="' + UID + '-txt">' + labelHTML(node.label, kw) + '</span>'${lazyEnabled ? `\n    + '<span class="' + UID + '-hint"></span>'` : ""} + '</div>' + kids + '</div>';
}
${lazyEnabled
      ? `  /* 懒加载模式：事件委托 —— apply() 重绘 / paintKids 动态子节点都自动覆盖，无需逐个重绑 */
  if (!tree.__lazyBound) {
    tree.__lazyBound = true;
    tree.addEventListener('click', function(e){
      var lbl = e.target.closest ? e.target.closest('.'+UID+'-lbl') : null;
      if (!lbl || !tree.contains(lbl)) return;
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      tree.querySelectorAll('.'+UID+'-lbl.is-sel').forEach(function(x){ x.classList.remove('is-sel'); });
      lbl.classList.add('is-sel');
      // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠（与静态/编辑区同判据）
      if (fire(lbl)) return;
      if (retryIfFailed(lbl)) return;
      if (lbl.getAttribute('data-branch')==='1'){
        var key=lbl.getAttribute('data-key');
        var kids=tree.querySelector('.'+UID+'-kids[data-kids="'+key+'"]');
        if(kids) kids.classList.toggle('is-open');
        lbl.classList.toggle('is-open');
        if (lbl.classList.contains('is-open')) loadInto(lbl);
      }
    });
  }`
      : ""}
function bindLabels(){
${lazyEnabled
      ? "  /* 懒加载模式：委托已覆盖（见上方 tree.__lazyBound 注册处） */"
      : `  tree.querySelectorAll('.'+UID+'-lbl').forEach(function(lbl){
    lbl.addEventListener('click', function(e){
      /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
      tree.querySelectorAll('.'+UID+'-lbl.is-sel').forEach(function(x){ x.classList.remove('is-sel'); });
      lbl.classList.add('is-sel');
      // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠（与静态/编辑区同判据）
      if (fire(lbl)) return;
      if (lbl.getAttribute('data-branch')==='1'){
        var key=lbl.getAttribute('data-key');
        var kids=tree.querySelector('.'+UID+'-kids[data-kids="'+key+'"]');
        if(kids) kids.classList.toggle('is-open');
        lbl.classList.toggle('is-open');
      }
    });
  });`}
}
function apply(kwRaw){
  var kw = String(kwRaw||'').trim().toLowerCase();
  if (!kw) {
    var openList = EXPAND_LEVEL >= 99 ? allBranchKeys(nodes,'') : openKeysFor(nodes, EXPAND_LEVEL, '', 1);
    var os = {}; openList.forEach(function(k){ os[k]=true; });
    tree.innerHTML = nodes.map(function(n,i){ return buildNode(n, String(i), 0, os, '', i === nodes.length - 1); }).join('');
    bindLabels();
    return;
  }
  var list = filter(nodes, kw);
  if (!list.length) { tree.innerHTML = '<div class="' + UID + '-msg">' + NO_MATCH + '</div>'; return; }
  var keys = {}; matchedKeys(list, kw, '').forEach(function(k){ keys[k]=true; });
  tree.innerHTML = list.map(function(n,i){ return buildNode(n, String(i), 0, keys, kw, i === list.length - 1); }).join('');
  bindLabels();
}
var nodes = normalize(data);
if (!nodes.length) { tree.innerHTML = '<div class="' + UID + '-msg">' + EMPTY_TEXT + '</div>'; return; }
apply('');
if (input) input.addEventListener('input', function(e){ apply(e.target.value); });
${treeSearchKeyboardRuntime(uid, "tree", lazyEnabled)}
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
