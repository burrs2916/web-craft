/**
 * 日历「编辑态 ↔ 属性栏」联动契约锁
 *
 * 用户诉求原话：「点击选择日历中的一天，然后联动到当前的属性设置框，我们对这一天进行设置；
 * 你直接在属性中设置鬼知道设置什么」。
 *
 * 这条链路有四段，每段都必须锁住，否则「点了没反应」或「改了不生效」都很难定位：
 *   ① 画布点格 → store.focusedCell（编辑区可点 = canPickCell，不是 interactive）
 *   ② focusedCell 按 componentId 隔离，切组件/删组件自动清（不能留幽灵日期）
 *   ③ 单日面板写回 → upsertCalendarOverride / upsertCalendarMark（真源层，同日唯一一条）
 *   ④ 面板字段不冒充 cellOverrides 的 owner（同名 key 必须是唯一）
 */
import { describe, test, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  upsertCalendarOverride,
  upsertCalendarMark,
  normalizeCalendarOverrides,
  normalizeCalendarMarks,
  isValidDateKey,
  isoWeekNumber,
  isoWeekNumberOfKey,
} from "../../editor/data/tableData";
import { useEditorStore } from "../../store/editorStore";
import { componentRegistry } from "../../editor/registryCore";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

// 本文件前四段只测真源函数与源码字符串；第 6 段要真渲染产物，这里才注册
initBuiltinCodegens();
registerTableComponents();

const RENDERER = fs.readFileSync(
  path.resolve(__dirname, "../../editor/renderers/CalendarRenderer.tsx"),
  "utf8",
);
const PANEL = fs.readFileSync(
  path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarDayEditor.tsx"),
  "utf8",
);
const RENDER_SWITCH = fs.readFileSync(
  path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/ConfigFieldRenderer.tsx"),
  "utf8",
);
const FIELD_TYPES = fs.readFileSync(
  path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fieldTypes.ts"),
  "utf8",
);
const CAL_SCHEMA = fs.readFileSync(
  path.resolve(__dirname, "../../editor/registerTableComponents.ts"),
  "utf8",
);

const DAY = "2026-12-25";

describe("联动①：画布点格 → store.focusedCell", () => {
  test("编辑区允许点选（canPickCell = !disabled，与 preview 无关）", () => {
    expect(RENDERER).toContain("const canPickCell = !disabled;");
    expect(RENDERER).toContain("if (!canPickCell || !el) return;");
    // 关键：写焦点这件事不能被 interactive 挡住（interactive 锁死 preview，
    // 那正是「编辑区点日历毫无反应」的根因）
    const selLine = RENDERER.split("\n").find((l) => l.includes("setFocusedCell({ componentId"))!;
    expect(selLine).toBeTruthy();
    expect(selLine).not.toContain("interactive");
  });

  test("点格同时派发 wc:date-select（与发布端同构的事件生态不丢）", () => {
    expect(RENDERER).toContain('new CustomEvent("wc:date-select"');
  });

  test("只读日历（disabled）连点选都不行", () => {
    // canPickCell = !disabled 已覆盖；这里钉住判据本身不再退回 isPreview &&
    expect(RENDERER).not.toContain("const canPickCell = isPreview");
  });
});

describe("联动②：focusedCell 的隔离与清理", () => {
  beforeEach(() => {
    useEditorStore.setState({ focusedCell: null } as never);
  });

  test("setFocusedCell 写入后读得到（属性栏联动的唯一数据来源）", () => {
    useEditorStore.getState().setFocusedCell({ componentId: "cal-1", date: DAY });
    expect(useEditorStore.getState().focusedCell).toEqual({ componentId: "cal-1", date: DAY });
  });

  test("改选别的组件 → 焦点自动清（不留指向别的组件的幽灵日期）", () => {
    const st = useEditorStore.getState();
    st.setFocusedCell({ componentId: "cal-1", date: DAY });
    st.selectComponent("text-1");
    expect(useEditorStore.getState().focusedCell).toBeNull();
  });

  test("重复选中同一个组件 → 焦点保留（别把自己刚点的日期清了）", () => {
    const st = useEditorStore.getState();
    st.setFocusedCell({ componentId: "cal-1", date: DAY });
    st.selectComponent("cal-1");
    expect(useEditorStore.getState().focusedCell).toEqual({ componentId: "cal-1", date: DAY });
  });

  test("取消选中 / 清空选择 → 焦点清", () => {
    const st = useEditorStore.getState();
    st.setFocusedCell({ componentId: "cal-1", date: DAY });
    st.deselectAll();
    expect(useEditorStore.getState().focusedCell).toBeNull();
  });

  test("两个日历各自持有自己的焦点，互不串（所以焦点必须带 componentId）", () => {
    const st = useEditorStore.getState();
    st.setFocusedCell({ componentId: "cal-A", date: "2026-12-25" });
    st.setFocusedCell({ componentId: "cal-B", date: "2026-11-11" });
    expect(useEditorStore.getState().focusedCell?.componentId).toBe("cal-B");
    expect(useEditorStore.getState().focusedCell?.date).toBe("2026-11-11");
  });

  test("focusedCell 不进场景文件（纯 UI 态，不污染用户数据）", () => {
    // initialState 里它是顶层字段而不是 components/config 的一部分 ——
    // 场景序列化只写 components/layers/canvasConfig，这字段压根没出口
    expect(RENDERER).not.toContain("config.focusedCell");
    expect(PANEL).not.toContain("onConfigChange?.(\"focusedCell");
  });
});

describe("联动③：单日面板写回走真源 upsert（同日唯一一条）", () => {
  test("upsertOverride：同日只保留一条，第二次改是覆盖不是追加", () => {
    let list = upsertCalendarOverride([], DAY, { label: "Christmas" });
    expect(list).toHaveLength(1);
    list = upsertCalendarOverride(list, DAY, { subLabel: "Eve" });
    expect(list).toHaveLength(1);
    expect(list[0].label).toBe("Christmas");
    expect(list[0].subLabel).toBe("Eve");
  });

  test("upsertOverride：不影响其它日期", () => {
    let list = upsertCalendarOverride([{ date: "2026-10-01", label: "Launch" }], DAY, { label: "Christmas" });
    expect(list).toHaveLength(2);
    list = upsertCalendarOverride(list, DAY, { label: "Xmas" });
    expect(list).toHaveLength(2);
    expect(list.find((o) => o.date === "2026-10-01")?.label).toBe("Launch");
  });

  test("upsertOverride：字段清空 = 真删除（不留空串参与渲染）", () => {
    const list = upsertCalendarOverride([{ date: DAY, label: "Xmas", bgColor: "#f00" }], DAY, { bgColor: "" });
    expect(list[0].bgColor).toBeUndefined();
    expect("bgColor" in list[0]).toBe(false);
  });

  test("upsertOverride：全部清空 = 删掉这一条（不留 {} 空壳）", () => {
    const list = upsertCalendarOverride([{ date: DAY, label: "Xmas" }], DAY, { label: "" });
    expect(list).toEqual([]);
  });

  test("upsertOverride：按日期排序（列表顺序 = 日历时间顺序）", () => {
    const list = upsertCalendarOverride(
      [{ date: "2026-12-25", label: "b" }, { date: "2026-01-01", label: "a" }],
      "2026-06-06",
      { label: "c" },
    );
    expect(list.map((o) => o.date)).toEqual(["2026-01-01", "2026-06-06", "2026-12-25"]);
  });

  test("upsertOverride：老配置的三种形态都接得住（JSON 串 / 对象映射 / 数组）", () => {
    const rec = { date: DAY, label: "Xmas" };
    expect(upsertCalendarOverride(JSON.stringify([rec]), DAY, { bgColor: "#f00" }))
      .toEqual(upsertCalendarOverride([rec], DAY, { bgColor: "#f00" }));
    expect(upsertCalendarOverride({ [DAY]: { label: "Xmas" } }, DAY, { bgColor: "#f00" }))
      .toEqual(upsertCalendarOverride([rec], DAY, { bgColor: "#f00" }));
  });

  test("upsertMark：同日可多条（渲染端支持每天 3 条）", () => {
    let list = upsertCalendarMark([], DAY, { label: "Standup" });
    list = upsertCalendarMark(list, DAY, { label: "Review" }, 1);
    expect(list).toHaveLength(2);
    expect(list.filter((m) => m.date === DAY)).toHaveLength(2);
  });

  test("upsertMark：改当天第 1 条不影响第 2 条", () => {
    const list = upsertCalendarMark(
      [{ date: DAY, label: "a" }, { date: DAY, label: "b" }],
      DAY,
      { label: "a2" },
      0,
    );
    expect(list.filter((m) => m.date === DAY).map((m) => m.label)).toEqual(["a2", "b"]);
  });

  test("upsertMark：清空某条 = 删掉那一条（不是留空 label 的圆点）", () => {
    const list = upsertCalendarMark([{ date: DAY, label: "a" }, { date: DAY, label: "b" }], DAY, { label: "" }, 1);
    expect(list.filter((m) => m.date === DAY).map((m) => m.label)).toEqual(["a"]);
  });

  test("upsert 的输出能被 normalize 读回（写回形态 = 真源认的形态）", () => {
    const list = upsertCalendarOverride([], DAY, { label: "Xmas", fontSize: 16 });
    expect(normalizeCalendarOverrides(list)).toEqual(list);
    const marks = upsertCalendarMark([], DAY, { label: "Launch" });
    expect(normalizeCalendarMarks(marks)).toEqual(marks);
  });

  test("非法日期不写入（面板不会因为脏数据产出坏条目）", () => {
    expect(isValidDateKey("2026-13-40")).toBe(false);
    expect(upsertCalendarOverride([], "2026-13-40", { label: "x" })).toEqual([]);
    expect(upsertCalendarMark([], "2026-13-40", { label: "x" })).toEqual([]);
  });

  test("空日期键 = 原样返回（不误删既有数据）", () => {
    const cur = [{ date: DAY, label: "x" }];
    expect(upsertCalendarOverride(cur, "", { label: "y" })).toEqual(cur);
    expect(upsertCalendarMark(cur, "", { label: "y" })).toEqual(cur);
  });
});

describe("联动④：面板字段接线", () => {
  test("字段类型三处登记齐全（联合 / switch / HANDLED_FIELD_TYPES）", () => {
    expect(RENDER_SWITCH).toContain("case 'calendar-day-editor':");
    expect(FIELD_TYPES).toContain('"calendar-day-editor"');
    expect(FIELD_TYPES).toContain('"calendar-day-editor",');
  });

  test("单日面板字段不叫 cellOverrides（同名 key 会让真列表的 owner 变成它）", () => {
    // schema 里 cellOverrides 只能有一个 owner（list-editor）
    const occurrences = (CAL_SCHEMA.match(/key: "cellOverrides", label:/g) ?? []).length;
    expect(occurrences, "cellOverrides 只能声明一次（单日面板用独立 key）").toBe(1);
    expect(CAL_SCHEMA).toContain('key: "focusedDay", label: i18n.t("editor:registerTableComponents.label_单日设置_123")');
  });

  test("没选中日时整块不渲染（不占属性栏空间），不是 hidden 占位", () => {
    expect(PANEL).toContain("if (!date) return null;");
  });

  test("面板写回的是 cellOverrides / marks（不是自造字段）", () => {
    expect(PANEL).toContain('onChange("cellOverrides", upsertCalendarOverride(');
    expect(PANEL).toContain('onChange("marks", upsertCalendarMark(');
  });

  test("头部明确显示「正在配置这一天」+ 日期（解决用户「不知道在配哪天」）", () => {
    expect(PANEL).toContain("editor:CalendarDayEditor.t_27");
    expect(PANEL).toContain("humanDate(date, locale)");
  });

  test("带前后一天翻页 + 清除焦点（清除后回到全部日期的列表）", () => {
    expect(PANEL).toContain("shiftDate(date, -1)");
    expect(PANEL).toContain("shiftDate(date, 1)");
    expect(PANEL).toContain("setFocusedCell(null)");
  });

  test("焦点不属于本组件时不渲染（store 里可能残留别的日历的焦点）", () => {
    expect(PANEL).toContain("focusedCell.componentId === componentId");
  });

  test("单日能力覆盖 cellOverrides 的全部字段（不能比列表少）", () => {
    for (const key of ["label:", "subLabel:", "icon", "bgColor", "textColor", "borderColor", "fontSize", "labelFontSize", "iconSize"]) {
      expect(PANEL, `单日面板少了 ${key}`).toContain(key);
    }
  });

  test("国际重点日当天会提示「不配文字也会自动显示」（省掉用户的疑惑）", () => {
    expect(PANEL).toContain("internationalDayInfo(date, locale)");
    expect(PANEL).toContain("editor:CalendarDayEditor.t_28");
  });
});

/* ══════════════════════════════════════════════
 * 6. 「随真实时间更新」：发布端的时间来源
 * ══════════════════════════════════════════════ */

describe("日历：随真实时间更新（发布端）", () => {
  const renderHtml = (config: Record<string, unknown>) => {
    const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
    const comp: SceneComponent = {
      id: "c1", type: "calendar", name: "calendar",
      transform: createDefaultTransform({ x: 0, y: 0, width: 280, height: 260 }),
      layerId: "l1", zIndex: 0, locked: false, visible: true,
      config, children: [], parentId: null,
    };
    return getCodegen("calendar")!(comp, sink as never) + sink.pageScripts.join("\n");
  };

  test("value 留空 → 产物里不含任何时间快照（这是本轮修的真 bug）", () => {
    // 原来直接 `parseDateValue(c.value)` 烘进产物：11 月发布、12 月打开仍停在 11 月
    const html = renderHtml({ locale: "zh" });
    expect(html, "INIT_YEAR 不能是编译时的年份").toContain("var INIT_YEAR = null;");
    expect(html).toContain("var INIT_MONTH = null;");
    expect(html).toContain("var HAS_FIXED_DATE = false;");
    // 产物里不能出现任何形如 2026-10-06 的硬编码日期（今天会被烘进去）
    expect(html).not.toMatch(/var INIT_YEAR = 20\d\d/);
  });

  test("value 留空 → 运行时用 new Date() 取今天（两端同源判据）", () => {
    const html = renderHtml({ locale: "zh" });
    expect(html).toContain("var initNow = new Date();");
    expect(html).toContain("viewYear = HAS_FIXED_DATE ? INIT_YEAR : initNow.getFullYear()");
    expect(html).toContain("viewMonth = HAS_FIXED_DATE ? INIT_MONTH : initNow.getMonth()");
  });

  test("配了固定日期 → 仍然用它（用户要「默认打开到这天」，零回归）", () => {
    const html = renderHtml({ locale: "zh", value: "2027-03-15" });
    expect(html).toContain("var HAS_FIXED_DATE = true;");
    expect(html).toContain("var INIT_YEAR = 2027;");
    expect(html).toContain("var INIT_MONTH = 2;");   // 0-based = 3 月
    expect(html).toContain('"2027-03-15"');
  });

  test("非法 value → 走运行时取今天（不烘编译期快照）", () => {
    // 这是上轮留的口子：用户手打非法值（"不是日期"）时，原 hasFixedDate 判「非空字符串」为真，
    // 于是 parseDateValue 回落到**编译期** new Date() 把发布那一刻的今天烘进产物 → 时间快照 bug。
    // 现在判据改成 isValidDateKey（合法 YYYY-MM-DD）→ 非法值 HAS_FIXED_DATE=false，运行时取今天。
    const html = renderHtml({ locale: "zh", value: "不是日期" });
    expect(html, "非法 value 不该当固定日期").toContain("var HAS_FIXED_DATE = false;");
    expect(html, "非法 value 不能烘进任何时间快照").toContain("var INIT_YEAR = null;");
    // 空字符串同样走运行时（不留空配日期就是「默认打开到今天」）
    const empty = renderHtml({ locale: "zh", value: "" });
    expect(empty).toContain("var HAS_FIXED_DATE = false;");
    // 合法值仍然走固定日期（用户要「默认打开到这天」），零回归
    const valid = renderHtml({ locale: "zh", value: "2027-03-15" });
    expect(valid).toContain("var HAS_FIXED_DATE = true;");
    expect(valid).toContain("var INIT_YEAR = 2027;");
  });

  test("isValidDateKey 边界：13 月 / 32 日 / 缺段 都不算合法 → 走运行时", () => {
    // 避免「2026-13-45」这类被当成固定日期（parseDateValue 只认三段数字不校验范围）
    const html = renderHtml({ locale: "zh", value: "2026-13-45" });
    expect(html).toContain("var HAS_FIXED_DATE = false;");
    const html2 = renderHtml({ locale: "zh", value: "2026-1-1" }); // 缺前导零，正则不匹配
    expect(html2).toContain("var HAS_FIXED_DATE = false;");
  });

  test("今天高亮是实时取的（render 内部每次调 todayKey）", () => {
    const html = renderHtml({ locale: "zh" });
    expect(html).toContain("function todayKey(){");
    expect(html).toContain("var tKey = todayKey();");
  });

  test("时间自动更新：排到最近边界 + 后台恢复补刷", () => {
    const html = renderHtml({ locale: "zh" });
    expect(html, "缺时间边界定时器").toContain("function scheduleNextBoundary()");
    // 两个边界都排（零点 + 月初），取更近的
    expect(html).toContain("new Date(y, mo, d + 1, 0, 0, 2)");
    expect(html).toContain("new Date(y, mo + 1, 1, 0, 0, 2)");
    // 到点重渲染并重排（自续期）—— 按片段断言，别用跨空白正则（esbuild 产物里换行不定）
    const i = html.indexOf("timeTimer = setTimeout(function(){");
    expect(i, "没找到时间定时器").toBeGreaterThan(-1);
    const body = html.slice(i, html.indexOf("});", i) + 3);
    expect(body).toContain("render();");
    expect(body, "到点必须重排（自续期），否则只刷新一次").toContain("scheduleNextBoundary();");
    // 标签页从后台恢复时补刷
    expect(html).toContain("document.addEventListener('visibilitychange'");
  });

  test("只用 setTimeout 不做 setInterval 轮询（绝大多数场景等不到，浪费）", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../components/calendar.ts"),
      "utf8",
    );
    // 把注释里的排除后，源码里不应有真的 setInterval 调用
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toContain("setInterval(");
    expect(code).toContain("setTimeout(");
  });

  test("跨月：用户没翻过月 → 视图滚到新月份（年月与真实时间一致）", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../components/calendar.ts"),
      "utf8",
    );
    // userNavigated 初始为 false（没翻过）
    expect(src).toContain("var userNavigated = false;");
    // 定时器回调里：跨月边界且未翻过 → 滚到当月
    expect(src).toContain("if (isMonthBoundary && !userNavigated) {");
    expect(src).toContain("viewYear = t.getFullYear();");
    expect(src).toContain("viewMonth = t.getMonth();");
  });

  test("跨月：用户翻过月 → 不动（正在看历史月份时被拉走是打扰）", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../components/calendar.ts"),
      "utf8",
    );
    // 翻月 / 点补位格 / 点今天 —— 三个导航点都要置位
    const navHits = (src.match(/userNavigated = true;/g) ?? []).length;
    expect(navHits, "三个置位点（翻月箭头 / 相邻月补位格 / 今天按钮）").toBeGreaterThanOrEqual(3);
  });

  test("定时器排到最近的边界（零点 vs 月初，取更近的）", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../components/calendar.ts"),
      "utf8",
    );
    expect(src).toContain("var nextMidnight = new Date(y, mo, d + 1, 0, 0, 2);");
    expect(src).toContain("var nextMonthStart = new Date(y, mo + 1, 1, 0, 0, 2);");
    expect(src).toContain("var isMonthBoundary = nextMonthStart - now < nextMidnight - now;");
    // 到点重排（自续期）
    expect(src).toContain("scheduleNextBoundary();");
  });

  test("后台恢复同样按标记决定滚不滚月（电脑睡了一夜）", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../components/calendar.ts"),
      "utf8",
    );
    const i = src.indexOf("document.addEventListener('visibilitychange'");
    const body = src.slice(i, src.indexOf("});", i) + 3);
    expect(body, "恢复时必须判断是否跨月了").toContain("t.getMonth() !== viewMonth");
    expect(body, "恢复时按标记决定").toContain("if (!userNavigated)");
    // 时间已过期（浏览器节流），要重排
    expect(body).toContain("scheduleNextBoundary();");
  });

  test("标题年月与今天来自同一次 render（不会标题停在上月、高亮在新月）", () => {
    const html = renderHtml({ locale: "zh" });
    // 标题取 viewYear/viewMonth、今天取 todayKey()，两者都在 render() 这一段内
    const i = html.indexOf("function render(){");
    // render 的结束用「下一次 function 声明」界定（bind 紧跟其后）
    const j = html.indexOf("function bind(){", i);
    const body = html.slice(i, j > 0 ? j : i + 6000);
    expect(body, "标题年月必须在 render 内").toContain("MONTH_LABELS[viewMonth]");
    expect(body, "今天必须在同一个 render 内现取").toContain("todayKey()");
  });
});

describe("日历：传统日历形态（周数列 + 只读可翻月）", () => {
  const renderHtml2 = (config: Record<string, unknown>) => {
    const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
    const comp: SceneComponent = {
      id: "c1", type: "calendar", name: "calendar",
      transform: createDefaultTransform({ x: 0, y: 0, width: 320, height: 280 }),
      layerId: "l1", zIndex: 0, locked: false, visible: true,
      config, children: [], parentId: null,
    };
    return getCodegen("calendar")!(comp, sink as never) + sink.pageScripts.join("\n");
  };
  const CAL_SRC = () =>
    fs.readFileSync(path.resolve(__dirname, "../components/calendar.ts"), "utf8");

  test("ISO 周数算法符合标准（含 53 周年与跨年归属）", () => {
    // 标准测试向量：ISO 8601 周一为一周之首、含 1/4 的那周是第 1 周
    expect(isoWeekNumber(new Date(2026, 0, 1))).toBe(1);
    expect(isoWeekNumber(new Date(2026, 11, 31))).toBe(53);
    // 2027-01-01 仍属 2026-W53（ISO 最容易算错的一格）
    expect(isoWeekNumber(new Date(2027, 0, 1))).toBe(53);
    expect(isoWeekNumber(new Date(2027, 0, 4))).toBe(1);
    // 2020 是 53 周年 → 2021-01-01 仍属 2020-W53
    expect(isoWeekNumber(new Date(2021, 0, 1))).toBe(53);
    expect(isoWeekNumber(new Date(2020, 11, 31))).toBe(53);
    // 跨年归属：2024-12-30 属 2025-W01
    expect(isoWeekNumber(new Date(2024, 11, 30))).toBe(1);
    // 按 key 取（0 基月口径）
    expect(isoWeekNumberOfKey("2026-10-06")).toBe(41);
    expect(isoWeekNumberOfKey("不是日期")).toBeNull();
  });

  test("周数列：默认关（defaultConfig 不预置）+ 开了才变 8 列", () => {
    const d = componentRegistry.get("calendar")!.defaultConfig as Record<string, unknown>;
    expect("showWeekNumber" in d, "新组件也不该预置（保持现有观感）").toBe(false);
    const off = renderHtml2({ value: "2026-10-01" });
    expect(off).toContain("var SHOW_WEEK_NO = false;");
    const on = renderHtml2({ value: "2026-10-01", showWeekNumber: true });
    expect(on).toContain("var SHOW_WEEK_NO = true;");
    // ⚠️ 判据用**列模板变量**而不是字面量：三元的两个分支都会烘进产物
    //（JS 常态，不是 bug），真判据是「关闭时这个变量求值成 7 列」。
    //headless 已实测：开时每行 8 格（首格是周数）、关时 7 格。
    expect(on).toContain("var GRID_COLS = SHOW_WEEK_NO ? '28px repeat(7,1fr)' : 'repeat(7,1fr)';");
    // 网格与星期栏都读同一个变量（不各写一份，否则会漂移）
    expect((on.match(/GRID_COLS/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(off).toContain("var SHOW_WEEK_NO = false;");
    // 周数格本身也受开关控制
    expect(on).toContain("if (SHOW_WEEK_NO && i % 7 === 0) {");
  });

  test("周数格插在每行第一格前面，且不干扰 borderRight（i % 7 判据）", () => {
    const src = CAL_SRC();
    expect(src).toContain("if (SHOW_WEEK_NO && i % 7 === 0) {");
    // ⚠️ 关键：插入周数格后**不能**改 i，否则下面的 (i % 7 !== 6) 取错边框
    const i0 = src.indexOf("if (SHOW_WEEK_NO && i % 7 === 0) {");
    const body = src.slice(i0, src.indexOf("var isSelected", i0));
    expect(body, "周数格之后不许动 i").not.toMatch(/i\s*\+\+\s*;/);
    expect(body).not.toMatch(/i\s*\+=\s*1/);
    // 周数格用格子自己的日期算（不是 viewYear/viewMonth + day）
    expect(body).toContain("isoWeek(wkDate)");
  });

  test("只读日历：能翻月 / 能点今天，但不能选格子（浏览 ≠ 选择）", () => {
    const src = CAL_SRC();
    // bind() 不再因为 DISABLED 提前 return（那样翻月/今天全失效）
    expect(src).not.toContain("function bind(){\n    if (DISABLED) return;");
    // 选格子才受 DISABLED 限制
    const i = src.indexOf("host.querySelectorAll('.' + UID + '-cell')");
    const body = src.slice(i, i + 320);
    expect(body, "点格子要先判 DISABLED").toContain("if (DISABLED) return;");
    // 键盘 Enter/Space 同一判据（两种输入行为不能漂移）
    const k = src.indexOf("e.key === 'Enter' || e.key === ' '");
    expect(src.slice(k, k + 300)).toContain("if (!DISABLED) selectCell(t)");
    // 翻月 / 今天按钮不受 DISABLED 限制
    expect(src).toContain("userNavigated = true;   // 用户主动翻了月");
  });

  test("两端同源：编辑区与发布端都有周数（改一处不改另一处 = 两端不一致）", () => {
    const renderer = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/CalendarRenderer.tsx"),
      "utf8",
    );
    // 同一开关判据
    expect(renderer).toContain('const showWeekNumber = config.showWeekNumber === true;');
    expect(CAL_SRC()).toContain("SHOW_WEEK_NO = ${c.showWeekNumber === true}");
    // 同一列宽
    expect(renderer).toContain('showWeekNumber ? "28px repeat(7, 1fr)"');
    expect(CAL_SRC()).toContain("28px repeat(7,1fr)");
    // 编辑区复用真源函数（不自己抄一份算法）
    expect(renderer).toContain("isoWeekNumber(");
    expect(renderer).toContain('from "../data/tableData"');
  });

  test("编辑区翻月/今天用 canBrowse（只读可翻月浏览，与发布端铁律一致；选格仍用 canPickCell）", () => {
    const renderer = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/CalendarRenderer.tsx"),
      "utf8",
    );
    // 翻月 × 2 + 今天 × 1 均走 canBrowse 闸门（= isPreview || !disabled）：
    // 预览态永远可翻（含只读），对齐发布端 calendar.ts:424-443（nav/today 不收 DISABLED 限制）。
    const navHits = (renderer.match(/if \(!canBrowse\) return;/g) ?? []).length;
    expect(navHits, "翻月 × 2 + 今天 × 1 均应走 canBrowse").toBe(3);
    // 选格（键盘 Enter/Space 路径 onCellKeyDown）仍用 canPickCell（= !disabled），readonly 不可选，
    // 与发布端 DISABLED 闸门同一判据。
    expect(renderer).toContain("if (!canPickCell) return;");
    // canBrowse 定义语义正确
    expect(renderer).toContain("const canBrowse = isPreview || !disabled;");
  });
});
