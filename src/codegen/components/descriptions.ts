import type { ComponentCodegenFn } from "../types";
import { escapeHTML } from "../layout";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import {
  padDescriptionItems,
  resolveDescriptionItems,
  type DescriptionItem,
} from "../../editor/data/tableData";
import { resolveDescriptionsStyle } from "../../editor/data/tableStyle";
import { resolveBoundData } from "../../editor/data/boundData";
import { readAuthEnabled } from "../../editor/data/authMode";

/**
 * descriptions 描述列表组件 → HTML（与编辑区 DescriptionsRenderer 结构同构）
 *
 * 修掉的既有缺陷：水平布局的网格模板与编辑区不一致（编辑区 `repeat(N, 100/N%)`、
 * 发布端 `repeat(N, 1fr 2fr)`）→ 同一份配置两端记录条数排布不同。现两端统一为
 * `repeat(N, <标签列> minmax(0,2fr))`。
 * 数据解析（默认项 / JSON / 每行「标签: 值」/ 接口归一）与样式口径全部来自 data 层。
 */
export const descriptionsCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const s = resolveDescriptionsStyle(c);
  const title = String(c.title ?? "");

  // 与编辑区渲染器同一个判据（resolveBoundData：组件配置 + 全局数据源覆盖解析）。
  // 此前写死判 `dataMode === "api" && (c.apiUrl || c.apiPath)` 且没做覆盖解析 →
  // 面板绑了「接口型数据源」，产物却照旧烘本地静态内容。
  const bound = resolveBoundData(c, ctx.globalDataSources);
  const isApi = bound.isApi;
  const items = isApi ? [] : resolveDescriptionItems({ config: c });

  const uid = `desc-${Math.random().toString(36).slice(2, 9)}`;
  // 「只显示标签 / 只显示值」→ 轨道数随之变化，否则只填一半会错位（与编辑区同口径）
  const wantLabel = s.show !== "value";
  const wantValue = s.show !== "label";
  const tracksPerItem = (wantLabel ? 1 : 0) + (wantValue ? 1 : 0);
  const labelTrack = s.labelWidth > 0 ? `${s.labelWidth}px` : "minmax(0,1fr)";
  const valueTrack = "minmax(0,2fr)";
  const gridTemplateColumns =
    tracksPerItem === 2
      ? `repeat(${s.columns}, ${labelTrack} ${valueTrack})`
      : tracksPerItem === 1
        ? `repeat(${s.columns}, ${s.show === "label" ? labelTrack : valueTrack})`
        : labelTrack;
  const cellBorder = s.borderEnabled ? `1px solid ${s.borderColor}` : "none";
  const cellPad = `${s.padY}px ${s.padX}px`;
  // 值可换行：关 = nowrap + 省略号（老行为）
  const valueOverflow = s.valueWrap
    ? "white-space:pre-wrap;word-break:break-word;"
    : "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

  const titleHtml = title
    ? `<div style="font-size:${s.titleFontSize}px;font-weight:600;color:${s.titleColor};margin-bottom:${s.titleGap}px;padding:0 ${s.padX}px;">${escapeHTML(title)}</div>`
    : "";

  const outerStyle = "width:100%;height:100%;display:flex;flex-direction:column;overflow:auto;";

  /** 空态：默认 emptyText = "" → 不渲染（老行为），与编辑区同判据 */
  const emptyHtml = (): string =>
    s.emptyText
      ? `<div style="flex:1;display:flex;align-items:center;justify-content:center;color:${s.emptyColor};background-color:${s.emptyBg};font-size:${s.fontSize}px;padding:16px;text-align:center;">${escapeHTML(s.emptyText)}</div>`
      : "";

  /* ── 垂直布局：标签在上，值在下 ── */
  const verticalHTML = (list: DescriptionItem[]): string => {
    const cells = list
      .map((item) => {
        const flexW = `calc(${100 / s.columns}% - ${(s.gap * (s.columns - 1)) / s.columns}px)`;
        const labelDiv =
          wantLabel
            ? `<div style="padding:${cellPad};background-color:${item.bg || s.labelBg};color:${item.labelColor || s.labelColor};font-size:${s.fontSize}px;font-weight:${s.labelFontWeight};text-align:${s.labelAlign};`
              + (s.borderEnabled ? `border:1px solid ${s.borderColor};` : "")
              + `border-radius:${s.radius}px ${s.radius}px 0 0;">${escapeHTML(item.label + s.labelSuffix)}</div>`
            : "";
        const valueDiv =
          wantValue
            ? `<div style="padding:${cellPad};color:${item.color || s.valueColor};${wantLabel ? "" : `background-color:${item.bg || "transparent"};`}font-size:${s.fontSize}px;text-align:${s.valueAlign};`
              + (s.borderEnabled ? `border:1px solid ${s.borderColor};${wantLabel ? "border-top:none;" : ""}` : "")
              + `border-radius:${wantLabel ? `0 0 ${s.radius}px ${s.radius}px` : `${s.radius}px`};${valueOverflow}">${escapeHTML(item.value || "—")}</div>`
            : "";
        return `<div style="flex:0 0 ${flexW};min-width:0;">${labelDiv}${valueDiv}</div>`;
      })
      .join("");
    return `<div style="display:flex;flex-wrap:wrap;gap:${s.gap}px;flex:1;min-height:0;align-content:${s.vAlign};">${cells}</div>`;
  };

  /* ── 水平布局：每条数据展开成「标签格 + 值格」两格（与编辑区同一实现思路） ── */
  const horizontalHTML = (list: DescriptionItem[]): string => {
    const padded = padDescriptionItems(list, s.columns);
    // 展开：每条 → [标签格?, 值格?]。N 条 × 2 格 = N 组 × 2 轨，正好铺满网格。
    // ⚠️ 原来用 `i % 2 === 0` 判断列，但遍历的是**每条一个对象**的数组 →
    // 第 2 格显示的是第 2 条的**值**，标签被顶掉（2026-10-06 修的既有错位 bug）。
    const cells: Array<{ text: string; isLabel: boolean; rowIndex: number; item: DescriptionItem }> = [];
    padded.forEach((item, i) => {
      const rowIndex = Math.floor(i / s.columns);
      if (wantLabel) cells.push({ text: item.label + s.labelSuffix, isLabel: true, rowIndex, item });
      if (wantValue) cells.push({ text: item.value || "—", isLabel: false, rowIndex, item });
    });
    const html = cells
      .map((cell, i) => {
        const striped = s.striped && cell.rowIndex % 2 === 1;
        // 逐条配色优先；都没配时走原全局/斑马纹（老行为不变）
        const bg = cell.item.bg
          ? cell.item.bg
          : cell.isLabel ? s.labelBg : striped ? "rgba(255,255,255,0.03)" : "transparent";
        const fg = cell.isLabel
          ? (cell.item.labelColor || s.labelColor)
          : (cell.item.color || s.valueColor);
        // 轨道数随 show 变化 → 右边框判据也跟着变
        const perRow = s.columns * tracksPerItem;
        const right = perRow > 0 && i % perRow < perRow - 1 ? cellBorder : "none";
        return `<div style="padding:${cellPad};font-size:${s.fontSize}px;background-color:${bg};`
          + `color:${fg};font-weight:${cell.isLabel ? s.labelFontWeight : 400};`
          + `text-align:${cell.isLabel ? s.labelAlign : s.valueAlign};border-bottom:${cellBorder};border-right:${right};`
          + (s.valueWrap && !cell.isLabel ? valueOverflow : "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;")
          + `">`
          + `${escapeHTML(cell.text)}</div>`;
      })
      .join("");
    return `<div style="display:grid;grid-template-columns:${gridTemplateColumns};gap:${s.gap}px;flex:1;min-height:0;overflow:auto;align-content:${s.vAlign};`
      + (s.borderEnabled ? `border:1px solid ${s.borderColor};` : "")
      + `border-radius:${s.radius}px;">${html}</div>`;
  };

  const buildBody = (list: DescriptionItem[]) =>
    s.layout === "vertical" ? verticalHTML(list) : horizontalHTML(list);

  /* ── 静态模式：服务端渲染 ── */
  if (!isApi) {
    // 空数据 + 配了提示文案 → 出空态块（默认 emptyText 为空 → 与老行为一致）
    if (items.length === 0) {
      return `<div style="${outerStyle}">${titleHtml}${emptyHtml()}</div>`;
    }
    return `<div style="${outerStyle}">${titleHtml}${buildBody(items)}</div>`;
  }

  /* ── 接口模式：运行时归一 + 重渲染 ── */
  const bodyId = `${uid}-body`;
  const renderBody = `
var COLS = ${s.columns};
var LAYOUT = ${JSON.stringify(s.layout)};
var BORDER = ${s.borderEnabled};
var BORDER_COLOR = ${JSON.stringify(s.borderColor)};
var LABEL_BG = ${JSON.stringify(s.labelBg)};
var LABEL_COLOR = ${JSON.stringify(s.labelColor)};
var LABEL_WEIGHT = ${s.labelFontWeight};
var VALUE_COLOR = ${JSON.stringify(s.valueColor)};
var FONT = ${s.fontSize};
var RADIUS = ${s.radius};
var GAP = ${s.gap};
var STRIPED = ${s.striped};
var LABEL_TRACK = ${JSON.stringify(labelTrack)};
var LABEL_ALIGN = ${JSON.stringify(s.labelAlign)};
var VALUE_ALIGN = ${JSON.stringify(s.valueAlign)};
var VALIGN = ${JSON.stringify(s.vAlign)};
var CELL_BORDER = BORDER ? ('1px solid ' + BORDER_COLOR) : 'none';
/* ── 新增能力的运行时变量（2026-10-06，与编辑区/编译期同口径） ── */
var PAD = ${JSON.stringify(cellPad)};
var TITLE_GAP = ${s.titleGap};
var VALUE_WRAP = ${s.valueWrap};
var LABEL_SUFFIX = ${JSON.stringify(s.labelSuffix)};
var SHOW = ${JSON.stringify(s.show)};
var WANT_LABEL = SHOW !== 'value';
var WANT_VALUE = SHOW !== 'label';
var TRACKS = (WANT_LABEL ? 1 : 0) + (WANT_VALUE ? 1 : 0);
var EMPTY_TEXT = ${JSON.stringify(s.emptyText)};
var EMPTY_COLOR = ${JSON.stringify(s.emptyColor)};
var EMPTY_BG = ${JSON.stringify(s.emptyBg)};
var VALUE_OVERFLOW = VALUE_WRAP
  ? 'white-space:pre-wrap;word-break:break-word;'
  : 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

function collect(data){
  var out = [];
  if (Array.isArray(data)) {
    for (var i = 0; i < data.length; i++) {
      var it = data[i];
      if (!it || typeof it !== 'object') continue;
      var lb = it.label != null ? it.label : (it.name != null ? it.name : (it.key != null ? it.key : ''));
      var vl = it.value != null ? it.value : (it.text != null ? it.text : '');
      var row = { label: String(lb), value: String(vl) };
      /* 逐条配色（可选）：只认非空字符串，空值留空 → 渲染端回落全局。
         ⚠️ 口径必须与 normalizeDescriptionPayload 一致。 */
      if (typeof it.color === 'string' && it.color.trim()) row.color = it.color;
      if (typeof it.labelColor === 'string' && it.labelColor.trim()) row.labelColor = it.labelColor;
      if (typeof it.bg === 'string' && it.bg.trim()) row.bg = it.bg;
      out.push(row);
    }
  } else if (data && typeof data === 'object') {
    Object.keys(data).forEach(function(k){
      if (!k.trim()) return;
      var v = data[k];
      if (typeof v === 'object' && v !== null) return;
      out.push({ label: k, value: v == null ? '' : String(v) });
    });
  }
  return out;
}
function pad(list){
  /* 补到「列数」的整数倍（补的是**条数**，不是格子数）——
     渲染时每条会展开成「标签格 + 值格」两格，所以 N 条 × 2 格正好铺满
     repeat(N, 标签列 值列) 这个网格。
     ⚠️ 这里必须与编辑区 padDescriptionItems 同一口径（2026-10-06）。 */
  var out = list.slice();
  while (out.length % COLS !== 0) out.push({ label: '', value: '' });
  return out;
}
function render(items){
  var html = '';
  /* 空态：默认 EMPTY_TEXT 为空 → 不渲染（与编译期/编辑区同判据，零回归） */
  if (!items || items.length === 0) {
    el.innerHTML = EMPTY_TEXT
      ? '<div style="flex:1;display:flex;align-items:center;justify-content:center;color:' + EMPTY_COLOR + ';background-color:' + EMPTY_BG + ';font-size:' + FONT + 'px;padding:16px;text-align:center;">' + escapeHtml(EMPTY_TEXT) + '</div>'
      : '';
    return;
  }
  if (LAYOUT === 'vertical') {
    var cells = items.map(function(it){
      var w = 'calc(' + (100 / COLS) + '% - ' + (GAP * (COLS - 1) / COLS) + 'px)';
      var labelDiv = WANT_LABEL
        ? '<div style="padding:' + PAD + ';background-color:' + (it.bg || LABEL_BG) + ';color:' + (it.labelColor || LABEL_COLOR) + ';font-size:' + FONT + 'px;font-weight:' + LABEL_WEIGHT + ';text-align:' + LABEL_ALIGN + ';' + (BORDER ? ('border:1px solid ' + BORDER_COLOR + ';') : '') + 'border-radius:' + RADIUS + 'px ' + RADIUS + 'px 0 0;">' + escapeHtml(it.label + LABEL_SUFFIX) + '</div>'
        : '';
      var valueDiv = WANT_VALUE
        ? '<div style="padding:' + PAD + ';color:' + (it.color || VALUE_COLOR) + ';' + (WANT_LABEL ? '' : ('background-color:' + (it.bg || 'transparent') + ';')) + 'font-size:' + FONT + 'px;text-align:' + VALUE_ALIGN + ';' + (BORDER ? ('border:1px solid ' + BORDER_COLOR + ';' + (WANT_LABEL ? 'border-top:none;' : '')) : '') + 'border-radius:' + (WANT_LABEL ? ('0 0 ' + RADIUS + 'px ' + RADIUS + 'px') : (RADIUS + 'px')) + ';' + VALUE_OVERFLOW + '">' + escapeHtml(it.value || '—') + '</div>'
        : '';
      return '<div style="flex:0 0 ' + w + ';min-width:0;">' + labelDiv + valueDiv + '</div>';
    }).join('');
    html = '<div style="display:flex;flex-wrap:wrap;gap:' + GAP + 'px;flex:1;min-height:0;align-content:' + VALIGN + ';">' + cells + '</div>';
  } else {
    var padded = pad(items);
    var total = COLS * TRACKS;
    /* 每条数据展开成「标签格 + 值格」两格（与编译期 / 编辑区同一实现）。
       原来用 i%2 判断列但遍历「每条一个对象」的数组 → 第 2 格显示的是第 2 条的**值**，
       标签被顶掉（2026-10-06 修的既有错位 bug，接口模式同样中招）。 */
    var cells = [];
    for (var pi = 0; pi < padded.length; pi++) {
      var rowIndex2 = Math.floor(pi / COLS);
      if (WANT_LABEL) cells.push({ text: padded[pi].label + LABEL_SUFFIX, isLabel: true, rowIndex: rowIndex2, item: padded[pi] });
      if (WANT_VALUE) cells.push({ text: (padded[pi].value || '—'), isLabel: false, rowIndex: rowIndex2, item: padded[pi] });
    }
    var cells2 = cells.map(function(c, i){
      var striped = STRIPED && (c.rowIndex % 2 === 1);
      var it2 = c.item || {};
      var bg = it2.bg ? it2.bg : (c.isLabel ? LABEL_BG : (striped ? 'rgba(255,255,255,0.03)' : 'transparent'));
      var fg = c.isLabel ? (it2.labelColor || LABEL_COLOR) : (it2.color || VALUE_COLOR);
      var right = total > 0 && (i % total) < total - 1 ? CELL_BORDER : 'none';
      return '<div style="padding:' + PAD + ';font-size:' + FONT + 'px;background-color:' + bg + ';color:' + fg + ';font-weight:' + (c.isLabel ? LABEL_WEIGHT : 400) + ';text-align:' + (c.isLabel ? LABEL_ALIGN : VALUE_ALIGN) + ';border-bottom:' + CELL_BORDER + ';border-right:' + right + ';' + (VALUE_WRAP && !c.isLabel ? VALUE_OVERFLOW : 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;') + '">' + escapeHtml(c.text) + '</div>';
    }).join('');
    /* 网格模板随 SHOW 变化（与编译期 gridTemplateColumns 同一算法），
       否则「只显示标签/值」时轨道数对不上 → 错位。 */
    var gridCols = TRACKS === 2
      ? 'repeat(' + COLS + ', ' + LABEL_TRACK + ' minmax(0,2fr))'
      : TRACKS === 1
        ? 'repeat(' + COLS + ', ' + (SHOW === 'label' ? LABEL_TRACK : 'minmax(0,2fr)'))'
        : LABEL_TRACK;
    html = '<div style="display:grid;grid-template-columns:' + gridCols + ';gap:' + GAP + 'px;flex:1;min-height:0;overflow:auto;align-content:' + VALIGN + ';' + (BORDER ? ('border:1px solid ' + BORDER_COLOR + ';') : '') + 'border-radius:' + RADIUS + 'px;">' + cells2 + '</div>';
  }
  el.innerHTML = html;
}
render(collect(data));
`;

  // 取数字段读**覆盖后**的配置：绑定全局数据源时地址/方法/头体都来自那个源。
  const eff = bound.effective;
  const loader = dataLoaderScript({
    container: `var el = document.getElementById("${bodyId}");`,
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

  return `<div style="${outerStyle}">${titleHtml}<div id="${bodyId}" style="width:100%;flex:1;min-height:0;display:flex;flex-direction:column;"></div></div>${loader}`;
};
