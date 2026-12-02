import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import { treeLazyRuntime, treeIconCss, treeIconJs, treeHasIcon, treeCustomIconMap, treeWindowRuntime } from "./treeRuntime";
import {
  collectBranchKeys,
  collectKeysByLevel,
  resolveTreeData,
  buildTreeFieldMap,
} from "../../editor/data/tableData";
import { resolveTreeStyle, cssText } from "../../editor/data/tableStyle";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";
import { MUI_FONT } from "../../editor/data/fieldStyle";

/**
 * tree-select 树形选择器 → HTML（与编辑区 TreeSelectRenderer 结构同构）
 *
 * 沿用 form-select 的浮层与可达性约定，保证表单族观感/键盘行为一致：
 *  - fixed 定位浮层 + data-wcsel-panel 标记（点击外部/Esc 关闭、滚动/缩放关闭）
 *  - 触发器 role=combobox + aria-expanded，浮层 role=listbox，选项 role=option
 *  - Enter/Space/ArrowDown 打开
 *
 * 关键体验点：路径回溯显示层级、失效键过滤、单选即关、多选带计数。
 */
export const treeSelectCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const fmap = buildTreeFieldMap(c);
  const s = resolveTreeStyle(c);
  const uid = `tree-sl-${Math.random().toString(36).slice(2, 9)}`;

  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const data = isApi ? [] : resolveTreeData({ config: eff, bound: !!bound.boundSource });
  const expandLevel = Number(c.defaultExpandLevel ?? 99);

  const multiple = c.multiple === true;
  /* ── 复选框模式（2026-10-21 P1-1，与 tree-checkbox 家族同口径）──
     多选时行首勾框 + 父子级联（勾父铺满全部后代/取消清空）+ 半选派生（不存状态）。
     老实例无 checkboxMode 键 → false → 全套零注入；单选强制回落（checkbox 无意义）。
     勾选集合 CHECKED（键→true）与单选/高亮模式的 SEL 是两个真源，validSel 统一出口。 */
  const checkOn = multiple && c.checkboxMode === true;
  /* ── 树连接线（2026-10-22 P1-2，补齐 tree 家族能力：8 个树变体同款开关）──
     浮层是**扁平行**结构（flatten 行 + margin-left 缩进）→ 与 tree-table 同几何：
       RAIL = 父导轨 x（= 父级箭头中心 = min(14, indent)）；
       行左缘绝对 x = level*indent → 竖段/短轨相对行左缘恒为 RAIL-indent（负值，常量 CSS）；
       横 tick 宽 indent-RAIL，从父导轨接到本行箭头左缘。
     三件套（与 tree 家族同构）：竖段 ::before（末行 is-last 收 50% 行心）+
       横 tick ::after + 真元素 stub（父下行短轨，.is-open 门控）。
     默认关闭（老实例无 showLine 键 → CSS/类/变量零注入，产物逐字节不变）。 */
  const showLine = s.showLine === true;
  const RAIL = Math.min(14, s.indent);
  const showPath = c.showPath === true;
  const searchable = c.searchable !== false;
  const clearable = c.clearable !== false;
  const placeholder = String(c.placeholder ?? "请选择");

  // 懒加载配置（与编辑区 useTreeLazyLoad 同口径）：lazyUrl 为空 → 整棵树下文零变化
  const lazyUrl = String(c.lazyUrl ?? "");
  const lazyEnabled = lazyUrl.trim().length > 0;

  // 节点图标（导航栏菜单项同款范式：数据里配 icon 才渲染；静态模式无图标 → 产物逐字节一致）
  const iconEnabled = isApi || treeHasIcon(data);
  const lazyMethod = String(c.lazyMethod ?? "GET").toUpperCase();
  const lazyHeaders = typeof c.lazyHeaders === "string" ? c.lazyHeaders : (c.lazyHeaders ? JSON.stringify(c.lazyHeaders) : "");
  const lazyAuth = readAuthEnabled(eff.authEnabled) === true;

  // 虚拟滚动（树家族通用属性）：窗口化落在**浮层选项容器**内（触发器/combobox 语义不变）。
  // 选项行高取 virtualRowHeight（select 无既有行高配置）；搜索框/确定按钮在滚动容器外。
  const virtual = c.virtual === true;
  const vRowH = Number(c.virtualRowHeight ?? 28);
  const overscan = Number(c.overscan ?? 3);

  const rules = [
    `.${uid}-tg{display:flex;align-items:center;gap:6px;min-height:${s.triggerHeight}px;padding:0 10px;box-sizing:border-box;background-color:transparent;border:1px solid ${s.panelBorder};border-radius:4px;outline:none;user-select:none;cursor:${s.disabled ? "default" : "pointer"};font-family:${MUI_FONT};}`,
    `.${uid}-tg:focus{border-color:${s.activeColor};}`,
    `.${uid}-lb{flex:1;min-width:0;font-size:${s.fontSize}px;color:${s.textColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}`,
    `.${uid}-lb.is-ph{color:rgba(128,128,128,0.9);}`,
    `.${uid}-clr{display:none;align-items:center;color:${s.iconColor};cursor:pointer;line-height:0;flex-shrink:0;font-size:12px;}`,
    `.${uid}-tg.has-val .${uid}-clr{display:inline-flex;}`,
    `.${uid}-clr:hover{color:${s.textColor};}`,
    `.${uid}-tg[aria-expanded="true"] .${uid}-ar{transform:rotate(180deg);}`,
    `.${uid}-ar{display:inline-flex;color:${s.iconColor};flex-shrink:0;line-height:0;transition:transform 0.15s;}`,
    // 浮层：fixed 定位，跟随触发器（与 form-select 一致）
    // overscroll-behavior:contain（2026-10-22 预览态 bug 2）：滚轮到选项滚动边界时切断
    // wheel 向页面/画布的链条传导（否则页面滚动 → scroll 监听关浮层 → 闪退）。与 table
    // 虚拟滚动容器同款约定（table/staticHtml.ts 已有先例）。
    // ⚠️ padding 必须为 0（2026-10-23 搜索框遮挡修复）：sticky 子元素的约束包含块 = 面板
    // **内容盒**（padding 内缩后的盒子）——padding:4px 时搜索框只能钉在距顶 4px 处，
    // 顶缘那条 4px 缝里滚动行直接透出（实测滚动态下可见一行被裁切的树节点文字碎片贴在
    // 搜索框上方）。padding:0 → 包含块与滚动口齐平 → 搜索框钉死在顶缘、零缝隙。
    // 滚动条隐藏（2026-10-23）：保留可滚动，仅隐轨道——用户实测右侧滑条碍眼。
    // 用 scrollbar-width:none（-ms-overflow-style 兼容旧 IE/Edge）+ ::-webkit-scrollbar 隐 WebKit 轨道。
    `.${uid}-panel{position:fixed;z-index:2147483000;box-sizing:border-box;background:${s.panelBg};border:1px solid ${s.panelBorder};border-radius:4px;box-shadow:0 6px 20px rgba(0,0,0,.16);padding:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;-ms-overflow-style:none;display:none;font-family:${MUI_FONT};}`,
    `.${uid}-panel::-webkit-scrollbar{display:none;}`,
    // 搜索框 = 完整不透风的搜索带（2026-10-23 修复，用户实测「背后有乱七八糟的东西」）：
    // sticky 钉滚动口顶 + **全宽零边距零圆角**——此前 width:calc(100% - 16px) +
    // margin:0 8px 4px 左右各留 8px 漏边、底部留 4px 缝，滚动态下带底色（hover/选中/
    // 半选）的整行选项从缝隙透出。全宽后选项只能从搜索框**正下方**经过，被不透明底色
    // + z-index:1 完全盖住；方角是与面板左右边框齐平（圆角会在角落留滚动行窥视孔）。
    // 虚拟态搜索框本就在滚动容器外，不受影响。
    // 搜索框微区分 + 精致化（2026-10-23 二轮）：底色 = panelBg + 8% 白叠加，与下方选项区
    // 做轻微色差（用户要求「区分但色差不要太大」）。background-color 显式写（不能用
    // shorthand `background:`，否则会清掉 background-image 叠加层）。聚焦态 = 激活色描边
    // + 20% 同色微光晕 + 0.15s 过渡（灵动反馈，与触发器 focus 口径一致）；占位文字用
    // iconColor 降调，避免与正文同灰度显呆板。
    `.${uid}-sb{position:sticky;top:0;z-index:1;width:100%;margin:0;padding:6px 10px;font-size:${s.fontSize}px;border:1px solid ${s.panelBorder};border-radius:0;outline:none;box-sizing:border-box;background-color:${s.panelBg};background-image:linear-gradient(rgba(255,255,255,0.08),rgba(255,255,255,0.08));color:${s.textColor};transition:border-color 0.15s,box-shadow 0.15s;}`,
    `.${uid}-sb::placeholder{color:${s.iconColor};}`,
    `.${uid}-sb:focus{border-color:${s.activeColor};box-shadow:0 0 0 2px ${s.activeColor}33;}`,
    `.${uid}-node{display:flex;flex-direction:column;}`,
    // 节点行打磨（2026-10-23）：纵向 padding 4→6、min-height 下限 24→28（与虚拟态 28 对齐），
    // 行更舒展、命中/点击目标更大；层级间距由 indent 控制（默认已上调到 24）。
    `.${uid}-opt{display:flex;align-items:center;gap:4px;padding:6px 8px;min-height:${Math.max(28, s.triggerHeight - 8)}px;box-sizing:border-box;cursor:pointer;white-space:nowrap;font-size:${s.fontSize}px;color:${s.textColor};}`,
    `.${uid}-opt:hover{background-color:${s.hoverBg};}`,
    // 键盘导航高亮行（is-act）：置于 is-sel 之前 → 选中行被 ↑↓ 经过时仍是选中底色（同特异性后者胜）
    `.${uid}-opt.is-act{background-color:${s.hoverBg};}`,
    `.${uid}-opt.is-sel{background-color:${s.activeBg};color:${s.activeColor};}`,
    // 树连接线（P1-2）：扁平行结构的纯 CSS 几何（竖段/横 tick/stub 三件套，常量定位）
    ...(showLine ? [
      `.${uid}-opt.is-sub{position:relative;}`,
      `.${uid}-opt.is-sub::before{content:'';position:absolute;left:${RAIL - s.indent}px;top:0;bottom:0;width:1px;background-color:${s.treeLineColor};pointer-events:none;z-index:-1;}`,
      `.${uid}-opt.is-sub.is-last::before{bottom:auto;height:50%;}`,
      `.${uid}-opt.is-sub::after{content:'';position:absolute;left:${RAIL - s.indent}px;top:50%;width:${s.indent - RAIL}px;height:1px;background-color:${s.treeLineColor};pointer-events:none;z-index:-1;}`,
      `.${uid}-stub{display:none;position:absolute;left:${RAIL - s.indent}px;top:50%;height:50%;width:1px;background-color:${s.treeLineColor};pointer-events:none;z-index:-1;}`,
      `.${uid}-opt.is-open .${uid}-stub{display:block;}`,
    ] : []),
    // 复选框模式（P1-1）：勾框三态 + 半选行底色（置于 is-sel 后 → 全勾行仍是选中底色）
    ...(checkOn ? [
      `.${uid}-box{flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;width:${s.checkSize}px;height:${s.checkSize}px;box-sizing:border-box;border:1px solid ${s.checkBorder};border-radius:2px;line-height:0;}`,
      `.${uid}-box.is-on{background-color:${s.checkActive};border-color:${s.checkActive};}`,
      `.${uid}-box.is-half{background-color:${s.checkIndeterminate};border-color:${s.checkIndeterminate};}`,
      `.${uid}-opt.is-half{background-color:${s.halfBg};}`,
    ] : []),
    `.${uid}-opt.is-hit{background-color:${s.hitBg};}`,
    `.${uid}-arrow{flex-shrink:0;line-height:0;color:${s.iconColor};transition:transform 0.15s;transform:rotate(0deg);}`,
    `.${uid}-opt.is-open .${uid}-arrow{transform:rotate(90deg);}`,
    `.${uid}-leaf{flex-shrink:0;line-height:0;color:${s.leafIconColor};width:14px;display:inline-flex;justify-content:center;}`,
    `.${uid}-txt{overflow:hidden;text-overflow:ellipsis;}`,
    `.${uid}-msg{padding:10px;text-align:center;font-size:${s.fontSize}px;color:${s.iconColor};}`,
    // 节点图标（仅数据里真有图标才产出规则；未配时与接入前逐字节一致）
    ...(iconEnabled ? [treeIconCss(uid, s, "opt")] : []),
    // 确定按钮 sticky bottom（2026-10-22，与搜索框同款缺陷类）：多选态下按钮若随选项
    // 滚出底缘被裁切，用户选完找不到确认入口。sticky bottom:0 恒贴滚动口底；需补不透明
    // 底色（按钮原本无背景，选项从其下穿过会透视）。
    `.${uid}-ok{position:sticky;bottom:0;z-index:1;margin-top:4px;padding:6px 10px;font-size:${Math.max(11, s.fontSize - 1)}px;color:${s.activeColor};cursor:pointer;border-top:1px solid ${s.panelBorder};background:${s.panelBg};}`,
    // 懒加载行内提示（仅配了 lazyUrl 才产出；未配时与接入前逐字节一致）
    ...(lazyEnabled
      ? [
        `.${uid}-hint{margin-left:6px;font-size:${Math.max(10, s.fontSize - 3)}px;color:${s.loadingColor};white-space:nowrap;flex-shrink:0;}`,
        `.${uid}-hint.is-error{color:${s.errorColor};}`,
      ]
      : []),
    // 虚拟滚动：选项行高固定 + 选项滚动容器（浮层本体不再滚动）
    // overscroll-behavior:contain（2026-10-22 预览态 bug 2）：OB 是滚动容器，滚到边界
    // 时切断 wheel 链条（与面板/table 滚动容器同款约定）。
    ...(virtual
      ? [
        `.${uid}-opt{height:${vRowH}px;box-sizing:border-box;}`,
        // 虚拟 OB 滚动条隐藏（与面板同口径：可滚但隐轨道）
        `.${uid}-ob{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;-ms-overflow-style:none;}`,
        `.${uid}-ob::-webkit-scrollbar{display:none;}`,
      ]
      : []),
  ].join("");
  const styleTag = `<style>${rules}</style>`;

  const rootStyle = cssText({ width: "100%", position: "relative" });

  const initialSelected = (() => {
    const raw = String(c.defaultValue ?? "");
    const keys = raw.split(",").map((k) => k.trim()).filter(Boolean);
    return keys;
  })();
  // ── P2 表单回写（2026-10-22）：隐藏 input[name] 承载选中值 + 变更事件 ──
  // fieldName 回落链：显式 fieldName → 组件标签（清洗为合法字段名）→ "tree-select"（对齐 form-cascader 同款 fallback）
  const separator = String(c.separator ?? ",");
  const fieldName = String(c.fieldName ?? "").trim()
    || String(c.label ?? "").trim().replace(/\s+/g, "_").replace(/[^\p{L}\p{N}_\-]/gu, "_").replace(/^_+|_+$/g, "")
    || "tree-select";
  const initialSubmit = initialSelected.join(separator);
  const initialExpand = [
    ...(expandLevel >= 99 ? collectBranchKeys(data) : collectKeysByLevel(data, expandLevel)),
  ];

  const bodyHTML = `<div id="${uid}" class="${uid}-tg" role="combobox" aria-haspopup="listbox" aria-expanded="false" tabindex="${s.disabled ? "-1" : "0"}" style="${rootStyle}">`
    + `<span id="${uid}-lb" class="${uid}-lb is-ph">${escapeHTML(placeholder)}</span>`
    + (clearable ? `<span id="${uid}-clr" class="${uid}-clr" title="清空">✕</span>` : "")
    + `<span id="${uid}-ar" class="${uid}-ar"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M7 10l5 5 5-5z" fill="currentColor"/></svg></span>`
    + `</div>`
    // ── P2 隐藏 input：承载提交值，供表单容器按 name 收集（与 form-cascader 同口径）──
    + `<input type="hidden" id="${uid}-v" name="${escapeHTML(fieldName)}" value="${escapeHTML(initialSubmit)}">`;

  // 懒加载内核（lazyUrl 为空 → 空串）。⚠️ tree-select 无 sharedRuntime（无节点链接语义），
  // 行内转义走自带 escapeHtml → helper 只自给 normalize（selfNormalize，免双份 esc）；
  // 浮层挂 document.body、选项容器是 panel（非 root）→ container 传 "panel"；
  // 重建型流程：加载成功 → mergeLazyKids 合入 TREE → 带当前搜索词重渲染浮层。
  const lazyRuntime = treeLazyRuntime(uid, {
    container: "panel",
    lazyUrl,
    lazyMethod,
    lazyHeaders,
    authEnabled: lazyAuth,
    selfNormalize: true,
    fmap,
    emitMerge: true,
    usePaint: false,
    onLoaded: `mergeLazyKids(TREE, key, kids); renderPanel(panel.querySelector('.'+'${uid}'+'-sb') ? panel.querySelector('.'+'${uid}'+'-sb').value : '');`,
    rowClass: "opt",
    textClass: "txt",
    indent: s.indent,
    radius: s.radius,
    rowHeight: s.rowHeight,
    showIcon: s.showIcon === true,
  });
  /* ── JS 侧门控片段（未配 lazyUrl 时全为空串 → 产物逐字节一致） ── */
  const K = lazyEnabled ? "canExpand" : "hasKids";
  const lazyRowAttrs = lazyEnabled
    ? "(n.loaded ? ' data-loaded=\"1\"' : '') + (n.value != null ? ' data-value=\"' + escapeHtml(String(n.value)) + '\"' : '')"
    : "''";
  const lazyHint = lazyEnabled ? `+ '<span class="${uid}-hint"></span>'` : "";

  /* ── 虚拟滚动段（virtual=false 时空串 → 产物与接入前逐字节一致）──
   * 滚动容器是浮层内新建的选项容器 OB（build() 时创建 → __wAttach 延迟挂监听）。
   * 搜索框/确定按钮在 OB 外；点击走 OB 级委托（窗口重绘不重绑）。 */
  const selVirtualRuntime = virtual
    ? `
/* ── 虚拟滚动：浮层选项窗口化（树家族通用属性） ── */
var ROW_H = ${vRowH};
var OVERSCAN = ${overscan};
var HS = [];
var OB = null;
var LASTKW = '';
function __hOf(row){ return ROW_H; }
${treeWindowRuntime({ scrollVar: "OB", bodyVar: "OB", emptyHtml: `'` + `<div class="${uid}-msg">' + (LASTKW ? '无匹配结果' : EMPTY_TEXT) + '</div>'`, deferAttach: true, buildRowFn: "buildOpt" })}
` : "";

  /**
   * 运行时脚本：静态与接口共用（同一组模板变量，只换数据来源）。
   *  - 浮层 fixed 定位 + data-wcsel-panel（与 form-select 同约定）
   *  - 键盘：Enter/Space/ArrowDown 打开，Esc 关闭，点击外部关闭
   *  - 路径回溯：showPath 时显示 "根 / 子 / 孙"
   *  - 失效键过滤：数据里不存在的键不显示
   */
  const runtimeBody = `
var TREE = __TREE__;
var SEL = __SEL__;              // 选中的键数组
var EXPAND = __EXPAND__;
var MULTIPLE = ${multiple};
var SHOW_PATH = ${showPath};
var SEARCHABLE = ${searchable};
var SHOW_ICON = ${s.showIcon};
var SEARCH_PH = ${JSON.stringify(s.selectSearchPlaceholder)};
var PLACEHOLDER = ${JSON.stringify(placeholder)};
var SEP = ${JSON.stringify("、")};
var SEP_SUBMIT = ${JSON.stringify(separator)};
var FIELD_NAME = ${JSON.stringify(fieldName)};
var DISABLED = ${s.disabled};
var INDENT = ${s.indent};
var FONT = ${s.fontSize};
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};

var root = document.getElementById(${JSON.stringify(uid)});
var lb = document.getElementById(${JSON.stringify(`${uid}-lb`)});
var clr = document.getElementById(${JSON.stringify(`${uid}-clr`)});
var valInp = document.getElementById(${JSON.stringify(`${uid}-v`)});
/* OPTS=选项容器（非虚拟）；OKB=确定按钮（多选常驻，build 时创建）；CUR_ROWS=当前可见行
   （键盘导航在其上移动；虚拟/非虚拟共用）——公共声明供两端共用 */
var OPTS = null, OKB = null, CUR_ROWS = [];
var panel = null, open = false;${lazyRuntime}${iconEnabled ? treeIconJs(uid, s.nodeIconSize, treeCustomIconMap(data, ctx.iconData)) : ""}
${selVirtualRuntime}

/* 选项点击统一入口（虚拟/非虚拟共用；fromArrow=点在展开箭头上）：
 * 箭头       → 纯展开/折叠，不选中、不关浮层；
 * 折叠分支行 → 只展开（2026-10-23 用户选定「先展开再选中」：浏览深层不必逐次重开浮层）；
 * 已展开分支 / 叶子行 → 选中（单选选中即关浮层 / 多选 toggle 已选数，不关）。
 * checkbox 模式不受影响：点行 = 级联勾选，点箭头 = 纯展开。 */
function optClick(opt, key, fromArrow){
  ${lazyEnabled ? "if (retryIfFailed(opt)) return;" : ""}
  ${checkOn ? `/* checkbox 模式：点行 = 级联勾选；点箭头 = 纯展开；都不关浮层（多选流程由确定按钮收口） */
  var isBranchC = opt.getAttribute('data-branch') === '1';
  var kwC = panel.querySelector('.${uid}-sb') ? panel.querySelector('.${uid}-sb').value : '';
  if (fromArrow) {
    var atC = EXPAND.indexOf(key);
    if (isBranchC) { if (atC >= 0) EXPAND.splice(atC, 1); else EXPAND.push(key); }
    renderPanel(kwC);${lazyEnabled ? `
    if (isBranchC && atC < 0) loadBranch(key, opt);` : ""}
    return;
  }
  tcSet(key, !tcChecked(key));
  refreshLabel();
  renderPanel(kwC);
  return;` : `  var isBranch = opt.getAttribute('data-branch') === '1';
  var at = EXPAND.indexOf(key);
  var kwv = panel.querySelector('.${uid}-sb') ? panel.querySelector('.${uid}-sb').value : '';${lazyEnabled ? "\n  var willOpen = at < 0;" : ""}
  if (isBranch && fromArrow) {
    /* 箭头 = 纯展开/折叠（不选中、不关浮层） */
    if (at >= 0) EXPAND.splice(at, 1); else EXPAND.push(key);
    renderPanel(kwv);${lazyEnabled ? "\n    if (willOpen) loadBranch(key, opt);" : ""}
    return;
  }
  if (isBranch && !opt.classList.contains('is-open')) {
    /* 2026-10-23 用户选定「先展开再选中」：折叠的分支行第一击 = 只展开（不选中、不关浮层），
       浏览深层不必逐次重开浮层；已展开的分支行再击 = 选中。箭头交互不变。 */
    EXPAND.push(key);
    renderPanel(kwv);${lazyEnabled ? "\n    if (willOpen) loadBranch(key, opt);" : ""}
    return;
  }
  if (!MULTIPLE) {
    SEL = [key];
    refreshLabel();
    close();${lazyEnabled ? "\n    if (isBranch && willOpen) loadBranch(key, opt);" : ""}
    return;
  }
  var mi = SEL.indexOf(key);
  if (mi >= 0) SEL.splice(mi, 1); else SEL.push(key);
  refreshLabel();
  renderPanel(kwv);${lazyEnabled ? "\n  if (isBranch && willOpen) loadBranch(key, opt);" : ""}`}
}${lazyEnabled ? `
function loadBranch(key, opt){
  var fresh = panel ? panel.querySelector('.'+'${uid}'+'-opt[data-key="' + key + '"]') : null;
  loadInto(fresh || opt);
}` : ""}
/* ── 键盘导航（浮层打开、焦点在触发器时）：↑↓ 移动高亮、→ 展开/进子层、← 折叠/回父、
 *    Enter 选中、Home/End 首末项。ARIA combobox 模式：root 挂 aria-activedescendant
 *    指向高亮选项 id（${uid}-oa-{key}）→ 读屏器可跟随。
 *    高亮（ACT）与选中（SEL）是两个状态：移动只换高亮，Enter 才落选中。 */
var ACT = '';
function actRow(){
  if (!ACT) return null;
  for (var i = 0; i < CUR_ROWS.length; i++) if (CUR_ROWS[i].key === ACT) return CUR_ROWS[i];
  return null;
}
function actCanExpand(row){
  var n = row.node;
  return !!(n.children && n.children.length)${lazyEnabled ? " || (LAZY_ON && !n.isLeaf)" : ""};
}
function paintAct(){
  if (!panel) return;
  panel.querySelectorAll('.${uid}-opt.is-act').forEach(function(o){ o.classList.remove('is-act'); });
  var row = actRow();
  if (!row) { root.removeAttribute('aria-activedescendant'); return; }
  /* 选项锚点是 id（${uid}-oa-{key}）——属性选择器避免 key 里的 '-' 撞 CSS 标识符解析 */
  var el = panel.querySelector('[id="${uid}-oa-' + row.key + '"]');
  if (!el) { root.removeAttribute('aria-activedescendant'); return; }
  el.classList.add('is-act');
  root.setAttribute('aria-activedescendant', '${uid}-oa-' + row.key);
  /* 滚动跟随：虚拟态按索引算 scrollTop（高亮行可能不在渲染窗口内）；
     非虚拟态 scrollIntoView（元素必在 DOM） */
  ${virtual ? `if (OB) {
    var __ai = CUR_ROWS.indexOf(row);
    var __top = __ai * ROW_H, __bottom = __top + ROW_H;
    var __vh = OB.clientHeight || 1;
    if (__top < OB.scrollTop) OB.scrollTop = __top;
    else if (__bottom > OB.scrollTop + __vh) OB.scrollTop = __bottom - __vh;
  }` : `if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });`}
}
function moveAct(dir){
  var n = CUR_ROWS.length;
  if (!n) return;
  var row = actRow();
  var i;
  if (row) { i = CUR_ROWS.indexOf(row) + dir; if (i < 0) i = 0; if (i > n - 1) i = n - 1; }
  else i = dir > 0 ? 0 : n - 1;
  ACT = CUR_ROWS[i].key;
  paintAct();
}
function actArrow(dir){
  var row = actRow();
  if (!row) return;
  var kwv = panel.querySelector('.${uid}-sb') ? panel.querySelector('.${uid}-sb').value : '';
  if (dir > 0) {
    /* →：未展开先展开（保持高亮不动）；已展开/叶子 → 进入下一行 */
    if (actCanExpand(row) && !row.isOpen) {
      if (EXPAND.indexOf(row.key) < 0) EXPAND.push(row.key);
      renderPanel(kwv);${lazyEnabled ? `
      var __el = panel.querySelector('[id="${uid}-oa-' + row.key + '"]');
      if (__el) loadBranch(row.key, __el);` : ""}
    } else moveAct(1);
  } else {
    /* ←：已展开先折叠；否则回父级（键路径去掉最后一段） */
    if (actCanExpand(row) && row.isOpen) {
      var at = EXPAND.indexOf(row.key);
      if (at >= 0) EXPAND.splice(at, 1);
      renderPanel(kwv);
    } else {
      var li = row.key.lastIndexOf('-');
      if (li > 0) { ACT = row.key.slice(0, li); paintAct(); }
    }
  }
}
function actEnter(){
  var row = actRow();
  if (!row) return;
  var el = panel.querySelector('[id="${uid}-oa-' + row.key + '"]');
  optClick(el, row.key, false);
}${checkOn ? `
/* ── 复选框模式：勾选集合 + 父子级联（与 tree-checkbox 家族 cascadeCheck 同口径）──
 * 勾父铺满全部后代、取消清空全部后代；半选态派生（自身未勾但有后代被勾），不存状态。
 * ⚠️ 懒加载节点只级联**已加载**的后代（未拉取的子层加载后不补勾）——懒模式下的已知边界。 */
var CHECKED = {};
function tcDesc(node, prefix, out){
  var kids = node.children || [];
  for (var i = 0; i < kids.length; i++) {
    var k = prefix + '-' + i;
    out.push(k);
    tcDesc(kids[i], k, out);
  }
  return out;
}
function tcSet(key, on){
  var n = nodeAt(key);
  if (!n) return;
  var keys = [key].concat(tcDesc(n, key, []));
  for (var i = 0; i < keys.length; i++) {
    if (on) CHECKED[keys[i]] = true; else delete CHECKED[keys[i]];
  }
}
function tcChecked(key){ return CHECKED[key] === true; }
function tcHalf(key){
  if (tcChecked(key)) return false;
  var n = nodeAt(key);
  if (!n) return false;
  var kids = tcDesc(n, key, []);
  for (var i = 0; i < kids.length; i++) if (CHECKED[kids[i]]) return true;
  return false;
}
/* 行首勾框（三态：空/对勾/半选横杠；白图形口径与 tree-table boxHTML 同款） */
function boxHTML(key){
  var on = tcChecked(key), half = !on && tcHalf(key);
  return '<span class="${uid}-box' + (on ? ' is-on' : half ? ' is-half' : '') + '">'
    + (on ? '<svg width="' + (${s.checkSize} - 2) + '" height="' + (${s.checkSize} - 2) + '" viewBox="0 0 24 24"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="#fff"/></svg>'
      : half ? '<svg width="' + (${s.checkSize} - 2) + '" height="' + (${s.checkSize} - 2) + '" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="2" fill="#fff"/></svg>' : '')
    + '</span>';
}` : ""}
/* 确定按钮（多选常驻）显隐 + 计数刷新；单选不创建 OKB → no-op */
function updateOk(){
  if (!OKB) return;
  var n = validSel().length;
  OKB.style.display = (MULTIPLE && n) ? 'block' : 'none';
  OKB.textContent = MULTIPLE ? ('确定（已选 ' + n + ' 项）') : '';
}

/* 键 → 标签；showPath 时给祖先路径（体验关键：不回溯用户就不知道选了什么）。
 * ⚠️ 非路径模式必须取**自身**标签（即最后一段）：此前 i > 0 判据对根键（无 '-'，i=0）
 *    永不 push → 选中根节点触发器永远显示占位符（与编辑端 treeKeyToLabel 漂移）。 */
function labelOf(key, fromRoot){
  var parts = key.split('-'), out = [];
  for (var i = 0; i < parts.length; i++) {
    var prefix = parts.slice(0, i + 1).join('-');
    var n = nodeAt(prefix);
    if (!n) break;
    if (fromRoot || i === parts.length - 1) out.push(n.label);
  }
  return out.join(fromRoot ? ' / ' : '');
}
function nodeAt(key){
  var parts = key.split('-'), cur = TREE;
  for (var i = 0; i < parts.length; i++) {
    var n = cur[Number(parts[i])];
    if (!n) return null;
    if (i < parts.length - 1) cur = n.children || [];
  }
  return n;
}
/* 失效键过滤：数据源换过之后旧键会被剔除，不显示空白。
 * 勾选模式出口 = 勾选集合里**只保留叶子键**（父子不重复计数 —— 勾父铺满后代后
 *   选中值是全部叶子，父由叶子推出；半选父本就不是选中值）；
 * 高亮模式 = SEL。 */
function validSel(){
  return ${checkOn ? `Object.keys(CHECKED).filter(function(k){ var n0 = nodeAt(k); return !!n0 && !(n0.children && n0.children.length); })` : `SEL.filter(function(k){ return !!nodeAt(k); })`};
}
function refreshLabel(silent){
  var keys = validSel();
  var text = keys.map(function(k){ return labelOf(k, SHOW_PATH); }).filter(Boolean).join(SEP);
  lb.textContent = text || PLACEHOLDER;
  lb.classList.toggle('is-ph', !text);
  root.classList.toggle('has-val', !!text);
  /* ── P2 表单回写 + 变更事件 ──
     隐藏 input[name=fieldName] 承载提交值（多选用 separator 连接），供表单容器收集；
     原生 change 冒泡（对齐 form-cascader 表单联动）每次同步都派发；
     自定义 wc:tree-select-change（detail 带 name/value/keys/labels）仅用户操作派发
     （init / 数据到达不误触，避免加载即触发事件绑定）。 */
  if (valInp) {
    var submitted = keys.join(SEP_SUBMIT);
    valInp.value = submitted;
    try { valInp.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    if (!silent) {
      try {
        (root.ownerDocument || document).dispatchEvent(new CustomEvent('wc:tree-select-change', {
          detail: { name: FIELD_NAME, value: submitted, keys: keys.slice(), labels: keys.map(function(k){ return labelOf(k, SHOW_PATH); }) },
          bubbles: true, composed: true,
        }));
      } catch (e) {}
    }
  }
}
function flatten(nodes, expanded, kw, prefix, level, out){
  prefix = prefix || ''; level = level || 0; out = out || [];
  for (var i = 0; i < nodes.length; i++) {
    var n = nodes[i];
    if (kw) {
      var self = String(n.label).toLowerCase().indexOf(kw) >= 0;
      var kids = n.children ? flatten(n.children, expanded, kw, prefix + i + '-', level + 1, []) : [];
      if (!self && !kids.length) continue;
      out.push({ node: n, key: prefix + i, level: level, isOpen: !!self || kids.length > 0, isHit: self, kids: kids${showLine ? ", isLast: i === nodes.length - 1" : ""} });
      if (self) { kids.forEach(function(k){ out.push(k); }); }
      else { kids.forEach(function(k){ out.push(k); }); }
    } else {
      var key = prefix + i;
      var hasKids = !!(n.children && n.children.length);
      var isOpen = !!expanded[key];
      out.push({ node: n, key: key, level: level, isOpen: isOpen, isHit: false${showLine ? ", isLast: i === nodes.length - 1" : ""} });
      if (hasKids && isOpen) flatten(n.children, expanded, '', key + '-', level + 1, out);
    }
  }
  return out;
}
/* 行内转义（曾缺失：buildOpt 调 escapeHtml 但作用域内无定义 → 下拉打开即 ReferenceError 白屏） */
function escapeHtml(t){
  return String(t).replace(/[&<>"']/g, function(m){
    return m==='&'?'&amp;':m==='<'?'&lt;':m==='>'?'&gt;':m==='"'?'&quot;':'&#39;';
  });
}
function buildOpt(row){
  var n = row.node;
  var hasKids = !!(n.children && n.children.length);${lazyEnabled ? "\n  var canExpand = hasKids || (LAZY_ON && !n.isLeaf);" : ""}
  var isSel = ${checkOn ? "tcChecked(row.key)" : "SEL.indexOf(row.key) >= 0"};
  /*箭头与其它树类型同款口径：showIcon 关 → 有子节点也不出箭头（避免占位空隙） */
  var mark = ${K}
    ? (SHOW_ICON ? '<span class="${uid}-arrow" style="display:inline-flex;width:14px;height:14px"><svg width="14" height="14" viewBox="0 0 24 24"><path d="M10 17l5-5-5-5z" fill="currentColor"/></svg></span>' : '')
    : '<span class="${uid}-leaf"><svg width="5" height="5" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></span>';
  return '<div role="option" aria-selected="' + (isSel ? 'true' : 'false') + '" class="${uid}-opt'
    + (row.isOpen && ${K} ? ' is-open' : '') + (isSel ? ' is-sel' : '') + (row.isHit ? ' is-hit' : '')${checkOn ? ` + (tcHalf(row.key) ? ' is-half' : '')` : ""}${showLine ? ` + (row.level > 0 ? ' is-sub' : '') + (row.isLast ? ' is-last' : '')` : ""}
    + '" data-key="' + row.key + '" id="${uid}-oa-' + row.key + '"' + (${K} ? ' data-branch="1"' : '')
    + ${lazyRowAttrs}
    + ' style="margin-left:' + (row.level * INDENT) + 'px">'
    + ${showLine ? `'<i class="${uid}-stub"></i>' + ` : ""}${checkOn ? "boxHTML(row.key) + " : ""}mark${iconEnabled ? " + nodeIcon(n)" : ""} + '<span class="${uid}-txt">' + escapeHtml(n.label) + '</span>'${lazyHint} + '</div>';
}
function renderPanel(kw){
  if (!panel) return;
  var kwl = String(kw || '').trim().toLowerCase();
  var body = kwl
    ? flatten(TREE, {}, kwl, '', 0, [])
    : flatten(TREE, expandedSet(), '', '', 0, []);
  /* 键盘导航模型：两种渲染路径共用同一份可见行（搜索/展开后 ACT 失效 → 高亮自动清） */
  CUR_ROWS = body;
  ${virtual ? `/* 虚拟路径：选项窗口化；确定按钮在滚动容器外 */
  LASTKW = kwl;
  HS = [];
  for (var __wi = 0; __wi < body.length; __wi++) HS.push(ROW_H);
  __wMeasure();
  paintRows();
  updateOk();
  paintAct();
  return;` : `  /* ⚠️ 只重绘选项容器 OPTS：panel.innerHTML 整体重绘会把常驻搜索框/确定按钮一起清掉
     （此前搜索框一点开浮层就消失 = 搜索完全不可用的根因） */
  if (!body.length) {
    OPTS.innerHTML = '<div class="${uid}-msg">' + (kwl ? '无匹配结果' : EMPTY_TEXT) + '</div>';
    updateOk();
    paintAct();
    return;
  }
  OPTS.innerHTML = body.map(buildOpt).join('');
  updateOk();
  bindOpts();
  paintAct();`}
}
function expandedSet(){ var o = {}; EXPAND.forEach(function(k){ o[k] = true; }); return o; }
/* 选项事件绑定（OPTS.innerHTML 重绘后调用；搜索框/确定按钮常驻 → 只绑选项） */
function bindOpts(){
  if (!OPTS) return;
  OPTS.querySelectorAll('.'+'${uid}'+'-opt').forEach(function(opt){
    opt.addEventListener('mousedown', function(e){ e.preventDefault(); });
    opt.addEventListener('click', function(e){
      e.stopPropagation();
      var fromArrow = !!(e.target.closest && e.target.closest('.${uid}-arrow'));
      optClick(opt, opt.getAttribute('data-key'), fromArrow);
    });
  });
}
function pos(){
  if (!panel) return;
  var r = root.getBoundingClientRect();
  panel.style.left = r.left + 'px';
  panel.style.top = (r.bottom + 4) + 'px';
  /* ⚠️ 锁 width（非 minWidth）：选项 white-space:nowrap，minWidth 不挡内容撑宽 →
     浮层比触发器宽、与输入框对不齐。对齐 form-select 家族约定（panel.style.width = 触发器宽）。 */
  panel.style.width = r.width + 'px';${virtual ? "" : `
  panel.style.maxHeight = ${s.panelMaxH} + 'px';`}
}
function build(){
  var p = document.createElement('div');
  p.className = '${uid}-panel';
  p.setAttribute('data-wcsel-panel', '');
  p.setAttribute('role', 'listbox');${virtual ? `
  /* 虚拟路径：浮层本体不滚动 → maxHeight 由选项滚动容器 OB 承担 */
  OB = document.createElement('div');
  OB.className = '${uid}-ob';
  OB.style.maxHeight = (${s.panelMaxH} - 8 - (SEARCHABLE ? 34 : 0)) + 'px';
  __wAttach();
  OB.addEventListener('mousedown', function(e){ e.preventDefault(); });
  OB.addEventListener('click', function(e){
    var opt = e.target.closest ? e.target.closest('.${uid}-opt') : null;
    if (!opt || !OB.contains(opt)) return;
    e.stopPropagation();
    var fromArrow = !!(e.target.closest && e.target.closest('.${uid}-arrow'));
    optClick(opt, opt.getAttribute('data-key'), fromArrow);
  });
  if (MULTIPLE) {
    OKB = document.createElement('div');
    OKB.className = '${uid}-ok';
    OKB.setAttribute('data-ok', '');
    OKB.style.display = 'none';
    OKB.addEventListener('click', function(){ close(); });
    p.appendChild(OKB);
  }
  p.appendChild(OB);
  var __sb0 = p.querySelector('.'+'${uid}'+'-sb');
  if (__sb0) __sb0.addEventListener('input', function(e){ if (OB) OB.scrollTop = 0; renderPanel(e.target.value); });` : `
  /* 常驻结构：搜索框/确定按钮只建一次，renderPanel 只重绘选项容器 OPTS */
  p.style.maxHeight = ${s.panelMaxH} + 'px';
  if (SEARCHABLE) {
    var sb = document.createElement('input');
    sb.className = '${uid}-sb';
    sb.type = 'text';
    sb.placeholder = SEARCH_PH;
    sb.addEventListener('input', function(e){ renderPanel(e.target.value); });
    p.appendChild(sb);
  }
  OPTS = document.createElement('div');
  OPTS.className = '${uid}-opts';
  p.appendChild(OPTS);
  if (MULTIPLE) {
    OKB = document.createElement('div');
    OKB.className = '${uid}-ok';
    OKB.setAttribute('data-ok', '');
    OKB.style.display = 'none';
    OKB.addEventListener('click', function(){ close(); });
    p.appendChild(OKB);
  }`}
  /* 滚轮链条切断（2026-10-22 预览态 bug 2 修复）：overscroll-behavior:contain 已挡
     「可滚但到边界」的链条；这里补「内容不溢出、压根滚不动」的情形 —— 该方向不可滚时
     preventDefault，wheel 不再 chain 到页面/画布滚动（否则页面滚动 → scroll 监听关
     浮层 → 用户还没选就闪退）。非被动监听；虚拟态滚动容器是 OB，非虚拟是面板本体。 */
  p.addEventListener('wheel', function(e){
    var sc = (typeof OB !== 'undefined' && OB) ? OB : p;
    var dy = e.deltaY;
    if (!dy) return;
    var max = sc.scrollHeight - sc.clientHeight;
    if (dy < 0 ? sc.scrollTop <= 0 : sc.scrollTop >= max - 1) e.preventDefault();
  }, { passive: false });
  document.body.appendChild(p);
  return p;
}
function openP(){
  if (DISABLED) return;
  if (!panel) panel = build();${virtual ? "\n  if (OB) OB.scrollTop = 0;" : ""}
  pos();
  renderPanel('');
  /* 键盘导航初值：高亮当前选中行（单选唯一值/多选首个），无选中取第一行 */
  var vs0 = validSel();
  ACT = vs0.length ? vs0[0] : ((CUR_ROWS[0] || {}).key || '');
  paintAct();
  panel.style.display = 'block';
  open = true;
  root.setAttribute('aria-expanded', 'true');
}
function close(){
  if (panel) panel.style.display = 'none';
  open = false;
  ACT = '';
  root.setAttribute('aria-expanded', 'false');
  root.removeAttribute('aria-activedescendant');
}
root.addEventListener('click', function(e){
  if (e.target.closest('#${uid}-clr')) return;
  e.stopPropagation();
  if (open) close(); else openP();
});
root.addEventListener('keydown', function(e){
  if (e.key === 'Escape') { close(); return; }
  if (!open) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); openP(); }
    return;
  }
  /* 浮层打开（焦点仍在触发器）：↑↓ 移动高亮、→← 展开折叠/回父、Enter 选中、Home/End 首末 */
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); actEnter(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); moveAct(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveAct(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); actArrow(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); actArrow(-1); }
  else if (e.key === 'Home') { e.preventDefault(); if (CUR_ROWS.length) { ACT = CUR_ROWS[0].key; paintAct(); } }
  else if (e.key === 'End') { e.preventDefault(); if (CUR_ROWS.length) { ACT = CUR_ROWS[CUR_ROWS.length - 1].key; paintAct(); } }
});
if (clr) clr.addEventListener('click', function(e){
  e.stopPropagation();
  SEL = [];${checkOn ? "\n  CHECKED = {};" : ""}
  refreshLabel();
  if (open) renderPanel('');
});
document.addEventListener('mousedown', function(e){
  if (!open) return;
  var t = e.target;
  if (panel && panel.contains(t)) return;
  if (root.contains(t)) return;
  close();
});
/* 滚动关闭（2026-10-22 预览态 bug 2 修复）：此前无目标判据 —— scroll 事件不冒泡但
   捕获照走 window，浮层内部滚一下列表面就闪退（用户原话「向下滑动弹出框自动退出」）。
   判据：滚动来自浮层自身（面板/选项容器 OB 均在 panel 内）不关；只关外部滚动
   （页面/画布滚动会让 fixed 坐标失效，必须关）。 */
window.addEventListener('scroll', function(e){
  if (!open) return;
  var t = e.target;
  if (panel && (panel === t || panel.contains(t))) return;
  close();
}, true);
window.addEventListener('resize', function(){ if (open) close(); });${checkOn ? `
/* 默认勾选初始化：defaultValue 键路径级联铺满后代（半选态派生，不存）。
 ⚠️ 这里读 SEL 变量（staticRuntime/apiRuntime 的 replace 已把上方声明落值）——
   不得在此处再写 SEL 占位符 token：模板 replace 只替换第一处（上方声明），
   此处会出现残留字面量 → ReferenceError。注释里也不得出现该 token 字面量。 */
(function(){ var __dk = SEL; for (var __di = 0; __di < __dk.length; __di++) tcSet(__dk[__di], true); })();` : ""}
  refreshLabel(true);
`;

  const staticRuntime = runtimeBody
    .replace("__TREE__", JSON.stringify(data))
    .replace("__SEL__", JSON.stringify(initialSelected))
    .replace("__EXPAND__", JSON.stringify(initialExpand));

  if (!isApi) {
    return `${styleTag}${bodyHTML}<script>
(function(){ if (${s.disabled}) return; ${staticRuntime} })();
</script>`;
  }

  /* ── 接口模式：loader 归一后挂 root.__tree，再跑同一套逻辑 ── */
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
    var kidsRaw = FMAP.children ? raw[FMAP.children] : (raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items));
    if (Array.isArray(kidsRaw)) { var kids = normalize(kidsRaw); if (kids.length) node.children = kids; }
    out.push(node);
  }
  return out;
}
root.__tree = normalize(data);
/* 数据到达即刷新（__renderPanel 由后续交互脚本定义；若缓存命中先到，那边会补刷新） */
if (typeof root.__renderPanel === 'function') root.__renderPanel();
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

  /* ── 接口模式：数据到达后重取 TREE 并刷新（此前 apiRuntime 一次取空 __tree → 永远空态） ── */
  const apiRuntime = (runtimeBody + `
root.__renderPanel = function(){
  TREE = root.__tree || [];
  ${checkOn ? `/* 接口模式：数据到达后补级联初始化（读 SEL 落值键，同上不写 __SEL__ 占位符） */
  if (!root.__tcInit) { root.__tcInit = 1; var __dk = SEL; for (var __di = 0; __di < __dk.length; __di++) tcSet(__dk[__di], true); }` : ""}
  refreshLabel(true);
  if (open) renderPanel('');
};
/* 时序兜底：loader 若先于本脚本完成（缓存命中），__renderPanel 尚未定义时数据已挂载 → 此处补刷新 */
if (root.__tree && root.__tree.length) root.__renderPanel();
`)
    .replace("__TREE__", "(root.__tree || [])")
    .replace("__SEL__", JSON.stringify(initialSelected))
    .replace("__EXPAND__", JSON.stringify([]));

  return `${styleTag}${bodyHTML}${loader}<script>
(function(){ ${apiRuntime} })();
</script>`;
};
