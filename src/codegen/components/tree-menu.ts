import type { ComponentCodegenFn } from "../types";
import { renderMenuIcon } from "../iconPipeline";
import { escapeHTML } from "../layout";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import { treeActionRuntime, nodeLinkOf, treeLazyRuntime, treeIconJs, treeCustomIconMap, treeKeyboardRuntime, treeWindowRuntime } from "./treeRuntime";
import {
  collectBranchKeys,
  collectKeysByLevel,
  resolveTreeData,
  buildTreeFieldMap,
  nodeBadgeText,
  nodeBadgeColor,
  type MenuItem,
} from "../../editor/data/tableData";
import { resolveTreeStyle, cssText } from "../../editor/data/tableStyle";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";
import { MUI_FONT } from "../../editor/data/fieldStyle";

/**
 * tree-menu 导航菜单 → HTML（与编辑区 TreeMenuRenderer 结构同构）
 *
 * 后台侧边栏形态：可折叠项 + 图标 + 链接跳转 + **选中路径高亮**（祖先链一起亮）。
 *
 * 状态铁律：展开/选中/路径高亮全走类规则（is-open / is-active / on-path），
 * inline 只给恒定属性。
 */
export const treeMenuCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const fmap = buildTreeFieldMap(c);
  const s = resolveTreeStyle(c);
  const uid = `tree-mn-${Math.random().toString(36).slice(2, 9)}`;

  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : (resolveTreeData({ config: eff, bound: !!bound.boundSource }) as MenuItem[]);
  const expandLevel = Number(c.defaultExpandLevel ?? 99);
  const openNewTab = c.openNewTab === true;
  const linkCtx = { openNewTab, preview: ctx.preview, pages: ctx.scene?.views ?? [] };
  const sharedRuntime = treeActionRuntime(linkCtx, buildTreeFieldMap(c));
  const showGroups = c.showGroups === true;
  // 缩进连接线（侧边栏层级引导线；与 tree-table 同款几何，基准偏移 6→10）
  const showLine = s.showLine === true;
  const RAIL = Math.min(14, s.indent);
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

  // 虚拟滚动（树家族通用属性）：开启后只渲染可视窗口。
  // ⚠️ 菜单行高就是既有的 itemHeight（常驻配置）→ 不挂第二个行高字段，
  //    ROW_H 直接取 itemHeight（虚拟态 CSS 把 min-height 升格为固定 height）。
  const virtual = c.virtual === true;
  const overscan = Number(c.overscan ?? 3);
  // 十五轮（2026-10-24）：展开/折叠子树滑入滑出动画。仅「静态数据 + 非虚拟 + 非懒加载」启用——
  // 懒加载展开走 loadInto 旧路径、虚拟滚动走窗口重绘，这两类实例行为零变化。
  const animOn = !virtual && !lazyEnabled;

  const rules = [
    `.${uid}-wrap{width:100%;height:100%;overflow-y:auto;overflow-x:hidden;scrollbar-gutter:stable;font-family:${MUI_FONT};}`,
    /* 2026-10-24 修复（十四轮）：展开/折叠时内容变长→竖向滚动条出现/消失会瞬间改变内容盒宽度、
       整块向左挤一下，收起滚动条消失又恢复 → 用户实测「展开有微小偏差、收起又对齐」。
       scrollbar-gutter:stable 常驻预留滚动条槽位，两态内容宽度一致、左对齐恒定。 */
    `@keyframes ${uid}In{from{opacity:.96;}to{opacity:1;}}`,
    // 行内间距（箭头/图标/文字之间）：与编辑端 TreeMenuRenderer 同口径 4px（基础树家族标准）；
    // 侧边栏菜单行前缀 = 10px 左边距 + 14px 箭头位 + 4px + nodeIconSize 图标 + 4px
    `.${uid}-it{display:flex;align-items:center;gap:4px;min-height:${s.itemHeight}px;padding:0 10px;box-sizing:border-box;text-decoration:none;cursor:${s.disabled ? "default" : "pointer"};font-size:${s.fontSize}px;color:${s.textColor};user-select:none;animation:${uid}In .11s ease both;}`,
    `.${uid}-it:hover{background-color:${s.hoverBg};}`,
    // 选中路径高亮：祖先链用左侧竖条（后台侧边栏通用观感）
    `.${uid}-it.on-path{box-shadow:inset 2px 0 0 ${s.activeColor};}`,
    `.${uid}-it.is-active{background-color:${s.activeBg};color:${s.activeColor};font-weight:600;}`,
    `.${uid}-it.is-group{color:${s.groupColor};font-weight:600;}`,
    `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.15s;transform:rotate(0deg);width:14px;display:inline-flex;}`,
    `.${uid}-it.is-open .${uid}-arrow{transform:rotate(90deg);}`,
    `.${uid}-ico{flex-shrink:0;line-height:0;color:${s.iconColor};width:${s.nodeIconSize}px;display:inline-flex;}`,
    `.${uid}-it.is-active .${uid}-ico{color:${s.activeColor};}`,
    `.${uid}-sp{flex-shrink:0;width:14px;display:inline-flex;}`,
    `.${uid}-tx{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
    `.${uid}-empty{color:${s.textColor};font-size:${s.fontSize}px;padding:8px;text-align:center;opacity:0.6;}`,
    // 徽标：菜单项右侧计数（flex:1 的 -tx 把徽标推到行尾；空计数不渲染，零空间占用）
    `.${uid}-bg{flex-shrink:0;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:9px;background-color:${s.badgeBg};color:${s.badgeColor};font-size:11px;line-height:18px;text-align:center;}`,
    // 懒加载行内提示（仅配了 lazyUrl 才产出；未配时与接入前逐字节一致）
    ...(lazyEnabled
      ? [
          `.${uid}-hint{margin-left:2px;font-size:${Math.max(10, s.fontSize - 3)}px;color:${s.loadingColor};white-space:nowrap;flex-shrink:0;}`,
          `.${uid}-hint.is-error{color:${s.errorColor};}`,
        ]
        : []),
      // 虚拟滚动：行高固定（min-height 升格为 height，高度参与占位计算必须可确定）
      ...(virtual ? [`.${uid}-it{height:${s.itemHeight}px;box-sizing:border-box;}`] : []),
      // 缩进连接线（仅 showLine 开启时产出；老实例无此键 → 产物逐字节不变）
      ...(showLine
        ? [
            `.${uid}-it.is-sub{position:relative;}`,
            `.${uid}-it.is-sub::before{content:'';position:absolute;left:var(--rail);top:0;bottom:0;width:1px;background-color:${s.treeLineColor};pointer-events:none;}`,
            `.${uid}-it.is-sub::after{content:'';position:absolute;left:var(--rail);top:50%;width:${s.indent - RAIL}px;height:1px;background-color:${s.treeLineColor};pointer-events:none;}`,
            // 末行：竖线只到横拐角中点（无兄弟在下方，不再向下延伸）——与 tree-table is-last 同款几何
            `.${uid}-it.is-sub.is-last::before{bottom:calc(50% + 1px);}`,
          ]
        : []),
    ].join("");
  const styleTag = `<style>${rules}</style>`;

  const wrapStyle = cssText({ width: "100%", height: "100%", overflowY: "auto", overflowX: "hidden" });

  // 懒加载内核（lazyUrl 为空 → 空串；sharedRuntime 已提供 esc/normalize/actAttrsOf → 非自给；
  // 重建型流程：加载成功 → mergeLazyKids 合入数据数组 → renderNow() 重建菜单）。
  // ⚠️ 项类名是 -it、文本是 -tx（非默认 -lbl/-txt）→ rowClass/textClass 参数化；
  // ⚠️ 静态/接口双模式数据源不同（TREE_DATA / root.__tree）→ onLoaded 用双模式表达式。
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl,
    apiBase: lazyBaseApi,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    emitMerge: true,
    usePaint: false,
    onLoaded: `mergeLazyKids(TREE_DATA != null ? TREE_DATA : (root.__tree || []), key, kids); renderNow();`,
    rowClass: "it",
    textClass: "tx",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
  });
  /* ── JS 侧门控片段（未配 lazyUrl 时全为空串 → 产物逐字节一致） ── */
  const K = lazyEnabled ? "canExpand" : "hasChildren";

  /** 菜单项图标（配了 menuIcon/icon 出真图标；走 iconPipeline.renderMenuIcon 全类型：custom-/material:/emoji/data:/http:/text:） */
  const iconHtml = (item: MenuItem): string => {
    const name = String(item.menuIcon ?? item.icon ?? "").trim();
    // ⚠️ 2026-10-24 修复：renderMenuIcon 第三参要的是 { iconData } 包裹对象（见 treeRuntime.treeIconHtml），
    //    此前误传裸 ctx.iconData（Record）→ 内部 ctx?.iconData?.[icon] 取到 undefined →
    //    自定义图标在静态/接口首渲都静默丢失（「发布端自定义图标无效」第二处根因）。
    const inner = name ? renderMenuIcon(name, s.nodeIconSize, { iconData: ctx.iconData }) : "";
    return `<span class="${uid}-ico">${inner}</span>`;
  };

  const buildItem = (
    item: MenuItem,
    key: string,
    level: number,
    openSet: Set<string>,
    sel: string,
    isLast = false,
  ): string => {
    const hasChildren = !!(item.children && item.children.length);
    // 懒加载门控：无 children 非叶子也可展开（展开时才请求子层）；未配 lazyUrl 时恒为 hasChildren
    const canExpand = hasChildren || (lazyEnabled && !item.isLeaf);
    const isOpen = openSet.has(key);
    const isActive = sel === key;
    // 选中路径高亮：自身或祖先链（与编辑区 isOnSelectedPath 同口径）
    const onPath = !!sel && (key === sel || sel.startsWith(`${key}-`));
    const isGroup = showGroups && level === 0;
    // 节点链接（导航栏同款 linkType）：属性烘制单源 nodeLinkOf，与运行时 actAttrsOf 同判据
    const actAttrs = nodeLinkOf(item, linkCtx).attrs;
    const arrow = canExpand
      ? (s.showIcon
        ? `<span class="${uid}-arrow" style="display:inline-flex;width:14px;height:14px"><svg width="14" height="14" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>`
        : `<span class="${uid}-sp" style="display:inline-flex;width:14px;height:14px"></span>`)
      : `<span class="${uid}-sp" style="display:inline-flex;width:14px;height:14px"></span>`;
    const padLeft = 10 + level * s.indent;
    /* 递归仍按 hasChildren：懒加载子节点运行时才到达（mergeLazyKids → renderNow），编译期不展开 */
    const kids = hasChildren && isOpen
      ? item.children!.map((ch, i) => buildItem(ch as MenuItem, `${key}-${i}`, level + 1, openSet, sel, i === item.children!.length - 1)).join("")
      : "";
    const badgeTxt = nodeBadgeText(item, s.badgeMax);
    const badgeHtml = badgeTxt
      ? `<span class="${uid}-bg" style="background-color:${nodeBadgeColor(item, s.badgeWarnAt, s.badgeWarnColor, s.badgeBg)}">${escapeHTML(badgeTxt)}</span>`
      : "";
    const isSub = showLine && level > 0;
    const railVar = isSub ? `--rail:${10 + (level - 1) * s.indent + RAIL}px;` : "";
    return `<div class="${uid}-it${isOpen && canExpand ? " is-open" : ""}${isActive ? " is-active" : ""}${onPath && !isActive ? " on-path" : ""}${isGroup ? " is-group" : ""}${isSub ? " is-sub" : ""}${isSub && isLast ? " is-last" : ""}${s.disabled ? " is-ro" : ""}" `
      + `role="treeitem" aria-expanded="${canExpand ? isOpen : false}" aria-selected="${isActive}" id="${uid}-node-${key}" `
      + `data-key="${key}"${canExpand ? ' data-branch="1"' : ""}`
      + actAttrs
      + (lazyEnabled
        ? (item.loaded ? ' data-loaded="1"' : "") + (item.value != null ? ` data-value="${escapeHTML(String(item.value))}"` : "")
        : "")
      + ` style="padding-left:${padLeft}px;${railVar}">`
      + arrow
      + iconHtml(item)
      + `<span class="${uid}-tx">${escapeHTML(item.label)}</span>`
      + (lazyEnabled ? `<span class="${uid}-hint"></span>` : "")
      + badgeHtml
      + `</div>`
      + kids;
  };

  const openKeys = new Set<string>(
    expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel),
  );
  const initialSel = String(c.defaultSelected ?? "");

  // 虚拟模式：静态态不留全量 HTML（脚本立即窗口化渲染；空态也走 paintRows 空分支）
  const staticBody = virtual
    ? ""
    : (data.length === 0
      ? `<div class="${uid}-empty">${escapeHTML(s.emptyText)}</div>`
      : data.map((item, i) => buildItem(item, String(i), 0, openKeys, initialSel)).join(""));

  const bodyHTML = `<div id="${uid}" role="tree" tabindex="0" class="${uid}-wrap" style="${wrapStyle}">${staticBody}</div>`;

  /* ── 虚拟滚动段（virtual=false 时空串 → 产物与接入前逐字节一致）──
   * 点击本来就是 root 级委托（closest('.-it')）→ 窗口重绘无需改；
   * 键盘换成 treeKeyboardRuntime 的 CUR_ROWS 索引模型（可见项模型在窗口下会断档）。 */
  const menuVirtualRuntime = virtual
    ? `
/* ── 虚拟滚动：行模型 + 窗口化内核 + 键盘导航（树家族通用属性） ── */
var VIRTUAL = true;
var ROW_H = ${s.itemHeight};
var OVERSCAN = ${overscan};
var CUR_ROWS = [];
var HS = [];
function __flattenM(nodes, prefix, level, out){
  out = out || [];
  for (var i = 0; i < nodes.length; i++){
    var item = nodes[i], key = prefix + i;
    var hasChildren = !!(item.children && item.children.length);${lazyEnabled ? "\n    var canExpand = hasChildren || (LAZY_ON && !item.isLeaf);" : ""}
    out.push({ item: item, key: key, level: level, isOpen: EXPAND.indexOf(key) >= 0, canExpand: ${K}, isLast: i === nodes.length - 1 });
    if (hasChildren && EXPAND.indexOf(key) >= 0) __flattenM(item.children, key + '-', level + 1, out);
  }
  return out;
}
function __hOf(row){ return ROW_H; }
function buildRowM(r){ return buildItemJs(r.item, r.key, r.level, EXPAND, SEL, true, r.isLast); }
${treeWindowRuntime({ scrollVar: "root", bodyVar: "root", buildRowFn: "buildRowM", emptyHtml: `'` + `<div class="${uid}-empty">' + esc(EMPTY_TEXT) + '</div>'`, afterPaint: "paintActive();" })}
function render(){ renderNow(); }
${treeKeyboardRuntime(uid, { rowClass: "it", expandableExpr: "row.canExpand", lazyEnabled, ensureVisible: true })}
`
    : "";

  /**
   * 交互脚本：点击项（有链接跳转 / 有子项折叠 / 仅选中），并维护选中路径高亮。
   * 静态与接口共用（同一组模板变量，只换数据来源）。
   */
  const runtimeBody = `
${sharedRuntime}${lazyRuntime}
var UID = ${JSON.stringify(uid)};${treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData))}
var EXPAND = __EXPAND__;
var SEL = __SEL__;
var EXPAND_LEVEL = ${expandLevel};
var SHOW_ICON = ${s.showIcon};
var DISABLED = ${s.disabled};
var INDENT = ${s.indent};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var SHOW_GROUPS = ${showGroups};
var SHOW_LINE = ${showLine};
var RAIL = Math.min(14, INDENT);

/* 徽标：菜单项右侧计数，超阈值显示 99+、可设告警阈值分档（与 tree-badge 同口径） */
var BADGE_MAX = ${s.badgeMax};
var WARN_AT = ${s.badgeWarnAt};
var WARN_COLOR = ${JSON.stringify(s.badgeWarnColor)};
var BASE_BADGE_BG = ${JSON.stringify(s.badgeBg)};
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

var root = document.getElementById(${JSON.stringify(uid)});
/* 选中路径高亮：自身 + 全部祖先（"1" 与 "10" 无祖先关系，靠 '-' 分段安全） */
function onPath(key){
  if (!SEL) return false;
  if (key === SEL) return false;         // 自身走 is-active
  return SEL.indexOf(key + '-') === 0;
}
function paintActive(){
  var items = root.querySelectorAll('.${uid}-it');
  for (var i = 0; i < items.length; i++) {
    var k = items[i].getAttribute('data-key');
    items[i].classList.toggle('is-active', k === SEL);
    items[i].classList.toggle('on-path', onPath(k));
    items[i].setAttribute('aria-selected', k === SEL ? 'true' : 'false');
  }
  if (SEL) root.setAttribute('aria-activedescendant', UID + '-node-' + SEL);
  else root.removeAttribute('aria-activedescendant');
}
function activate(it){
  if (!it || !root.contains(it)) return;
  var key = it.getAttribute('data-key');${lazyEnabled ? "\n  /* 失败态重试优先（与编辑区同口径：用户明确要的是\"再试一次\"） */\n  if (retryIfFailed(it)) return;" : ""}
  var isBranch = it.getAttribute('data-branch') === '1';
  var at = isBranch ? EXPAND.indexOf(key) : -1;
  var opening = at < 0;${lazyEnabled ? "\n  var willOpen = isBranch && opening;" : ""}
  if (isBranch) {
    if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(key);
  }
  SEL = key;
  /* 独占：带动作的节点只执行动作（跳转/派发），与通用树同判据；renderNow 负责重绘高亮 */
  fire(it);
  ${animOn ? `/* 子树滑入/滑出（十五轮）：静态子树就地插删 + 高度过渡，不再整树重建；
     DOM 终态与 renderNow 逐行一致（buildItemJs 同源构建），过渡结束即拆临时容器还原平铺结构 */
  finishAnim();
  var node = isBranch ? nodeByKey(key) : null;
  var animable = isBranch && (opening ? !!(node && node.children && node.children.length) : true);
  if (animable) {
    it.setAttribute('aria-expanded', opening ? 'true' : 'false');
    it.classList.toggle('is-open', opening);
    if (opening) { expandAnim(it, key, node); } else { collapseAnim(it, key); }
    paintActive();
    return;
  }
  ` : ""}renderNow();${lazyEnabled ? "\n  /* 重建型：renderNow() 后旧元素已 detached → 按 key 现查当前项再加载 */\n  if (willOpen) { var fresh = root.querySelector('." + uid + "-it[data-key=\"' + key + '\"]'); if (fresh) loadInto(fresh); }" : ""}
}
root.addEventListener('click', function(e){
  if (DISABLED) return;
  var it = e.target.closest ? e.target.closest('.${uid}-it') : null;
  if (!it || !root.contains(it)) return;
  e.preventDefault();
  activate(it);
});
${menuVirtualRuntime}${virtual ? "" : `/* 键盘导航（与编辑区同模型）：焦点恒在容器，方向键在可见项中移动；Enter/Space 与点击同判据 */
root.addEventListener('keydown', function(e){
  if (DISABLED) return;
  var items = root.querySelectorAll('.${uid}-it');
  if (!items.length) return;
  var cur = -1;
  for (var i = 0; i < items.length; i++) {
    if (items[i].getAttribute('data-key') === SEL) cur = i;
  }
  var clamp = function(n){ return Math.max(0, Math.min(items.length - 1, n)); };
  var move = function(n){ SEL = items[clamp(n)].getAttribute('data-key'); renderNow(); };
  var it = cur >= 0 ? items[cur] : null;
  var isBranch = !!(it && it.getAttribute('data-branch') === '1');
  var isOpenB = isBranch && EXPAND.indexOf(SEL) >= 0;
  switch (e.key) {
    case 'ArrowDown': e.preventDefault(); move(cur + 1); break;
    case 'ArrowUp': e.preventDefault(); move(cur - 1); break;
    case 'ArrowRight':
      e.preventDefault();
      if (isBranch && !isOpenB) { EXPAND.push(SEL); renderNow();${lazyEnabled ? " var f2 = root.querySelector('." + uid + "-it[data-key=\"' + SEL + '\"]'); if (f2) loadInto(f2);" : ""} }
      else move(cur + 1); /* 已展开 → 进入第一个子节点 */
      break;
    case 'ArrowLeft':
      e.preventDefault();
      if (isBranch && isOpenB) { EXPAND.splice(EXPAND.indexOf(SEL), 1); renderNow(); }
      else move(cur - 1); /* 已折叠 → 回到父节点 */
      break;
    case 'Enter': case ' ':
      e.preventDefault();
      if (cur < 0) move(0);
      else activate(it);
      break;
  }
});`}
paintActive();
`;

  /**
   * 点击后重建菜单 DOM（静态与接口共用，与生成期 buildItem 同构）。
   * 扁平结构里折叠子项不在 HTML 中、类切换无法显隐 → 统一整体重建；
   * 曾只 normalize 后挂 root.__tree、从不渲染 → API 模式拉到数据后页面始终空白。
   * 纯 ES5 单引号拼接（产物禁反引号 / ${ 字面量），展开/选中复用活闭包变量。
   */
  const rebuildBody = `
/* ── JS 侧重建菜单（与生成期 buildItem 同构） ── */
var TREE_DATA = __TREE_DATA__;
var EXPAND_SEEDED = false;
/* 链接属性收口到 treeActionRuntime 共享片段（resolveNodeLink2 + actAttrsOf），导航栏同款 data-* 属性 */
/* 2026-10-24 修复（两处）：
   1) 此前只查 Material 几何表（ICONS[k]），custom- 未命中回落圆点 → 自定义图标失效；
      改为复用 treeIconJs 注入的 renderTreeIcon（含 CUST_ICONS 分支，与静态侧 renderMenuIcon 同口径）。
   2) 图标列必须**始终渲染**（无图标也留空 span 占位），与静态侧 iconHtml、编辑区
      TreeMenuRenderer 同源：否则无图标节点的文字会比有图标节点左移 16+4=20px，
      发布端内部（初始静态 vs 点击重建）与编辑模式都对不齐（用户实测「缩进/对齐和编辑模式不一样」）。 */
function icoHtml(item){
  var raw = String((item.menuIcon || item.icon || '')).trim();
  return '<span class="' + UID + '-ico">' + (raw ? renderTreeIcon(raw, ICO_SIZE) : '') + '</span>';
}
/* 2026-10-24 修复：无子节点的占位 -sp 此前只靠 class CSS 给 14px 宽，箭头 span 却是内联 14px；
   一旦预览环境对 class 样式处理有差异，-sp 会塌成 0 宽 → 无子节点节点整列左移 14px →
   同级别节点没对齐（用户实测现象）。改为占位也带内联 width:14px，与箭头 span 完全一致、
   不再依赖 class CSS。 */
function arrowHtml(hasChildren){
  if (hasChildren && SHOW_ICON){
    return '<span class="' + UID + '-arrow" style="display:inline-flex;width:14px;height:14px"><svg width="14" height="14" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>';
  }
  return '<span class="' + UID + '-sp" style="display:inline-flex;width:14px;height:14px"></span>';
}
function buildItemJs(item, key, level, openSet, sel, noKids, isLast){
  var hasChildren = !!(item.children && item.children.length);${lazyEnabled ? "\n  var canExpand = hasChildren || (LAZY_ON && !item.isLeaf);" : ""}
  var isOpen = openSet.indexOf(key) >= 0;
  var isActive = sel === key;
  var onP = onPath(key);
  var isGroup = SHOW_GROUPS && level === 0;
  var cls = UID + '-it';
  if (isOpen && ${K}) cls += ' is-open';
  if (isActive) cls += ' is-active';
  if (onP && !isActive) cls += ' on-path';
  if (isGroup) cls += ' is-group';
  if (SHOW_LINE && level > 0) cls += ' is-sub';
  if (SHOW_LINE && level > 0 && isLast) cls += ' is-last';
  if (DISABLED) cls += ' is-ro';
  var padLeft = 10 + level * INDENT;
  var railVar = (SHOW_LINE && level > 0) ? '--rail:' + (10 + (level - 1) * INDENT + RAIL) + 'px;' : '';
  var html = '<div class="' + cls + '" role="treeitem" aria-expanded="' + (${K} ? isOpen : false)
    + '" aria-selected="' + isActive + '" id="' + UID + '-node-' + key + '" data-key="' + key + '"';
  if (${K}) html += ' data-branch="1"';${lazyEnabled ? "\n  if (item.loaded) html += ' data-loaded=\"1\"';\n  if (item.value != null) html += ' data-value=\"' + esc(String(item.value)) + '\"';" : ""}
  html += actAttrsOf(item);
  /* 2026-10-24 修复（关键）：此处必须补闭合 '>' 收尾外层 <div>。
     此前漏写 → 箭头/占位 span 被解析为 div 的伪属性（span="" / class="-arrow" / style="..."），
     SVG 上浮成 div 直接子节点 → 运行时重建（点击展开/折叠、选中、接口首渲）整棵菜单结构崩坏、
     箭头列与占位列全部丢失、缩进对齐彻底失效（用户实测「发布端对齐和编辑模式不一致」的根因之一）。
     静态侧 buildItem 第176行本就带 '>'，运行时侧须保持一致。 */
  html += ' style="padding-left:' + padLeft + 'px;' + railVar + '">';
  html += arrowHtml(${K}) + icoHtml(item);
  html += '<span class="' + UID + '-tx">' + esc(String(item.label)) + '</span>';${lazyEnabled ? "\n  html += '<span class=\"' + UID + '-hint\"></span>';" : ""}
  var bt = badgeText(item);
  if (bt) html += '<span class="' + UID + '-bg" style="background-color:' + badgeBg(item) + '">' + esc(bt) + '</span>';
  html += '</div>';
  if (!noKids && hasChildren && isOpen){
    for (var i = 0; i < item.children.length; i++){
      html += buildItemJs(item.children[i], key + '-' + i, level + 1, openSet, sel, false, i === item.children.length - 1);
    }
  }
  return html;
}
/* 首渲染种子：与 collectKeysByLevel 同口径（depth 从 1 起；>=99 全展开），后续渲染保留用户展开态 */
function seedExpand(nodes, depth, prefix){
  for (var i = 0; i < nodes.length; i++){
    var kids = nodes[i].children;
    if (kids && kids.length && (EXPAND_LEVEL >= 99 || (EXPAND_LEVEL > 0 && depth <= EXPAND_LEVEL))){
      var key = prefix + i;
      EXPAND.push(key);
      seedExpand(kids, depth + 1, key + '-');
    }
  }
}
root.__renderMenu = function(nodes){
  ${animOn ? "finishAnim(); /* 整树重建前先结清进行中的滑入/滑出（临时容器即拆，避免残留脏结构） */" : ""}
  if (!EXPAND_SEEDED){ EXPAND_SEEDED = true; seedExpand(nodes, 1, ''); }
  if (!nodes || !nodes.length){
    root.innerHTML = '<div class="' + UID + '-empty">' + esc(EMPTY_TEXT) + '</div>';
    return;
  }${virtual ? `
  if (VIRTUAL) {
    /* 虚拟路径：只刷窗口（占位高度守恒，scrollTop 不跳） */
    CUR_ROWS = __flattenM(nodes, '', 0);
    HS = [];
    for (var __wi = 0; __wi < CUR_ROWS.length; __wi++) HS.push(ROW_H);
    __wMeasure();
    paintRows();
    return;
  }` : ""}
  var html = '';
  for (var i = 0; i < nodes.length; i++){
    html += buildItemJs(nodes[i], String(i), 0, EXPAND, SEL);
  }
  root.innerHTML = html;
  paintActive();
};
/* 静态：数据编译期已给；接口：TREE_DATA 为 null，回落 root.__tree（loader 归一产物） */
function renderNow(){
  root.__renderMenu(TREE_DATA != null ? TREE_DATA : (root.__tree || []));
}
${animOn ? `/* ── 子树滑入/滑出动画（2026-10-24 十五轮，对齐 ExtJS 手感）──
   展开 = 按 DFS 平铺规则就地构建子行（buildItemJs 同源）→ 包进临时容器做 0→H 高度过渡 → 结束拆包还原平铺；
   折叠 = 可见后代行（平铺 DFS 下必为 data-key 前缀 key- 的连续区段）包进临时容器 H→0 过渡后移除。
   临时容器过渡完即拆，DOM 骨架始终与整树重建等价；rapid 连点由 finishAnim 先同步结清上一段动画。 */
function nodeByKey(key){
  var arr = TREE_DATA != null ? TREE_DATA : (root.__tree || []);
  var segs = String(key).split('-');
  var node = null;
  for (var i = 0; i < segs.length; i++){
    var idx = Number(segs[i]);
    if (!arr || !arr[idx]) return null;
    node = arr[idx];
    arr = node.children || [];
  }
  return node;
}
var ANIM = null;
var ANIM_RAF = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : function(f){ f(); };
function finishAnim(){
  if (!ANIM) return;
  clearTimeout(ANIM.timer);
  var w = ANIM.wrap;
  if (w.parentNode){
    if (ANIM.open){
      while (w.firstChild){ w.parentNode.insertBefore(w.firstChild, w); }
    }
    w.parentNode.removeChild(w);
  }
  ANIM = null;
}
function animSlide(holder, open){
  var target = holder.scrollHeight;
  ANIM = { wrap: holder, open: open, timer: 0 };
  holder.style.height = open ? '0px' : target + 'px';
  ANIM.timer = setTimeout(finishAnim, 240);
  ANIM_RAF(function(){
    if (!ANIM || ANIM.wrap !== holder) return;
    holder.style.transition = 'height .18s ease';
    holder.style.height = open ? target + 'px' : '0px';
  });
}
function expandAnim(row, key, node){
  var kids = node.children || [];
  var lvl = String(key).split('-').length;
  var html = '';
  for (var i = 0; i < kids.length; i++){
    html += buildItemJs(kids[i], key + '-' + i, lvl, EXPAND, SEL, false, i === kids.length - 1);
  }
  var holder = document.createElement('div');
  holder.className = UID + '-anim';
  holder.style.overflow = 'hidden';
  holder.innerHTML = html;
  if (!holder.firstChild) return;
  row.parentNode.insertBefore(holder, row.nextSibling);
  animSlide(holder, true);
}
function collapseAnim(row, key){
  var pre = key + '-';
  var rows = [];
  var el = row.nextElementSibling;
  while (el && el.getAttribute('data-key') && String(el.getAttribute('data-key')).indexOf(pre) === 0){
    rows.push(el);
    el = el.nextElementSibling;
  }
  if (!rows.length) return;
  var holder = document.createElement('div');
  holder.className = UID + '-anim';
  holder.style.overflow = 'hidden';
  row.parentNode.insertBefore(holder, rows[0]);
  for (var i = 0; i < rows.length; i++){ holder.appendChild(rows[i]); }
  animSlide(holder, false);
}` : ""}
`;

  /* 静态：EXPAND 编译期已按 expandLevel 种子化，禁掉运行时重复 seed；
   * 虚拟模式：静态态无全量 HTML → 脚本末尾立即窗口化首渲 */
  const staticRuntime = (runtimeBody + rebuildBody + "\nEXPAND_SEEDED = true;\n" + (virtual ? "\nrenderNow();\n" : ""))
    .replace("__TREE_DATA__", JSON.stringify(data))
    .replace("__EXPAND__", JSON.stringify([...openKeys]))
    .replace("__SEL__", JSON.stringify(initialSel));

  if (!isApi) {
    return `${styleTag}${bodyHTML}<script>(function(){ ${staticRuntime} })();</script>`;
  }

  /* ── 接口模式：loader 归一后挂 root.__tree ── */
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
    if (raw.linkType != null) node.linkType = String(raw.linkType);
    if (raw.href != null) node.href = String(raw.href);
    if (raw.icon != null) node.icon = String(raw.icon);
    if (raw.menuIcon != null) node.menuIcon = String(raw.menuIcon);
    var nval = FMAP.value ? raw[FMAP.value] : raw.value;
    if (nval != null) node.value = String(nval);
    if (raw.target != null) node.target = String(raw.target);
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}
root.__tree = normalize(data);
/* 数据到达即重建 DOM（__renderMenu 由后续交互脚本定义；若缓存命中先到，那边会补首渲染） */
if (typeof root.__renderMenu === 'function') root.__renderMenu(root.__tree);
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

  const apiRuntime = (runtimeBody + rebuildBody
    /* 时序兜底：loader 若先于本脚本完成（缓存命中），__renderMenu 尚未定义时数据已挂载 → 此处补首渲染 */
    + "\nif (root.__tree && root.__tree.length) root.__renderMenu(root.__tree);\n")
    .replace("__TREE_DATA__", "null")
    .replace("__EXPAND__", JSON.stringify([]))
    .replace("__SEL__", JSON.stringify(initialSel));

  return `${styleTag}${bodyHTML}${loader}<script>(function(){ ${apiRuntime} })();</script>`;
};
