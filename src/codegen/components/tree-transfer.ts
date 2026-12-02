import type { ComponentCodegenFn } from "../types";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import { treeHasIcon, treeIconCss, treeIconJs, treeCustomIconMap } from "./treeRuntime";
import { resolveTreeData, buildTreeFieldMap } from "../../editor/data/tableData";
import { resolveTreeStyle, cssText } from "../../editor/data/tableStyle";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";
import { MUI_FONT } from "../../editor/data/fieldStyle";

/**
 * tree-transfer 树形穿梭框 → HTML（与编辑区 TreeTransferRenderer 结构同构）
 *
 * 左右两栏 + 中间按钮组。搬运语义与数据层 extractSubtrees / appendNodes 一致
 * （按 key 搬整棵子树、按 label 去重）。
 *
 * 状态铁律：勾选/展开/激活态全走类规则（is-checked / is-open / is-active / is-focus）。
 *
 * 2026-10-24 收尾（P3）：静态与虚拟路径**共用同一份运行时生成器** transferRuntime，
 * 仅 isVirtual 分支控制「窗口化切片 + 固定行高」与「全量扁平渲染」。两端零漂移。
 * 新增：每栏搜索框（filterList 保留原 key 路径，勾选态映射不漂移）、全选/清空迷你按钮、
 * 键盘方向键导航（roving tabindex + 重绘后焦点恢复）。
 *
 * 2026-10-24 中钮改版：⇄ 反选 → »/« 全部移动对。Ant 同款四钮（自上而下）：
 *   › 选中右移 / » 全部右移 / « 全部左移 / ‹ 选中左移。
 * ⚠️ 配置键沿用历史 showReverse（老配置不破坏），面板 label 已同步为「显示全部移动按钮」。
 */
export const treeTransferCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  // 虚拟滚动下沉：transfer + virtual:true 走自包含双栏窗口化（左右两栏各自独立窗口渲染）。
  // 与基础树不同——穿梭框是双栏 + 中间按钮组，共享内核 treeVirtualCodegen 的「单滚动容器」假设不适用，
  // 故单独写 windowing（每栏一个 scroll 容器、各自切片），非虚拟路径零改动、零漂移。
  const isVirtual = c.virtual === true;
  const fmap = buildTreeFieldMap(c);
  const s = resolveTreeStyle(c);
  const uid = `tree-tr-${Math.random().toString(36).slice(2, 9)}`;

  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
  const iconEnabled = isApi || treeHasIcon(data);
  const expandLevel = Number(c.defaultExpandLevel ?? 99);
  // ⚠️ 键名沿用历史 showReverse（老配置不破坏）；语义已从「反选」改为「显示 »/« 全部移动按钮对」
  const showMoveAll = c.showReverse !== false;
  const dedupe = c.dedupe !== false;
  const titleLeft = String(c.titleLeft ?? "可选");
  const titleRight = String(c.titleRight ?? "已选");

  const rightKeys = new Set(
    String(c.defaultRight ?? "").split(",").map((k) => k.trim()).filter(Boolean),
  );

  const iconJs = iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : "";

  const styleTag = `<style>${transferRules(uid, s, iconEnabled, isVirtual)}</style>`;
  const shell = transferShell(uid, titleLeft, titleRight, showMoveAll, s.disabled);
  const runtimeBody = transferRuntime({ uid, s, dedupe, expandLevel, iconJs, isVirtual });

  if (!isApi) {
    const staticRuntime = runtimeBody
      .replace("__TREE__", JSON.stringify(data))
      .replace("__RIGHT__", JSON.stringify([...rightKeys]));
    return `${styleTag}${shell}<script>(function(){ ${staticRuntime} })();</script>`;
  }

  /* ── 接口模式：loader 归一后挂 root.__tree，并调 root.__trBoot 重入 boot ──
     ⚠️ 2026-10-25 修复（与 tree-menu/select/visual/table/draggable 同款坑，那几处早已修）：
     ① container 必须声明 `el`（dataLoaderScript 模板第二行是 `if (!el) return;`）——
        此前误传 `var root = ...` → ReferenceError → loader IIFE 第 2 行即死，请求从未发出；
     ② 数据到达后必须触发重渲染——此前只挂 root.__tree 从不重渲，
        而运行时 IIFE 先于 fetch 解析执行、TREE 已捕获为空 → 双栏永远空态。 */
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
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}
var root = document.getElementById(${JSON.stringify(uid)});
root.__tree = normalize(data);
if (typeof root.__trBoot === 'function') root.__trBoot();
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

  // ⚠️ defaultRight 在接口模式同样生效（与编辑端 useTreeLazyLoad → splitTransfer 同口径）——
  //    此前这里替换成 [] 丢弃配置，造成「编辑区预览 public 在右栏、发布后全落左栏」的两端漂移。
  const apiRuntime = runtimeBody
    .replace("__TREE__", "(root.__tree || [])")
    .replace("__RIGHT__", JSON.stringify([...rightKeys]));

  return `${styleTag}${shell}${loader}<script>(function(){ ${apiRuntime} })();</script>`;
};

/* ── 样式（静态/虚拟仅行盒高差一行） ── */
function transferRules(
  uid: string,
  s: ReturnType<typeof resolveTreeStyle>,
  iconEnabled: boolean,
  isVirtual: boolean,
): string {
  const rowH = isVirtual ? `height:${s.virtualRowHeight}px;box-sizing:border-box;` : "";
  return [
    `.${uid}-wrap{width:100%;height:100%;display:flex;align-items:stretch;gap:8px;font-family:${MUI_FONT};}`,
    `.${uid}-col{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:4px;}`,
    `.${uid}-ttl{font-size:${Math.max(11, s.fontSize - 1)}px;color:${s.iconColor};padding:0 2px;display:flex;align-items:center;justify-content:space-between;}`,
    `.${uid}-ttr{display:inline-flex;align-items:center;gap:3px;}`,
    `.${uid}-box{width:100%;box-sizing:border-box;margin-bottom:4px;padding:3px 8px;font-size:${Math.max(11, s.fontSize - 1)}px;color:${s.textColor};background-color:${(s as any).searchBg || "#fff"};border:1px solid ${(s as any).searchBorder || s.lineColor};border-radius:3px;outline:none;user-select:text;}`,
    `.${uid}-box:disabled{opacity:.6;cursor:default;}`,
    `.${uid}-list{flex:1;min-height:0;overflow-y:auto;border:1px solid ${s.lineColor};border-radius:3px;padding:4px 0;}`,
    `.${uid}-node{display:flex;flex-direction:column;}`,
    `.${uid}-row{display:flex;align-items:center;gap:4px;padding:2px 6px;cursor:${s.disabled ? "default" : "pointer"};border-radius:3px;user-select:none;${rowH}}`,
    `.${uid}-row:not(.is-ro):hover{background-color:${s.hoverBg};}`,
    `.${uid}-row:focus{outline:none;}`,
    `.${uid}-row.is-focus{outline:2px solid ${s.activeColor};outline-offset:-2px;}`,
    `.${uid}-cb{width:13px;height:13px;flex-shrink:0;border-radius:2px;border:1px solid ${s.iconColor};background:transparent;display:inline-flex;align-items:center;justify-content:center;color:#fff;font-size:9px;line-height:1;}`,
    `.${uid}-row.is-checked .${uid}-cb{border-color:${s.activeColor};background-color:${s.activeColor};}`,
    `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.15s;transform:rotate(0deg);width:12px;display:inline-flex;}`,
    `.${uid}-row.is-open .${uid}-arrow{transform:rotate(90deg);}`,
    `.${uid}-sp{flex-shrink:0;width:12px;display:inline-flex;}`,
    `.${uid}-tx{flex:1;min-width:0;font-size:${s.fontSize}px;color:${s.textColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
    `.${uid}-mid{display:flex;flex-direction:column;justify-content:center;gap:6px;flex-shrink:0;}`,
    `.${uid}-btn{width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;font-size:13px;background-color:${s.hoverBg};color:${s.activeColor};}`,
    `.${uid}-btn.is-off{opacity:.4;cursor:default;}`,
    `.${uid}-btn:not(.is-off):hover{background-color:${s.activeBg};}`,
    `.${uid}-mini{width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;font-size:11px;background-color:transparent;color:${s.activeColor};cursor:pointer;}`,
    `.${uid}-mini.is-off{opacity:.4;cursor:default;}`,
    `.${uid}-mini:not(.is-off):hover{background-color:${s.hoverBg};}`,
    `.${uid}-empty{padding:8px;text-align:center;font-size:${s.fontSize}px;color:${s.iconColor};opacity:0.7;}`,
    // 半选：复选框描边 activeColor（内部用 "–" 表示部分选中）
    `.${uid}-row.is-half .${uid}-cb{color:${s.activeColor};border-color:${s.activeColor};}`,
    // 勾选态图标色跟随 activeColor（transfer 用 is-checked 而非 is-sel → 旧规则永不命中，补此条）
    `.${uid}-row.is-leaf .${uid}-ico{color:${s.leafIconColor};}`,
    `.${uid}-row.is-checked .${uid}-ico{color:${s.activeColor};}`,
    // 节点图标（is-sel 规则在 transfer 无命中行，保留与其他变体同构）
    ...(iconEnabled ? [treeIconCss(uid, s, "row")] : []),
  ].join("");
}

/* ── 骨架（搜索框 + 列表 + 标题动作一次成型，render 只重绘列表 → 搜索框焦点不丢） ── */
function transferShell(
  uid: string,
  titleLeft: string,
  titleRight: string,
  showMoveAll: boolean,
  disabled: boolean,
): string {
  const wrapStyle = cssText({ width: "100%", height: "100%", display: "flex", alignItems: "stretch", gap: "8px" });
  const mini = (side: string, act: string, label: string, title: string) =>
    `<span class="${uid}-mini${disabled ? " is-off" : ""}" data-act="${act}" data-side="${side}" title="${title}">${label}</span>`;
  const col = (title: string, side: string) =>
    `<div class="${uid}-col">`
    + `<div class="${uid}-ttl"><span>${title}</span><span class="${uid}-ttr"><span data-cnt="${side}"></span>${mini(side, "selAll", "✓", "全选")}${mini(side, "clear", "✕", "清空")}</span></div>`
    + `<input class="${uid}-box" type="text" placeholder="搜索" data-side="${side}"${disabled ? " disabled" : ""}>`
    + `<div class="${uid}-list" data-list="${side}"></div></div>`;
  return `<div id="${uid}" class="${uid}-wrap" style="${wrapStyle}">`
    + col(titleLeft, "l")
    + `<div class="${uid}-mid">`
    // Ant 同款四钮（自上而下）：› 选中右移 / » 全部右移 / « 全部左移 / ‹ 选中左移；
    // »/« 成对出现，由 showMoveAll（历史键 showReverse）门控，老配置关掉时零按钮
    + `<div class="${uid}-btn" data-act="toRight" title="将勾选的节点移入右栏">›</div>`
    + (showMoveAll
      ? `<div class="${uid}-btn" data-act="toRightAll" title="将左栏全部移入右栏">»</div>`
      + `<div class="${uid}-btn" data-act="toLeftAll" title="将右栏全部移回左栏">«</div>`
      : "")
    + `<div class="${uid}-btn" data-act="toLeft" title="将勾选的节点移回左栏">‹</div>`
    + `</div>`
    + col(titleRight, "r")
    + `</div>`;
}

/* ── 运行时（静态/虚拟共用；isVirtual 仅影响窗口化与行高） ── */
function transferRuntime(p: {
  uid: string;
  s: ReturnType<typeof resolveTreeStyle>;
  dedupe: boolean;
  expandLevel: number;
  iconJs: string;
  isVirtual: boolean;
}): string {
  const { uid, s, dedupe, expandLevel, iconJs, isVirtual } = p;
  // ⚠️ root 必须先于 TREE 取值：接口模式的树数据占位符折算成 (root.__tree || [])，
  //    引用发生在首行——root 声明若在 TREE 之后，var 提升让 root 为 undefined，
  //    IIFE 第一行即 TypeError 整段死掉（tree-visual 同款坑，2026-10-25 修复）。
  return `
var root = document.getElementById(${JSON.stringify(uid)});
var TREE = __TREE__;
var RIGHT_KEYS = new Set(__RIGHT__);
var DEDUPE = ${dedupe};
var EXPAND_LEVEL = ${expandLevel};
var INDENT = ${s.indent};
var FONT = ${s.fontSize};
var ROW_H = ${s.virtualRowHeight};
var OVERSCAN = ${s.overscan};
var IS_VIRTUAL = ${isVirtual};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var DISABLED = ${s.disabled};

function esc(t){
  return String(t).replace(/[&<>"']/g, function(m){
    return m==='&'?'&amp;':m==='<'?'&lt;':m==='>'?'&gt;':m==='"'?'&quot;':'&#39;';
  });
}
/* ── 搬运内核（与 data/tableData/tree 同口径） ── */
function extract(list, keys){
  var moved = [];
  function walk(arr, prefix){
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var n = arr[i], key = prefix + i;
      // ⚠️ 2026-10-24 修复：搬子树必须保留整节点（icon/menuIcon/value 等全字段），
      //    与数据层 extractSubtrees 的 { ...node, children } 同口径——此前只拷 {label,children}
      //    导致发布后带图标的节点移到另一侧图标消失（编辑端正常、发布端漂移）。
      if (keys.has(key)) { moved.push(n.children ? Object.assign({}, n, { children: n.children.map(function(c){ return Object.assign({}, c); }) }) : Object.assign({}, n)); continue; }
      if (n.children) out.push(Object.assign({}, n, { children: walk(n.children, key + '-') }));
      else out.push(Object.assign({}, n));
    }
    return out;
  }
  return { rest: walk(list, ''), moved: moved };
}
function append(target, incoming){
  if (!incoming.length) return target;
  var exist = {}; target.forEach(function(n){ exist[n.label] = true; });
  var add = incoming.filter(function(n){ return !(DEDUPE && exist[n.label]); });
  return add.length ? target.concat(add) : target;
}
/* 反选（unselected）已随 ⇄ 钮一并移除：中钮改为 »/« 全部移动对（2026-10-24）。
   数据层 unselectedKeys 原语保留（tree.ts 自带测试契约），仅发布端不再消费。 */
function branchKeys(list, prefix, out){
  prefix = prefix || ''; out = out || [];
  for (var i = 0; i < list.length; i++) {
    var n = list[i];
    if (n.children && n.children.length) {
      var key = prefix + i;
      out.push(key);
      branchKeys(n.children, key + '-', out);
    }
  }
  return out;
}
function openSetOf(list){
  if (EXPAND_LEVEL < 99) return new Set();
  return new Set(branchKeys(list, '', []));
}

var LEFT = [], RIGHT = [];
var CHK_L = new Set(), CHK_R = new Set();
var OPEN_L = new Set(), OPEN_R = new Set();
var FILTER_L = '', FILTER_R = '';
var ACTIVE_L = null, ACTIVE_R = null;${iconJs ? iconJs : ""}

/* ── 勾选级联（2026-10-24：父子联动 + 半选，与编辑端同口径） ── */
function findByKey(list, key){
  var found = null;
  (function walk(arr, pk){
    (arr || []).forEach(function(n, i){
      var k = pk ? pk + '-' + i : '' + i;
      if (k === key) found = n;
      else if (n.children && n.children.length) walk(n.children, k);
    });
  })(list, '');
  return found;
}
function subtreeKeys(list, key){
  var out = [key];
  (function walk(arr, pk){
    (arr || []).forEach(function(n, i){
      var k = pk ? pk + '-' + i : '' + i;
      if (k.indexOf(key + '-') === 0) out.push(k);
      if (n.children && n.children.length) walk(n.children, k);
    });
  })(list, '');
  return out;
}
function fullyChecked(list, key, checked){
  if (!checked.has(key)) return false;
  var node = findByKey(list, key);
  if (!node || !node.children) return true;
  for (var i = 0; i < node.children.length; i++) { if (!fullyChecked(list, key + '-' + i, checked)) return false; }
  return true;
}
function anyDescendantChecked(list, key, checked){
  var node = findByKey(list, key);
  if (!node || !node.children) return false;
  for (var i = 0; i < node.children.length; i++) {
    var k = key + '-' + i;
    if (checked.has(k) || anyDescendantChecked(list, k, checked)) return true;
  }
  return false;
}
/* 点某节点：级联切换整棵子树，并自底向上回写祖先（全选→祖先选中 / 否则半选或取消） */
function cascadeToggle(list, checked, key){
  var makeOn = !checked.has(key);
  subtreeKeys(list, key).forEach(function(k){ if (makeOn) checked.add(k); else checked.delete(k); });
  var pk = key.indexOf('-') >= 0 ? key.slice(0, key.lastIndexOf('-')) : null;
  while (pk !== null) {
    var node = findByKey(list, pk);
    var all = node && node.children ? node.children.every(function(_c, ci){ return fullyChecked(list, pk + '-' + ci, checked); }) : false;
    if (all) checked.add(pk); else checked.delete(pk);
    pk = pk.indexOf('-') >= 0 ? pk.slice(0, pk.lastIndexOf('-')) : null;
  }
}

/* ── 搜索过滤（2026-10-24 P3）：按全量树算「保留 key 集合」──
   命中节点 + 命中祖先链保留；用原 key 剪枝（非重建列表），保证勾选态映射不漂移。 */
function matchedKeySet(list, q, prefix, out){
  q = String(q).toLowerCase(); prefix = prefix || ''; out = out || new Set();
  var anyInList = false;
  (list || []).forEach(function(n, i){
    var k = prefix + i;
    var self = n.label.toLowerCase().indexOf(q) >= 0;
    var sub = new Set();
    var anyChild = matchedKeySet(n.children || [], q, k + '-', sub);
    if (self || anyChild) {
      out.add(k);
      sub.forEach(function(x){ out.add(x); });
      anyInList = true;
    }
  });
  return anyInList;
}
/* 全部 key（用于全选） */
function allKeys(list, prefix, out){
  prefix = prefix || ''; out = out || [];
  list.forEach(function(n, i){
    var k = prefix + i; out.push(k);
    if (n.children && n.children.length) allKeys(n.children, k + '-', out);
  });
  return out;
}

/* 扁平化：按展开集把当前可见树压成一维行（level 算缩进）；keep 传入时按原 key 剪枝（搜索过滤） */
function flatten(list, open, keep){
  var out = [];
  (function walk(arr, pk){
    (arr || []).forEach(function(n, i){
      var k = pk ? pk + '-' + i : '' + i;
      if (keep && !keep.has(k)) return;
      out.push({ node: n, key: k, level: pk ? pk.split('-').length : 0 });
      if (n.children && n.children.length && open.has(k)) walk(n.children, k);
    });
  })(list, '');
  return out;
}

function buildRow(node, key, level, side){
  var chk = side === 'l' ? CHK_L : CHK_R;
  var opn = side === 'l' ? OPEN_L : OPEN_R;
  var hasKids = !!(node.children && node.children.length);
  var isOpen = opn.has(key);
  var isChecked = chk.has(key);
  var isHalf = !isChecked && anyDescendantChecked(side === 'l' ? LEFT : RIGHT, key, chk);
  var isActive = (side === 'l' ? ACTIVE_L : ACTIVE_R) === key;
  return '<div class="${uid}-row' + (isChecked ? ' is-checked' : '') + (isHalf ? ' is-half' : '') + (isOpen && hasKids ? ' is-open' : '') + (hasKids ? '' : ' is-leaf') + (isActive ? ' is-focus' : '') + '"'
    + ' data-key="' + key + '" data-side="' + side + '"' + (hasKids ? ' data-branch="1"' : '')
    + ' tabindex="' + (isActive ? '0' : '-1') + '"'
    + ' style="margin-left:' + (level * INDENT) + 'px' + (IS_VIRTUAL ? ';height:' + ROW_H + 'px;box-sizing:border-box' : '') + '">'
    + '<span class="${uid}-cb">' + (isChecked ? '✓' : (isHalf ? '–' : '')) + '</span>'
    + (hasKids ? '${s.showIcon ? `<span class="${uid}-arrow" style="display:inline-flex;width:12px;height:12px"><svg width="12" height="12" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>` : `<span class="${uid}-sp"></span>`}' : '<span class="${uid}-sp"></span>')${iconJs ? " + nodeIcon(node)" : ""}
    + '<span class="${uid}-tx">' + esc(node.label) + '</span></div>';
}
/* 单栏窗口化渲染：占位高度守恒（padTop + 切片行高 + padBottom = totalH） */
function paintList(side){
  var list = side === 'l' ? LEFT : RIGHT;
  var opn = side === 'l' ? OPEN_L : OPEN_R;
  var container = root.querySelector('.${uid}-list[data-list="' + side + '"]');
  if (!container) return;
  var fq = side === 'l' ? FILTER_L : FILTER_R;
  var keep = null;
  if (fq) { keep = new Set(); matchedKeySet(list, fq, '', keep); }
  // 过滤态：强制展开全部分支，保证命中项可见
  var effOpen = fq ? new Set(branchKeys(list, '', [])) : opn;
  var rows = flatten(list, effOpen, keep);
  var h = ROW_H > 0 ? ROW_H : 1;
  var html = '';
  if (!rows.length) {
    html = '<div class="${uid}-empty">' + (fq ? '无匹配结果' : EMPTY_TEXT) + '</div>';
  } else if (IS_VIRTUAL) {
    var st = container.scrollTop;
    var vh = container.clientHeight || h * 6;
    var first = Math.max(0, Math.min(Math.floor(st / h) - OVERSCAN, Math.max(0, rows.length - 1)));
    var cnt = Math.ceil(vh / h) + OVERSCAN * 2;
    var end = Math.min(rows.length, first + cnt);
    var padTop = first * h;
    var padBot = Math.max(0, (rows.length - end) * h);
    if (padTop > 0) html += '<div style="height:' + padTop + 'px"></div>';
    for (var k = first; k < end; k++) html += buildRow(rows[k].node, rows[k].key, rows[k].level, side);
    if (padBot > 0) html += '<div style="height:' + padBot + 'px"></div>';
  } else {
    for (var k2 = 0; k2 < rows.length; k2++) html += buildRow(rows[k2].node, rows[k2].key, rows[k2].level, side);
  }
  container.innerHTML = html;
  // 焦点恢复：重绘后把活跃行重新聚焦（虚拟：必要时先滚到可视区）
  var act = side === 'l' ? ACTIVE_L : ACTIVE_R;
  if (act) {
    var idx = -1;
    for (var i = 0; i < rows.length; i++) { if (rows[i].key === act) { idx = i; break; } }
    if (idx >= 0) {
      if (IS_VIRTUAL) {
        var top = idx * h;
        if (top < container.scrollTop) container.scrollTop = top;
        else if (top + h > container.scrollTop + container.clientHeight) container.scrollTop = top + h - container.clientHeight;
      }
      var el = container.querySelector('[data-key="' + act + '"]');
      if (el && el.focus) el.focus();
    }
  }
}
function updateCounts(){
  var l = root.querySelector('[data-cnt="l"]'); if (l) l.textContent = CHK_L.size || '';
  var r = root.querySelector('[data-cnt="r"]'); if (r) r.textContent = CHK_R.size || '';
}
function refreshButtons(){
  root.querySelectorAll('.${uid}-btn').forEach(function(b){
    var act = b.getAttribute('data-act');
    if (act === 'toRight') b.classList.toggle('is-off', DISABLED || CHK_L.size === 0);
    else if (act === 'toRightAll') b.classList.toggle('is-off', DISABLED || LEFT.length === 0);
    else if (act === 'toLeftAll') b.classList.toggle('is-off', DISABLED || RIGHT.length === 0);
    else if (act === 'toLeft') b.classList.toggle('is-off', DISABLED || CHK_R.size === 0);
  });
  root.querySelectorAll('.${uid}-mini').forEach(function(m){ m.classList.toggle('is-off', DISABLED); });
}
function render(){ paintList('l'); paintList('r'); updateCounts(); refreshButtons(); }
function selectAll(side){
  if (DISABLED) return;
  var list = side === 'l' ? LEFT : RIGHT;
  var set = side === 'l' ? CHK_L : CHK_R;
  allKeys(list).forEach(function(k){ set.add(k); });
}
function clearAll(side){
  if (DISABLED) return;
  if (side === 'l') CHK_L = new Set(); else CHK_R = new Set();
}
function setActive(side, key){ if (side === 'l') ACTIVE_L = key; else ACTIVE_R = key; }
function visibleKeys(side){
  var list = side === 'l' ? LEFT : RIGHT;
  var fq = side === 'l' ? FILTER_L : FILTER_R;
  var keep = null;
  if (fq) { keep = new Set(); matchedKeySet(list, fq, '', keep); }
  var effOpen = fq ? new Set(branchKeys(list, '', [])) : (side === 'l' ? OPEN_L : OPEN_R);
  return flatten(list, effOpen, keep).map(function(r){ return r.key; });
}
function moveOne(side, key){
  var list = side === 'l' ? LEFT : RIGHT;
  var chk = side === 'l' ? CHK_L : CHK_R;
  var opn = side === 'l' ? OPEN_L : OPEN_R;
  cascadeToggle(list, chk, key);
  if (opn.has(key)) opn.delete(key); else opn.add(key);
  setActive(side, key);
}
function bindList(side){
  var container = root.querySelector('.${uid}-list[data-list="' + side + '"]');
  if (!container || container.__tbBound) return;
  container.__tbBound = true;
  container.addEventListener('scroll', function(){ if (IS_VIRTUAL) paintList(side); });
  container.addEventListener('click', function(e){
    if (DISABLED) return;
    var row = e.target.closest ? e.target.closest('.${uid}-row') : null;
    if (!row) return;
    var key = row.getAttribute('data-key');
    moveOne(side, key);
    render();
  });
  container.addEventListener('keydown', function(e){
    if (DISABLED) return;
    var keys = visibleKeys(side);
    if (!keys.length) return;
    var act = side === 'l' ? ACTIVE_L : ACTIVE_R;
    var idx = -1;
    for (var i = 0; i < keys.length; i++) { if (keys[i] === act) { idx = i; break; } }
    var clamp = function(n){ return Math.max(0, Math.min(keys.length - 1, n)); };
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(side, keys[clamp(idx < 0 ? 0 : idx + 1)]); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(side, keys[clamp(idx < 0 ? 0 : idx - 1)]); render(); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(side, keys[0]); render(); }
    else if (e.key === 'End') { e.preventDefault(); setActive(side, keys[keys.length - 1]); render(); }
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (idx < 0) { setActive(side, keys[0]); render(); return; }
      moveOne(side, keys[idx]);
      render();
    }
  });
}
function bindSearch(side){
  var input = root.querySelector('.${uid}-box[data-side="' + side + '"]');
  if (!input || input.__tbBound) return;
  input.__tbBound = true;
  input.addEventListener('input', function(e){
    var v = e.target.value;
    if (side === 'l') FILTER_L = v; else FILTER_R = v;
    render();
  });
}
function bindBtns(){
  root.querySelectorAll('[data-act]').forEach(function(b){
    if (b.__tb) return;
    b.__tb = true;
    b.addEventListener('click', function(e){
      e.stopPropagation();
      if (DISABLED || b.classList.contains('is-off')) return;
      var act = b.getAttribute('data-act');
      var side = b.getAttribute('data-side');
      if (act === 'toRight') {
        var r = extract(LEFT, CHK_L);
        LEFT = r.rest; RIGHT = append(RIGHT, r.moved);
        OPEN_R = new Set([...OPEN_R, ...branchKeys(r.moved, '', [])]);
        CHK_L = new Set();
      } else if (act === 'toRightAll') {
        var r2 = extract(LEFT, new Set(allKeys(LEFT)));
        LEFT = r2.rest; RIGHT = append(RIGHT, r2.moved);
        OPEN_R = new Set([...OPEN_R, ...branchKeys(r2.moved, '', [])]);
        CHK_L = new Set();
      } else if (act === 'toLeft') {
        var r3 = extract(RIGHT, CHK_R);
        RIGHT = r3.rest; LEFT = append(LEFT, r3.moved);
        OPEN_L = new Set([...OPEN_L, ...branchKeys(r3.moved, '', [])]);
        CHK_R = new Set();
      } else if (act === 'toLeftAll') {
        var r4 = extract(RIGHT, new Set(allKeys(RIGHT)));
        RIGHT = r4.rest; LEFT = append(LEFT, r4.moved);
        OPEN_L = new Set([...OPEN_L, ...branchKeys(r4.moved, '', [])]);
        CHK_R = new Set();
      } else if (act === 'selAll') { selectAll(side); }
      else if (act === 'clear') { clearAll(side); }
      render();
    });
  });
}
function boot(){
  // 接口模式：数据异步到达后 loader 调 root.__trBoot 重入本函数——root.__tree 已挂归一树；
  // 静态模式 root.__tree 恒 undefined → 回落编译期烘入的 TREE（行为不变）。
  // 轮询刷新同理：每次数据到达整栏重排（勾选/展开/激活态重置），与 tree-menu/select/table 同口径。
  var src = root.__tree || TREE;
  var r = extract(src, RIGHT_KEYS);
  LEFT = r.rest; RIGHT = r.moved;
  OPEN_L = openSetOf(LEFT); OPEN_R = openSetOf(RIGHT);
  CHK_L = new Set(); CHK_R = new Set();
  ACTIVE_L = null; ACTIVE_R = null;
  render();
}
/* 接口模式重渲染入口：loader 归一完数据后回调它重排双栏（静态模式无人调用，惰性无害） */
root.__trBoot = boot;
bindList('l'); bindList('r'); bindSearch('l'); bindSearch('r'); bindBtns(); boot();
/* 容器尺寸变化 / 隐藏→可见：clientHeight 由 0 变实值后必须重绘（对齐家族 ResizeObserver 注入） */
if (typeof ResizeObserver !== 'undefined') {
  try {
    var __ro = new ResizeObserver(function(){ if (IS_VIRTUAL) { paintList('l'); paintList('r'); } });
    root.querySelectorAll('.${uid}-list').forEach(function(l){ __ro.observe(l); });
  } catch (e) {}
}
`;
}
