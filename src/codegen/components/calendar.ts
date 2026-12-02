import type { ComponentCodegenFn } from "../types";
import { renderMenuIcon } from "../iconPipeline";
import { dataLoaderScript } from "../dataLoader";
import { normalizeResponseMapping } from "../../shared/responseMapping";
import {
  resolveCalendarMarks,
  normalizeCalendarOverrides,
  internationalDayInfo,
  parseDateValue,
  isValidDateKey,
  toDateKey,
  calendarLocale,
  calendarWeekdayLabels,
  CALENDAR_MONTH_LABELS,
  CALENDAR_TODAY_LABELS,
  calendarIconValue,
} from "../../editor/data/tableData";
import { resolveBoundData } from "../../editor/data/boundData";
import { resolveCalendarStyle, cssText } from "../../editor/data/tableStyle";
import { readAuthEnabled } from "../../editor/data/authMode";

/**
 * calendar 日历组件 → HTML（与编辑区 CalendarRenderer 结构同构）
 *
 * 相对旧实现的三处修正：
 * 1. **旧实现完全没有发布端动态数据能力** —— 日历是"接口驱动日期标记"最典型的场景，
 *    现已接入统一取数骨架（认证三态 / 轮询 / `auth-state-change` 重取）。
 * 2. 日期网格/星期表头/周末判定/默认日期解析由 `editor/data/tableData.ts` 收口；
 *    本文件内的运行时 JS 与 TS 侧 `buildMonthGrid` 一一对应（浏览器探针逐值验证）。
 * 3. 补齐「显示月份导航 / 星期栏配色 / 网格线开关 / 今日背景 / 只读」，且交互态（悬浮）
 *    一律走类规则，不用 inline。
 */
export const calendarCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const s = resolveCalendarStyle(c);
  const disabled = c.disabled === true;
  const weekStartsOn = Number(c.weekStartsOn ?? 0) === 1 ? 1 : 0;
  const showNav = c.showNav !== false;
  const showMarkDot = c.showMarkDot !== false;
  // 标记样式档位：dot=只画圆点（老行为零回归）；label=只显示文字；both=圆点+文字
  const markLabelMode = String(c.markLabelMode ?? "dot");
  // 今天按钮：defaultConfig 预置 true + 严格判 === true → 新组件开箱即有、老配置（无此键）零回归
  const showTodayButton = c.showTodayButton === true;
  // 国际重点日标注：严格判 === true，老配置零回归，新组件 defaultConfig 预置 true
  const showIntlDays = c.showIntlDays === true;
  // 相邻月补位（无空白格）：用户明确要求不留空白，关掉才回到补空白的老行为
  const showAdjacentDays = c.showAdjacentDays !== false;
  // 文案语种（中文 / English）：只改屏显文案，非 "en" 一律回落中文（老配置零回归）
  const locale = calendarLocale(c.locale);
  const todayText = CALENDAR_TODAY_LABELS[locale];
  const weekLabels = calendarWeekdayLabels(locale, weekStartsOn);
  const monthLabels = CALENDAR_MONTH_LABELS[locale];

  // ⚠️ 这里**只判断用户有没有显式配默认日期**，不把日期算出来烘进产物。
  // 2026-10-06 实测：原来直接 `parseDateValue(c.value)` 得到的是**编译那一刻**的今天
  // （产物里写死 var INIT_YEAR = 2026），于是 11 月发布的页面、12 月打开仍停在 11 月，
  // 与「随真实时间更新」的诉求直接冲突。改为运行时 new Date() 取。
  // ⚠️ 判据必须是「能解析出合法日期」，不能只是「非空字符串」。
  // 否则用户手打非法值（如 "不是日期"）时 parseDateValue 会回落到**编译期** new Date()，
  // 把发布那一刻的今天烘进产物 → 11 月发布、12 月打开停在 11 月（时间快照 bug）。
  // 只有合法的 YYYY-MM-DD 才走固定日期（用户要「默认打开到这天」），否则运行时取今天。
  const hasFixedDate = isValidDateKey(c.value);
  // 显式配了且合法 → 用固定值（用户要"默认打开到这天"）；未配或非法 → 注入 null，运行时取今天
  const fixed = hasFixedDate ? parseDateValue(c.value) : null;
  const uid = `cal-${Math.random().toString(36).slice(2, 9)}`;

  // 静态标记（接口模式由运行时填充）
  // 与编辑区渲染器同一个判据（resolveBoundData：组件配置 + 全局数据源覆盖解析）。
  // 此前写死判 `dataMode === "api" && (c.apiUrl || c.apiPath)` 且没做覆盖解析 →
  // 面板绑了「接口型数据源」，产物却照旧烘本地静态内容。
  const bound = resolveBoundData(c, ctx.globalDataSources);
  const isApi = bound.isApi;
  const staticMarks = isApi ? [] : resolveCalendarMarks({ config: c });
  // 每格自定义覆盖（提示文字/图标/背景/文字色/字号/边框）：面板 `cellOverrides`
  const overrideList = normalizeCalendarOverrides(c.cellOverrides);
  /**
   * 格子图标在**编译期**就渲染成 HTML 字符串（`date → svg/img/span`）。
   *
   * 为什么可以编译期烘：cellOverrides 是组件 config 里的静态数据，编译期就全知道了
   * —— 它不像 marks 那样有接口分支（对比本文件 L72-73：`isApi ? [] : resolveCalendarMarks(...)`）。
   * 所以**不需要**一套运行时图标渲染器，也不需要把 `custom-` 的 data URL 烘进产物。
   *
   * 为什么复用 `renderMenuIcon` 而不是自己拼：它是全站图标编译期的唯一真源
   * （iconList.ts:67 / iconButton / navbar 都是它），已处理
   * `custom-`（查 ctx.iconData）、`material:`、data:/http、emoji、圆点兜底。
   * 手写一份必然漂移 —— 这就是本文件之前踩的坑。
   */
  const overrideIconHtml: Record<string, string> = {};
  for (const ovr of overrideList) {
    // 归一口径与编辑区同源（calendarIconValue）：custom-/emoji/URL 原样保留，裸名才补前缀
    const val = calendarIconValue(ovr.icon);
    if (!val) continue;
    // 尺寸口径与原来运行时那行保持逐字一致：iconSize 优先，否则 FONT-2（下限 10）
    const size = ovr.iconSize ? Number(ovr.iconSize) : Math.max(10, s.fontSize - 2);
    const html = renderMenuIcon(val, size, ctx);
    // renderMenuIcon 对无法解析的 custom- 返回空串（拿不到 data URL）→ 留空，
    // 运行时按「无图标」处理，不画占位圆点（与既有 list/carousel 行为一致）
    if (html) overrideIconHtml[ovr.date] = html;
  }

  const prevIcon = renderMenuIcon("material:chevron_left", 18, ctx);
  const nextIcon = renderMenuIcon("material:chevron_right", 18, ctx);

  const rules = [
    `.${uid}-nav{display:flex;border-radius:4px;color:${s.headerColor};}`,
    disabled ? "" : `.${uid}-nav{cursor:pointer;}`,
    disabled ? "" : `.${uid}-nav:hover{background-color:${s.headerBg};}`,
    showTodayButton ? `.${uid}-today{display:flex;align-items:center;padding:2px 6px;border-radius:4px;font-size:${Math.max(10, s.headerFontSize - 3)}px;color:${s.headerColor};}` : "",
    showTodayButton && !disabled ? `.${uid}-today{cursor:pointer;}` : "",
    showTodayButton && !disabled ? `.${uid}-today:hover{background-color:${s.headerBg};}` : "",
    `.${uid}-cell{position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;}`,
    disabled ? "" : `.${uid}-cell:hover{background-color:rgba(255,255,255,0.06);}`,
  ].filter(Boolean).join("");
  const styleTag = `<style>${rules}</style>`;

  // 分割线：注入**裸颜色**（运行时统一拼 '1px solid ' + 颜色，别注入完整 border 值造成双拼）
  const gridColor = s.showGridLines ? s.gridLineColor : "transparent";

  const container = `<div id="${uid}" style="${cssText({
    width: "100%",
    height: "100%",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    boxSizing: "border-box",
    borderRadius: `${s.radius}px`,
    border: s.borderWidth > 0 ? `${s.borderWidth}px solid ${s.borderColor}` : "none",
  })}"></div>`;

  /* ── 运行时渲染（网格算法与 TS 侧 buildMonthGrid / weekdayLabels 逐条对应） ── */
  const body = `
var UID = ${JSON.stringify(uid)};
var FONT = ${s.fontSize};
var WEEKDAY_FONT = ${s.weekdayFontSize};
var HEADER_FONT = ${s.headerFontSize};
var HEADER_COLOR = ${JSON.stringify(s.headerColor)};
var HEADER_BG = ${JSON.stringify(s.headerBg)};
var WEEKDAY_COLOR = ${JSON.stringify(s.weekdayColor)};
var DAY_COLOR = ${JSON.stringify(s.dayColor)};
var WEEKEND_COLOR = ${JSON.stringify(s.weekendColor)};
var SELECTED_BG = ${JSON.stringify(s.selectedBg)};
var SELECTED_TEXT = ${JSON.stringify(s.selectedText)};
var TODAY_BORDER = ${JSON.stringify(s.todayBorderColor)};
var TODAY_BG = ${JSON.stringify(s.todayBg)};
var MARK_COLOR = ${JSON.stringify(s.markDotColor)};
var GRID_COLOR = ${JSON.stringify(gridColor)};
var RADIUS = ${s.radius};
var CELL_H = ${s.cellHeight};
var FILL = ${s.fillHeight};
var SHOW_WEEKEND = ${s.showWeekend};
var SHOW_TODAY = ${s.showToday};
var SHOW_GRID = ${s.showGridLines};
var SHOW_MARK = ${showMarkDot};
var SHOW_NAV = ${showNav};
var LABEL_MODE = ${JSON.stringify(markLabelMode)};
var TODAY_BTN = ${showTodayButton};
var DISABLED = ${disabled};
/* 周数列：严格判 === true，defaultConfig 不预置 → 新组件也默认关（不改变现有观感） */
var SHOW_WEEK_NO = ${c.showWeekNumber === true};
/* 列模板：编译期定一次，运行时三处共用（网格 + 星期栏 + 周数格宽度） */
var GRID_COLS = SHOW_WEEK_NO ? '28px repeat(7,1fr)' : 'repeat(7,1fr)';
/* 标题「今天完整日期 + 星期」：严格判 === true，defaultConfig 不预置 → 默认关（老页面零回归）。
   复用 render 现取的 new Date()，午夜定时器触发 render 时自动更新，零新依赖。 */
var SHOW_TODAY_DATE = ${c.showTodayDate === true};
/* 每格自定义：提示文字/图标/背景/文字色/字号/边框。注入前把小于号转义，避免闭合脚本标签 */
var OVERRIDES = ${JSON.stringify(overrideList).replace(/</g, "\\u003c")};
/* 格子图标已在编译期用共享 renderMenuIcon 烘成 HTML（date → svg/img/span），
   运行时直接取用 —— 不再需要图标几何表 / custom data URL / 运行时渲染器。 */
var OVERRIDE_ICON_HTML = ${JSON.stringify(overrideIconHtml).replace(/</g, "\\u003c")};
/* 国际重点日（元旦/圣诞/母亲节…）标注与相邻月补位格 */
var SHOW_INTL = ${showIntlDays};
var INT_COLOR = ${JSON.stringify(s.intlDayColor)};
var ADJACENT = ${showAdjacentDays};
var ADJ_DIM = ${s.adjacentOpacity};
var STARTS_ON = ${weekStartsOn};
/* 文案语种（中文 / English）：星期栏与月份/今天按钮全部按 locale 烘死，运行时不再判断 */
var LOCALE = ${JSON.stringify(locale)};
var WEEK_LABELS = ${JSON.stringify(weekLabels)};
var MONTH_LABELS = ${JSON.stringify(monthLabels)};
var TODAY_TEXT = ${JSON.stringify(todayText)};
/* hasFixedDate=false → 运行时 new Date() 取今天（产物里不含任何时间快照） */
var INIT_YEAR = ${fixed ? fixed.year : "null"};
var INIT_MONTH = ${fixed ? fixed.month : "null"};
var HAS_FIXED_DATE = ${fixed ? "true" : "false"};
var PREV_ICON = ${JSON.stringify(prevIcon)};
var NEXT_ICON = ${JSON.stringify(nextIcon)};

var host = document.getElementById(UID);
if (host) {
  /**
   * 用户是否**手动翻过月份**。跨月时据此决定要不要自动把视图滚到新月：
   *   false（没翻过）→ 跨月自动跳到新月份，年月与真实时间保持一致；
   *   true （翻过了）→ 保持用户翻到的月份不动，只更新「今天」高亮。
   * 依据：用户可能正在看历史/未来的月份，这时被强行拉回当月是打扰
   * （Google Calendar / macOS 日历都是这个行为）。
   * 置位点：点翻月箭头、点相邻月补位格、点「今天」按钮（点今天=明确表达了"我要回今天"，
   * 仍算导航，但此刻它已经把视图设对了，不影响后续判断）。
   */
  var userNavigated = false;
  /* 初始视图：配了固定日期就用它，否则**运行时**取真实今天 */
  var initNow = new Date();
  var viewYear = HAS_FIXED_DATE ? INIT_YEAR : initNow.getFullYear();
  var viewMonth = HAS_FIXED_DATE ? INIT_MONTH : initNow.getMonth();
  var selectedKey = HAS_FIXED_DATE
    ? ${JSON.stringify(fixed ? toDateKey(fixed.year, fixed.month, fixed.day) : "")}
    : viewYear + "-" + pad2(viewMonth + 1) + "-" + pad2(initNow.getDate());
  var marks = {};
  function indexMarks(list){
    marks = {};
    (list || []).forEach(function(m){
      if (!m || !m.date) return;
      if (!marks[m.date]) marks[m.date] = [];
      marks[m.date].push(m);
    });
  }
  /* label 可能含会闭合脚本标签的文本，串进脚本前必须把小于号转义（避免脚本被截断） */
  indexMarks(${JSON.stringify(staticMarks).replace(/</g, "\\u003c")});

  function pad2(n){ return n < 10 ? "0" + n : String(n); }
  function key(y, m, d){ return y + "-" + pad2(m + 1) + "-" + pad2(d); }
  function daysInMonth(y, m){ return new Date(y, m + 1, 0).getDate(); }
  /* 无空白格网格：首尾补相邻月日期（inMonth=false），网格恒为整周、没有空格子。
     与 TS 侧 buildMonthCells 逐格对齐；关掉 ADJACENT 时空位格渲染成空白。 */
  function buildGrid(y, m){
    var firstDow = new Date(y, m, 1).getDay();
    var offset = STARTS_ON === 1 ? (firstDow + 6) % 7 : firstDow;
    var total = daysInMonth(y, m);
    var prev = new Date(y, m, 0);
    var pYear = prev.getFullYear();
    var pMonth = prev.getMonth();
    var pTotal = prev.getDate();
    var next = new Date(y, m + 1, 1);
    var nYear = next.getFullYear();
    var nMonth = next.getMonth();
    var out = [];
    var i;
    for (i = offset - 1; i >= 0; i--) out.push({ day: pTotal - i, key: key(pYear, pMonth, pTotal - i), inMonth: false });
    for (var d = 1; d <= total; d++) out.push({ day: d, key: key(y, m, d), inMonth: true });
    var nd = 1;
    while (out.length % 7 !== 0) {
      out.push({ day: nd, key: key(nYear, nMonth, nd), inMonth: false });
      nd++;
    }
    return out;
  }
  /* 覆盖项索引：每格自定义（提示文字/副文字/图标/背景/文字色/字号/边框） */
  function indexOverrides(list){
    var map = {};
    (list || []).forEach(function(o){
      if (!o || !o.date) return;
      map[o.date] = o;
    });
    return map;
  }
  var overrides = indexOverrides(OVERRIDES);
  /* 格子图标：编译期已用共享 renderMenuIcon 烘好，这里只按 date 取用。
     不用运行时图标渲染器 —— cellOverrides 是静态 config，编译期就全知道了。 */
  function iconSvg(name, size){
    return OVERRIDE_ICON_HTML[name] || "";
  }
  /* WEEK_LABELS 已按 STARTS_ON 排好序（口径 calendarWeekdayLabels），直接用 */
  function weekdayLabels(){
    return WEEK_LABELS;
  }
  function isWeekendCol(i){ return STARTS_ON === 1 ? (i === 5 || i === 6) : (i === 0 || i === 6); }
  function todayKey(){
    var t = new Date();
    return key(t.getFullYear(), t.getMonth(), t.getDate());
  }
  /* 标题「今天完整日期 + 星期」文案（动态时间展示增强）。
     用当前真实时刻 new Date() —— 每次 render 现取，午夜定时器触发 render 时自动刷新。
     中文：今天 10月6日 周二；英文：Today, Oct 6。两端同源（编辑区 CalendarRenderer 同算法）。 */
  function todayDateLabel(){
    var t = new Date();
    var dow = t.getDay();
    if (LOCALE === 'en') {
      return 'Today, ' + MONTH_LABELS[t.getMonth()] + ' ' + t.getDate();
    }
    return '今天 ' + (t.getMonth() + 1) + '月' + t.getDate() + '日 周' + WEEK_LABELS[dow];
  }
  /* ISO 8601 周数（传统日历左侧那列）—— 算法与 data/tableData/calendar.ts 的
     isoWeekNumber 完全同源（周一为一周之首、含 1 月 4 日的那周是第 1 周，
     所以有些年份有 53 周）。必须自包含：这段代码要能被 toString() 内联。 */
  function isoWeek(d){
    var dow = d.getDay() === 0 ? 7 : d.getDay();
    var thu = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (4 - dow));
    var ys = new Date(thu.getFullYear(), 0, 1);
    return Math.floor((thu.getTime() - ys.getTime()) / 86400000 / 7) + 1;
  }
  function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }

  function render(){
    var cells = buildGrid(viewYear, viewMonth);
    var rows = Math.max(1, cells.length / 7);
    var html = "";
    if (SHOW_NAV) {
      html += '<div style="display:flex;align-items:center;justify-content:space-between;padding:0 4px;margin-bottom:4px;flex-shrink:0">'
        + '<div class="' + UID + '-nav" data-nav="-1">' + PREV_ICON + '</div>'
        + '<span style="font-size:' + HEADER_FONT + 'px;color:' + HEADER_COLOR + ';font-weight:600">' + (LOCALE === 'en' ? (MONTH_LABELS[viewMonth] + ' ' + viewYear) : (viewYear + '年 ' + MONTH_LABELS[viewMonth])) + '</span>'
      + '<div style="display:flex;align-items:center;gap:6px">'
      + (SHOW_TODAY_DATE ? '<span style="font-size:' + Math.max(10, Math.round(HEADER_FONT * 0.72)) + 'px;color:' + WEEKDAY_COLOR + ';white-space:nowrap;margin-right:2px">' + todayDateLabel() + '</span>' : '')
      + (TODAY_BTN ? '<div class="' + UID + '-today" data-today="1">' + TODAY_TEXT + '</div>' : '')
      + '<div class="' + UID + '-nav" data-nav="1">' + NEXT_ICON + '</div></div></div>';
    }
    html += '<div style="display:grid;grid-template-columns:' + GRID_COLS + ';background-color:' + HEADER_BG + ';border-radius:' + RADIUS + 'px ' + RADIUS + 'px 0 0;flex-shrink:0">';
    if (SHOW_WEEK_NO) {
      // 周数列表头留空（传统日历也是空的，只有下面每行前面有数字）
      html += '<div></div>';
    }
    weekdayLabels().forEach(function(wd, i){
      var col = (SHOW_WEEKEND && isWeekendCol(i)) ? WEEKEND_COLOR : WEEKDAY_COLOR;
      html += '<div style="display:flex;align-items:center;justify-content:center;height:' + Math.max(16, Math.round(CELL_H * 0.6)) + 'px;color:' + col + ';font-size:' + WEEKDAY_FONT + 'px;font-weight:' + (SHOW_WEEKEND ? 500 : 400) + '">' + wd + '</div>';
    });
    html += '</div>';
    var gridStyle = 'display:grid;grid-template-columns:' + GRID_COLS + ';flex:1;min-height:0;outline:none;' + (FILL ? 'grid-template-rows:repeat(' + rows + ',minmax(0,1fr));' : '');
    html += '<div class="' + UID + '-grid" tabindex="0" style="' + gridStyle + '">';
    var tKey = todayKey();
    for (var i = 0; i < cells.length; i++) {
      var borderBottom = SHOW_GRID ? ('1px solid ' + GRID_COLOR) : 'none';
      var borderRight = (i % 7 !== 6) ? borderBottom : 'none';
      var cell = cells[i];
      var k = cell.key;
      /* 周数列：每行第一格前面插一周数。
         ⚠️ 插完之后**不要把 i 加 1** —— 下面的 borderRight 判据 (i % 7 !== 6)
         是按「日期格的 7 列」算的，插一格进来会让整行错位取错边框。
         所以这里只输出、不动 i。 */
      if (SHOW_WEEK_NO && i % 7 === 0) {
        var wkDate = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
        var wkNo = isoWeek(wkDate);
        html += '<div style="height:' + (FILL ? '100%' : CELL_H + 'px') + ';display:flex;align-items:center;justify-content:center;color:' + (SHOW_WEEKEND && isWeekendCol(0) ? WEEKEND_COLOR : WEEKDAY_COLOR) + ';font-size:' + Math.max(9, Math.round(WEEKDAY_FONT * 0.9)) + 'px;border-bottom:' + borderBottom + ';box-sizing:border-box">' + wkNo + '</div>';
      }
      if (!cell.inMonth && !ADJACENT) {
        html += '<div style="height:' + (FILL ? '100%' : CELL_H + 'px') + ';box-sizing:border-box;border-bottom:' + borderBottom + ';border-right:' + borderRight + '"></div>';
        continue;
      }
      var isSelected = (k === selectedKey);
      var isToday = SHOW_TODAY && (k === tKey);
      var dow = new Date(Number(k.substring(0, 4)), Number(k.substring(5, 7)) - 1, Number(k.substring(8, 10))).getDay();
      // 只有本月格子周末才淡化：相邻月补位格整体已淡化，再压一次会糊成一片
      var isWeekend = SHOW_WEEKEND && cell.inMonth && (dow === 0 || dow === 6);
      var ovr = overrides[k] || null;
      var ovrBorder = ovr && ovr.borderColor ? String(ovr.borderColor) : '';
      var bg = isSelected ? SELECTED_BG : ((ovr && ovr.bgColor) ? ovr.bgColor : ((isToday && TODAY_BG !== 'transparent') ? TODAY_BG : 'transparent'));
      var fg = isSelected ? SELECTED_TEXT : ((ovr && ovr.textColor) ? ovr.textColor : (isWeekend ? WEEKEND_COLOR : DAY_COLOR));
      var fontPx = (ovr && ovr.fontSize) ? Number(ovr.fontSize) : FONT;
      var cellStyle = 'height:' + (FILL ? '100%' : CELL_H + 'px') + ';min-height:0;box-sizing:border-box;border-bottom:' + borderBottom + ';border-right:' + borderRight + ';'
        + (ovrBorder ? 'border:1px solid ' + ovrBorder + ';' : '')
        + 'background-color:' + bg + ';color:' + fg + ';font-size:' + fontPx + 'px;font-weight:' + (isToday ? 700 : 400) + ';';
      var adjFlag = cell.inMonth ? '' : ' data-adj="1"';
      /* 格子可键盘聚焦：tabindex + role=gridcell + aria-selected（容器上做事件委托） */
      html += '<div class="' + UID + '-cell" role="gridcell" tabindex="0" aria-selected="' + (isSelected ? 'true' : 'false') + '" data-day="' + k + '"' + adjFlag + ' style="' + cellStyle + '">';
      if (isToday && !isSelected) {
        html += '<div style="position:absolute;inset:2px;border-radius:' + RADIUS + 'px;border:1.5px solid ' + TODAY_BORDER + ';pointer-events:none"></div>';
      }
      html += '<div style="position:relative;z-index:1;line-height:1.1;opacity:' + (cell.inMonth ? 1 : ADJ_DIM) + '">' + cell.day + '</div>';
      if (ovr && ovr.icon) {
        /* 图标 HTML 在编译期已按 date 烘好（OVERRIDE_ICON_HTML），
           这里的 size 参数只为兼容函数签名，不再参与渲染。 */
        html += '<div style="position:relative;z-index:1;margin-top:1px;display:flex;color:' + (isSelected ? SELECTED_TEXT : (ovr.textColor || INT_COLOR)) + '">'
          + iconSvg(k, (ovr.iconSize) ? Number(ovr.iconSize) : Math.max(10, FONT - 2)) + '</div>';
      }
      var list = marks[k] || [];
      var lm = null;
      if ((LABEL_MODE === 'label' || LABEL_MODE === 'both')) {
        for (var lj = 0; lj < list.length; lj++) { if (list[lj].label) { lm = list[lj]; break; } }
      }
      var labelText = '';
      if (ovr && ovr.label) labelText = ovr.label;
      else if (lm) labelText = lm.label;
      else if (SHOW_INTL) { var intl = (${internationalDayInfo})(k, LOCALE); if (intl) labelText = intl.name; }
      var labelFont = (ovr && ovr.labelFontSize) ? Number(ovr.labelFontSize) : Math.max(9, FONT - 2);
      var labelColor = isSelected ? SELECTED_TEXT : ((ovr && ovr.textColor) ? ovr.textColor : (lm ? MARK_COLOR : INT_COLOR));
      var showDots = SHOW_MARK && LABEL_MODE !== 'label' && list.length > 0;
      if (showDots) {
        html += '<div style="display:flex;gap:2px;margin-top:2px;position:relative;z-index:1">';
        for (var mi = 0; mi < Math.min(3, list.length); mi++) {
          var dotColor = isSelected ? SELECTED_TEXT : (list[mi].color || MARK_COLOR);
          html += '<div style="width:4px;height:4px;border-radius:50%;background-color:' + dotColor + '"></div>';
        }
        html += '</div>';
      }
      /* 提示文字：自定义覆盖 > 标记文字 > 国际重点日（一格只出一行，与编辑区同优先级）
         ⚠️ 与编辑区同构：这里**不能**写「有图标就不出文字」——单日面板允许图标+文字同时配，
         二选一会让用户以为文字没生效。两端同改，见 CalendarRenderer 对应位置。 */
      if (labelText) {
        html += '<div style="max-width:92%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:' + labelFont + 'px;color:' + labelColor + ';margin-top:1px;position:relative;z-index:1;line-height:1.2">' + esc(labelText) + '</div>';
      }
      if (ovr && ovr.subLabel) {
        html += '<div style="max-width:92%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:' + Math.max(8, labelFont - 1) + 'px;color:' + (isSelected ? SELECTED_TEXT : INT_COLOR) + ';margin-top:1px;position:relative;z-index:1;line-height:1.2">' + esc(ovr.subLabel) + '</div>';
      }
      html += '</div>';
    }
    html += '</div>';
    /* innerHTML 重建会丢焦点：重建前记下当前焦点的日期，重建后把焦点还回同一格 */
    var tok = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute('data-day') : '';
    host.innerHTML = html;
    if (tok) {
      var back = host.querySelector('[data-day="' + tok + '"]');
      if (back && back.focus) back.focus();
    }
    bind();
  }

  /** 选中一格：鼠标点击与键盘 Enter/Space 共用同一条路径 */
  function selectCell(n){
    selectedKey = n.getAttribute('data-day');
    // 点了相邻月的日子就把视图切到那个月（否则选中格永远看不完整的那个月）
    if (n.getAttribute('data-adj') === '1') {
      var pp = selectedKey.split('-');
      viewYear = Number(pp[0]);
      viewMonth = Number(pp[1]) - 1;
      // 点相邻月的补位格 = 用户主动去了别的月 → 之后跨月不自动拉回
      userNavigated = true;
    }
    // 对齐表单族 dispatchEvent 联动生态：冒泡的日期选中事件，detail 带日期。
    // 必须赶在 render() 前 —— innerHTML 重建后 n 已脱离 DOM，冒泡链会断。
    try { n.dispatchEvent(new CustomEvent('wc:date-select', { detail: { date: selectedKey }, bubbles: true })); } catch (e) {}
    render();
  }

  function bind(){
    /* 「只读」= 不许**选格子**，但**翻月浏览照常**（传统日历就是这逻辑：
       浏览 ≠ 选择）。以前这里直接 return，翻月/今天按钮全失效，用户只能看死掉的一个月。
       所以拆成两段：导航类始终绑，选中类受 DISABLED 限制。 */
    host.querySelectorAll('.' + UID + '-nav').forEach(function(n){
      n.addEventListener('click', function(){
        var dir = parseInt(n.getAttribute('data-nav'), 10);
        if (dir === -1) { if (viewMonth === 0) { viewMonth = 11; viewYear -= 1; } else viewMonth -= 1; }
        else { if (viewMonth === 11) { viewMonth = 0; viewYear += 1; } else viewMonth += 1; }
        userNavigated = true;   // 用户主动翻了月 → 之后跨月不自动拉回
        render();
      });
    });
    host.querySelectorAll('.' + UID + '-today').forEach(function(n){
      n.addEventListener('click', function(){
        var t = new Date();
        viewYear = t.getFullYear();
        viewMonth = t.getMonth();
        // 点「今天」= 明确表达"回当月"。这是用户主动导航 → 置位，
        // 否则他可能只是随手点点，日历一跨月又把他带走
        userNavigated = true;
        render();
      });
    });
    /* 选格子：只读日历不响应（也不派发 wc:date-select）
       —— 但仍要保留 tabindex（键盘可达），只是 Enter/Space 不改变状态，
       与「disabled 的 input 仍可聚焦」同理。 */
    host.querySelectorAll('.' + UID + '-cell').forEach(function(n){
      n.addEventListener('click', function(){
        if (DISABLED) return;
        selectCell(n);
      });
    });
    /* ── 跨零点自动刷新 ──────────────────────────────────────────────
     *
     * 问题：todayKey() 是 render() 内部取 new Date()，所以「今天高亮」只要重渲染就准。
     * 但页面一直开着不重渲染，23:59 打开的页面过了 00:00 仍显示昨天的「今天」。
     * 原实现没有任何定时器（setInterval 出现 0 次）。
     *
     * 做法：**按需**排一次到下一个本地零点的 setTimeout，到点重渲染并重排，
     * 而不是 setInterval 每分钟轮询（绝大多数场景等不到，浪费）。
     *
     * 只更新「今天」不动月份：用户正在翻 12 月时，零点不该把他拉回当月。
     * 视图停留在用户当前翻到的位置，日期信息保持新鲜。
     */
    var timeTimer = null;
    /**
     * 排到**下一个时间边界**，到点刷新并重排。
     *
     * 边界有两个（取更近的）：
     *   · 下一个本地零点 —— 「今天」挪到新的一天（跨月/跨年时它同时是新的边界）
     *   · 下一个月初     —— 年月与真实时间对齐（标题 + 网格）
     * 所以排期天然正确：月中只等零点，月末两天内会等上月初那个更近的。
     *
     * 跨月时要不要把视图滚到新月，看 userNavigated：
     *   没翻过 → 滚过去（年月与真实时间一致，用户没表达过要看别的月）
     *   翻过了 → 不动（用户可能在看历史/未来月份，被拉走是打扰）
     *
     * 用「边界 + 自续期」而不是 setInterval 轮询：等到才刷新，不等就什么都不做。
     */
    function scheduleNextBoundary(){
      if (timeTimer) clearTimeout(timeTimer);
      var now = new Date();
      var y = now.getFullYear(), mo = now.getMonth(), d = now.getDate();
      var nextMidnight = new Date(y, mo, d + 1, 0, 0, 2);
      var nextMonthStart = new Date(y, mo + 1, 1, 0, 0, 2);
      // 取更近的那个（月初可能比零点近，比如 1 月 31 日时月初就在 2 秒后）
      var isMonthBoundary = nextMonthStart - now < nextMidnight - now;
      var next = isMonthBoundary ? nextMonthStart : nextMidnight;
      timeTimer = setTimeout(function(){
        if (isMonthBoundary && !userNavigated) {
          // 用户没翻过月 → 跟随真实年月（跨年也自然处理：new Date 给出下一年 1 月）
          var t = new Date();
          viewYear = t.getFullYear();
          viewMonth = t.getMonth();
        }
        render();              // 内部重新取 new Date() → 今天高亮 / 标题年月都新鲜
        scheduleNextBoundary();
      }, Math.max(1000, next - now));
    }
    scheduleNextBoundary();
    /* 标签页从后台恢复（电脑睡了一夜 / 手机切回来）：补一次刷新。
       浏览器会节流后台定时器，唤醒时那个 setTimeout 常常已经过期很久。 */
    document.addEventListener('visibilitychange', function(){
      if (document.hidden) return;
      // 电脑睡了一夜 / 手机切回来：可能已经跨月甚至跨年。
      // 同样按 userNavigated 决定要不要把视图拉回当月，然后重排定时器
      // （浏览器节流后台定时器，原来那个 timeTimer 醒来时早已过期）。
      var t = new Date();
      if (t.getFullYear() !== viewYear || t.getMonth() !== viewMonth) {
        if (!userNavigated) { viewYear = t.getFullYear(); viewMonth = t.getMonth(); }
        scheduleNextBoundary();
      }
      render();
    });
    /* 键盘：方向键在格间移动焦点，Enter/Space 选中。
       事件委托到容器 —— 切月/翻月后 innerHTML 整体重建，委托在容器上才不用跟着重建监听 */
    var grid = host.querySelector('.' + UID + '-grid');
    if (!grid) return;
    grid.addEventListener('keydown', function(e){
      var t = e.target;
      if (!t || t.getAttribute('data-day') == null) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        // 只读：键也不选（与鼠标点击同一判据，两种输入行为不能漂移）
        if (!DISABLED) selectCell(t);
        return;
      }
      var step = e.key === 'ArrowLeft' ? -1 : (e.key === 'ArrowRight' ? 1 : (e.key === 'ArrowUp' ? -7 : 7));
      if (!step) return;
      e.preventDefault();
      var nodes = grid.querySelectorAll('[data-day]');
      var idx = 0;
      for (var q = 0; q < nodes.length; q++) { if (nodes[q] === t) { idx = q; break; } }
      var next = nodes[idx + step];
      if (next) next.focus();
      else if (step === -1 || step === 1) { /* 换行出界：不动焦点 */ }
    });
  }

  render();

  window["__wcCal_${uid}"] = function(data){
    var arr = [];
    if (Array.isArray(data)) {
      data.forEach(function(item){
        if (item && typeof item === "object") {
          var d = item.date != null ? item.date : (item.day != null ? item.day : item.value);
          if (d == null || d === "") return;
          arr.push({ date: String(d), label: item.label != null ? String(item.label) : (item.title != null ? String(item.title) : ""), color: item.color != null ? String(item.color) : "" });
        }
      });
    } else if (data && typeof data === "object") {
      Object.keys(data).forEach(function(k){
        if (!k.trim()) return;
        var v = data[k];
        arr.push({ date: k, label: v == null ? "" : String(v), color: "" });
      });
    }
    indexMarks(arr);
    render();
  };
}
`;

  const mainScript = `<script>(function(){${body}})();</script>`;

  // 取数字段读**覆盖后**的配置：绑定全局数据源时地址/方法/头体都来自那个源。
  const eff = bound.effective;

  const loader = isApi
    ? dataLoaderScript({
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
      renderBody: `if (window["__wcCal_${uid}"]) window["__wcCal_${uid}"](data);`,
    })
    : "";

  return `${styleTag}${container}${mainScript}${loader}`;
};
