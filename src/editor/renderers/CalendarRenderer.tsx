import i18n from "../../core/i18n";
import { useEffect, useMemo, useState, Fragment, type KeyboardEvent } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useApiDataFetch } from "../hooks/useApiDataFetch";
import { useBoundDataConfig } from "../hooks/useBoundData";
import { resolveIcon } from "../plugins/IconResolver";
import {
  buildMonthCells,
  indexCalendarMarks,
  indexCalendarOverrides,
  internationalDayInfo,
  isValidDateKey,
  isWeekendColumn,
  parseDateValue,
  resolveCalendarMarks,
  resolveCalendarOverrides,
  toDateKey,
  calendarLocale,
  calendarTitle,
  calendarWeekdayLabels,
  CALENDAR_TODAY_LABELS,
  isoWeekNumber,
  calendarIconValue,
} from "../data/tableData";
import { resolveCalendarStyle } from "../data/tableStyle";
import { readAuthEnabled } from "../data/authMode";
import { useEditorStore } from "../../store/editorStore";

/**
 * 日历（calendar）编辑区渲染器 —— 与发布端 `codegen/components/calendar.ts` 结构同构。
 *
 * 与旧实现的差别：
 * 1. **旧实现完全没有数据源能力** —— 面板没有数据源字段，接口驱动的"日期标记/事件"无处配置。
 *    现补上静态/接口两种模式 + 认证三态 + 全局数据源绑定（与表格族其余组件同一套）。
 * 2. 日期网格/星期表头/月名/周末判定/默认日期解析全部收口到 `data/tableData.ts`（原两端各写一份）。
 * 3. 配色/字号/圆角/网格线/今日高亮全部走 `data/tableStyle.ts`，两端同一批字面量。
 * 4. 补齐：显示月份导航 / 星期栏独立配色 / 网格线开关 / 今日背景色 / 只读。
 */
export function CalendarRenderer({ config, mode, componentId }: ComponentRendererProps) {
  const isPreview = mode === "preview";
  const s = resolveCalendarStyle(config);
  const disabled = config.disabled === true;
  const interactive = isPreview && !disabled;
  /**
   * 「点选一格」权限 = 不只读（编辑区也算）。
   *
   * 为什么与 `interactive` 分开：原先只有一个判据，导致**编辑区点日历毫无反应**
   * （`interactive` 锁死 preview），属性栏只能列一份「所有日期」的列表 ——
   * 用户配了 20 天根本不知道自己在配哪天。点选是"选上下文"，不需要事件绑定、
   * 不需要 hover 效果，所以不需要 preview 态。
   */
  const canPickCell = !disabled;
  /**
   * 翻月/今天按钮的权限 = 浏览，与「选格子」分开。
   * 铁律：只读(disabled)日历**仍可翻月浏览**，只是不能选格 —— 对齐发布端
   * `calendar.ts:424-443` 的 bind（nav/today 不收 DISABLED 限制，只有 selectCell/键盘 Enter 收）。
   * 闸门取 `isPreview || !disabled`：预览态永远可翻（含只读）；编辑态保留原行为（非只读才可翻）。
   */
  const canBrowse = isPreview || !disabled;
  // 周数列：严格判 === true（defaultConfig 不预置 → 默认关，老页面零回归）
  const showWeekNumber = config.showWeekNumber === true;
  // 编辑区点格 → 把「正在配哪一格」写进 store，属性栏据此显示单日设置
  const setFocusedCell = useEditorStore((st) => st.setFocusedCell);
  const weekStartsOn = Number(config.weekStartsOn ?? 0) === 1 ? 1 : 0;
  // 标记样式档位：dot=只画圆点（老行为零回归）；label=只显示文字；both=圆点+文字
  const markLabelMode = String(config.markLabelMode ?? "dot");
  const showMarkLabel = markLabelMode === "label" || markLabelMode === "both";
  const showMarkDot = config.showMarkDot !== false && markLabelMode !== "label";
  // 今天按钮：defaultConfig 预置 true + 严格判 === true → 新组件开箱即有、老配置（无此键）零回归
  const showTodayButton = config.showTodayButton === true;
  // 标题「今天完整日期 + 星期」：严格判 === true，defaultConfig 不预置 → 默认关（老页面零回归）。
  // 与发布端 todayDateLabel 同源算法；编辑区是设计时（不自动跳月），此标签显示当前时刻，重渲染时刷新。
  const showTodayDate = config.showTodayDate === true;
  const todayDateLabel = (() => {
    const t = new Date();
    const weekShortZh = [i18n.t("editor:CalendarRenderer.s_1"), i18n.t("editor:CalendarRenderer.s_2"), i18n.t("editor:CalendarRenderer.s_3"), i18n.t("editor:CalendarRenderer.s_4"), i18n.t("editor:CalendarRenderer.s_5"), i18n.t("editor:CalendarRenderer.s_6"), i18n.t("editor:CalendarRenderer.s_7")];
    const monthShortEn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    if ((config.locale ?? "zh") === "en") return `Today, ${monthShortEn[t.getMonth()]} ${t.getDate()}`;
    return i18n.t(`editor:CalendarRenderer.t_8`, { p0: t.getMonth() + 1, p1: t.getDate(), p2: weekShortZh[t.getDay()] });
  })();
  // 国际重点日标注（元旦/圣诞/母亲节…）：严格判 === true，老配置零回归，新组件 defaultConfig 预置 true
  const showIntlDays = config.showIntlDays === true;
  // 相邻月补位（无空白格）：用户明确要求网格不留空白，关掉才回到补空白的老行为
  const showAdjacentDays = config.showAdjacentDays !== false;
  // 文案语种（中文 / English）：只影响屏显文案，任何非 "en" 都回落中文（老配置零回归）
  const locale = calendarLocale(config.locale);
  const todayLabel = CALENDAR_TODAY_LABELS[locale];

  // 固定日期合法性闸门：与发布端 `calendar.ts:61` 同判据（2026-10-06 P2）。
  // 非法串（如 "2026-13-45"）用 isValidDateKey 拦下回落今天，避免越界月份渲染；
  // 合法 YYYY-MM-DD 才走 parseDateValue 取固定值；否则 parseDateValue(undefined) 回落今天。
  const initial = useMemo(
    () => (isValidDateKey(config.value) ? parseDateValue(config.value) : parseDateValue(undefined)),
    [config.value],
  );
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);
  const [selectedDate, setSelectedDate] = useState(toDateKey(initial.year, initial.month, initial.day));

  useEffect(() => {
    setViewYear(initial.year);
    setViewMonth(initial.month);
    // 面板改「默认日期」时选中格必须跟着走，否则与发布端 `selectedKey` 各算各的（两端不一致真 bug）
    setSelectedDate(toDateKey(initial.year, initial.month, initial.day));
  }, [initial.year, initial.month, initial.day]);

  // ── 数据源：静态 / 接口（认证三态 + 全局数据源绑定），驱动日期标记 ──
  // 与发布端同一判据（useBoundDataConfig，含全局数据源覆盖解析）。
  const { isApi } = useBoundDataConfig(config);
  const { data: fetched } = useApiDataFetch<unknown>({
    dataMode: isApi ? "api" : "static",
    staticData: config.staticData != null && config.staticData !== "" ? config.staticData : undefined,
    apiPath: (config.apiPath as string) || "",
    apiUrl: (config.apiUrl as string) || "",
    apiMethod: ((config.apiMethod as string) || "GET") as "GET" | "POST",
    apiBody: config.apiBody,
    apiHeaders: config.apiHeaders,
    apiInterval: (config.apiInterval as number) ?? 0,
    apiDataPath: (config.apiDataPath as string) || "",
    authEnabled: readAuthEnabled(config.authEnabled),
    dataSourceId: (config.dataSourceId as string) || "",
  });
  const markIndex = useMemo(
    () => indexCalendarMarks(resolveCalendarMarks({ config, fetched })),
    [config, fetched],
  );

  const overrideIndex = useMemo(
    () => indexCalendarOverrides(resolveCalendarOverrides(config)),
    [config],
  );
  const cells = buildMonthCells(viewYear, viewMonth, weekStartsOn);
  const rowCount = Math.max(1, cells.length / 7);
  const weekdays = calendarWeekdayLabels(locale, weekStartsOn);
  const now = new Date();
  const todayKey = toDateKey(now.getFullYear(), now.getMonth(), now.getDate());

  const cellHeightCss = s.fillHeight ? "100%" : `${s.cellHeight}px`;
  const gridLine = s.showGridLines ? `1px solid ${s.gridLineColor}` : "none";

  // ── 选中一格：鼠标点击与键盘 Enter/Space 走同一条路径，避免两种输入行为漂移 ──
  const selectCell = (el: HTMLElement | null) => {
    if (!canPickCell || !el) return;
    const dateKey = String(el.getAttribute("data-day") ?? "");
    if (!dateKey) return;
    setSelectedDate(dateKey);
    // 点了相邻月的日子就把视图切到那个月（否则选中格永远看不完整的那个月）
    if (el.hasAttribute("data-adj")) {
      const parts = dateKey.split("-");
      setViewYear(Number(parts[0]));
      setViewMonth(Number(parts[1]) - 1);
    }
    // 编辑区：把「正在配哪一格」写进 store，属性栏据此显示单日设置（编辑态联动）
    if (componentId) setFocusedCell({ componentId, date: dateKey });
    // 对齐表单族 dispatchEvent 联动生态：冒泡的日期选中事件，detail 带日期
    el.dispatchEvent(new CustomEvent("wc:date-select", { detail: { date: dateKey }, bubbles: true }));
  };

  /** 方向键在网格内移动焦点（±1 换行、±7 跨周；不做自动切月，相邻月格本身可点击） */
  const moveFocus = (from: HTMLElement, dx: number, dy: number) => {
    const grid = from.parentElement;
    if (!grid) return;
    const nodes = Array.from(grid.children) as HTMLElement[];
    const target = nodes[nodes.indexOf(from) + dx + dy * 7];
    if (target) target.focus();
  };

  const onCellKeyDown = (e: KeyboardEvent<HTMLElement>, el: HTMLElement) => {
    if (!canPickCell) return;
    if (e.key === "ArrowLeft") { moveFocus(el, -1, 0); e.preventDefault(); }
    else if (e.key === "ArrowRight") { moveFocus(el, 1, 0); e.preventDefault(); }
    else if (e.key === "ArrowUp") { moveFocus(el, 0, -1); e.preventDefault(); }
    else if (e.key === "ArrowDown") { moveFocus(el, 0, 1); e.preventDefault(); }
    else if (e.key === "Enter" || e.key === " ") { selectCell(el); e.preventDefault(); }
  };

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        boxSizing: "border-box",
        borderRadius: `${s.radius}px`,
        border: s.borderWidth > 0 ? `${s.borderWidth}px solid ${s.borderColor}` : "none",
      }}
    >
      {config.showNav !== false && (
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 4px", marginBottom: "4px", flexShrink: 0 }}>
          <Box
            onClick={() => {
              // 翻月属「浏览」：编辑区也该能翻（含只读态，对齐发布端铁律）。
              // 与「选格子」分开 —— 选格子由 selectCell 单独判 canPickCell。
              if (!canBrowse) return;
              if (viewMonth === 0) { setViewMonth(11); setViewYear(viewYear - 1); }
              else setViewMonth(viewMonth - 1);
            }}
            sx={{
              cursor: canBrowse ? "pointer" : "default",
              display: "flex",
              borderRadius: "4px",
              color: s.headerColor,
              "&:hover": interactive ? { backgroundColor: s.headerBg } : {},
            }}
          >
            {resolveIcon("material:chevron_left", "chevron_left", 18)}
          </Box>
          <Box component="span" sx={{ fontSize: `${s.headerFontSize}px`, color: s.headerColor, fontWeight: 600 }}>
            {calendarTitle(locale, viewYear, viewMonth)}
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: "6px" }}>
            {showTodayDate && (
              <Box
                sx={{
                  fontSize: `${Math.max(10, s.headerFontSize - 5)}px`,
                  color: s.weekdayColor,
                  whiteSpace: "nowrap",
                  marginRight: "2px",
                }}
              >
                {todayDateLabel}
              </Box>
            )}
            {showTodayButton && (
              <Box
            onClick={() => {
              if (!canBrowse) return;   // 翻月/回今天属浏览，同上（含只读态）
              setViewYear(now.getFullYear());
              setViewMonth(now.getMonth());
            }}
            sx={{
              cursor: canBrowse ? "pointer" : "default",
              display: "flex",
              alignItems: "center",
              padding: "2px 6px",
              borderRadius: "4px",
              fontSize: `${Math.max(10, s.headerFontSize - 3)}px`,
              color: s.headerColor,
              "&:hover": interactive ? { backgroundColor: s.headerBg } : {},
            }}
          >
            {todayLabel}
              </Box>
            )}
            <Box
            onClick={() => {
              if (!canBrowse) return;   // 翻月属浏览，同上（含只读态）
              if (viewMonth === 11) { setViewMonth(0); setViewYear(viewYear + 1); }
              else setViewMonth(viewMonth + 1);
            }}
            sx={{
              cursor: canBrowse ? "pointer" : "default",
              display: "flex",
              borderRadius: "4px",
              color: s.headerColor,
              "&:hover": interactive ? { backgroundColor: s.headerBg } : {},
            }}
          >
            {resolveIcon("material:chevron_right", "chevron_right", 18)}
            </Box>
          </Box>
        </Box>
      )}

      {/* 星期表头 */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: showWeekNumber ? "28px repeat(7, 1fr)" : "repeat(7, 1fr)",
          backgroundColor: s.headerBg,
          borderRadius: `${s.radius}px ${s.radius}px 0 0`,
          flexShrink: 0,
        }}
      >
        {/* 周数列的表头留空（传统日历也是空的，只有每行前面有数字） */}
        {showWeekNumber && <Box />}
        {weekdays.map((wd, i) => (
          <Box
            key={i}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              height: `${Math.max(16, s.cellHeight * 0.6)}px`,
              color: s.showWeekend && isWeekendColumn(i, weekStartsOn) ? s.weekendColor : s.weekdayColor,
              fontSize: `${s.weekdayFontSize}px`,
              fontWeight: s.showWeekend ? 500 : 400,
            }}
          >
            {wd}
          </Box>
        ))}
      </Box>

      {/* 日期网格：role=grid + 格子 role=gridcell，键盘可 Tab 进格子并用方向键移动 */}
      <Box
        role="grid"
        tabIndex={canPickCell ? 0 : -1}
        sx={{
          display: "grid",
          gridTemplateColumns: showWeekNumber ? "28px repeat(7, 1fr)" : "repeat(7, 1fr)",
          flex: 1,
          minHeight: 0,
          outline: "none",
          "&:focus-visible": { outline: `1px solid ${s.dayColor}`, outlineOffset: "-1px" },
          ...(s.fillHeight ? { gridTemplateRows: `repeat(${rowCount}, minmax(0, 1fr))` } : {}),
        }}
      >
        {cells.map((cell, i) => {
          const borderBottom = `1px solid ${gridLine === "none" ? "transparent" : s.gridLineColor}`;
          const borderRight = i % 7 !== 6 ? borderBottom : "none";
          // 相邻月补位格：关掉「相邻月日期」时还原成空白格（老行为）
          if (!cell.inMonth && !showAdjacentDays) {
            return (
              <Fragment key={i}>
                {showWeekNumber && i % 7 === 0 && (
                  <Box
                    sx={{
                      height: cellHeightCss, display: "flex", alignItems: "center", justifyContent: "center",
                      color: s.weekdayColor, fontSize: Math.max(9, Math.round(s.weekdayFontSize * 0.9)),
                      borderBottom, boxSizing: "border-box",
                    }}
                  >
                    {isoWeekNumber(new Date(Number(cell.dateKey.slice(0, 4)), Number(cell.dateKey.slice(5, 7)) - 1, Number(cell.dateKey.slice(8, 10))))}
                  </Box>
                )}
                <Box sx={{ height: cellHeightCss, borderBottom, borderRight, boxSizing: "border-box" }} />
              </Fragment>
            );
          }
          const dateKey = cell.dateKey;
          // 周数列：每行第一格前面插一周数（与发布端同源算法）
          // ⚠️ 只输出、不动 i —— 下面 borderRight 的 (i % 7 !== 6) 判据按「7 列日期格」算
          const weekCell = showWeekNumber && i % 7 === 0 ? (
            <Box
              key={`wk-${dateKey}`}
              sx={{
                height: cellHeightCss,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: s.weekdayColor,
                fontSize: Math.max(9, Math.round(s.weekdayFontSize * 0.9)),
                borderBottom,
                boxSizing: "border-box",
              }}
            >
              {isoWeekNumber(new Date(Number(dateKey.slice(0, 4)), Number(dateKey.slice(5, 7)) - 1, Number(dateKey.slice(8, 10))))}
            </Box>
          ) : null;
          const isSelected = dateKey === selectedDate;
          const isToday = s.showToday && dateKey === todayKey;
          // dow 从 dateKey 解析（别用 viewYear/viewMonth+cell.day —— 相邻月格那样算出来是错日期）
          const dow = new Date(
            Number(dateKey.slice(0, 4)),
            Number(dateKey.slice(5, 7)) - 1,
            Number(dateKey.slice(8, 10)),
          ).getDay();
          // 只有本月格子周末才淡化：相邻月补位格已经整体淡化，再压一次会糊成一片
          const isWeekend = s.showWeekend && cell.inMonth && (dow === 0 || dow === 6);
          const marks = markIndex.get(dateKey) ?? [];
          const ovr = overrideIndex.get(dateKey);
          const ovrLabel = ovr?.label ? String(ovr.label) : "";
          const markLabel = showMarkLabel ? (marks.find((m) => !!m.label)?.label ?? "") : "";
          const intlName = showIntlDays ? (internationalDayInfo(dateKey, locale)?.name ?? "") : "";
          // 文字提示优先级：用户自定义 > 标记文字 > 国际重点日
          const labelText = ovrLabel || markLabel || intlName;
          const ovrBorder = ovr?.borderColor ? String(ovr.borderColor) : "";
          // 背景优先级：选中 > 自定义 > 今日高亮
          const cellBg = isSelected
            ? s.selectedBg
            : ovr?.bgColor || (isToday && s.todayBg !== "transparent" ? s.todayBg : "transparent");
          const labelColor = isSelected
            ? s.selectedText
            : ovr?.textColor || (markLabel ? s.markDotColor : s.intlDayColor);
          const labelFontSize = Number(ovr?.labelFontSize) || Math.max(9, s.fontSize - 2);
          const iconSize = Number(ovr?.iconSize) || Math.max(10, s.fontSize - 2);

          return (
            <Fragment key={i}>
              {weekCell}
              <Box
              role="gridcell"
              data-day={dateKey}
              aria-selected={isSelected}
              tabIndex={canPickCell ? 0 : -1}
              onClick={(e) => selectCell(e.currentTarget as HTMLElement)}
              onKeyDown={(e) => onCellKeyDown(e, e.currentTarget as HTMLElement)}
              sx={{
                height: cellHeightCss,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                position: "relative",
                overflow: "hidden",
                boxSizing: "border-box",
                cursor: canPickCell ? "pointer" : "default",
                outline: "none",
                "&:focus-visible": canPickCell
                  ? { outline: `2px solid ${s.dayColor}`, outlineOffset: "-2px" }
                  : {},
                borderBottom,
                borderRight,
                border: ovrBorder ? `1px solid ${ovrBorder}` : undefined,
                backgroundColor: cellBg,
                color: isSelected ? s.selectedText : ovr?.textColor || (isWeekend ? s.weekendColor : s.dayColor),
                fontSize: `${Number(ovr?.fontSize) || s.fontSize}px`,
                fontWeight: isToday ? 700 : 400,
                // 编辑区也给 hover 提示：这是「这格可以点」的唯一视觉线索，用户才知道能联动
                "&:hover": canPickCell && !isSelected ? { backgroundColor: "rgba(255,255,255,0.06)" } : {},
              }}
            >
              {isToday && !isSelected && (
                <Box
                  sx={{
                    position: "absolute",
                    inset: "2px",
                    borderRadius: `${s.radius}px`,
                    border: `1.5px solid ${s.todayBorderColor}`,
                    pointerEvents: "none",
                  }}
                />
              )}
              <Box sx={{ position: "relative", zIndex: 1, lineHeight: 1.1, opacity: cell.inMonth ? 1 : s.adjacentOpacity }}>
                {cell.day}
              </Box>
              {ovr?.icon && (
                <Box sx={{ position: "relative", zIndex: 1, marginTop: "1px", display: "flex", color: labelColor, alignItems: "center", gap: "2px", maxWidth: "92%" }}>
                  {resolveIcon(calendarIconValue(ovr.icon), "circle", iconSize)}
                </Box>
              )}
              {showMarkDot && marks.length > 0 && (
                <Box
                  sx={{
                    display: "flex",
                    gap: "2px",
                    marginTop: "2px",
                    position: "relative",
                    zIndex: 1,
                  }}
                >
                  {marks.slice(0, 3).map((_, mi) => (
                    <Box
                      key={mi}
                      sx={{
                        width: "4px",
                        height: "4px",
                        borderRadius: "50%",
                        backgroundColor: isSelected ? s.selectedText : marks[mi].color || s.markDotColor,
                      }}
                    />
                  ))}
                </Box>
              )}
              {/* 提示文字：自定义覆盖 > 标记文字 > 国际重点日（三者互斥，一格只出一行） */}
              {/* 文字与图标**并排**而不是二选一（2026-10-06）：早前是「配了图标就不出文字」，
                  用户在单日面板里同时配了图标+提示文字，结果只看到图标，像是文字没生效 */}
              {labelText && (
                <Box
                  sx={{
                    position: "relative",
                    zIndex: 1,
                    marginTop: "1px",
                    maxWidth: "92%",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    lineHeight: 1.2,
                    fontSize: `${labelFontSize}px`,
                    color: labelColor,
                  }}
                >
                  {labelText}
                </Box>
              )}
              {ovr?.subLabel && (
                <Box
                  sx={{
                    position: "relative",
                    zIndex: 1,
                    marginTop: "1px",
                    maxWidth: "92%",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    lineHeight: 1.2,
                    fontSize: `${Math.max(8, labelFontSize - 1)}px`,
                    color: isSelected ? s.selectedText : s.intlDayColor,
                  }}
                >
                  {String(ovr.subLabel)}
                </Box>
              )}
            </Box>
              </Fragment>
          );
        })}
      </Box>
    </Box>
  );
}
