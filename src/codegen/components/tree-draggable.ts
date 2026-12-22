import i18n from "../../core/i18n";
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
 * tree-draggable 拖拽树 → HTML（与编辑区 TreeDraggableRenderer 结构同构）
 *
 * 状态铁律（同 tree）：展开/选中/拖拽态全由**类规则**承载，inline 只给恒定属性。
 *  - `.…-lbl.is-open`→ 展开
 *  - `.…-lbl.is-drag`     → 被拖起（半透明）
 *  - `.…-lbl.is-drop-in`  → 可作为容器放入（内描边）
 *  - `.…-drop-line`       → 同层重排指示线
 *
 * 移动语义与编辑区共用数据层 moveTreeNode 同一套算法（不可变 + 先摘后插 + 防环）。
 * 拖拽只改浏览器内内存树，不回写数据源。
 */
export const treeDraggableCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const fmap = buildTreeFieldMap(c);
  const s = resolveTreeStyle(c);
  const uid = `tree-dg-${Math.random().toString(36).slice(2, 9)}`;

  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
  const expandLevel = Number(c.defaultExpandLevel ?? 99);
  const openNewTab = c.openNewTab === true;
  const linkCtx = { openNewTab, preview: ctx.preview, pages: ctx.scene?.views ?? [] };
  const sharedRuntime = treeActionRuntime(linkCtx, buildTreeFieldMap(c));
  // 懒加载配置（与编辑区 useTreeLazyLoad 同口径）：lazyUrl 为空 → 整棵树下文零变化
  // ⚠️ 仅静态模式消费：接口模式是本变体既有的深度降级（拍平根层、无交互），懒加载无落点；
  // 且拖拽内核不走 lazy 合并 → API 模式强制关闭 lazyEnabled，避免渲染期懒加载请求干扰拖拽
  const lazyUrl = String(c.lazyUrl ?? "");
  const lazyEnabled = !isApi && lazyUrl.trim().length > 0;
  const lazyMethod = String(c.lazyMethod ?? "GET").toUpperCase();
  const lazyHeaders = typeof c.lazyHeaders === "string" ? c.lazyHeaders : (c.lazyHeaders ? JSON.stringify(c.lazyHeaders) : "");
  const lazyAuth = readAuthEnabled(eff.authEnabled) === true;

  // 增量写回（API 模式拖完同步服务器；P1）：保存地址/方法/请求体模板 + 认证复用取数口径
  const saveUrl = String(eff.apiSaveUrl ?? "").trim();
  const saveMethod = String(eff.apiSaveMethod ?? "POST").toUpperCase();
  const saveBody = String(eff.apiSaveBody ?? "");
  // 保存认证（P2-4 解耦）：优先读独立键 apiSaveAuth；该键缺失（旧配置）= 回落取数认证 eff.authEnabled，
  // 保零回归；显式设置（含 null=跟随站点全局）则独立控制写回请求的 Token 注入。
  const saveAuthRaw = (eff as Record<string, unknown>).apiSaveAuth;
  const saveAuthTri = saveAuthRaw === undefined ? readAuthEnabled(eff.authEnabled) : readAuthEnabled(saveAuthRaw);
  const saveAuthLiteral = saveAuthTri === null ? "null" : String(saveAuthTri === true);

  // 节点图标（导航栏菜单项同款范式：数据里配 icon 才渲染；静态模式无图标 → 产物逐字节一致）
  const iconEnabled = isApi || treeHasIcon(data);

  // 连接线几何（与 tree.ts / tree-editable.ts 同口径）：
  //   RAIL = 竖轨相对行左缘的 x：子节点父导轨 = 箭头中心（padding-left 6 + 箭头宽 16 的一半 8 = 14）→ 线与图标对齐；indent<14 退化到行左缘；
  //   父节点子女导轨（stub 用）= RAIL。行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确，无运行时测量
  const RAIL = Math.min(14, s.indent);

  const rules = [
    `.${uid}-node{display:flex;flex-direction:column;position:relative;}`,
    `.${uid}-lbl{display:flex;align-items:center;gap:4px;padding:3px 6px;user-select:none;position:relative;z-index:1;border-radius:${s.radius}px;}`,
    `.${uid}-lbl{cursor:${s.disabled ? "default" : "grab"};}`,
    `.${uid}-lbl.is-drag{opacity:${s.dragOpacity};cursor:grabbing;}`,
    `.${uid}-lbl:not(.is-ro):not(.is-drag):not(.is-sel):hover{background-color:${s.hoverBg};}`,
    `.${uid}-lbl.is-sel{background-color:${s.activeBg};}`,
    `.${uid}-lbl.is-sel .${uid}-txt{color:${s.activeColor};}`,
    `.${uid}-lbl.is-drop-in{box-shadow:inset 0 0 0 1px ${s.dropLineColor};}`,
    `.${uid}-drop-line{position:absolute;left:0;right:0;height:2px;background-color:${s.dropLineColor};z-index:3;pointer-events:none;}`,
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

  const buildNode = (node: TreeNodeModel, key: string, level: number, openKeys: Set<string>, isLast = false): string => {
    // 节点动作：独占点击（有动作时不连带展开折叠）—— 只输出有值的属性
    // 节点链接（导航栏同款 linkType）：属性烘制单源 nodeLinkOf，与运行时 actAttrsOf 同判据
    const actAttrs = nodeLinkOf(node, linkCtx).attrs;
    const hasChildren = !!(node.children && node.children.length > 0);
    // 懒加载箭头判据（与编辑区 canExpand 同口径）；未配 lazyUrl 时恒等于 hasChildren → 产物零变化
    const canExpand = hasChildren || (lazyEnabled && !node.isLeaf);
    const isOpen = openKeys.has(key);
    const arrow = canExpand
      ? (s.showIcon
        ? `<span class="${uid}-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>`
        : "")
      : `<span class="${uid}-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>`;
    const lblSx = `margin-left:${level * s.indent}px;`
      + (s.rowHeight > 0 ? `height:${s.rowHeight}px;` : "");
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
    return `<div class="${uid}-node${nodeLineCls}"${railStyle}>`
      + `<div class="${uid}-lbl${isOpen && canExpand ? " is-open" : ""}${s.disabled ? " is-ro" : ""}${lblLineCls}" `
      + `role="treeitem" aria-expanded="${canExpand ? isOpen : false}" aria-selected="false" id="${uid}-node-${key}" `
      + `data-key="${key}"${canExpand ? ' data-branch="1"' : ""}`
      // 懒加载取值/状态源（未配 lazyUrl 不产出；置于 actAttrs 前，actionable 时值相同、浏览器取首个）
      + (lazyEnabled && node.loaded ? ' data-loaded="1"' : "")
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

  /**
   * 拖拽交互脚本（原生 HTML5 DnD）。
   * 放置位判定与编辑区一致：上 1/3=before / 中 1/3=inside / 下 1/3=after。
   * 移动算法与数据层 moveTreeNode 同口径：先摘后插、防环、索引钳制。
   */
  // 懒加载内核（lazyUrl 为空 → 空串；sharedRuntime 已提供 esc/normalize → 非自给；
  // 重建型流程：加载成功 → mergeLazyKids 合入 TREE → paint() 重绘，提示按 key 现查新元素）
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    emitMerge: true,
    usePaint: false,
    onLoaded: "mergeLazyKids(TREE, key, kids); paint();",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
  });
  // JS 侧 buildNode 的展开判据标识符（未配 lazyUrl 时恒为 hasKids → 产物逐字节一致）
  const K = lazyEnabled ? "canExpand" : "hasKids";
  const interactScript = `
<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  ${sharedRuntime}
  if (${s.disabled}) return;
  var TREE = ${JSON.stringify(data)};
  var EXPAND = ${JSON.stringify([...openKeys])};
  // 接口模式标志 + 默认展开层级（boot 时按层全展开，与静态模式同口径）
  var IS_API = ${isApi};
  var EXPAND_LEVEL = ${expandLevel};
  // 增量写回配置（API 模式且 SAVE_URL 非空时启用；缺省纯本地不报错）
  var SAVE_URL = ${JSON.stringify(saveUrl)};
  var SAVE_METHOD = ${JSON.stringify(saveMethod)};
  var SAVE_BODY = ${JSON.stringify(saveBody)};
  var SAVE_AUTH = ${saveAuthLiteral};
  var SEL = "";
  /* 拖拽源 key 的闭包真源。
     ⚠️ 不能靠 dragover/drop 里读 e.dataTransfer.getData：HTML5 DnD 规范中
     dragenter/dragover 期间 dataTransfer 处于 protected mode，getData() 返回
     空串（不抛错，try/catch 抓不到）→ 旧代码 if (!from) return 在 dragover
     直接跳过 preventDefault → 浏览器判定不可放置 → drop 永不触发 →
     整条拖拽链路死掉（2026-10-17 修复：用户实测"点击节点拖拽无任何效果"）。
     dragstart 时写入闭包变量，dragover/drop/dragend 都读它，同步可见。 */
  var DRAG_FROM = "";
  var DROP_BEFORE = ${s.dropBefore};
${lazyRuntime}${iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : ""}
  /* ── 移动内核（与编辑区 data/tableData/tree.moveTreeNode 同口径） ── */
  function isDescendant(key, anc){
    if (key === anc) return true;
    var a = anc.split('-'), k = key.split('-');
    if (k.length <= a.length) return false;
    for (var i=0;i<a.length;i++) if (a[i] !== k[i]) return false;
    return true;
  }
  function cloneList(list){
    return list.map(function(n){ return n.children ? { label:n.label, value:n.value, icon:n.icon, isLeaf:n.isLeaf, loaded:n.loaded, children:n.children.slice() } : { label:n.label, value:n.value, icon:n.icon, isLeaf:n.isLeaf, loaded:n.loaded }; });
  }
  function nodeAt(list, key){
    var parts = key.split('-'), idx = Number(parts[parts.length-1]);
    var cur = list;
    for (var i=0;i<parts.length-1;i++){ var n = cur[Number(parts[i])]; if(!n) return null; cur = n.children || []; }
    return cur[idx] || null;
  }
  function moveNode(fromKey, toParentKey, toIndex){
    if (toParentKey && isDescendant(toParentKey, fromKey)) return TREE;
    var fp = fromKey.split('-'), fIdx = Number(fp[fp.length-1]), fPre = fp.slice(0,-1);
    var fList = TREE;
    for (var i=0;i<fPre.length;i++){ var n=fList[Number(fPre[i])]; if(!n) return TREE; fList = n.children || []; }
    var src = fList[fIdx];
    if (!src) return TREE;
    /* detached 必须全量拷贝节点字段（icon 丢了拖完图标消失；loaded 丢了懒加载标记失效）——
       与数据层 moveTreeNode 的 {...source} 同口径（2026-10-16 修复：此前只拷 label/value/isLeaf/children） */
    var detached = { label:src.label, value:src.value, icon:src.icon, isLeaf:src.isLeaf, loaded:src.loaded, children: src.children ? src.children.slice() : undefined };
    var out = cloneList(TREE);
    var curFrom = out;
    for (var j=0;j<fPre.length;j++) curFrom = curFrom[Number(fPre[j])].children;
    curFrom.splice(fIdx, 1);
    var target;
    if (!toParentKey) target = out;
    else {
      var tp = toParentKey.split('-'), tPre = tp.slice(0,-1), tIdx = Number(tp[tp.length-1]);
      var pList = out;
      for (var k2=0;k2<tPre.length;k2++){ var n2=pList[Number(tPre[k2])]; if(!n2) return TREE; pList = n2.children || []; }
      /* 目标父索引修正：与源同父且排在源之前 → 摘除后前移一位 */
      var pIdx = tIdx;
      if ((fPre.length?fPre.join('-'):'') === (tPre.length?tPre.join('-'):'') && fIdx < tIdx) pIdx = tIdx - 1;
      var parent = pList[pIdx];
      if (!parent) return TREE;
      if (!parent.children) parent.children = [];
      target = parent.children;
    }
    /* 插入位同层修正：与源同父且源在目标位之前 → 摘除后前移一位。
       ⚠️ 判据必须是 srcParent === toParentKey（目标父本身）——
       2026-10-16 修复：此前与 toParentKey 的父链比（差一层），非根同层前移重排全部落错位
       （根层因两侧都是 "" 偶然正确，向后/跨层不受影响，故一直没被发现） */
    var srcParent = fPre.length ? fPre.join('-') : '';
    var at = (srcParent === toParentKey && fIdx < toIndex) ? toIndex - 1 : toIndex;
    if (at < 0) at = 0;
    if (at > target.length) at = target.length;
    target.splice(at, 0, detached);
    return out;
  }

  /* ── 键路径配套（与数据层 moveTreeNodeKeyed / remapTreeKey 同口径）───
     键是层级索引路径，移动后旧键全部漂移 → EXPAND/SEL 必须重映射，
     否则「该折叠的展开、该展开的折叠、选中错行」。 */
  function childListOf(tree, parentKey){
    if (!parentKey) return tree;
    var p = parentKey.split('-');
    var cur = tree;
    for (var i=0;i<p.length;i++){ var n = cur[Number(p[i])]; if (!n) return null; cur = n.children || []; }
    return cur;
  }
  /* 复算实际插入位（moveNode 内部同口径：同父前移修正 → 钳制；目标层长度从新树取）
     newParentKey：目标父在**新树**里的键（同父前移场景旧键漂移指不到 → 由 applyMove 先行重映射传入；
     缺省回落 toParentKey，兼容既有直调点） */
  function insertAtFor(fromKey, toParentKey, toIndex, nextTree, newParentKey){
    var fp = fromKey.split('-'), fIdx = Number(fp[fp.length-1]);
    var fPre = fp.slice(0,-1);
    var sameParent = (fPre.length?fPre.join('-'):'') === toParentKey;
    var at = (sameParent && fIdx < toIndex) ? toIndex - 1 : toIndex;
    var tl = childListOf(nextTree, newParentKey || toParentKey);
    if (!tl) return 0;
    /* 钳制上界是**摘除后**的长度（= 新树目标层长度 - 1，被移节点必在该层）——
       与 moveNode 内部 targetList（摘除后）同口径；用插入后长度会把末尾插入算错一位 */
    var postRemoval = Math.max(0, tl.length - 1);
    if (at < 0) at = 0;
    if (at > postRemoval) at = postRemoval;
    return at;
  }
  function newKeyOf(toParentKey, at){ return toParentKey ? toParentKey + '-' + at : String(at); }
  /* 键重映射（与数据层 remapTreeKey 同规则：①自身/子树换前缀 ②源后兄弟-1 ③目标位后+1，②③可叠加） */
  function remapKeys(keys, fromKey, newKey, toParentKey, at){
    var out = [];
    for (var i=0;i<keys.length;i++){
      var k = keys[i];
      if (k === fromKey) { out.push(newKey); continue; }
      if (k.indexOf(fromKey + '-') === 0) { out.push(newKey + k.slice(fromKey.length)); continue; }
      var kp = k.split('-'), kIdx = Number(kp[kp.length-1]);
      var kParent = kp.slice(0,-1).join('-');
      var fp = fromKey.split('-'), fIdx = Number(fp[fp.length-1]);
      var fParent = fp.slice(0,-1).join('-');
      var idx = kIdx;
      if (kParent === fParent && kIdx > fIdx) idx -= 1;
      if (kParent === toParentKey && idx >= at) idx += 1;
      out.push(kParent ? kParent + '-' + idx : String(idx));
    }
    return out;
  }
  /* 移动总入口（鼠标 drop / 键盘 Ctrl+方向键共用）：改树 → 重映射 EXPAND/SEL → 重绘 */
  function applyMove(fromKey, toParentKey, toIndex){
    var next = moveNode(fromKey, toParentKey, toIndex);
    if (next === TREE) return false;
    /* 目标父**新键**先行重映射：同父且源在目标父之前时，摘除源会让目标父在新树里
       前移一位（旧 toParentKey 指不到 → [alpha,beta] 拖 alpha 进 beta，beta "1"→"0"）。
       该重映射只依赖 fromKey 的规则②，与 nk/at 无关 → 可先行计算，无循环依赖。
       下方 at 钳制层、nk、EXPAND 自动展开、写回 payload 全部用新键链。 */
    var tk = toParentKey ? remapKeys([toParentKey], fromKey, "", toParentKey, 0)[0] : "";
    var at = insertAtFor(fromKey, toParentKey, toIndex, next, tk);
    var nk = newKeyOf(tk, at);
    /* 拖前快照：moveNode 返回新树（不可变），旧 TREE 未被改动 → 回滚直接复用该引用；
       EXPAND 在下方被 remap（重赋值新数组），故先 slice 留底。 */
    var snapTREE = TREE;
    var snapEXPAND = EXPAND.slice();
    TREE = next;
    EXPAND = remapKeys(EXPAND, fromKey, nk, toParentKey, at);
    /* inside 放置/降级后自动展开目标父（tk 已是新键），让结果可见（同层移动时父本就展开，幂等） */
    if (tk) {
      if (EXPAND.indexOf(tk) < 0) EXPAND.push(tk);
    }
    if (SEL) SEL = remapKeys([SEL], fromKey, nk, toParentKey, at)[0];
    paint();
    /* 增量写回：仅接口模式 + 配置了保存地址。乐观更新已落地（TREE 改 + paint），
       异步 POST 同步服务器；失败回滚 + toast（见 doSaveMove）。层级 key 绝不发后端
       （拖完会漂移）——只发节点稳定 id（value / FMAP.id）。
       nk/tk/at 都是**新树键**：moved 节点 = nodeAt(TREE,nk)，目标父 = nodeAt(TREE,tk)。 */
    if (IS_API && SAVE_URL) saveMove(nk, tk, at, snapTREE, snapEXPAND);
    return true;
  }

  /* ── 增量写回后端（API 模式；P1）──
     约定（前端定、后端自实现）：{ action:"move", nodeId, parentId, index }
       · nodeId   被拖节点稳定 id（value 优先，缺失降级层级 key）
       · parentId 新父稳定 id（根层用 ""；缺失降级层级 key）
       · index    新父下插入序号（与 moveNode 同口径）
     乐观更新已落地（TREE 已改 + paint），此处仅异步同步；失败回滚 + 轻提示。
     认证与取数同源（SAVE_AUTH 三态：null 跟随全局 __WC_AUTH_ENABLED、true/false 显式）。
     ⚠️ 200 即视为成功：后端须**先落库再返回 200**。成功后 dirty 清除，下一轮轮询
     renderBody 会以服务器数据整树覆盖（dirty 只挡"保存中"窗口）—— 后端若收 200
     却不落库（或异步延迟），用户的拖拽会被静默弹回。此契约已写进属性栏 diagnose。 */
  function buildSaveHeaders(){
    var headers = {};
    var dh = window.__WC_DEFAULT_HEADERS || {};
    for (var k in dh) headers[k] = dh[k];
    var useAuth = SAVE_AUTH === null ? (window.__WC_AUTH_ENABLED || false) : (SAVE_AUTH === true);
    if (useAuth) {
      var storage = window.__WC_TOKEN_STORAGE || "localStorage";
      var key = window.__WC_TOKEN_KEY || "auth_token";
      var hdr = window.__WC_TOKEN_HEADER || "Authorization";
      var prefix = window.__WC_TOKEN_PREFIX !== undefined ? window.__WC_TOKEN_PREFIX : "Bearer ";
      var token = null;
      if (storage === "localStorage") { try { token = localStorage.getItem(key); } catch(e){} }
      else if (storage === "sessionStorage") { try { token = sessionStorage.getItem(key); } catch(e){} }
      else if (storage === "memory") { token = (window.__webcraft_memory_cache || {})[key]; }
      if (token) headers[hdr] = prefix + token;
    }
    return headers;
  }
  /* 组装写回体：优先用用户模板 SAVE_BODY（替换占位符后 JSON.parse），解析失败降级默认体。
     占位符：{nodeId}/{parentId}/{index}/{fromKey}/{toParentKey}。
     入参全是**新树键**（applyMove 算好传入）：nk=被移节点新键、tk=目标父新键（""=根层）、at=落位序号。 */
  function buildSavePayload(nk, tk, at){
    var moved = nodeAt(TREE, nk);
    if (!moved) return null;
    /* 稳定 id：节点 value 优先（拖完层级 key 漂移，发 key 后端对不上）；value 缺失才降级 key */
    var nodeId = moved.value != null ? String(moved.value) : nk;
    var parentNode = tk ? nodeAt(TREE, tk) : null;
    var parentId = parentNode && parentNode.value != null ? String(parentNode.value) : (tk || "");
    var base = { action: "move", nodeId: nodeId, parentId: parentId, index: at };
    if (!SAVE_BODY) return base;
    try {
      var tpl = SAVE_BODY
        .replace(/\{nodeId\}/g, nodeId)
        .replace(/\{parentId\}/g, parentId)
        .replace(/\{index\}/g, String(at))
        .replace(/\{fromKey\}/g, nk)
        .replace(/\{toParentKey\}/g, tk);
      return JSON.parse(tpl);
    } catch(e) { return base; }
  }
  function showToast(msg){
    try {
      var t = document.createElement("div");
      t.textContent = msg;
      t.setAttribute("style", "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:rgba(0,0,0,.82);color:#fff;padding:8px 14px;border-radius:6px;font-size:13px;z-index:99999;max-width:80vw;box-shadow:0 2px 8px rgba(0,0,0,.3)");
      (document.body || root).appendChild(t);
      setTimeout(function(){ if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
    } catch(_){}
  }
  /* 保存串行队列（2026-10-17 审计修复：乱序保存会把无辜的拖拽一起回滚）。
     旧实现各自为战，两次拖拽间隔小于一次 fetch RTT 时（慢网/慢后端常见）三个错：
     ① __tdgDirty 是布尔：前一个完成即清除后一个的轮询保护 → 空窗被 renderBody 整树覆盖；
     ② 回滚用整树快照：前一个失败把其后开始的拖拽一并撤回，后一个若成功还不重绘
        → 界面丢失、服务端却有，两边不一致；
     ③ 后一个的 payload 基于前一个成功的假设，前一个失败后它发给服务器即是错前提。
     改法：saveChain 串行链 + savePending 待发队列。快照语义随之自洽（每次保存开始时
     的树 = 上一次保存完成后的树）；任一环失败 → 作废其后全部未发项（前提已失效）+
     回滚到本次快照 + toast 明示撤销范围。用户重拖即可，零静默错误。 */
  var saveChain = Promise.resolve();
  var savePending = [];
  function doSaveMove(payload, snapTREE, snapEXPAND){
    var item = { payload: payload, snapTREE: snapTREE, snapEXPAND: snapEXPAND, cancelled: false };
    savePending.push(item);
    /* 轮询保护：保存进行中（含排队）标记 dirty，loader 的 renderBody 跳过覆盖
       （见 renderBody 顶部）；队列排空才清除，下一轮轮询照常渲染。 */
    root.__tdgDirty = true;
    function finishSave(){
      var i = savePending.indexOf(item);
      if (i >= 0) savePending.splice(i, 1);
      if (savePending.length === 0) root.__tdgDirty = false;
    }
    saveChain = saveChain.then(function(){
      if (item.cancelled) return;  // 前序失败 → 本项作废：请求不发、树不动
      var body = typeof item.payload !== "string" ? JSON.stringify(item.payload) : item.payload;
      // 三层分离：window.__wc_http.request 是首选（http.ts 内部处理 auth 三态/默认头/Content-Type）。
      // 若 http.js 未加载（纯内联 IIFE/沙箱 eval 场景），降级到内联 fetch 以保持兼容。
      var req = window.__wc_http;
      if (req && typeof req.request === "function") {
        return req.request(SAVE_URL, {
          method: SAVE_METHOD, data: item.payload,
          auth: SAVE_AUTH === null ? undefined : SAVE_AUTH,
        }).then(function(){});
      }
      var headers = {};
      if (SAVE_AUTH === null ? (window.__WC_AUTH_ENABLED || false) : (SAVE_AUTH === true)) {
        try { var tk = localStorage.getItem(window.__WC_TOKEN_KEY || "auth_token"); if (tk) headers[window.__WC_TOKEN_HEADER || "Authorization"] = (window.__WC_TOKEN_PREFIX !== undefined ? window.__WC_TOKEN_PREFIX : "Bearer ") + tk; } catch(_){}
      }
      headers["Content-Type"] = "application/json";
      return fetch(SAVE_URL, { method: SAVE_METHOD, headers: headers, body: body })
        .then(function(res){ if (!res.ok) throw new Error("HTTP " + res.status); })
        .catch(function(e){
          /* 失败：回滚本次 + 作废其后未发项 + 明示撤销范围 */
          var dropped = 0;
          for (var i = savePending.indexOf(item) + 1; i < savePending.length; i++){
            savePending[i].cancelled = true; dropped++;
          }
          TREE = item.snapTREE; EXPAND = item.snapEXPAND; paint();
          showToast("${i18n.t("codegen:cg.dragSaveFail")}" + (dropped > 0 ? "${i18n.t("codegen:cg.unsavedChangesPrefix")}" + dropped + "${i18n.t("codegen:cg.unsavedChangesSuffix")}" : "") + "（" + (e && e.message ? e.message : "${i18n.t("codegen:cg.networkError")}") + "）");
          if (window.__WC_TREE_ON_SAVE_FAIL) { try { window.__WC_TREE_ON_SAVE_FAIL(e); } catch(_){} }
        });
    }).then(finishSave, finishSave);
  }
  function saveMove(nk, tk, at, snapTREE, snapEXPAND){
    var payload = buildSavePayload(nk, tk, at);
    if (!payload) return;
    doSaveMove(payload, snapTREE, snapEXPAND);
  }

  // 连接线几何（与 TS buildNode / 编辑区同口径）：RAIL=竖轨相对行左缘的 x（子节点父导轨=箭头中心 14；父节点子女导轨 stub 用）
  // ⚠️ UID/INDENT 是 JS buildNode 的运行时变量（API renderBody 同款声明）——
  //    2026-10-16 修复：静态脚本此前漏声明，paint() 首帧即 ReferenceError，
  //    整个交互脚本死掉（点击展开/拖拽/选中全失效），而预烘 HTML 看着正常 →
  //    字符串级 parity 测试零覆盖，行为级测试（eval 产物脚本）一发命中。
  var UID = ${JSON.stringify(uid)};
  var INDENT = ${s.indent};
  var RAIL = Math.min(14, ${s.indent});
  function buildNode(node, key, level, openSet, isLast){
    var hasKids = !!(node.children && node.children.length);
${lazyEnabled ? "    var canExpand = hasKids || (LAZY_ON && !node.isLeaf);" : ""}
    var isOpen = !!openSet[key];
    var arrow = ${K}
      ? '${s.showIcon ? `<span class="${uid}-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>` : ""}'
      : '<span class="${uid}-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
    var sx = 'margin-left:' + (level * ${s.indent}) + 'px;' + (${s.rowHeight} > 0 ? ('height:' + ${s.rowHeight} + 'px;') : '');
    var lineOn = ${s.showLine} && level > 0;
    var childCls = lineOn ? ' is-child' + (isLast ? ' is-last' : '') : '';
    var nodeLineCls = lineOn ? ' ln' + (isLast ? ' ln-last' : '') : '';
    var railStyle = lineOn ? ' style="--rail-x:' + ((level-1)*INDENT + RAIL) + 'px"' : '';
    var stub = ${s.showLine} && ${K} ? '<i class="${uid}-stub"></i>' : '';
    var kids = hasKids
      ? '<div class="${uid}-kids' + (isOpen ? ' is-open' : '') + '" data-kids="' + key + '">' + node.children.map(function(ch, i){ return buildNode(ch, key + '-' + i, level + 1, openSet, i === node.children.length - 1); }).join('') + '</div>'
      : '';
    return '<div class="' + UID + '-node' + nodeLineCls + '"' + railStyle + '>'
      + '<div class="${uid}-lbl' + (${K} && isOpen ? ' is-open' : '') + childCls + '" role="treeitem" aria-expanded="' + (${K} ? isOpen : false) + '" aria-selected="false" id="${uid}-node-' + key + '" data-key="' + key + '"' + (${K} ? ' data-branch="1"' : '')${lazyEnabled ? " + (node.loaded ? ' data-loaded=\"1\"' : '') + (node.value != null ? ' data-value=\"' + esc(String(node.value)) + '\"' : '')" : ""} + ' style="' + sx + '" draggable="true">'
      + arrow${iconEnabled ? " + nodeIcon(node)" : ""} + stub + '<span class="${uid}-txt">' + esc(node.label) + '</span>'${lazyEnabled ? `\n      + '<span class="${uid}-hint"></span>'` : ""} + '</div>'
      + kids + '</div>';
  }
  /* 接口模式 boot 全展开：收集所有有 children 的键路径（与静态 collectBranchKeys 同口径） */
  function collectBranchAll(nodes){
    var out = [];
    (function walk(ns, pk){
      (ns || []).forEach(function(n, i){
        var k = pk ? pk + '-' + i : '' + i;
        if (n.children && n.children.length) { out.push(k); walk(n.children, k); }
      });
    })(nodes, '');
    return out;
  }
  function paint(){
    var openSet = {}; EXPAND.forEach(function(k){ openSet[k]=true; });
    var box = root.querySelector('.${uid}-box');
    box.innerHTML = TREE.length
      ? '<div style="display:flex;flex-direction:column;gap:${s.gap}px">' + TREE.map(function(n, i){ return buildNode(n, String(i), 0, openSet, i === TREE.length - 1); }).join('') + '</div>'
      : '<div class="${uid}-empty">' + esc(${JSON.stringify(s.emptyText)}) + '</div>';
    bind();
    paintSelKey();
  }
  /* 选中态（类 + aria 双写，与家族 tree.ts paintSel 同口径）；SEL 供重绘后复原 */
  function paintSel(lbl){
    root.querySelectorAll('.${uid}-lbl').forEach(function(x){
      var on = x === lbl;
      x.classList.toggle('is-sel', on);
      x.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    SEL = lbl ? lbl.getAttribute('data-key') : '';
    root.setAttribute('aria-activedescendant', lbl ? (lbl.getAttribute('id') || '') : '');
  }
  function paintSelKey(){
    if (!SEL) return;
    var l = root.querySelector('.${uid}-lbl[data-key="' + SEL + '"]');
    if (l) paintSel(l);
  }
  function clearDropMarks(){
    root.querySelectorAll('.${uid}-lbl.is-drop-in').forEach(function(x){ x.classList.remove('is-drop-in'); });
    root.querySelectorAll('.${uid}-drop-line').forEach(function(x){ x.parentNode.removeChild(x); });
  }
  function markDrop(lbl, where){
    clearDropMarks();
    if (where === 'inside') { lbl.classList.add('is-drop-in'); return; }
    var node = lbl.closest('.'+'${uid}'+'-node') || lbl.parentNode;
    var line = document.createElement('div');
    line.className = '${uid}-drop-line';
    if (where === 'before') { line.style.top = '0'; node.appendChild(line); }
    else { line.style.bottom = '0'; node.appendChild(line); }
  }
  function bind(){
    root.querySelectorAll('.${uid}-lbl').forEach(function(lbl){
      var key = lbl.getAttribute('data-key');
      lbl.addEventListener('dragstart', function(e){
        lbl.classList.add('is-drag');
        DRAG_FROM = key;
        try { e.dataTransfer.setData('text/plain', key); e.dataTransfer.effectAllowed = 'move'; } catch(_){}
      });
      lbl.addEventListener('dragend', function(){
        lbl.classList.remove('is-drag');
        DRAG_FROM = "";
        clearDropMarks();
      });
      lbl.addEventListener('dragover', function(e){
        /* dragover 期间 dataTransfer 处于 protected mode，getData 返回空串 ——
           必须用闭包变量 DRAG_FROM 判据（drop 时同理）。 */
        if (!DRAG_FROM || DRAG_FROM === key) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch(_){}
        var rect = lbl.getBoundingClientRect();
        var ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
        var where = ratio < 0.33 ? 'before' : (ratio > 0.67 ? 'after' : 'inside');
        if (where === 'before' && !DROP_BEFORE) where = 'inside';
        markDrop(lbl, where);
      });
      lbl.addEventListener('dragleave', function(){ clearDropMarks(); });
      lbl.addEventListener('drop', function(e){
        e.preventDefault(); e.stopPropagation();
        var from = DRAG_FROM;
        if (!from || from === key) { clearDropMarks(); return; }
        /* 复算放置位（drop 时 dragover 的标记可能已被清） */
        var rect = lbl.getBoundingClientRect();
        var ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
        var where = ratio < 0.33 ? 'before' : (ratio > 0.67 ? 'after' : 'inside');
        if (where === 'before' && !DROP_BEFORE) where = 'inside';
        if (where === 'inside' && isDescendant(key, from)) { clearDropMarks(); return; }
        /* 统一走 applyMove：改树 + EXPAND/SEL 键重映射 + 重绘
           （2026-10-16 修复：旧代码直接 EXPAND.push(key) 不重映射 → 拖完展开态/选中态错位到别的节点） */
        var toParent, toIndex;
        if (where === 'inside') { toParent = key; toIndex = 0; }
        else {
          var parts = key.split('-');
          var idx = Number(parts[parts.length-1]);
          toParent = parts.slice(0,-1).join('-');
          toIndex = where === 'before' ? idx : idx + 1;
        }
        applyMove(from, toParent, toIndex);
        clearDropMarks();
      });
      lbl.addEventListener('click', function(e){
        if (e.target.classList.contains('${uid}-drop-line')) return;
        activate(lbl);
      });
    });
  }
  /* 点击 / 键盘 Enter 共用：选中 → 动作独占 → 展开/折叠（重建型：EXPAND 是唯一真源，toggle 后重绘） */
  function activate(lbl){
    paintSel(lbl);
    // ⚠️ 独占：带动作的节点只执行动作，不连带展开折叠
    if (fire(lbl)) return;${lazyEnabled ? "\n    if (retryIfFailed(lbl)) return;" : ""}
    if (lbl.getAttribute('data-branch') === '1') {
      var akey = lbl.getAttribute('data-key');${lazyEnabled ? "\n      var willOpen = EXPAND.indexOf(akey) < 0;" : ""}
      var at = EXPAND.indexOf(akey);
      if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(akey);
      paint();${lazyEnabled ? "\n      /* 重建型：paint() 后旧 lbl 已 detached → 按 key 现查当前元素再加载 */\n      var fresh = root.querySelector('.${uid}-lbl[data-key=\"' + akey + '\"]');\n      if (willOpen && fresh) loadInto(fresh);" : ""}
    }
  }
  /* 可见行（折叠子树内的不可见）—— 键盘导航作用域，与家族 tree.ts visibleItems 同口径 */
  function visibleItems(){
    var all = root.querySelectorAll('.${uid}-lbl');
    var out = [];
    for (var i=0;i<all.length;i++){
      var p = all[i].parentElement, ok = true;
      while (p && p !== root) {
        if (p.classList.contains('${uid}-kids') && !p.classList.contains('is-open')) { ok = false; break; }
        p = p.parentElement;
      }
      if (ok) out.push(all[i]);
    }
    return out;
  }
  /* 键盘结构移动（与编辑区 keyboardMove 同口径：Ctrl+↑↓ 同层、Ctrl+→ 降级、Ctrl+← 升级） */
  function keyMove(dir){
    if (!SEL) return;
    var key = SEL;
    var parts = key.split('-');
    var idx = Number(parts[parts.length-1]);
    var parentKey = parts.slice(0,-1).join('-');
    var toParent, toIndex;
    if (dir === 'up') {
      if (idx <= 0) return;
      toParent = parentKey; toIndex = idx - 1;
    } else if (dir === 'down') {
      var sib = parentKey ? (nodeAt(TREE, parentKey) || {}).children : TREE;
      if (idx >= (sib ? sib.length : 0) - 1) return;
      toParent = parentKey; toIndex = idx + 1;
    } else if (dir === 'in') {
      if (idx <= 0) return;
      var prevKey = parentKey ? parentKey + '-' + (idx-1) : String(idx-1);
      var prev = nodeAt(TREE, prevKey);
      if (!prev) return;
      toParent = prevKey; toIndex = prev.children ? prev.children.length : 0;
    } else {
      if (!parentKey) return;
      var gp = parentKey.split('-');
      var pIdx = Number(gp.pop());
      toParent = gp.join('-');
      toIndex = pIdx + 1;
    }
    if (!applyMove(key, toParent, toIndex)) return;
    /* 焦点跟随：容器持焦（行元素不可聚焦），aria-activedescendant 指向新键 */
    root.setAttribute('aria-activedescendant', '${uid}-node-' + SEL);
  }
  /* 键盘导航挂 root 只绑一次（paint 重建会反复调 bind；per-lbl 监听随元素替换自然回收） */
  if (!root.__kb) {
    root.__kb = true;
    root.addEventListener('keydown', function(e){
      var items = visibleItems();
      if (!items.length) return;
      var cur = -1;
      for (var i=0;i<items.length;i++) if (items[i].classList.contains('is-sel')) cur = i;
      var clamp = function(n){ return Math.max(0, Math.min(items.length-1, n)); };
      var move = function(n){ paintSel(items[clamp(n)]); };
      var lbl = cur >= 0 ? items[cur] : null;
      var isBranch = !!(lbl && lbl.getAttribute('data-branch') === '1');
      var isOpenB = isBranch && lbl.classList.contains('is-open');
      var mod = e.ctrlKey || e.metaKey;
      switch (e.key) {
        case 'ArrowDown': e.preventDefault(); if (mod) keyMove('down'); else move(cur+1); break;
        case 'ArrowUp': e.preventDefault(); if (mod) keyMove('up'); else move(cur-1); break;
        case 'ArrowRight':
          e.preventDefault();
          if (mod) { keyMove('in'); break; }
          if (isBranch && !isOpenB) {
            EXPAND.push(lbl.getAttribute('data-key'));
            paint();${lazyEnabled ? "\n            var freshR = root.querySelector('.${uid}-lbl[data-key=\"' + lbl.getAttribute('data-key') + '\"]');\n            if (freshR) loadInto(freshR);" : ""}
          }
          else move(cur+1); /* 已展开 → 进入第一个子节点 */
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (mod) { keyMove('out'); break; }
          if (isBranch && isOpenB) {
            var at2 = EXPAND.indexOf(lbl.getAttribute('data-key'));
            if (at2 >= 0) EXPAND.splice(at2, 1);
            paint();
          }
          else move(cur-1); /* 已折叠 → 回到父节点 */
          break;
        case 'Enter': case ' ':
          e.preventDefault();
          if (cur < 0) move(0);
          else activate(lbl);
          break;
      }
    });
  }
  if (IS_API) {
    /* 接口模式：数据异步到达。loader 拉完把归一树挂 root.__tree 并调 root.__boot()。
       首次立即 boot 一次：__tree 空（fetch 未回）则跳过渲染，等 loader 回调再绘。
       boot 重设 TREE/EXPAND 并 paint（含 bind 拖拽内核）——拖拽在接口模式完全可用。 */
    root.__boot = function(){
      if (!root.__tree) return;
      TREE = root.__tree;
      EXPAND = EXPAND_LEVEL >= 99 ? collectBranchAll(TREE) : [];
      paint();
    };
    root.__boot();
  } else {
    paint();
  }
  /*__TDG_TEST_HOOK__*/
})();
</script>`;

  const staticTree = data.length === 0
    ? `<div class="${uid}-empty">${escapeHTML(s.emptyText)}</div>`
    : `<div style="display:flex;flex-direction:column;gap:${s.gap}px">`
      + data.map((n, i) => buildNode(n, String(i), 0, openKeys, i === data.length - 1)).join("")
      + `</div>`;

  const bodyHTML = `<div id="${uid}" role="tree" tabindex="0" style="${bodyStyle}"><div class="${uid}-box">${staticTree}</div></div>`;

  if (!isApi) return `${styleTag}${bodyHTML}${interactScript}`;

  /* ── 接口模式：运行时归一后交给同一套拖拽逻辑 ── */
  const renderBody = `
var FONT = ${s.fontSize};
var INDENT = ${s.indent};
var GAP = ${s.gap};
var RADIUS = ${s.radius};
var ROW_H = ${s.rowHeight};
var SHOW_ICON = ${s.showIcon};
var SHOW_LINE = ${s.showLine};
var EXPAND_LEVEL = ${expandLevel};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var UID = ${JSON.stringify(uid)};${iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : ""}

if (el.__tdgDirty) return;  // 轮询保护（P3）：本地拖拽保存进行中，不覆盖乐观更新
var FMAP = ${JSON.stringify(fmap ?? {})};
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
    var nval = FMAP.value ? raw[FMAP.value] : raw.value;
    if (nval != null) node.value = String(nval);
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}
var nodes = normalize(data);
/* 接口模式：不在此自绘（会覆盖 interactScript 的 .box 容器，拖拽内核 bind 失效）。
   把归一树挂 root.__tree，触发 interactScript 定义的 root.__boot() 重绘——拖拽内核随之可用。
   首屏 fetch 未回时 __tree 空，boot 内跳过渲染，等 loader 回调再绘。 */
if (!nodes.length) { el.__tree = []; var rbE = document.getElementById("${uid}"); if (rbE && rbE.__boot) rbE.__boot(); return; }
el.__tree = nodes;
var rb = document.getElementById("${uid}");
if (rb && rb.__boot) rb.__boot();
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

  return `${styleTag}${bodyHTML}${interactScript}${loader}`;
};
