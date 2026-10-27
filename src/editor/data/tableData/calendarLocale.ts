/**
 * 日历文案口径（中文 / English）—— 面向海外客户的产品，发布出去的日历不该长着一张中文脸。
 *
 * 只管**屏显文案**（星期栏 / 月份 / 标题里的年份后缀 / 「今天」按钮 / 国际重点日名），
 * 不含任何中国 / 中华民族特有元素：只收国际通行节日。
 *
 * 两端同读本文件：编辑区直接 import，发布端把 `WEEK_LABELS` / `MONTH_LABELS` /
 * `TODAY_TEXT` / `LOCALE` 注入运行时脚本（发布端是运行时 JS 渲染，只锁注入变量）。
 */

export type CalendarLocale = "zh" | "en";

/** locale 解析：非 "en" 一律走中文（老配置没有这个键 → 零回归） */
export function calendarLocale(v: unknown): CalendarLocale {
  return String(v ?? "").trim().toLowerCase() === "en" ? "en" : "zh";
}

export const CALENDAR_LOCALE_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "中文", value: "zh" },
  { label: "English", value: "en" },
];

/** 星期栏（索引 0 = 周日）；标题栏顺序由 weekStartsOn 决定 */
export const CALENDAR_WEEKDAY_LABELS: Record<CalendarLocale, readonly string[]> = {
  zh: ["日", "一", "二", "三", "四", "五", "六"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

export const CALENDAR_MONTH_LABELS: Record<CalendarLocale, readonly string[]> = {
  zh: ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

/** 「今天」按钮（nav 里的 today 按钮） */
export const CALENDAR_TODAY_LABELS: Record<CalendarLocale, string> = {
  zh: "今天",
  en: "Today",
};

/** 月份标题：中文「2026年 三月」/ 英文「March 2026」 */
export function calendarTitle(locale: CalendarLocale, year: number, monthIndex: number): string {
  const m = CALENDAR_MONTH_LABELS[calendarLocale(locale)][monthIndex];
  return locale === "en" ? `${m} ${year}` : `${year}年 ${m}`;
}

/** 星期栏文本（weekStartsOn=1 时把首位移到末尾） */
export function calendarWeekdayLabels(locale: CalendarLocale, weekStartsOn: number): string[] {
  const base = [...CALENDAR_WEEKDAY_LABELS[calendarLocale(locale)]];
  return weekStartsOn === 1 ? [...base.slice(1), base[0]] : base;
}
