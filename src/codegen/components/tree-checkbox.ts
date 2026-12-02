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
import { treeActionRuntime, nodeLinkOf, treeLazyRuntime, treeWindowRuntime, treeIconCss, treeIconHtml, treeIconJs, treeHasIcon, treeCustomIconMap, type TreeLinkCtx } from "./treeRuntime";

/**
 * tree-checkbox 复选框树 → HTML（与编辑区 TreeCheckboxRenderer 结构同构）
 *
 * 状态铁律（同 tree）：展开/勾选/半选全部由**类规则**承载，inline 只给恒定属性。
 *  - `.…-box`                → 未勾选边框
 *  - `.…-box.is-checked`     → 勾选底色 + 显对勾
 *  - `.…-box.is-half`        → 半选底色 + 显横杠
 *  - `.…-lbl.is-checked`     → 勾选行底色 + 文字变色（2026-10-13 对齐 tree-multiple；hover 不掉底色）
 *  - `.…-kids`/`.is-open`    → 展开折叠
 * 勾选级联算法与编辑区共用数据层 cascadeCheck 的**同一套键路径口径**。
 *
 * 节点动作（与 base/tree-table/tree-visual 同口径）：节点数据配了 href/action 即声明可交互，
 * 点击标签**独占**执行动作（跳转/派发），不连带展开折叠；点击复选框仍只管勾选。
 * 这是树形控件统一的交互契约，复选框树此前漏了这层，导致配了 href 的节点静默失效。
 */
/** 编译期（静态模式）链接属性：单源 nodeLinkOf（导航栏同款 linkType），与运行时 actAttrsOf 同判据 */
function checkboxActAttrs(node: TreeNodeModel, linkCtx: TreeLinkCtx): string {
  return nodeLinkOf(node, linkCtx).attrs;
}

/**
 * 复选框树键盘导航运行时（对齐多选树 treeMultipleKeyboardRuntime，2026-10-14 收官同款范式）
 *
 * 复选框树主键语义：Enter/Space = 级联勾选（复用同作用域的 onBoxClick，与点击复选框盒同判据），
 * 方向键管焦点 + 展开折叠。容器用外层 root(API: el) —— 复选框树无搜索输入框，整棵即树。
 * 挂 `__tckb` 哨兵防 API poll 重建重复 bind（对齐 `__mtkb`）。
 */
function treeCheckboxKeyboardRuntime(uid: string, container: "root" | "el", lazyEnabled: boolean): string {
  const R = container;
  return `
  function tcVisible(){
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
  function tcSetVisible(lbl, open){
    var kids = ${R}.querySelector('.${uid}-kids[data-kids="' + lbl.getAttribute('data-key') + '"]');
    if (kids) kids.classList.toggle('is-open', open);
    lbl.classList.toggle('is-open', open);
    lbl.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  /* 键盘导航挂容器只绑一次（API poll 重建会重复 bind，哨兵防重复） */
  if (!${R}.__tckb) {
  ${R}.__tckb = true;
  ${R}.addEventListener('keydown', function(e){
    var items = tcVisible();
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
        if (lbl && isBranch && !isOpenB) { tcSetVisible(lbl, true); ${lazyEnabled ? "loadInto(lbl);" : ""} }
        else focusAt(cur + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (lbl && isBranch && isOpenB) tcSetVisible(lbl, false);
        else focusAt(cur - 1);
        break;
      case 'Enter': case ' ':
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        ${lazyEnabled ? "if (retryIfFailed(lbl)) return;" : ""}
        /* 复选框树主键语义：Enter/Space = 级联勾选（复用 onBoxClick，与点击复选框盒同判据） */
        var box = lbl.querySelector('.${uid}-box');
        if (box) onBoxClick(box, e);
        break;
    }
  });
  }
`;
}

export const treeCheckboxCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const s = resolveTreeStyle(c);
  const uid = `tree-cb-${Math.random().toString(36).slice(2, 9)}`;

  // 虚拟滚动（2026-10-20 下沉为渲染层能力）：virtual:true 时走 treeWindowRuntime 窗口化，
  // 级联勾选改键映射（CHECK 集合 + KIDS 索引 + stateOf 递归推导）—— 与现有 DOM 级联行为等价且不依赖 DOM 渲染。
  // 非虚拟态：virtual=false → 以下三行恒为 false/原值，产物逐字节不变。
  const virtual = c.virtual === true;
  const vRowH = s.virtualRowHeight;
  const overscan = Math.max(0, Number(c.overscan ?? 3));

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
  const defaultChecked = String(c.defaultCheckedKeys ?? "")
    .split(",").map((k) => k.trim()).filter(Boolean);
  const openNewTab = c.openNewTab === true;
  const linkCtx = { openNewTab, preview: ctx.preview, pages: ctx.scene?.views ?? [] };
  const sharedRuntime = treeActionRuntime(linkCtx, buildTreeFieldMap(c));
  // 连接线几何（复选框树专用口径，与 tree.ts 基础树不同）：
  //   复选框树行首是复选框（box）而非箭头 → 竖轨/stub 必须走复选框左缘列（= lbl padding-left 6 = PAD），
  //   不能走盒中心（6 + 盒总宽(checkSize+2 边框)的一半）：盒中心会被 stub 穿透（未勾选时盒内透明 → 线从盒里伸出来），
  //   且中心随 checkSize 漂移；左缘列与 checkSize 无关，恒与盒左边框重合（z-index:-1 被 border 遮住 → 沿盒左缘下行）
  //   RAIL = 竖轨相对行左缘的 x = PAD；indent<PAD 退化到行左缘；
  //   父节点子女导轨（stub 用）= RAIL。行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确，无运行时测量
  const PAD = 6;
  const RAIL = Math.min(PAD, s.indent);
  // 懒加载内核（lazyUrl 为空 → 空串；配了才产出，未配时产物与接入前逐字节一致）
  // paintKids 行前缀 = 复选框盒子（静态模式无 boxHTML 函数，烘成本字面量）
  const boxRowPrefix = `'<span class="${uid}-box"><span class="${uid}-tick"><svg width="${s.checkSize * 0.8}" height="${s.checkSize * 0.8}" viewBox="0 0 24 24"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="#fff"/></svg></span><span class="${uid}-dash"><svg width="${s.checkSize * 0.8}" height="${s.checkSize * 0.8}" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="2" fill="#fff"/></svg></span></span>'`;
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    rowPrefix: boxRowPrefix,
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
    showLine: s.showLine === true,
    // 复选框树专用导轨：懒加载子节点与静态 buildNode 同走复选框左缘列（PAD），不走盒中心
    rail: PAD,
  });

  const rules = [
    `.${uid}-node{display:flex;flex-direction:column;position:relative;}`,
    `.${uid}-lbl{display:flex;align-items:center;gap:4px;padding:3px ${PAD}px;user-select:none;position:relative;z-index:1;}`,
    `.${uid}-lbl:not(.is-ro){cursor:pointer;}`,
    `.${uid}-lbl:not(.is-ro):hover{background-color:${s.hoverBg};}`,
    `.${uid}-lbl.is-half{background-color:${s.halfBg};}`,
    // 勾选行视觉（2026-10-13 对齐 tree-multiple）：全勾行底色 + 文字变色，状态只走类规则
    `.${uid}-lbl.is-checked{background-color:${s.activeBg};}`,
    `.${uid}-lbl.is-checked .${uid}-txt{color:${s.activeColor};}`,
    // hover 特异性修正：勾选/半选行 hover 不掉底色（编辑端 & 发布端同口径）
    `.${uid}-lbl.is-checked:not(.is-ro):hover{background-color:${s.activeBg};}`,
    `.${uid}-lbl.is-half:not(.is-ro):hover{background-color:${s.halfBg};}`,
    // 复选框：未勾 / 勾选 / 半选三态
    `.${uid}-box{flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;width:${s.checkSize}px;height:${s.checkSize}px;border-radius:2px;border:1px solid ${s.checkBorder};background:transparent;cursor:pointer;line-height:0;}`,
    `.${uid}-box.is-checked{background-color:${s.checkActive};border-color:${s.checkActive};}`,
    `.${uid}-box.is-half{background-color:${s.checkIndeterminate};border-color:${s.checkIndeterminate};}`,
    `.${uid}-box .${uid}-tick{display:none;}`,
    `.${uid}-box.is-checked .${uid}-tick{display:inline-flex;}`,
    `.${uid}-box .${uid}-dash{display:none;}`,
    `.${uid}-box.is-half .${uid}-dash{display:inline-flex;}`,
    `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.2s;transform:rotate(0deg);}`,
    `.${uid}-lbl.is-open .${uid}-arrow{transform:rotate(90deg);}`,
    `.${uid}-leaf{flex-shrink:0;line-height:0;color:${s.leafIconColor};margin-left:5px;}`,
    `.${uid}-txt{font-size:${s.fontSize}px;color:${s.textColor};line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
    `.${uid}-kids{display:none;flex-direction:column;gap:${s.gap}px;}`,
    `.${uid}-kids.is-open{display:flex;}`,
    // 连接线（showLine）几何：竖轨锚 .node.ln（覆盖整棵子树）、横 tick 锚 .lbl.is-child、父节点下行短轨 .stub（Ant/Element 同款）。
    //  · .node.ln::before 竖轨：left=var(--rail-x)（内联 =(level-1)*indent+RAIL，按深度递进）；top:-gap、
    //    非末 height:calc(100%+gap) 跨过兄弟间隙、覆盖整棵子树；末段(.ln-last) height:calc(50%+gap) → 精确收在自身行心，节点下方永不出线
    //  · .lbl.is-child::after 横 tick：left=RAIL-indent、top:50%（行心）、width=indent+PAD-RAIL → 父导轨经本行左缘连到复选框左缘（比基础树多跨一段 lbl 左缘→盒左缘）
    //  · .stub 父节点下行短轨：left=RAIL（= 子女导轨相对父行左缘的 x）、top:50%;height:50% → 父行心→父行底，仅 .is-open 显示
    //  位置全用行盒 %/calc → rowHeight=0（自动行高）亦精确；无 --half/--parent-rail 运行时变量
    `.${uid}-stub{display:none;position:absolute;left:${RAIL}px;top:50%;height:50%;width:1px;background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
    `.${uid}-lbl.is-open .${uid}-stub{display:block;}`,
    `.${uid}-node.ln::before{content:'';position:absolute;left:var(--rail-x);top:${-s.gap}px;width:1px;height:calc(100% + ${s.gap}px);background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
    `.${uid}-node.ln.ln-last::before{height:calc(50% + ${s.gap}px);}`,
    `.${uid}-lbl.is-child::after{content:'';position:absolute;left:${RAIL - s.indent}px;top:50%;width:${s.indent + PAD - RAIL}px;height:1px;background-color:${s.lineColor};pointer-events:none;z-index:-1;}`,
    `.${uid}-empty{color:${s.textColor};font-size:${s.fontSize}px;padding:8px;text-align:center;opacity:0.6;}`,
    // 虚拟滚动：行高固定（窗口化按独立行渲染；连接线不可用由 schema hidden 保证；此规则仅 virtual 态生效）
    ...(virtual ? [`.${uid}-lbl{height:${vRowH}px;box-sizing:border-box;}`] : []),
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

  /** 复选框三态 HTML（is-checked / is-half 两个类承载勾选与半选，tick/dash 显隐走类规则） */
  const boxHtml = (isChecked: boolean, isHalf: boolean): string => {
    const cls = `${uid}-box${isChecked ? " is-checked" : isHalf ? " is-half" : ""}`;
    const tick = `<span class="${uid}-tick"><svg width="${s.checkSize * 0.8}" height="${s.checkSize * 0.8}" viewBox="0 0 24 24"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="#fff"/></svg></span>`;
    const dash = `<span class="${uid}-dash"><svg width="${s.checkSize * 0.8}" height="${s.checkSize * 0.8}" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="2" fill="#fff"/></svg></span>`;
    return `<span class="${cls}">${tick}${dash}</span>`;
  };

  const buildNode = (
    node: TreeNodeModel,
    key: string,
    level: number,
    openKeys: Set<string>,
    checked: Set<string>,
    isLast = false,
  ): string => {
    const hasChildren = !!(node.children && node.children.length > 0);
    // 懒加载箭头判据（与编辑区 canExpand 同口径）；未配 lazyUrl 时恒等于 hasChildren → 产物零变化
    const canExpand = hasChildren || (lazyEnabled && !node.isLeaf);
    const isOpen = openKeys.has(key);
    const isChecked = checked.has(key);
    // 半选：自身未勾但有后代被勾
    const isHalf = !isChecked && [...checked].some((k) => k.startsWith(`${key}-`));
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
        + node.children!.map((child, i) => buildNode(child, `${key}-${i}`, level + 1, openKeys, checked, i === node.children!.length - 1)).join("")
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
    const actAttrs = checkboxActAttrs(node, linkCtx);
    return `<div class="${uid}-node${nodeLineCls}"${railStyle}>`
      + `<div class="${uid}-lbl${isOpen && canExpand ? " is-open" : ""}${isChecked ? " is-checked" : ""}${isHalf ? " is-half" : ""}${s.disabled ? " is-ro" : ""}${lblLineCls}" `
      + `role="treeitem" aria-expanded="${canExpand && isOpen ? "true" : "false"}" aria-selected="${isChecked}" id="${uid}-node-${key}" `
      + `data-key="${key}"${canExpand ? ' data-branch="1"' : ""}${actAttrs} style="${lblSx}">`
      + boxHtml(isChecked, isHalf)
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
  const checkedSet = new Set<string>(defaultChecked);

  // 虚拟态：静态不留全量 HTML，脚本立即窗口化首渲（与 tree-menu 同范式）
  const staticBody = virtual
    ? ""
    : (data.length === 0
      ? `<div class="${uid}-empty">${escapeHTML(s.emptyText)}</div>`
      : `<div style="display:flex;flex-direction:column;gap:${s.gap}px">`
        + data.map((n, i) => buildNode(n, String(i), 0, openKeys, checkedSet, i === data.length - 1)).join("")
        + `</div>`);

  /* ── 虚拟滚动运行时段（virtual=false 时空串 → 产物与接入前逐字节一致）──
   * 级联勾选从 DOM 类承载改为键映射（CHECK 集合 + KIDS 索引 + stateOf 递归推导），
   * 与现有交互脚本的 descendants + updateAncestors 行为等价，且不依赖 DOM 渲染（窗口化后 DOM 只有切片内行）。
   * 点击/键盘交互都走 cbRender（整窗重绘），状态从 CHECK 推导，零 DOM 状态依赖。
   * ⚠️ 首版虚拟态暂不支持懒加载（懒加载 + 窗口化组合留待后续打磨）。 */
  const cbVirtualRuntime = virtual ? `
/* ── 虚拟滚动：行模型 + 窗口化内核 + 键映射级联 + 键盘导航（复选框树专用） ── */
var VIRTUAL = true;
var ROW_H = ${vRowH};
var OVERSCAN = ${overscan};
var CUR_ROWS = [];
var HS = [];
var UID = ${JSON.stringify(uid)};
var INDENT = ${s.indent};
var RADIUS = ${s.radius};
var DISABLED = ${s.disabled};
var SHOW_ICON = ${s.showIcon};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var CHECK_SIZE = ${s.checkSize};
/* 勾选/半选集合 + 键映射索引（跨 poll 驻留，避免接口轮询清掉用户勾选/展开） */
var CHECK = root.__cbCheck || (root.__cbCheck = {});
var EXPAND = root.__cbExpand || (root.__cbExpand = []);
var KIDS = {};
var FOCUS = '';
var EMPTY_HTML = '<div class="' + UID + '-empty">' + EMPTY_TEXT + '</div>';
var TICK = '<svg width="' + (CHECK_SIZE*0.8) + '" height="' + (CHECK_SIZE*0.8) + '" viewBox="0 0 24 24"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="#fff"/></svg>';
var DASH = '<svg width="' + (CHECK_SIZE*0.8) + '" height="' + (CHECK_SIZE*0.8) + '" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="2" fill="#fff"/></svg>';
/* 运行时转义（dataLoader 只在 API 模式注入 escapeHtml；静态虚拟段走独立 IIFE 无 dataLoader，
   故此处自包含一份，与 tree-select/tree-search 同范式，避免静态虚拟打开即 ReferenceError 白屏） */
function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, function(m){
    return m==='&'?'&amp;':m==='<'?'&lt;':m==='>'?'&gt;':m==='"'?'&quot;':'&#39;';
  });
}
var ICON_ON = ${iconEnabled};
${iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : ""}
if (!root.__cbSeed) {
  root.__cbSeed = true;
  EXPAND = root.__cbExpand = ${JSON.stringify([...openKeys])};
  ${defaultChecked.map((k) => `CHECK[${JSON.stringify(k)}] = true;`).join("\n  ")}
}
function cbBuildKids(nodes, prefix){
  nodes = nodes || [];
  for (var i = 0; i < nodes.length; i++){
    var k = prefix + i, n = nodes[i];
    KIDS[k] = [];
    (n.children || []).forEach(function(c, ci){ KIDS[k].push(k + '-' + ci); });
    if (n.children && n.children.length) cbBuildKids(n.children, k + '-');
  }
}
function descendantsKeys(key){
  var out = [];
  (KIDS[key] || []).forEach(function(k){ out.push(k); out = out.concat(descendantsKeys(k)); });
  return out;
}
/* 节点勾选态：纯键映射递归推导（等价于 DOM 版 updateAncestors 的直接子盒扫描） */
function stateOf(key){
  var kids = KIDS[key] || [];
  if (!kids.length) return CHECK[key] ? 'on' : 'off';
  var all = true, some = false;
  for (var i = 0; i < kids.length; i++){
    var st = stateOf(kids[i]);
    if (st !== 'on') all = false;
    if (st !== 'off') some = true;
  }
  if (all) return 'on';
  if (some) return 'half';
  return 'off';
}
function cbBoxHtml(state){
  var cls = UID + '-box' + (state === 'on' ? ' is-checked' : (state === 'half' ? ' is-half' : ''));
  return '<span class="' + cls + '">' + TICK + DASH + '</span>';
}
/* 级联勾选：勾父铺满全部后代、取消清空全部后代（与 cascadeCheck 同口径），只维护 CHECK 集合 */
function toggleCheck(key, want){
  var keys = [key].concat(descendantsKeys(key));
  keys.forEach(function(k){ if (want) CHECK[k] = true; else delete CHECK[k]; });
}
function toggleExpand(key){
  var at = EXPAND.indexOf(key);
  if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(key);
}
function flattenCb(nodes, prefix, level, out){
  out = out || [];
  nodes = nodes || [];
  for (var i = 0; i < nodes.length; i++){
    var n = nodes[i], key = prefix + i;
    var hasKids = !!(n.children && n.children.length);
    var isOpen = EXPAND.indexOf(key) >= 0;
    out.push({ node: n, key: key, level: level, hasKids: hasKids, canExpand: hasKids, isOpen: isOpen });
    if (hasKids && isOpen) flattenCb(n.children, key + '-', level + 1, out);
  }
  return out;
}
function cbRowHtml(node, key, level, hasKids, canExpand, isOpen){
  var st = stateOf(key);
  var box = cbBoxHtml(st);
  var arrow = canExpand
    ? (SHOW_ICON ? '<span class="' + UID + '-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>' : '')
    : '<span class="' + UID + '-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
  var icon = ICON_ON ? nodeIcon(node) : '';
  var sx = 'margin-left:' + (level * INDENT) + 'px;height:' + ROW_H + 'px;box-sizing:border-box;border-radius:' + RADIUS + 'px;';
  var cls = UID + '-lbl' + (canExpand && isOpen ? ' is-open' : '') + (st === 'on' ? ' is-checked' : '') + (st === 'half' ? ' is-half' : '') + (DISABLED ? ' is-ro' : '');
  return '<div class="' + cls + '" role="treeitem" aria-expanded="' + (canExpand && isOpen ? 'true' : 'false') + '" aria-selected="' + (st === 'on' ? 'true' : 'false') + '" id="' + UID + '-node-' + key + '" data-key="' + key + '"' + (canExpand ? ' data-branch="1"' : '') + actAttrsOf(node) + ' style="' + sx + '">'
    + box + arrow + icon + '<span class="' + UID + '-txt">' + escapeHtml(node.label) + '</span></div>';
}
function buildRowCb(r){ return cbRowHtml(r.node, r.key, r.level, r.hasKids, r.canExpand, r.isOpen); }
${treeWindowRuntime({ scrollVar: "root", bodyVar: "root", buildRowFn: "buildRowCb", emptyHtml: "EMPTY_HTML", afterPaint: "cbPaint();" })}
function cbPaint(){}
function cbRender(nodes){
  if (!nodes || !nodes.length){ root.innerHTML = EMPTY_HTML; return; }
  cbBuildKids(nodes, '');
  CUR_ROWS = flattenCb(nodes, '', 0);
  HS = []; for (var i = 0; i < CUR_ROWS.length; i++) HS.push(ROW_H);
  __wMeasure(); paintRows();
}
function cbOnBox(key){
  if (DISABLED) return;
  var want = stateOf(key) !== 'on';
  toggleCheck(key, want);
  cbRender(CB_TREE != null ? CB_TREE : (root.__tree || []));
}
function cbOnLbl(key){
  if (DISABLED) return;
  toggleExpand(key);
  cbRender(CB_TREE != null ? CB_TREE : (root.__tree || []));
}
/* 虚拟态点选：容器级事件委托（窗口化后逐行重绑会丢监听，统一在 root 上委托）。
 * box → 级联勾选；lbl 其余区 → 展开折叠（带动作节点独占 fire，与静态模式一致）；哨兵防 API poll 重建重复 bind */
if (!root.__cbclick) {
  root.__cbclick = true;
  root.addEventListener('click', function(e){
    if (DISABLED) return;
    var box = e.target.closest('.' + UID + '-box');
    if (box) {
      var bl = box.closest('.' + UID + '-lbl');
      if (bl) cbOnBox(bl.getAttribute('data-key'));
      return;
    }
    var l = e.target.closest('.' + UID + '-lbl');
    if (l) {
      /* 独占：带动作的节点只执行动作，不连带展开折叠（与静态模式一致） */
      if (fire(l)) return;
      cbOnLbl(l.getAttribute('data-key'));
    }
  });
}
/* 键盘导航（CUR_ROWS 模型，方向键移焦点 + Enter/Space 级联勾选 + 箭头展开折叠；哨兵防 API poll 重建重复 bind） */
if (!root.__cbkb) {
  root.__cbkb = true;
  root.addEventListener('keydown', function(e){
    if (DISABLED) return;
    var cur = -1;
    for (var i = 0; i < CUR_ROWS.length; i++){ if (CUR_ROWS[i].key === FOCUS) cur = i; }
    var clamp = function(n){ return Math.max(0, Math.min(CUR_ROWS.length - 1, n)); };
    var focusAt = function(n){
      var idx = clamp(n);
      var r = CUR_ROWS[idx];
      if (!r) return;
      FOCUS = r.key;
      root.setAttribute('aria-activedescendant', UID + '-node-' + r.key);
      var off = idx * ROW_H;
      if (off < root.scrollTop) root.scrollTop = off;
      else if (off + ROW_H > root.scrollTop + root.clientHeight) root.scrollTop = off + ROW_H - root.clientHeight;
    };
    var r = cur >= 0 ? CUR_ROWS[cur] : null;
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); focusAt(cur + 1); break;
      case 'ArrowUp': e.preventDefault(); focusAt(cur - 1); break;
      case 'ArrowRight':
        e.preventDefault();
        if (r && r.hasKids && !r.isOpen) cbOnLbl(r.key);
        else focusAt(cur + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (r && r.hasKids && r.isOpen) cbOnLbl(r.key);
        else focusAt(cur - 1);
        break;
      case 'Enter': case ' ':
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        cbOnBox(CUR_ROWS[cur].key);
        break;
    }
  });
}
var CB_TREE = ${isApi ? "null" : JSON.stringify(data)};
` : "";

  /* 虚拟态静态脚本：根容器 + 共享运行时 + 虚拟运行时 + 首渲 */
  const staticVirtualRuntime = `
<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
${sharedRuntime}
${cbVirtualRuntime}
  cbRender(CB_TREE);
})();
</script>`;

  /** 交互脚本：点击复选框 → 级联勾选 + 半选态更新（只切类，不改 inline）；virtual 态不使用（改用 staticVirtualRuntime） */
  const interactScript = `
<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  if (${s.disabled}) return;
${sharedRuntime}${lazyRuntime}
  function keysOf(node){ var out=[]; (function walk(n){ (n.children||[]).forEach(function(c,i){ out.push(i); }); })(node); return out; }
  /* 后代键：按 data-kids 结构遍历，勾父铺满 / 取消清空（与编辑区 cascadeCheck 同口径） */
  function descendants(key){
    var out=[];
    var stack=[key];
    while(stack.length){
      var cur=stack.pop();
      root.querySelectorAll('.${uid}-kids[data-kids="'+cur+'"] .${uid}-lbl').forEach(function(l){
        var k=l.getAttribute('data-key');
        if(out.indexOf(k)<0){ out.push(k); stack.push(k); }
      });
    }
    return out;
  }
  function setBox(lbl, state){ // state: 'on' | 'off' | 'half'
    var box=lbl.querySelector('.${uid}-box');
    if(!box) return;
    box.classList.remove('is-checked','is-half');
    if(state==='on') box.classList.add('is-checked');
    else if(state==='half') box.classList.add('is-half');
    lbl.classList.toggle('is-checked', state==='on');
    lbl.classList.toggle('is-half', state==='half');
  }
  function isChecked(lbl){ var b=lbl.querySelector('.${uid}-box'); return b && b.classList.contains('is-checked'); }
  function hasCheckedDesc(k){ return root.querySelectorAll('.${uid}-kids[data-kids="'+k+'"] .${uid}-box.is-checked, .${uid}-kids[data-kids="'+k+'"] .${uid}-box.is-half').length>0; }
  function updateAncestors(key){
    var parts=key.split('-');
    for(var i=parts.length-1;i>0;i--){
      var p=parts.slice(0,i).join('-');
      var plbl=root.querySelector('.${uid}-lbl[data-key="'+p+'"]');
      if(!plbl) break;
      var kidsBox=root.querySelectorAll('.${uid}-kids[data-kids="'+p+'"] > .${uid}-node > .${uid}-lbl .${uid}-box');
      if(!kidsBox.length) continue;
      var all=[].every.call(kidsBox,function(b){return b.classList.contains('is-checked');});
      var some=[].some.call(kidsBox,function(b){return b.classList.contains('is-checked')||b.classList.contains('is-half');});
      setBox(plbl, all?'on':(some?'half':'off'));
    }
  }
  function onBoxClick(box, e){
    e.stopPropagation();
    var lbl=box.closest('.'+'${uid}'+'-lbl');
    if(!lbl) return;
    var key=lbl.getAttribute('data-key');
    var want=!isChecked(lbl);
    setBox(lbl, want?'on':'off');
    descendants(key).forEach(function(k){
      var kd=root.querySelector('.${uid}-lbl[data-key="'+k+'"]');
      if(kd) setBox(kd, want?'on':'off');
    });
    updateAncestors(key);
  }
  function onLblClick(lbl, e){
    if(e.target.closest('.'+'${uid}'+'-box')) return;
    /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
    // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠（与 base/tree-table/tree-visual 同口径）
    if (fire(lbl)) return;
${lazyEnabled ? "    if (retryIfFailed(lbl)) return;" : ""}
    if(lbl.getAttribute('data-branch')==='1'){
      var key=lbl.getAttribute('data-key');
      var kids=root.querySelector('.${uid}-kids[data-kids="'+key+'"]');
      if(kids) kids.classList.toggle('is-open');
      lbl.classList.toggle('is-open');
${lazyEnabled ? "      if (lbl.classList.contains('is-open')) loadInto(lbl);" : ""}
    }
  }
${lazyEnabled
      ? `  /* 懒加载模式：事件委托 —— paintKids 动态子节点（含复选框）天然获得点击能力，无需逐个重绑 */
  root.addEventListener('click', function(e){
    var box=e.target.closest('.'+'${uid}'+'-box');
    if(box && root.contains(box)){ onBoxClick(box, e); return; }
    var lbl=e.target.closest('.'+'${uid}'+'-lbl');
    if(lbl && root.contains(lbl)) onLblClick(lbl, e);
  });`
      : `  root.querySelectorAll('.${uid}-box').forEach(function(box){
    box.addEventListener('click', function(e){
      onBoxClick(box, e);
    });
  });
  root.querySelectorAll('.${uid}-lbl').forEach(function(lbl){
    lbl.addEventListener('click', function(e){
      onLblClick(lbl, e);
    });
  });`}
${treeCheckboxKeyboardRuntime(uid, "root", lazyEnabled)}
})();
</script>`;

  const bodyHTML = `<div id="${uid}" role="tree" tabindex="0" style="${bodyStyle}">${staticBody}</div>`;

  if (!isApi) return `${styleTag}${bodyHTML}${virtual ? staticVirtualRuntime : interactScript}`;

  /* ── 接口模式：运行时归一 + 重建，复用同一套类规则与勾选交互 ── */
  // 懒加载内核（API 模式容器是 el；合并进 nodes 防 poll 重绘丢子节点；行前缀复用 boxHTML）
  const lazyRuntimeApi = treeLazyRuntime(uid, {
    container: "el",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    rowPrefix: "boxHTML(false, false)",
    emitMerge: true,
    onLoaded: "mergeLazyKids(nodes, key, kids); paintKids(key, kids);",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
    showLine: s.showLine === true,
    // 复选框树专用导轨：懒加载子节点与接口 buildNode 同走复选框左缘列（PAD），不走盒中心
    rail: PAD,
  });
  // JS 侧 buildNode 的展开判据标识符（未配 lazyUrl 时恒为 hasKids → 产物逐字节一致）
  const K = lazyEnabled ? "canExpand" : "hasKids";
  const renderBodyNonVirtual = `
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
var CHECK_SIZE = ${s.checkSize};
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
function boxHTML(isChecked, isHalf){
  var cls = UID + '-box' + (isChecked ? ' is-checked' : (isHalf ? ' is-half' : ''));
  var tick = '<span class="' + UID + '-tick"><svg width="' + (CHECK_SIZE*0.8) + '" height="' + (CHECK_SIZE*0.8) + '" viewBox="0 0 24 24"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="#fff"/></svg></span>';
  var dash = '<span class="' + UID + '-dash"><svg width="' + (CHECK_SIZE*0.8) + '" height="' + (CHECK_SIZE*0.8) + '" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="2" fill="#fff"/></svg></span>';
  return '<span class="' + cls + '">' + tick + dash + '</span>';
}
// 连接线几何（与 TS buildNode / 编辑区同口径，复选框树专用）：RAIL=竖轨相对行左缘的 x = 复选框左缘（lbl padding-left 6），非盒中心（防 stub 穿透盒体）
var RAIL = Math.min(6, INDENT);
function buildNode(node, key, level, openSet, checkedSet, isLast){
  var hasKids = !!(node.children && node.children.length);
${lazyEnabled ? "  var canExpand = hasKids || (LAZY_ON && !node.isLeaf);" : ""}
  var isOpen = !!openSet[key];
  var isChecked = !!checkedSet[key];
  var isHalf = false;
  if(!isChecked){ Object.keys(checkedSet).forEach(function(k){ if(k.indexOf(key + '-')===0) isHalf=true; }); }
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
    ? '<div class="' + UID + '-kids' + (isOpen ? ' is-open' : '') + '" data-kids="' + key + '">' + node.children.map(function(ch, i){ return buildNode(ch, key + '-' + i, level + 1, openSet, checkedSet, i === node.children.length - 1); }).join('') + '</div>'
    : '';
  return '<div class="' + UID + '-node' + nodeLineCls + '"' + railStyle + '>'
    + '<div class="' + UID + '-lbl' + (${K} && isOpen ? ' is-open' : '') + (isChecked ? ' is-checked' : '') + (isHalf ? ' is-half' : '') + (DISABLED ? ' is-ro' : '') + childCls + '"'
    + ' role="treeitem" aria-expanded="' + (${K} && isOpen ? 'true' : 'false') + '" aria-selected="' + (isChecked ? 'true' : 'false') + '" id="' + UID + '-node-' + key + '"'
    + ' data-key="' + key + '"' + (${K} ? ' data-branch="1"' : '') + actAttrsOf(node) + ' style="' + sx + '">'
    + boxHTML(isChecked, isHalf)
    + arrow${iconEnabled ? " + nodeIcon(node)" : ""} + stub + '<span class="' + UID + '-txt">' + escapeHtml(node.label) + '</span>'${lazyEnabled ? "\n    + '<span class=\"' + UID + '-hint\"></span>'" : ""} + '</div>'
    + kids + '</div>';
}
function onBoxClick(box, e){
  e.stopPropagation();
  var lbl=box.closest('.'+UID+'-lbl'); if(!lbl) return;
  var key=lbl.getAttribute('data-key');
  var b=lbl.querySelector('.'+UID+'-box');
  var want=!(b && b.classList.contains('is-checked'));
  b.classList.toggle('is-checked', want);
  b.classList.remove('is-half'); lbl.classList.remove('is-half'); lbl.classList.toggle('is-checked', want);
  /* 级联：铺满/清空全部后代 */
  var stack=[key];
  while(stack.length){
    var cur=stack.pop();
    el.querySelectorAll('.'+UID+'-kids[data-kids="'+cur+'"] .'+UID+'-lbl').forEach(function(l){
      var k=l.getAttribute('data-key'); if(k){
        var kb=l.querySelector('.'+UID+'-box');
        if(kb){ kb.classList.toggle('is-checked', want); kb.classList.remove('is-half'); l.classList.remove('is-half'); }
        stack.push(k);
      }
    });
  }
  /* 向上更新半选态 */
  var parts=key.split('-');
  for(var i=parts.length-1;i>0;i--){
    var p=parts.slice(0,i).join('-');
    var plbl=el.querySelector('.'+UID+'-lbl[data-key="'+p+'"]'); if(!plbl) break;
    var boxes=el.querySelectorAll('.'+UID+'-kids[data-kids="'+p+'"] > .'+UID+'-node > .'+UID+'-lbl .'+UID+'-box');
    if(!boxes.length) continue;
    var all=true, some=false;
    [].forEach.call(boxes,function(x){ var c=x.classList.contains('is-checked'); if(!c) all=false; if(c||x.classList.contains('is-half')) some=true; });
    var pb=plbl.querySelector('.'+UID+'-box');
    if(!pb) continue;
    pb.classList.remove('is-checked','is-half'); plbl.classList.remove('is-half');
    if(all) pb.classList.add('is-checked');
    else if(some){ pb.classList.add('is-half'); plbl.classList.add('is-half'); }
    plbl.classList.toggle('is-checked', all);
  }
}
function onLblClick(lbl, e){
  if(e.target.closest('.'+UID+'-box')) return;
  /* 不 stopPropagation：native click 冒泡到组件根，事件 tab 的 onClick 绑定才收得到 */
  // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠（与静态模式一致）
  if (fire(lbl)) return;
${lazyEnabled ? "  if (retryIfFailed(lbl)) return;" : ""}
  if(lbl.getAttribute('data-branch')==='1'){
    var key=lbl.getAttribute('data-key');
    var kids=el.querySelector('.'+UID+'-kids[data-kids="'+key+'"]');
    if(kids) kids.classList.toggle('is-open');
    lbl.classList.toggle('is-open');
${lazyEnabled ? "    if (lbl.classList.contains('is-open')) loadInto(lbl);" : ""}
  }
}
function bind(){
  if (DISABLED) return;
${lazyEnabled
      ? `  /* 懒加载模式：事件委托 —— paintKids 动态子节点（含复选框）天然获得点击能力，无需逐个重绑 */
  el.addEventListener('click', function(e){
    var box=e.target.closest('.'+UID+'-box');
    if(box && el.contains(box)){ onBoxClick(box, e); return; }
    var lbl=e.target.closest('.'+UID+'-lbl');
    if(lbl && el.contains(lbl)) onLblClick(lbl, e);
  });`
      : `  el.querySelectorAll('.' + UID + '-box').forEach(function(box){
    box.addEventListener('click', function(e){
      onBoxClick(box, e);
    });
  });
  el.querySelectorAll('.' + UID + '-lbl').forEach(function(lbl){
    lbl.addEventListener('click', function(e){
      onLblClick(lbl, e);
    });
  });`}
${treeCheckboxKeyboardRuntime(uid, "el", lazyEnabled)}
}
var nodes = normalize(data);
if (!nodes.length) { el.innerHTML = '<div class="' + UID + '-empty">' + EMPTY_TEXT + '</div>'; return; }
var openList = EXPAND_LEVEL >= 99 ? allBranchKeys(nodes, '') : openKeysFor(nodes, EXPAND_LEVEL, '', 1);
var openSet = {}; openList.forEach(function(k){ openSet[k] = true; });
var checkedSet = {}; ${JSON.stringify(defaultChecked)}.forEach(function(k){ checkedSet[k] = true; });
el.innerHTML = '<div style="display:flex;flex-direction:column;gap:' + GAP + 'px">' + nodes.map(function(n, i){ return buildNode(n, String(i), 0, openSet, checkedSet, i === nodes.length - 1); }).join('') + '</div>';
bind();
`;

  /* 虚拟态 API 渲染体：归一后走 cbRender 窗口化；非虚拟沿用 DOM 级联渲染体
   * ⚠️ API 模式容器叫 el，而 cbVirtualRuntime 全程引用 root → 先别名 root=el；
   * 并把 CB_TREE 指向归一后的真实数据，否则点击复选框后 cbRender(root.__tree||[]) 会清空整棵树 */
  const renderBodyVirtual = virtual ? `
var root = el;
${sharedRuntime}${cbVirtualRuntime}
var nodes = normalize(data);
CB_TREE = nodes;
if (!nodes.length) { root.innerHTML = EMPTY_HTML; return; }
cbRender(nodes);
` : "";
  const renderBody = virtual ? renderBodyVirtual : renderBodyNonVirtual;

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
