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
import { resolveTreeStyle, cssText, type TreeStyle } from "../../editor/data/tableStyle";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";
import { treeLazyRuntime, treeIconCss, treeIconHtml, treeIconJs, treeHasIcon, treeCustomIconMap } from "./treeRuntime";

/**
 * 可编辑树编辑内核（行内改名/增删）共享运行时。
 *
 * 2026-10-14 提取：修复「接口模式空壳」——原先编辑内核只写在静态 interactScript 里，
 * API renderBody 取数后只建空容器、不渲染不绑定 → 接口模式整棵树不可用。
 * 本 helper 让**静态 interactScript 与 API renderBody 共用同一份内核**（对齐
 * tree-search / tree-checkbox 的 treeXxxKeyboardRuntime 双端共用范式）。
 *
 * 内核里的函数闭包引用**调用方提供**的三个外层变量：root（容器元素）、TREE（内存树数组）、
 * EXPAND（展开键数组）、EDITABLE_MODE（是否可交互，只读态整体阻断）。内核自带
 * NEW_LABEL 与 ALLOW_* 等开关、EDITABLE、UID_BOX、ROOT_ADD + esc/keysOf/buildNode/paint/nodeAt/parentList/
 * doAdd/doDel/doRename/bind，**不含** root/TREE/EXPAND/EDITABLE_MODE 定义、lazyRuntime 注入
 * 与 paint() 首调——这些由调用方按自身数据源拼接。
 *
 * opts.lazy：是否产懒加载分支（静态按 lazyEnabled；API 模式本组件不接懒加载 → 传 false）。
 * opts.icon：是否产节点图标（nodeIcon 由 treeIconJs 提供，调用方在 icon 时另行注入 treeIconJs）。
 */
function treeEditableRuntime(
  uid: string,
  s: TreeStyle,
  o: {
    lazy: boolean;
    icon: boolean;
    editable: boolean;
    allowRename: boolean;
    allowAdd: boolean;
    allowDelete: boolean;
    newNodeLabel: string;
    customIcons: Record<string, string>;
  },
): string {
  const K = o.lazy ? "canExpand" : "hasKids";
  return `
  var NEW_LABEL = ${JSON.stringify(o.newNodeLabel)};
  var ALLOW_RENAME = ${o.allowRename};
  var ALLOW_ADD = ${o.allowAdd};
  var ALLOW_DEL = ${o.allowDelete};
  var EDITABLE = ${o.editable};
${o.icon ? treeIconJs(uid, s.nodeIconSize, o.customIcons) : ""}
  function esc(t){
    return String(t).replace(/[&<>"']/g, function(m){
      return m==='&'?'&amp;':m==='<'?'&lt;':m==='>'?'&gt;':m==='"'?'&quot;':'&#39;';
    });
  }
  function keysOf(){
    var set = {};
    EXPAND.forEach(function(k){ set[k]=true; });
    return set;
  }
  var RAIL = Math.min(14, ${s.indent});
  function buildNode(node, key, level, openSet, isLast){
    var hasKids = !!(node.children && node.children.length);
${o.lazy ? "    var canExpand = hasKids || (LAZY_ON && !node.isLeaf);" : ""}
    var isOpen = !!openSet[key];
    var arrow = ${K}
      ? '${s.showIcon ? `<span class="${uid}-arrow" style="display:inline-flex;width:16px;height:16px"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>` : ""}'
      : '<span class="${uid}-leaf" style="display:inline-flex;width:6px;height:6px"><svg width="6" height="6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
    var sx = 'margin-left:' + (level * ${s.indent}) + 'px;' + (${s.rowHeight} > 0 ? ('height:' + ${s.rowHeight} + 'px;') : '');
    var lineOn = ${s.showLine} && level > 0;
    var childCls = lineOn ? ' is-child' + (isLast ? ' is-last' : '') : '';
    var nodeLineCls = lineOn ? ' ln' + (isLast ? ' ln-last' : '') : '';
    var railStyle = lineOn ? ' style="--rail-x:' + ((level-1)*${s.indent} + RAIL) + 'px"' : '';
    var stub = ${s.showLine} && ${K} ? '<i class="${uid}-stub"></i>' : '';
    var kids = hasKids
      ? '<div class="${uid}-kids' + (isOpen ? ' is-open' : '') + '" data-kids="' + key + '">' + node.children.map(function(ch, i){ return buildNode(ch, key + '-' + i, level + 1, openSet, i === node.children.length - 1); }).join('') + '</div>'
      : '';
    var act = (EDITABLE && (ALLOW_ADD || ALLOW_DEL))
      ? '<span class="${uid}-act">' + (ALLOW_ADD ? '<span class="${uid}-btn" data-add="' + key + '" title="添加子节点">+</span>' : '') + (ALLOW_DEL ? '<span class="${uid}-btn ${uid}-btn-del" data-del="' + key + '" title="删除节点">−</span>' : '') + '</span>'
      : '';
    return '<div class="${uid}-node' + nodeLineCls + '"' + railStyle + '>'
      + '<div class="${uid}-lbl' + (${K} && isOpen ? ' is-open' : '') + childCls + '" id="${uid}-node-' + key + '" role="treeitem" aria-expanded="' + (${K} ? (isOpen ? 'true' : 'false') : 'false') + '" data-key="' + key + '"' + (${K} ? ' data-branch="1"' : '')${o.lazy ? " + (node.loaded ? ' data-loaded=\"1\"' : '') + (node.value != null ? ' data-value=\"' + esc(String(node.value)) + '\"' : '')" : ""} + ' style="' + sx + '">'
      + arrow${o.icon ? " + nodeIcon(node)" : ""} + stub
      + '<span class="${uid}-txt">' + esc(node.label) + '</span>'${o.lazy ? `\n      + '<span class="${uid}-hint"></span>'` : ""}
      + ((EDITABLE && ALLOW_RENAME) ? '<input class="${uid}-edit" type="text" />' : '')
      + act
      + '</div>' + kids + '</div>';
  }
  function paint(){
    var openSet = keysOf();
    // ⚠️ 容器是 id="${uid}-body"（见 bodyHTML / API renderBody 的 el.innerHTML），不是 class。
    // 旧代码用 '.' + UID_BOX（类选择器）查询 → 永远返回 null → box.innerHTML 抛 TypeError →
    // paint() 在 bind() 之前崩溃 → 发布态整棵树的点击/键盘交互全失效（编辑端 React 走另一套故不受影响）。
    var box = root.querySelector('#' + UID_BOX);
    if (!box) return;
    box.innerHTML = TREE.length
      ? '<div style="display:flex;flex-direction:column;gap:${s.gap}px">' + TREE.map(function(n, i){ return buildNode(n, String(i), 0, openSet, i === TREE.length - 1); }).join('') + '</div>'
      : '<div class="${uid}-empty">' + esc(${JSON.stringify(s.emptyText)}) + '</div>';
    if (ROOT_ADD) box.innerHTML += '<div class="${uid}-add" data-add="">+ ' + esc(NEW_LABEL) + '</div>';
    bind();
  }
  var UID_BOX = '${uid}-body';
  var ROOT_ADD = ${o.editable && o.allowAdd ? "true" : "false"};

  /* ── 编辑内核（不可变纯函数语义，与编辑区 data/tableData/tree 同口径） ── */
  function nodeAt(list, key){
    var parts = key.split('-'), idx = Number(parts[parts.length-1]);
    var cur = list;
    for (var i=0;i<parts.length-1;i++){ var n = cur[Number(parts[i])]; if(!n) return null; cur = n.children || []; }
    return cur[idx] || null;
  }
  function parentList(list, key){
    var parts = key.split('-');
    var cur = list;
    for (var i=0;i<parts.length-1;i++){ var n = cur[Number(parts[i])]; if(!n) return null; cur = n.children || []; }
    return cur;
  }
  function doAdd(key){
    if (key) EXPAND.push(key); else EXPAND = EXPAND.slice();
    if (!key) {
      TREE = TREE.concat([{ label: NEW_LABEL }]);
      root.__localEdited = true;   // ④ 标记本地编辑，阻断后续轮询覆盖
      paint();
      // 对齐编辑端「新增后直接进入编辑态」：根级新增 key = 末位下标
      if (ALLOW_RENAME) enterEdit(root.querySelector('.' + '${uid}' + '-lbl[data-key="' + (TREE.length - 1) + '"]'));
      return;
    }
    var pl = parentList(TREE, key);
    if (!pl) return;
    var target = nodeAt(TREE, key);
    var idx = pl.indexOf(target);
    if (idx < 0) return;
    var newIdx = target.children ? target.children.length : 0;
    var newKey = key + '-' + newIdx;
    // 不可变：复制路径 → 目标若无children 先补 → push
    TREE = TREE.map(function(n){ return { label:n.label, value:n.value, children:n.children ? n.children.slice() : undefined }; });
    var cur = TREE;
    var p = key.split('-');
    for (var i=0;i<p.length-1;i++) cur = cur[Number(p[i])].children;
    var t = cur[Number(p[p.length-1])];
    if (!t.children) t.children = [];
    t.children.push({ label: NEW_LABEL });
    root.__localEdited = true;   // ④ 标记本地编辑，阻断后续轮询覆盖
    paint();
    // 子节点新增：新节点 key = 父键 + 原 children 长度（追加到末尾）
    if (ALLOW_RENAME) enterEdit(root.querySelector('.' + '${uid}' + '-lbl[data-key="' + newKey + '"]'));
  }
  function doDel(key){
    if (!key) return;
    var parts = key.split('-'), idx = Number(parts[parts.length-1]);
    TREE = TREE.map(function(n){ return { label:n.label, value:n.value, children:n.children ? n.children.slice() : undefined }; });
    var cur = TREE;
    for (var i=0;i<parts.length-1;i++) cur = cur[Number(parts[i])].children;
    cur.splice(idx, 1);
    root.__localEdited = true;   // ④ 标记本地编辑，阻断后续轮询覆盖
    paint();
  }
  function doRename(key, label){
    var parts = key.split('-'), idx = Number(parts[parts.length-1]);
    TREE = TREE.map(function(n){ return { label:n.label, value:n.value, children:n.children ? n.children.slice() : undefined }; });
    var cur = TREE;
    for (var i=0;i<parts.length-1;i++) cur = cur[Number(parts[i])].children;
    cur[idx] = { label: label, value: cur[idx].value, children: cur[idx].children };
    root.__localEdited = true;   // ④ 标记本地编辑，阻断后续轮询覆盖
    paint();
  }

  /* 进入就地编辑：双击改名 与「新增后自动改名」共用同一套逻辑；
   * 只切 is-editing 类 + 设输入框值 + focus，不写 inline（对齐族内状态铁律）。 */
  function enterEdit(lbl){
    if (!lbl) return;
    var input = lbl.querySelector('.' + '${uid}' + '-edit');
    if (!input) return;
    var txt = lbl.querySelector('.' + '${uid}' + '-txt');
    input.value = txt ? txt.textContent : '';
    lbl.classList.add('is-editing');
    input.focus();
    input.onkeydown = function(ev){
      ev.stopPropagation();
      if (ev.key === 'Enter') { commit(); }
      else if (ev.key === 'Escape') { lbl.classList.remove('is-editing'); }
    };
    input.onblur = function(){ commit(); };
    function commit(){
      var v = input.value.trim();
      lbl.classList.remove('is-editing');
      if (v) { var k = lbl.getAttribute('data-key'); if (k) doRename(k, v); }
    }
  }

  function bind(){
    root.querySelectorAll('.${uid}-lbl').forEach(function(lbl){
      /* 双击 → 编辑 */
      lbl.addEventListener('dblclick', function(e){
        if (!EDITABLE || !ALLOW_RENAME) return;
        if (e.target.classList.contains('${uid}-edit')) return;
        if (e.target.classList.contains('${uid}-btn')) return;
        enterEdit(lbl);
      });
      /* 单击 → 展开折叠（点箭头或行）；只读态整体阻断（对齐族内 disabled 口径，2026-10-14） */
      lbl.addEventListener('click', function(e){
        if (!EDITABLE_MODE) return;
        if (e.target.classList.contains('${uid}-edit')) return;
        if (e.target.classList.contains('${uid}-btn')) return;
        if (lbl.classList.contains('is-editing')) return;
        if (lbl.getAttribute('data-branch') !== '1') return;${o.lazy ? "\n        if (retryIfFailed(lbl)) return;" : ""}
        var key = lbl.getAttribute('data-key');
        var at = EXPAND.indexOf(key);${o.lazy ? "\n        var willOpen = at < 0;" : ""}
        if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(key);
        paint();${o.lazy ? "\n        /* 重建型：paint() 后旧 lbl 已 detached → 按 key 现查当前元素再加载 */\n        var fresh = root.querySelector('." + uid + "-lbl[data-key=\"' + key + '\"]');\n        if (willOpen && fresh) loadInto(fresh);" : ""}
      });
    });
    root.querySelectorAll('.${uid}-btn').forEach(function(btn){
      btn.addEventListener('click', function(e){
        e.stopPropagation();
        if (!EDITABLE) return;
        var add = btn.getAttribute('data-add');
        if (add != null) { doAdd(add); return; }
        var del = btn.getAttribute('data-del');
        if (del != null) doDel(del);
      });
    });
    root.querySelectorAll('.${uid}-add').forEach(function(add){
      add.addEventListener('click', function(e){
        e.stopPropagation();
        if (EDITABLE && ALLOW_ADD) doAdd('');
      });
    });
  }
`;
}

/**
 * 可编辑树键盘导航运行时（2026-10-14 补，对齐 tree-search/checkbox 的 treeXxxKeyboardRuntime 范式）。
 * 容器是外层 #uid（含 -body）；keydown 绑容器，方向键移 aria-activedescendant 焦点。
 * 语义（对齐编辑端 TreeEditableRenderer）：方向键移焦点 + 展开折叠；Enter = 就地改名
 * （派发 dblclick 复用 bind 的编辑进入逻辑：is-editing + input focus + commit 绑定）；
 * Space = 展开/折叠（派发 click 复用 bind 逻辑，含 EDITABLE_MODE 只读守卫 + 懒加载）。
 * 左右直接操作 EXPAND+paint（teSetOpen，带 EDITABLE_MODE 只读守卫）；挂 __tekb 哨兵防 API poll 重复 bind。
 */
function treeEditableKeyboardRuntime(uid: string, container: "root" | "el", lazyEnabled: boolean): string {
  const R = container;
  return `
  function teVisible(){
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
  function teSetOpen(lbl, open){
    if (!EDITABLE_MODE) return;
    var key = lbl.getAttribute('data-key');
    var at = EXPAND.indexOf(key);
    if (open && at < 0) EXPAND.push(key);
    if (!open && at >= 0) EXPAND.splice(at, 1);
    paint();${lazyEnabled ? "\n    var fresh = root.querySelector('." + uid + "-lbl[data-key=\"' + key + '\"]');\n    if (open && fresh) loadInto(fresh);" : ""}
  }
  if (!${R}.__tekb) {
  ${R}.__tekb = true;
  ${R}.addEventListener('keydown', function(e){
    var items = teVisible();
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
        if (lbl && isBranch && !isOpenB) teSetOpen(lbl, true);
        else focusAt(cur + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (lbl && isBranch && isOpenB) teSetOpen(lbl, false);
        else focusAt(cur - 1);
        break;
      case 'Enter':
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        lbl.dispatchEvent(new Event('dblclick'));
        break;
      case ' ':
        e.preventDefault();
        if (cur < 0) { focusAt(0); break; }
        lbl.dispatchEvent(new Event('click'));
        break;
      case 'Delete':
      case 'Backspace':
        // 键盘删除聚焦节点（对齐鼠标「−」；输入框内由 input.onkeydown stopPropagation 拦截，不会误删字符）
        e.preventDefault();
        if (cur < 0) break;
        if (lbl) { var dk = lbl.getAttribute('data-key'); if (dk != null) doDel(dk); }
        break;
    }
  });
  }
`;
}

/**
 * tree-editable 行内编辑树 → HTML（与编辑区 TreeEditableRenderer 结构同构）
 *
 * 状态铁律（同 tree）：展开/选中/编辑态全由**类规则**承载，inline 只给恒定属性。
 *  - `.…-lbl.is-open` → 展开态
 *  - `.…-edit`         → 编辑框容器（聚焦/内容样式）
 *  - `.…-act`          → 行尾操作按钮（hover 才显形，避免常驻噪音）
 *
 * 编辑动作（改名/加子/删）与编辑区共用同一套**不可变纯函数**语义；
 * 发布端的编辑只改**浏览器内内存树**，不回写数据源（与编辑器一致）。
 */
export const treeEditableCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const fmap = buildTreeFieldMap(c);
  const s = resolveTreeStyle(c);
  const uid = `tree-ed-${Math.random().toString(36).slice(2, 9)}`;

  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
  const expandLevel = Number(c.defaultExpandLevel ?? 99);
  // 懒加载配置（与编辑区 useTreeLazyLoad 同口径）：lazyUrl 为空 → 整棵树下文零变化
  // 静态 / 接口 两种模式都消费（2026-10-15 起接口模式也接，见 renderBody 内 lazyRuntimeApi）
  const lazyUrl = String(c.lazyUrl ?? "");
  const lazyEnabled = lazyUrl.trim().length > 0;
  const lazyMethod = String(c.lazyMethod ?? "GET").toUpperCase();
  const lazyHeaders = typeof c.lazyHeaders === "string" ? c.lazyHeaders : (c.lazyHeaders ? JSON.stringify(c.lazyHeaders) : "");
  const lazyAuth = readAuthEnabled(eff.authEnabled) === true;

  // 节点图标（导航栏菜单项同款范式：数据里配 icon 才渲染；静态模式无图标 → 产物逐字节一致）
  const iconEnabled = isApi || treeHasIcon(data);

  const editable = c.editable !== false && !s.disabled;
  const allowRename = c.allowRename !== false;
  const allowAdd = c.allowAdd !== false;
  const allowDelete = c.allowDelete !== false;
  const newNodeLabel = String(c.newNodeLabel ?? "新节点");
  // 连接线（showLine）lbl 锚定纯 CSS 几何常量（TS/JS buildNode + 编辑器 Renderer 同口径）：
  //  RAIL = 竖轨相对行左缘的 x：子节点父导轨 = 箭头中心（padding-left 6 + 箭头宽 16 的一半 8 = 14）→ 线与图标对齐；indent<14 退化到行左缘；
  //  父节点子女导轨（stub 用）= RAIL。行心/兄弟间隙全用行盒 %/calc → rowHeight=0（自动行高）亦精确，无运行时测量
  const RAIL = Math.min(14, s.indent);

  const rules = [
    `.${uid}-node{display:flex;flex-direction:column;position:relative;}`,
    `.${uid}-lbl{display:flex;align-items:center;gap:4px;padding:3px 6px;user-select:none;position:relative;z-index:1;border-radius:${s.radius}px;}`,
    `.${uid}-lbl:hover{background-color:${s.hoverBg};}`,
    `.${uid}-txt{flex:1;min-width:0;font-size:${s.fontSize}px;color:${s.textColor};line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
    // 编辑框：默认隐藏，出现时替换 .txt
    `.${uid}-edit{display:none;flex:1;min-width:0;padding:1px 4px;font-size:${s.fontSize}px;color:${s.textColor};background-color:${s.editBg};border:1px solid ${s.editBorder};border-radius:2px;outline:none;user-select:text;}`,
    `.${uid}-lbl.is-editing .${uid}-edit{display:block;}`,
    `.${uid}-lbl.is-editing .${uid}-txt{display:none;}`,
    // 行尾操作区：hover 行才显形
    `.${uid}-act{display:none;flex-shrink:0;margin-left:auto;padding-left:4px;gap:${s.actionGap}px;}`,
    `.${uid}-lbl:hover .${uid}-act{display:inline-flex;}`,
    `.${uid}-act .${uid}-btn{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:2px;color:${s.iconColor};cursor:pointer;line-height:0;font-size:13px;}`,
    `.${uid}-act .${uid}-btn:hover{background-color:${s.hoverBg};color:${s.textColor};}`,
    `.${uid}-act .${uid}-btn-del:hover{background-color:${s.hoverBg};color:${s.dangerColor};}`,
    `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.2s;transform:rotate(0deg);cursor:pointer;}`,
    `.${uid}-lbl.is-open .${uid}-arrow{transform:rotate(90deg);}`,
    `.${uid}-leaf{flex-shrink:0;line-height:0;color:${s.leafIconColor};margin-left:5px;}`,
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
    `.${uid}-add{margin-top:6px;padding:3px 6px;font-size:${s.fontSize}px;color:${s.iconColor};cursor:pointer;border-radius:${s.radius}px;}`,
    `.${uid}-add:hover{background-color:${s.hoverBg};color:${s.textColor};}`,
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
    // 行尾操作区（编辑态隐藏）
    const act = editable && (allowAdd || allowDelete)
      ? `<span class="${uid}-act">`
        + (allowAdd ? `<span class="${uid}-btn" data-add="${key}" title="添加子节点">+</span>` : "")
        + (allowDelete ? `<span class="${uid}-btn ${uid}-btn-del" data-del="${key}" title="删除节点">−</span>` : "")
        + `</span>`
      : "";
    return `<div class="${uid}-node${nodeLineCls}"${railStyle}>`
      + `<div class="${uid}-lbl${isOpen && canExpand ? " is-open" : ""}${lblLineCls}" data-key="${key}"${canExpand ? ' data-branch="1"' : ""}`
      // 懒加载取值/状态源（未配 lazyUrl 不产出）
      + (lazyEnabled && node.loaded ? ' data-loaded="1"' : "")
      + (lazyEnabled && node.value != null ? ` data-value="${escapeHTML(String(node.value))}"` : "")
      + ` style="${lblSx}">`
      + arrow
      // 连接线下行短轨（可展开行才烘；CSS 仅展开态显示 → 折叠态不出线）
      + stub
      // 节点图标（无图标节点 treeIconHtml 返回空串 → 未配图标时零字节差）
      + treeIconHtml(uid, node, s.nodeIconSize, ctx.iconData)
      + `<span class="${uid}-txt">${escapeHTML(node.label)}</span>`
      // 懒加载行内提示（加载中/失败重试文案落点；未配 lazyUrl 不产出）
      + (lazyEnabled ? `<span class="${uid}-hint"></span>` : "")
      + (editable && allowRename ? `<input class="${uid}-edit" type="text" value="" />` : "")
      + act
      + `</div>`
      + kids
      + `</div>`;
  };

  const openKeys = new Set<string>(
    expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel),
  );

  const rootAdd = editable && allowAdd
    ? `<div class="${uid}-add" data-add="">+ ${escapeHTML(newNodeLabel)}</div>`
    : "";

  // 懒加载内核（lazyUrl 为空 → 空串；本段作用域自有 esc 但无 normalize/FMAP → selfContained 自给；
  // 重建型流程：加载成功 → mergeLazyKids 合入 TREE → paint() 重绘，提示按 key 现查新元素）
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    selfContained: true,
    fmap,
    emitMerge: true,
    usePaint: false,
    onLoaded: "mergeLazyKids(TREE, key, kids); paint();",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
  });

  /**
   * 静态模式交互脚本：root/TREE/EXPAND/EDITABLE_MODE 在此作用域定义 → 注入共享内核 → 首绘 paint()。
   * 内核（buildNode/paint/bind/doAdd/doDel/doRename）与接口模式共用 treeEditableRuntime。
   */
  const interactScript = `
<script>
(function(){
  var root = document.getElementById("${uid}");
  if (!root) return;
  var TREE = ${JSON.stringify(data)};
  var EXPAND = ${JSON.stringify([...openKeys])};
  var EDITABLE_MODE = ${editable};
${lazyRuntime}${treeEditableRuntime(uid, s, { lazy: lazyEnabled, icon: iconEnabled, editable, allowRename, allowAdd, allowDelete, newNodeLabel, customIcons: treeCustomIconMap(data, ctx.iconData) })}
  paint();
${treeEditableKeyboardRuntime(uid, "root", lazyEnabled)}
})();
</script>`;

  // 静态树放在 -body 容器里，供 paint() 重绘时整体替换
  const staticTree = data.length === 0
    ? `<div class="${uid}-empty">${escapeHTML(s.emptyText)}</div>`
    : `<div style="display:flex;flex-direction:column;gap:${s.gap}px">`
      + data.map((n, i) => buildNode(n, String(i), 0, openKeys, i === data.length - 1)).join("")
      + `</div>`;

  const bodyHTML = `<div id="${uid}" role="tree" tabindex="0" style="${bodyStyle}"><div id="${uid}-body">${staticTree}${rootAdd}</div></div>`;

  if (!isApi) return `${styleTag}${bodyHTML}${interactScript}`;

  /* ── 接口模式：运行时归一后交给**同一套** treeEditableRuntime 编辑内核（2026-10-14 修复空壳） ── */
  /* 接口模式懒加载（2026-10-15 补，对齐编辑端 lazyUrl）：selfContained=false 复用 renderBody 自带
   * normalize/FMAP（已在上方补 isLeaf/loaded 映射）；emitMerge + usePaint:false → 加载成功走
   * onLoaded 的 mergeLazyKids(TREE,key,kids) 合入内存树 + paint() 重绘。
   * lazyUrl 为空 → treeLazyRuntime 返回空串 → 产物与接入前逐字节一致（零回归）。 */
  const lazyRuntimeApi = treeLazyRuntime(uid, {
    container: "root",
    lazyUrl, lazyMethod, lazyHeaders, authEnabled: lazyAuth,
    selfContained: false,
    fmap,
    emitMerge: true,
    usePaint: false,
    onLoaded: "mergeLazyKids(TREE, key, kids); paint();",
    indent: s.indent, radius: s.radius, rowHeight: s.rowHeight, showIcon: s.showIcon === true,
  });

  const renderBody = `
if (el.__localEdited) return;   // ④ 用户在浏览器内增/删/改名后 → 跳过重绘，保留本地编辑（发布端编辑仅内存、不回写数据源；轮询重建会覆盖手改）
var FONT = ${s.fontSize};
var INDENT = ${s.indent};
var GAP = ${s.gap};
var RADIUS = ${s.radius};
var ROW_H = ${s.rowHeight};
var SHOW_ICON = ${s.showIcon};
var SHOW_LINE = ${s.showLine};
var EXPAND_LEVEL = ${expandLevel};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var UID = ${JSON.stringify(uid)};
var EDITABLE_MODE = ${editable};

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
    // isLeaf/loaded：懒加载判据（与编辑区 useTreeLazyLoad / treeLazyRuntime normalize 同口径）。
    // 缺了 isLeaf 会让懒加载子层全被 canExpand = hasKids || (LAZY_ON && !isLeaf) 当成可展开分支 → 无限展开请求。
    var lv = FMAP.isLeaf ? raw[FMAP.isLeaf] : raw.isLeaf;
    if (lv != null) node.isLeaf = !!lv;
    if (raw.loaded != null) node.loaded = !!raw.loaded;
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}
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
var nodes = normalize(data);
if (!nodes.length) { el.innerHTML = '<div class="' + UID + '-empty">' + EMPTY_TEXT + '</div>'; return; }
el.innerHTML = '<div id="' + UID + '-body"></div>';
var root = el;
var TREE = nodes;
var EXPAND = EXPAND_LEVEL >= 99 ? allBranchKeys(nodes, '') : openKeysFor(nodes, EXPAND_LEVEL, '', 1);
${lazyRuntimeApi}
${treeEditableRuntime(uid, s, { lazy: lazyEnabled, icon: iconEnabled, editable, allowRename, allowAdd, allowDelete, newNodeLabel, customIcons: treeCustomIconMap(data, ctx.iconData) })}
paint();
${treeEditableKeyboardRuntime(uid, "el", lazyEnabled)}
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
