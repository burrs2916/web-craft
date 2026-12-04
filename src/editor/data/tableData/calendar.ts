/**
 * 日历：星期/月标签、日期解析、月网格与标记归一。
 * 从 tableData.ts 迁出，仅做代码搬迁。
 */
import { MATERIAL_ICON_PATHS } from "../../../codegen/materialIcons";
import i18n from "../../../core/i18n";

export const WEEKDAY_LABELS = [
  i18n.t("editor:calendar.s_1"),
  i18n.t("editor:calendar.s_2"),
  i18n.t("editor:calendar.s_3"),
  i18n.t("editor:calendar.s_4"),
  i18n.t("editor:calendar.s_5"),
  i18n.t("editor:calendar.s_6"),
  i18n.t("editor:calendar.s_7"),
] as const;

export const MONTH_LABELS = [
  i18n.t("editor:calendar.s_8"),
  i18n.t("editor:calendar.s_9"),
  i18n.t("editor:calendar.s_10"),
  i18n.t("editor:calendar.s_11"),
  i18n.t("editor:calendar.s_12"),
  i18n.t("editor:calendar.s_13"),
  i18n.t("editor:calendar.s_14"),
  i18n.t("editor:calendar.s_15"),
  i18n.t("editor:calendar.s_16"),
  i18n.t("editor:calendar.s_17"),
  i18n.t("editor:calendar.s_18"),
  i18n.t("editor:calendar.s_19"),
] as const;

export interface CalendarMark {
  /** YYYY-MM-DD */
  date: string;
  label?: string;
  color?: string;
}

/** YYYY-MM-DD（本地时区，避免 toISOString 的 UTC 偏移） */

export function toDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 解析面板上的默认日期；非法/留空时回落到今天 */

export function parseDateValue(input: unknown, now = new Date()): { year: number; month: number; day: number } {
  if (typeof input === "string" && input.trim()) {
    const parts = input.trim().split("-");
    if (parts.length >= 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d)) return { year: y, month: m, day: d };
    }
  }
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * ISO 8601 周数（1~53）—— 传统日历左侧那一列。
 *
 * ISO 规则：周一为一周之首；含 1 月 4 日的那周是第 1 周（所以有些年份有 53 周）。
 * 用「移到当周周四再算」的技巧实现：`getDay()` 返回 0=周日，ISO 里映射成 7，
 * 再把日期挪到同一周的周四，那天所在年的第几周就是答案。
 *
 * ⚠️ 必须两端同源：编辑区 CalendarRenderer 与发布端 calendar.ts 都要用这同一份。
 */
export function isoWeekNumber(date: Date): number {
  // 转成「ISO 的星期几」：周日 0 → 7
  const isoDow = date.getDay() === 0 ? 7 : date.getDay();
  // 挪到本周周四（周四的 ISO 星期恒为 4）
  const thursday = new Date(date.getFullYear(), date.getMonth(), date.getDate() + (4 - isoDow));
  const yearStart = new Date(thursday.getFullYear(), 0, 1);
  return Math.floor((thursday.getTime() - yearStart.getTime()) / 86400000 / 7) + 1;
}

/** 某个 YYYY-MM-DD 的 ISO 周数（0 基月，与 dateKey 口径一致） */
export function isoWeekNumberOfKey(dateKey: string): number | null {
  if (!isValidDateKey(dateKey)) return null;
  return isoWeekNumber(
    new Date(Number(dateKey.slice(0, 4)), Number(dateKey.slice(5, 7)) - 1, Number(dateKey.slice(8, 10))),
  );
}

/**
 * 月视图网格：null 表示空白补齐格。
 * weekStartsOn: 0=周日起始，1=周一起始。
 */

export function buildMonthGrid(
  year: number,
  monthIndex: number,
  weekStartsOn: number,
): (number | null)[] {
  const firstDow = new Date(year, monthIndex, 1).getDay();
  const offset = weekStartsOn === 1 ? (firstDow + 6) % 7 : firstDow;
  const cells: (number | null)[] = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth(year, monthIndex); d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/**
 * 无空白格的月视图网格：首尾补**相邻月日期**（`inMonth=false`），网格永远是整周、没有空格子。
 *
 * 与 `buildMonthGrid` 的差别：后者用 null 补空白（老行为，保留）；本函数是用户要求的
 * "日历不要有空白的格子" 的唯一口径 —— 长度恒为 7 的倍数、且每一项都有真实日期。
 * 两种网格的**项数完全一致**，所以格子位置/网格线布局不变，只是把空白换成了相邻日期。
 */
export interface CalendarCell {
  /** 日号（1-31） */
  day: number;
  /** YYYY-MM-DD */
  dateKey: string;
  /** 是否属于当前显示月；false = 相邻月补位（渲染端按弱化样式显示） */
  inMonth: boolean;
}

export function buildMonthCells(
  year: number,
  monthIndex: number,
  weekStartsOn: number,
): CalendarCell[] {
  const firstDow = new Date(year, monthIndex, 1).getDay();
  const offset = weekStartsOn === 1 ? (firstDow + 6) % 7 : firstDow;
  const total = daysInMonth(year, monthIndex);

  // 相邻月锚点：上月最后一天 / 下月第一天（跨年也正确）
  const prevAnchor = new Date(year, monthIndex, 0);
  const prevYear = prevAnchor.getFullYear();
  const prevMonth = prevAnchor.getMonth();
  const prevTotal = prevAnchor.getDate();
  const nextAnchor = new Date(year, monthIndex + 1, 1);
  const nextYear = nextAnchor.getFullYear();
  const nextMonth = nextAnchor.getMonth();

  const cells: CalendarCell[] = [];
  for (let i = offset - 1; i >= 0; i--) {
    const d = prevTotal - i;
    cells.push({ day: d, dateKey: toDateKey(prevYear, prevMonth, d), inMonth: false });
  }
  for (let d = 1; d <= total; d++) {
    cells.push({ day: d, dateKey: toDateKey(year, monthIndex, d), inMonth: true });
  }
  let nd = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ day: nd, dateKey: toDateKey(nextYear, nextMonth, nd), inMonth: false });
    nd++;
  }
  return cells;
}

/** 周标题栏文本（weekStartsOn=1 时把"日"挪到末尾） */

export function weekdayLabels(weekStartsOn: number): string[] {
  const base = [...WEEKDAY_LABELS];
  return weekStartsOn === 1 ? [...base.slice(1), base[0]] : base;
}

/** 网格中第 i 列是否为周末列（随起始日变化） */

export function isWeekendColumn(index: number, weekStartsOn: number): boolean {
  return weekStartsOn === 1 ? index === 5 || index === 6 : index === 0 || index === 6;
}

/**
 * 接口/静态数据 → 日历标记（date 决定落在哪一格）。
 * 支持 `[{date,label,color}]`；对象形态 `{"2026-09-20": "发布会"}` 也识别。
 */

export function normalizeCalendarMarks(data: unknown): CalendarMark[] {
  if (data == null) return [];
  let parsed: unknown = data;
  if (typeof parsed === "string") {
    const trimmed = parsed.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (Array.isArray(parsed)) {
    const out: CalendarMark[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const date = rec.date ?? rec.day ?? rec.value;
      if (date == null || String(date) === "") continue;
      // 空值不塞空串键：面板 upsert 写回「只有 label」的记录，normalize 再补一个
      // color:"" 会让「写回 → 读回」不等（同一条数据两种形态），批量编辑会因此漂移
      const rec2: CalendarMark = { date: String(date) };
      const label = rec.label != null ? String(rec.label) : rec.title != null ? String(rec.title) : "";
      if (label) rec2.label = label;
      if (rec.color != null && String(rec.color)) rec2.color = String(rec.color);
      out.push(rec2);
    }
    return out;
  }
  if (typeof parsed === "object") {
    return Object.entries(parsed as Record<string, unknown>)
      .filter(([k]) => !!k.trim())
      .map(([k, v]) => {
        // 对象映射的值有两种写法：`{"2026-09-20": "发布会"}` 与
        // `{"2026-09-20": {"label": "发布会", "color": "#f00"}}`。
        // 之前对后者直接 String(v) 会得到 "[object Object]"（面板读不出老数据、发布端画个圆点）。
        // 对象映射分支与数组分支**同一口径**：空值不塞空串键（否则写回/读回不等）
        if (v && typeof v === "object" && !Array.isArray(v)) {
          const rec = v as Record<string, unknown>;
          const out: CalendarMark = { date: k };
          const lbl = rec.label != null ? String(rec.label) : rec.title != null ? String(rec.title) : "";
          if (lbl) out.label = lbl;
          if (rec.color != null && String(rec.color)) out.color = String(rec.color);
          return out;
        }
        const out: CalendarMark = { date: k };
        if (v != null && String(v)) out.label = String(v);
        return out;
      });
  }
  return [];
}

/** 单日最多的标记条数（渲染端每格最多显示 3 个，超出被截断）——供面板 diagnose 与契约锁共用 */

export function maxMarksPerDate(marks: CalendarMark[]): number {
  let max = 0;
  const count = new Map<string, number>();
  for (const m of marks) {
    const n = (count.get(m.date) ?? 0) + 1;
    count.set(m.date, n);
    if (n > max) max = n;
  }
  return max;
}

/**
 * 单元格自定义（每格可独立设定：提示文字 / 图标 / 背景 / 文字色 / 字号 / 边框）。
 * 支持 `[{date, ...}]` 与 `{"2026-12-25": {...}}` 两种形态（与 marks 同构）。
 * 字段一律 **kebab-case 与 camelCase 双吃**（`font-size`/`fontSize`），面板写哪个都行。
 */
export interface CalendarOverride {
  date: string;
  /** 主提示文字（如"生日"） */
  label?: string;
  /** 副提示文字（小字，位于主文字下方） */
  subLabel?: string;
  /** 图标，material:xxx */
  icon?: string;
  /** 单元格背景 */
  bgColor?: string;
  /** 文字颜色（主数字 + 提示文字） */
  textColor?: string;
  /** 单元格边框色（有值时画一圈） */
  borderColor?: string;
  /** 主数字字号（px） */
  fontSize?: number;
  /** 提示文字字号（px） */
  labelFontSize?: number;
  /** 图标尺寸（px） */
  iconSize?: number;
}

const OVR_KEYS: Record<string, keyof CalendarOverride> = {
  date: "date",
  day: "date",
  label: "label",
  sublabel: "subLabel",
  "sub-label": "subLabel",
  text: "label",
  icon: "icon",
  bgcolor: "bgColor",
  "bg-color": "bgColor",
  backgroundcolor: "bgColor",
  "background-color": "bgColor",
  textcolor: "textColor",
  "text-color": "textColor",
  color: "textColor",
  bordercolor: "borderColor",
  "border-color": "borderColor",
  fontsize: "fontSize",
  "font-size": "fontSize",
  labelfontsize: "labelFontSize",
  "label-font-size": "labelFontSize",
  iconsize: "iconSize",
  "icon-size": "iconSize",
};

function pickOverrideField(rawKey: string): keyof CalendarOverride | null {
  return OVR_KEYS[rawKey.toLowerCase()] ?? null;
}

export function normalizeCalendarOverrides(data: unknown): CalendarOverride[] {
  if (data == null) return [];
  let parsed: unknown = data;
  if (typeof parsed === "string") {
    const trimmed = parsed.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  const out: CalendarOverride[] = [];
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const date = rec.date ?? rec.day ?? rec.value;
      if (date == null || String(date) === "") continue;
      const ovr: CalendarOverride = { date: String(date) };
      for (const [k, v] of Object.entries(rec)) {
        if (v == null) continue;
        const field = pickOverrideField(k);
        if (!field) continue;
        if (field === "fontSize" || field === "labelFontSize" || field === "iconSize") {
          const n = Number(v);
          if (!isNaN(n)) (ovr[field] as number) = n;
          continue;
        }
        (ovr[field] as string) = String(v);
      }
      out.push(ovr);
    }
    return out;
  }
  if (typeof parsed === "object") {
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!k.trim() || v == null) continue;
      const ovr: CalendarOverride = { date: k };
      if (typeof v === "string") {
        ovr.label = v;
      } else if (v && typeof v === "object") {
        for (const [kk, vv] of Object.entries(v as Record<string, unknown>)) {
          if (vv == null) continue;
          const field = pickOverrideField(kk);
          if (!field) continue;
          if (field === "fontSize" || field === "labelFontSize" || field === "iconSize") {
            const n = Number(vv);
            if (!isNaN(n)) (ovr[field] as number) = n;
            continue;
          }
          (ovr[field] as string) = String(vv);
        }
      }
      out.push(ovr);
    }
  }
  return out;
}

/** 自定义覆盖按日期建索引（渲染时 O(1) 取用） */

export function indexCalendarOverrides(overrides: CalendarOverride[]): Map<string, CalendarOverride> {
  const map = new Map<string, CalendarOverride>();
  for (const o of overrides) {
    if (!o?.date) continue;
    const key = String(o.date).trim();
    if (key) map.set(key, o);
  }
  return map;
}

/** 单元格自定义覆盖的最终取值口径：只认面板 `cellOverrides`（不是接口数据） */

export function resolveCalendarOverrides(config: Record<string, unknown>): CalendarOverride[] {
  return normalizeCalendarOverrides(config.cellOverrides);
}

/** 空值 = 删除该键（用户清空颜色/字号就该真的消失，而不是留一个空串继续参与渲染） */
function pruneEmpty(rec: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (v == null) continue;
    if (typeof v === "string" && v.trim() === "") continue;
    out[k] = v;
  }
  return out;
}

/**
 * 按日期 upsert 一条单元格覆盖，返回**新的数组形态**（可直接写回 config.cellOverrides）。
 *
 * 为什么要放真源层而不是面板里手搓：编辑区面板、未来的批量操作、契约测试
 * 都要「同一天只有一条、改哪一项不影响其他项」这条口径，写三遍必然漂移。
 *
 * 三条规则：
 * 1. 同日期只保留一条（新值覆盖旧值）—— 与 `indexCalendarOverrides` 的 last-wins 语义一致；
 * 2. 全部字段清空 = 删掉这一条（不留下 `{}` 空壳去参与渲染与 diagnose）；
 * 3. 返回数组而非 JSON 字符串 —— 面板的 list-editor 存的就是数组形态。
 */
export function upsertCalendarOverride(
  raw: unknown,
  date: string,
  patch: Partial<CalendarOverride>,
): CalendarOverride[] {
  const key = String(date ?? "").trim();
  // 日期非法就直接原样返回：不写入，也不误删既有数据
  // （面板可能拿到脏日期；这里拒写比"写一条渲染端认不出来的记录"安全）
  if (!isValidDateKey(key)) return normalizeCalendarOverrides(raw);
  const list = normalizeCalendarOverrides(raw);
  const prev = list.find((o) => o.date === key) ?? {};
  const merged = pruneEmpty({ ...prev, ...patch, date: key }) as unknown as CalendarOverride;
  const next = list.filter((o) => o.date !== key);
  // 全空 → 这一格恢复「无自定义」，不写空壳
  const hasContent = Object.keys(merged).some((k) => k !== "date" && merged[k as keyof CalendarOverride] !== undefined);
  if (!hasContent) return next;
  next.push(merged);
  // 按日期排序：列表编辑器里看到的顺序与日历上的时间顺序一致
  next.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return next;
}

/**
 * 按日期 upsert 一条标记（**同日可多条**，渲染端支持每天最多 3 个）。
 *
 * 与 override 的差别：override 同日只留一条，marks 是「当天第 index 条」——
 * `index` 由调用方给（0 = 当天第一条），新增就传一个超出当前条数的下标。
 */
export function upsertCalendarMark(
  raw: unknown,
  date: string,
  patch: Partial<Omit<CalendarMark, "date">>,
  index = 0,
): CalendarMark[] {
  const key = String(date ?? "").trim();
  if (!isValidDateKey(key)) return normalizeCalendarMarks(raw);
  const list = normalizeCalendarMarks(raw);
  const sameDayIdx: number[] = [];
  list.forEach((m, i) => { if (m.date === key) sameDayIdx.push(i); });
  const targetIdx = sameDayIdx[index];
  const prev = targetIdx !== undefined
    ? list[targetIdx]
    : { date: key, label: "", color: "" };
  const merged = pruneEmpty({ ...prev, ...patch, date: key }) as unknown as CalendarMark;
  // ⚠️ pruneEmpty 会把空串**删键**（值变 undefined），所以这里必须用真值判断而不是 !== ""，
  // 否则清空 label 后 merged.label 是 undefined、判据恒真 → 删不掉的幽灵标记。
  const hasContent = Boolean(merged.label) || Boolean(merged.color);
  const next = [...list];
  if (targetIdx !== undefined) {
    if (!hasContent) next.splice(targetIdx, 1);
    else next[targetIdx] = merged;
  } else if (hasContent) {
    next.push(merged);
  }
  return next;
}

const OVERRIDE_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * 已收录的图标名 = 发布端内联几何表 `MATERIAL_ICON_PATHS` 的键。
 * 面板「图标下拉」与 `calendarOverrideDiagnose` 都读这一份真源 —— 图标能力有没有真的落地，
 * 看的是这张表，不是文案。
 */
export const CALENDAR_ICON_NAMES = Object.keys(MATERIAL_ICON_PATHS);

/**
 * 日历图标下拉的**唯一候选清单**（节庆/日程类高频图标排在最前，其余按收录表补齐）。
 *
 * 为什么必须只有这一份：日历有两处图标入口 —— 「每格自定义」列表（`cellOverrides`）
 * 与「单日设置」面板（`CalendarDayEditor`）。两处都只接受发布端几何表收录的图标，
 * 这是**风格统一**的硬约束（不许 emoji / 自定义上传 / 图片 URL 混进日历格子）。
 * 之前两处各写一份 head 名单（`CALENDAR_ICON_SAMPLE` 与 `ICON_HEAD`），
 * 收录表一改就悄悄漂移 —— 现在统一读这里，两端不可能不一致。
 *
 * 值统一用 `material:{name}`：与共享 `IconPicker` 产出的值格式一致，
 * 也与发布端 `renderMenuIcon` / `MATERIAL_ICON_PATHS` 的解析口径一致。
 */
const CALENDAR_ICON_HEAD = [
  "celebration", "cake", "gift", "star", "favorite", "flag", "event", "today",
  "trophy", "flight", "hotel", "restaurant", "coffee", "eco", "public", "check_circle",
];

/** 面板文案里举例用的图标名（从收录表筛，绝不写死会失效的名字） */
export const CALENDAR_ICON_SAMPLE = CALENDAR_ICON_HEAD.filter((n) => CALENDAR_ICON_NAMES.includes(n)).slice(0, 8);

/** 日历图标下拉候选 = 收录表全部键，高频在前。面板两处图标入口共用这一份。 */
export const CALENDAR_ICON_OPTIONS: { label: string; value: string }[] = (() => {
  const head = CALENDAR_ICON_HEAD.filter((n) => CALENDAR_ICON_NAMES.includes(n));
  const rest = CALENDAR_ICON_NAMES.filter((n) => !head.includes(n));
  return [...head, ...rest].map((n) => ({ label: n, value: `material:${n}` }));
})();

/**
 * 把配置里存的图标值归一成「能直接交给 `resolveIcon` / `renderMenuIcon` 的形态」。
 *
 * 背景（曾经的真实 bug）：早期实现是**无条件**给裸名加 `material:` 前缀 ——
 * `ovr.icon.startsWith("material:") ? ovr.icon : "material:" + ovr.icon`。
 * 于是用户选了**自定义图标**（`custom-abc`）或 emoji 时，值会被洗成
 * `material:custom-abc` / `material:🎉`，几何表查不到 → **渲染成占位圆点**。
 * 面板能选、发布端不显示，且没有任何报错 —— 面板骗人。
 *
 * 现在的口径（编辑区 `CalendarRenderer` 与发布端 `calendar.ts` **必须同源**）：
 * - 裸图标名（老配置里存的就是裸名）→ 补 `material:` 前缀（保持零回归）；
 * - 已带 `material:` → 原样；
 * - `custom-` / emoji / `data:` / `http(s):` → **原样保留**，交给图标管线自己解析。
 */
export function calendarIconValue(icon: unknown): string {
  const raw = String(icon ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("material:") || raw.startsWith("custom-")) return raw;
  // data: / http(s): 是图片 URL，交给 renderMenuIcon 走 <img>，别当 material 名
  if (/^(data:|https?:\/\/)/i.test(raw)) return raw;
  if (/^\p{Emoji}/u.test(raw)) return raw;
  return `material:${raw}`;
}

/** 去掉 material: / 首尾空格，拿到纯图标名 */
export function normalizeIconName(icon: unknown): string {
  return String(icon ?? "").trim().replace(/^material:/i, "").trim();
}

/** date 是否是一个真实存在的 YYYY-MM-DD（能过正则且落在该月的合法天数内） */

export function isValidDateKey(v: unknown): boolean {
  if (typeof v !== "string") return false;
  const m = OVERRIDE_DATE_RE.exec(v.trim());
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12) return false;
  return d >= 1 && d <= daysInMonth(y, mo - 1);
}

/**
 * 单元格自定义覆盖的**问题清单**（面板 diagnose 用，静默失败 = 改了没反应最坏的一种）。
 * 返回空数组 = 无问题；不返回第一条就算了 —— 面板要的是"哪儿错了、怎么改"。
 */
export function calendarOverrideDiagnose(data: unknown): string[] {
  const out: string[] = [];
  if (data == null || data === "") return out;

  let parsed: unknown = data;
  if (typeof parsed === "string") {
    const trimmed = parsed.trim();
    if (!trimmed) return out;
    try {
      parsed = JSON.parse(trimmed);
    } catch (e) {
      return [i18n.t("editor:calendar.t_20", { p0: (e as Error).message })];
    }
  }

  const unknownKey = (raw: string): string => {
    const k = raw.toLowerCase();
    return k === "date" || k === "day" || k === "value" ? "date" : (OVR_KEYS[k] ?? "");
  };
  const checkFields = (rec: Record<string, unknown>, where: string) => {
    for (const raw of Object.keys(rec)) {
      const field = unknownKey(raw);
      if (!field) {
        out.push(i18n.t("editor:calendar.t_21", { p0: where, p1: raw }));
        continue;
      }
      if (field !== "icon") continue;
      // 只在**真的是 material 裸名**时才查几何表。
      // custom-{id} / data: / http(s): / emoji 由图标管线各自解析（发布端已支持），
      // 拿它们去比对几何表会误报「没有收录、会变占位圆点」—— 那是假的（面板骗人的反面：假警报）。
      const rawIcon = String(rec[raw] ?? "").trim();
      if (!rawIcon) continue;
      if (rawIcon.startsWith("custom-") || /^(data:|https?:\/\/)/i.test(rawIcon) || /^\p{Emoji}/u.test(rawIcon)) continue;
      const icon = normalizeIconName(rawIcon);
      if (icon && !CALENDAR_ICON_NAMES.includes(icon)) {
        out.push(i18n.t("editor:calendar.t_22", { p0: where, p1: icon }));
      }
    }
  };

  if (typeof parsed === "string") {
    out.push(i18n.t("editor:calendar.s_23"));
    return out;
  }
  if (Array.isArray(parsed)) {
    parsed.forEach((item, i) => {
      const where = i18n.t("editor:calendar.t_24", { p0: i + 1 });
      if (!item || typeof item !== "object") {
        out.push(i18n.t("editor:calendar.t_25", { p0: where }));
        return;
      }
      const rec = item as Record<string, unknown>;
      const rawDate = rec.date ?? rec.day ?? rec.value;
      const date = rawDate == null ? "" : String(rawDate).trim();
      if (!date) {
        out.push(i18n.t("editor:calendar.t_26", { p0: where }));
        return;
      }
      checkFields(rec, where);
      if (!isValidDateKey(date)) out.push(i18n.t("editor:calendar.t_27", { p0: where, p1: date }));
    });
    return out;
  }
  if (parsed && typeof parsed === "object") {
    for (const [date, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!date.trim()) continue;
      if (v != null && typeof v === "object") checkFields(v as Record<string, unknown>, date);
      if (!isValidDateKey(date)) out.push(i18n.t("editor:calendar.t_28", { p0: date }));
    }
    return out;
  }
  out.push(i18n.t("editor:calendar.s_29"));
  return out;
}

/** 标记按日期建索引，渲染时 O(1) 取用 */

export function indexCalendarMarks(marks: CalendarMark[]): Map<string, CalendarMark[]> {
  const map = new Map<string, CalendarMark[]>();
  for (const m of marks) {
    const list = map.get(m.date);
    if (list) list.push(m);
    else map.set(m.date, [m]);
  }
  return map;
}

/** 日历数据的最终取值口径：接口模式认接口，静态模式认 staticData，否则内容组 marks */

export function resolveCalendarMarks(o: {
  config: Record<string, unknown>;
  fetched?: unknown;
}): CalendarMark[] {
  const { config, fetched } = o;
  const isApi = String(config.dataMode ?? "static") === "api";
  if (isApi) return normalizeCalendarMarks(fetched);
  if (config.staticData != null && config.staticData !== "") {
    const fromStatic = normalizeCalendarMarks(config.staticData);
    if (fromStatic.length > 0) return fromStatic;
  }
  return normalizeCalendarMarks(config.marks);
}
