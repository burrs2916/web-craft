/**
 * 日历「单元格」契约锁（calendar · 无空白格 / 国际重点日 / 每格自定义）
 *
 * 背景：这一轮补的是用户明确点名的三件事 ——
 * 1. 日历不要有空白的格子 → `buildMonthCells`（首尾补相邻月日期），发布端运行时 buildGrid 同源；
 * 2. 国际重点日标注（只收录国际通行节日，地区性节日不进这张表）→ `internationalDayInfo`，
 *    发布端用 `toString()` 内联同源（函数必须完全自包含，这条单独有锁）；
 * 3. 每格自定义（提示文字/副提示/图标/背景/文字色/边框/字号）→ `cellOverrides`。
 *
 * 断言口径同 calendar-mark.test.ts：发布端是运行时 JS 渲染，档位差异只能锁
 * **注入变量**（var SHOW_INTL = true;）与**两端源码**，别断 HTML 字面量。
 */
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { componentRegistry } from "../../editor/registryCore";
import {
  buildMonthCells,
  buildMonthGrid,
  normalizeCalendarOverrides,
  indexCalendarOverrides,
  resolveCalendarOverrides,
  calendarOverrideDiagnose,
  internationalDayInfo,
  CALENDAR_ICON_NAMES,
  CALENDAR_ICON_OPTIONS,
  calendarIconValue,
} from "../../editor/data/tableData";

initBuiltinCodegens();
registerTableComponents();

const SRC = {
  codegen: fs.readFileSync(path.resolve(__dirname, "../components/calendar.ts"), "utf8"),
  renderer: fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/CalendarRenderer.tsx"), "utf8"),
};

const mk = (config: Record<string, unknown>): SceneComponent => ({
  id: "c1",
  type: "calendar",
  name: "calendar",
  transform: createDefaultTransform({ x: 0, y: 0, width: 280, height: 260 }),
  layerId: "l1",
  zIndex: 0,
  locked: false,
  visible: true,
  config,
  children: [],
  parentId: null,
});

const renderAll = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const html = getCodegen("calendar")!(mk(config), sink as never);
  return html + sink.pageScripts.join("\n");
};

/**
 * 逐字比对用：codegen 的 uid 走 Math.random，同一配置两次渲染 uid 必然不同。
 * 断言「老配置形态与新配置形态产物一致」时先剥掉 uid，比的才是真内容。
 */
const stripUid = (html: string) => html.replace(/cal-[0-9a-z]{7}/g, "cal-UID");

const calendarDef = () => {
  const def = componentRegistry.get("calendar");
  if (!def) throw new Error("calendar 未注册");
  return def;
};

/* ══════════════════════════════════════════════
 * 1. 无空白格：buildMonthCells
 * ══════════════════════════════════════════════ */

describe("日历：无空白格网格", () => {
  test("任何月份都不含 null / 空格子，且长度是 7 的倍数", () => {
    for (const [y, m] of [[2026, 0], [2026, 2], [2026, 3], [2026, 11], [2024, 1], [2100, 11]] as [number, number][]) {
      const cells = buildMonthCells(y, m, 0);
      expect(cells.length % 7).toBe(0);
      expect(cells.length).toBeGreaterThanOrEqual(28);
      for (const c of cells) {
        expect(typeof c.day).toBe("number");
        expect(/^\d{4}-\d{2}-\d{2}$/.test(c.dateKey)).toBe(true);
      }
    }
  });

  test("2026-03（3/1 是周日、31 天）→ 尾部补满到整周 4/1~4/4，前导为空", () => {
    const cells = buildMonthCells(2026, 2, 0);
    expect(cells[0].dateKey).toBe("2026-03-01");
    expect(cells[0].inMonth).toBe(true);
    expect(cells.length).toBe(35);
    expect(cells.slice(-4).map((c) => c.dateKey)).toEqual(["2026-04-01", "2026-04-02", "2026-04-03", "2026-04-04"]);
    expect(cells.filter((c) => c.inMonth).length).toBe(31);
  });

  test("2026-04（4/1 周三）→ 前导补 3/29~3/31", () => {
    const cells = buildMonthCells(2026, 3, 0);
    expect(cells.slice(0, 3).map((c) => c.dateKey)).toEqual(["2026-03-29", "2026-03-30", "2026-03-31"]);
    expect(cells[3].dateKey).toBe("2026-04-01");
  });

  test("周一起始：2026-04 前导变成 2 格末尾位置不动", () => {
    const cells = buildMonthCells(2026, 3, 1);
    expect(cells.length % 7).toBe(0);
    expect(cells[0].dateKey).toBe("2026-03-30");
    expect(cells[0].inMonth).toBe(false);
  });

  test("项数与老 buildMonthGrid 完全一致（格子位置 / 网格线不变，只是空白换成日期）", () => {
    for (const [y, m, w] of [[2026, 0, 0], [2026, 3, 0], [2026, 3, 1], [2027, 10, 1], [2024, 1, 0]] as [number, number, number][]) {
      expect(buildMonthCells(y, m, w).length).toBe(buildMonthGrid(y, m, w).length);
    }
  });

  test("跨年边界：2027-01 前导补 2026-12 的尾巴", () => {
    const cells = buildMonthCells(2027, 0, 0);
    expect(cells[0].dateKey).toBe("2026-12-27");
    expect(cells[0].inMonth).toBe(false);
    // 补到整周：2027-01（31 天 + 5 前导）末尾落在 2027-02-06
    expect(cells.length).toBe(42);
    expect(cells[cells.length - 1].dateKey).toBe("2027-02-06");
  });
});

/* ══════════════════════════════════════════════
 * 2. 每格自定义：解析 / 索引 / diagnose
 * ══════════════════════════════════════════════ */

describe("日历：每格自定义覆盖", () => {
  test("数组形态：kebab 与 camel 字段名都吃", () => {
    const list = normalizeCalendarOverrides([
      { date: "2026-12-25", label: "圣诞", icon: "celebration", "label-font-size": 10, "bg-color": "#111" },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].label).toBe("圣诞");
    expect(list[0].icon).toBe("celebration");
    expect(list[0].labelFontSize).toBe(10);
    expect(list[0].bgColor).toBe("#111");
  });

  test("对象形态：{\"2026-12-25\":{\"label\":\"圣诞\"}}", () => {
    const list = normalizeCalendarOverrides({ "2026-12-25": { label: "圣诞" } });
    expect(list).toHaveLength(1);
    expect(list[0].date).toBe("2026-12-25");
    expect(list[0].label).toBe("圣诞");
  });

  test("JSON 字符串形态与数组等价", () => {
    const json = JSON.stringify([{ date: "2026-12-25", label: "圣诞" }]);
    expect(normalizeCalendarOverrides(json)).toEqual(normalizeCalendarOverrides([{ date: "2026-12-25", label: "圣诞" }]));
  });

  test("空值 / 留空 → 空数组（不报错）", () => {
    expect(normalizeCalendarOverrides(undefined)).toEqual([]);
    expect(normalizeCalendarOverrides("")).toEqual([]);
    expect(normalizeCalendarOverrides("  ")).toEqual([]);
  });

  test("索引：按 dateKey 取用", () => {
    const idx = indexCalendarOverrides(resolveCalendarOverrides({ cellOverrides: [{ date: "2026-12-25", label: "x" }] }));
    expect(idx.get("2026-12-25")?.label).toBe("x");
    expect(idx.get("2026-12-26")).toBeUndefined();
  });

  test("diagnose：合法 → 空数组", () => {
    expect(calendarOverrideDiagnose([{ date: "2026-12-25", label: "a" }])).toEqual([]);
    expect(calendarOverrideDiagnose("")).toEqual([]);
  });

  test("diagnose：非法 JSON 必须报出来（不能静默丢配置）", () => {
    const warns = calendarOverrideDiagnose("{不是 JSON");
    expect(warns.length).toBe(1);
    expect(warns[0]).toContain("JSON 解析失败");
  });

  test("diagnose：缺 date / 非法日期 / 未识别字段都要报", () => {
    expect(calendarOverrideDiagnose([{ label: "无日期" }]).join()).toContain("缺少 date");
    expect(calendarOverrideDiagnose([{ date: "2026-13-40" }]).join()).toContain("不是合法日期");
    expect(calendarOverrideDiagnose({ "2026/12/25": { label: "x" } }).join()).toContain("不是合法日期键");
    expect(calendarOverrideDiagnose([{ date: "2026-12-25", nickName: "x" }]).join()).toContain("未识别的字段");
  });
});

/* ══════════════════════════════════════════════
 * 3. 面板：新字段 + diagnose 真的挂上
 * ══════════════════════════════════════════════ */

describe("日历：面板字段与 defaultConfig", () => {
  test("defaultConfig 预置：无空白格 / 国际日 / 重点日文字色 / 每格自定义", () => {
    const d = calendarDef().defaultConfig as Record<string, unknown>;
    expect(d.showAdjacentDays).toBe(true);
    expect(d.showIntlDays).toBe(true);
    expect(typeof d.intlDayColor).toBe("string");
    expect(d.intlDayColor).not.toBe("");
    expect(d).toHaveProperty("cellOverrides");
  });

  test("cellOverrides 字段挂了 diagnose（配错要能在面板看到）", () => {
    const schema = calendarDef().configSchema as unknown as Record<string, unknown>[];
    const field = schema.find((f) => f.key === "cellOverrides");
    expect(field).toBeTruthy();
    const diagnose = (field as { diagnose?: (c: Record<string, unknown>) => unknown }).diagnose;
    expect(typeof diagnose).toBe("function");
    expect(diagnose!({ cellOverrides: "{坏 JSON" })).toBeTruthy();
    expect(diagnose!({ cellOverrides: "" })).toBeNull();
    expect(diagnose!({ cellOverrides: [{ date: "2026-12-25", label: "圣诞" }] })).toBeNull();
  });

  test("showIntlDays 开 → 重点日文字色字段才出现（hidden 判据生效）", () => {
    const schema = calendarDef().configSchema as unknown as Record<string, unknown>[];
    const hiddenFor = (key: string, config: Record<string, unknown>) => {
      const f = schema.find((x) => x.key === key);
      return (f as { hidden?: (c: Record<string, unknown>) => boolean }).hidden?.(config) ?? false;
    };
    expect(hiddenFor("intlDayColor", { showIntlDays: false })).toBe(true);
    expect(hiddenFor("intlDayColor", { showIntlDays: true })).toBe(false);
  });
});

/* ══════════════════════════════════════════════
 * 4. 国际重点日：口径 + 发布端内联同源
 * ══════════════════════════════════════════════ */

describe("日历：国际重点日", () => {
  test("固定节日命中", () => {
    expect(internationalDayInfo("2026-01-01")?.name).toBe("元旦");
    expect(internationalDayInfo("2026-02-14")?.name).toBe("情人节");
    expect(internationalDayInfo("2026-12-25")?.name).toBe("圣诞节");
  });

  test("第 N 个星期几命中（2026 母亲节 5/10、父亲节 6/21、美国感恩节 11/26）", () => {
    expect(internationalDayInfo("2026-05-10")?.name).toBe("母亲节");
    expect(internationalDayInfo("2026-06-21")?.name).toBe("父亲节");
    expect(internationalDayInfo("2026-11-26")?.name).toBe("感恩节");
  });

  test("复活节（2026-04-05）与同族移动节日", () => {
    expect(internationalDayInfo("2026-04-05")?.name).toBe("复活节");
  });

  test("普通日子 → null；非法输入 → null", () => {
    expect(internationalDayInfo("2026-09-20")).toBeNull();
    expect(internationalDayInfo("")).toBeNull();
    expect(internationalDayInfo("不是日期")).toBeNull();
  });

  test("发布端把 internationalDayInfo 内联进运行时源码", () => {
    const html = renderAll({ showIntlDays: true });
    expect(html).toContain("function internationalDayInfo(");
    expect(html).toContain('var SHOW_INTL = true;');
    // 注入变量与调用点成对存在（只断 toContain 是假绿）
    expect(html).toContain("var intl = (function internationalDayInfo(");
  });

  test("内联源码完全自包含（脱离模块作用域也能跑）—— 反引号 / ${ / </script> 一个都不能有", () => {
    const html = renderAll({ showIntlDays: true });
    const start = html.indexOf("function internationalDayInfo(");
    expect(start).toBeGreaterThan(-1);
    const end = html.indexOf("\n}", start);
    const src = html.slice(start, end + 2);
    expect(src.length).toBeGreaterThan(200);
    expect(src).not.toContain("`");
    expect(src).not.toContain("${");
    expect(src.toLowerCase()).not.toContain("</script>");
    // 自证：new Function 脱模块执行
    const fn = new Function("return (" + src + ")")() as (d: string) => { name: string } | null;
    expect(fn("2026-12-25")?.name).toBe("圣诞节");
    expect(fn("2026-05-10")?.name).toBe("母亲节");
  });

  test("老配置（没有 showIntlDays）→ 标注关掉，零回归", () => {
    const html = renderAll({});
    expect(html).toContain("var SHOW_INTL = false;");
  });
});

/* ══════════════════════════════════════════════
 * 5. 每格自定义：发布端注入 + 两端渲染同优先级
 * ══════════════════════════════════════════════ */

describe("日历：每格自定义（发布端）", () => {
  test("覆盖数据注入产物（小于号转义，避免闭合脚本标签）", () => {
    const html = renderAll({
      cellOverrides: [{ date: "2026-12-25", label: "圣诞<b>", icon: "celebration", bgColor: "#111", textColor: "#fff", borderColor: "#222", subLabel: "平安夜", fontSize: 16, labelFontSize: 10, iconSize: 14 }],
    });
    expect(html).toContain('var OVERRIDES = [{"date":"2026-12-25"');
    expect(html).toContain('\\u003c');
    expect(html).not.toContain("圣诞<b>");
  });

  test("格子图标编译期就烘成 HTML（不再往产物里塞图标几何表）", () => {
    const html = renderAll({ cellOverrides: [{ date: "2026-12-25", icon: "celebration" }, { date: "2026-12-26", icon: "cake" }] });
    // 注入的是「date → 已渲染好的 HTML」，按日期取用
    expect(html).toContain("var OVERRIDE_ICON_HTML = ");
    // 两天的图标都烘进去了（解析后验，注入时 < 被转义过）
    const m = html.match(/var OVERRIDE_ICON_HTML = (\{.*?\});/);
    const map = new Function(`return ${m![1]}`)() as Record<string, string>;
    expect(Object.keys(map).sort()).toEqual(["2026-12-25", "2026-12-26"]);
    for (const d of ["2026-12-25", "2026-12-26"]) {
      expect(map[d].startsWith("<svg"), `${d} 应烘出 <svg`).toBe(true);
    }
    // ⚠️ 反向锁：**不该再有**自建的几何表 / 运行时渲染器。
    // 这几条是 2026-10-06 手写实现时加的（注入 ICON_PATHS/ICON_FALLBACK/CUSTOM_ICON_DATA
    // + 自建 materialIconSvg）—— 那等于把共享图标渲染器又抄了一遍，
    // 而 `renderMenuIcon` / `RUNTIME_ICON_RENDERER_JS` 本来就在 iconPipeline.ts，
    // icon / iconList / iconButton / navbar 全都在用。
    expect(html, "不该再注入图标几何表（编译期已烘成 HTML）").not.toContain("var ICON_PATHS = ");
    expect(html, "不该再注入 fallback 几何").not.toContain("var ICON_FALLBACK = ");
    expect(html, "不该再注入 custom 图标 data 表").not.toContain("var CUSTOM_ICON_DATA = ");
    expect(html, "不该再有自建的运行时图标渲染器").not.toContain("function materialIconSvg(");
    expect(html, "不该再有自建的 escTxt").not.toContain("function escTxt(");
  });

  test("运行时按日期取覆盖项（注入变量 + 调用点成对）", () => {
    const html = renderAll({ cellOverrides: [{ date: "2026-12-25", label: "圣诞" }] });
    expect(html).toContain("function indexOverrides(");
    expect(html).toContain("var overrides = indexOverrides(OVERRIDES);");
    expect(html).toContain("var ovr = overrides[k] || null;");
    expect(html).toContain("if (ovr && ovr.icon)");
    expect(html).toContain("if (ovr && ovr.subLabel)");
    expect(html).toContain("ovr && ovr.labelFontSize");
    expect(html).toContain("ovr && ovr.bgColor");
    expect(html).toContain("ovr && ovr.textColor");
    expect(html).toContain("ovr && ovr.borderColor");
    expect(html).toContain("ovr && ovr.fontSize");
    expect(html).toContain("(ovr.iconSize) ? Number(ovr.iconSize)");
  });

  test("两端提示文字优先级同源：自定义 > 标记文字 > 国际重点日", () => {
    expect(SRC.codegen).toContain("if (ovr && ovr.label) labelText = ovr.label;");
    expect(SRC.codegen).toContain("else if (lm) labelText = lm.label;");
    expect(SRC.codegen).toContain("else if (SHOW_INTL)");
    expect(SRC.renderer).toContain("ovrLabel || markLabel || intlName");
  });

  test("提示文字优先级：自定义 > 标记文字 > 国际重点日（且两端都只有一行）", () => {
    // 优先级链路两端同源
    expect(SRC.codegen).toContain("if (ovr && ovr.label) labelText = ovr.label;");
    expect(SRC.codegen).toContain("else if (lm) labelText = lm.label;");
    expect(SRC.codegen).toContain("else if (SHOW_INTL) { var intl =");
    expect(SRC.renderer).toContain("const labelText = ovrLabel || markLabel || intlName;");
    // 一格只出一行：标题是 if/else 链，不是两个独立 if
    expect(SRC.codegen).not.toContain("if (labelText && !(ovr && ovr.icon))");
    // ⚠️ 2026-10-06：原来这里锁的是「配了图标就不出文字」（`if (labelText && !(ovr && ovr.icon))`）。
    // 单日面板上线后这个二选一有害 —— 用户同时配了图标 + 提示文字，画面上只看到图标，
    // 像是文字没生效。改为**并存**：文字与图标各一行，各占 max-width:92%。
    expect(SRC.codegen).toContain("if (labelText) {");
    expect(SRC.renderer).toContain("{labelText && (");
    expect(SRC.renderer).not.toContain("labelText && !ovr?.icon");
  });
});

/* ══════════════════════════════════════════════
 * 6. 相邻月补位：注入变量 + 点击切月两端同构
 * ══════════════════════════════════════════════ */

describe("日历：相邻月补位（无空白格）", () => {
  test("默认开（用户明确要求不留空白格）→ 注入 ADJACENT=true；显式关掉 → false", () => {
    expect(renderAll({})).toContain("var ADJACENT = true;");
    expect(renderAll({ showAdjacentDays: false })).toContain("var ADJACENT = false;");
  });

  test("相邻月弱化透明度同源", () => {
    expect(renderAll({})).toContain("var ADJ_DIM = 0.45;");
    expect(SRC.renderer).toContain("s.adjacentOpacity");
  });

  test("相邻月格子打 data-adj，点击把视图切到那个月（两端都有）", () => {
    expect(SRC.codegen).toContain('data-adj="1"');
    expect(SRC.codegen).toContain("getAttribute('data-adj') === '1'");
    expect(SRC.renderer).toContain("setViewYear(Number(parts[0]));");
    expect(SRC.renderer).toContain("setViewMonth(Number(parts[1]) - 1);");
  });

  test("关掉相邻月补位 → 空位格照旧渲染成空白（老行为可回退）", () => {
    expect(SRC.codegen).toContain("if (!cell.inMonth && !ADJACENT)");
    expect(SRC.renderer).toContain("if (!cell.inMonth && !showAdjacentDays)");
  });
});

/* ══════════════════════════════════════════════
 * 7. 文案语种（中/英）—— 目标客户在海外，发布出去不该长着一张中文脸
 * ══════════════════════════════════════════════ */
describe("日历：文案语种（locale）", () => {
  test("默认（没有 locale 键）→ 中文，老页面零回归", () => {
    const html = renderAll({});
    expect(html).toContain('var LOCALE = "zh"');
    expect(html).toContain('var TODAY_TEXT = "今天"');
    expect(html).toContain('var WEEK_LABELS = ["日","一","二","三","四","五","六"]');
  });

  test("英文档：星期栏 / 月份 / 「今天」按钮全换掉", () => {
    const html = renderAll({ locale: "en" });
    expect(html).toContain('var LOCALE = "en"');
    expect(html).toContain('var WEEK_LABELS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]');
    expect(html).toContain('var MONTH_LABELS = ["January","February","March","April","May","June","July","August","September","October","November","December"]');
    expect(html).toContain('var TODAY_TEXT = "Today"');
    // 标题按 locale 选序（中「2026年 三月」/ 英「March 2026」），运行时自己判断，不是写死一种
    expect(html).toContain("LOCALE === 'en'");
  });

  test("国际重点日的文案也跟着 locale（发布端把 LOCALE 传给内联函数）", () => {
    expect(SRC.codegen).toContain("(k, LOCALE)");
    expect(internationalDayInfo("2026-12-25")?.name).toBe("圣诞节");
    expect(internationalDayInfo("2026-12-25", "en")?.name).toBe("Christmas");
    expect(internationalDayInfo("2026-05-10", "en")?.name).toBe("Mother's Day");
  });

  test("面板 locale：默认中文，且已收进外观复合控件（默认中文仍是 new defaultConfig 的口径）", () => {
    // locale 已不再是独立字段（在 calendar-basic-editor 内），
    // 但「默认中文」这条不能丢：新组件的 defaultConfig 仍预置 zh
    const d = calendarDef().defaultConfig as Record<string, unknown>;
    expect(d.locale).toBe("zh");
    // 控件里仍是 select + 中英两档
    const schema = calendarDef().configSchema as unknown as Record<string, unknown>[];
    expect(schema.find((x) => x.key === "locale")).toBeUndefined();
    const basic = schema.find((x) => x.type === "calendar-basic-editor") as Record<string, unknown>;
    expect(basic).toBeTruthy();
  });

  test("新组件默认周一起始；老配置没有这个键仍走周日（零回归）", () => {
    const def = calendarDef().defaultConfig as Record<string, unknown>;
    expect(def.weekStartsOn).toBe(1);
    expect(def.locale).toBe("zh");
    expect(renderAll({ weekStartsOn: undefined })).toContain("var STARTS_ON = 0;");
    expect(renderAll({ weekStartsOn: 1 })).toContain("var STARTS_ON = 1;");
  });
});

/* ══════════════════════════════════════════════
 * 8. 键盘可达与无障碍（两端同源）
 * ══════════════════════════════════════════════ */
describe("日历：键盘可达与无障碍", () => {
  test("发布端格子可聚焦 + 容器做事件委托", () => {
    const html = renderAll({});
    expect(html).toContain('role="gridcell"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-selected="');
    expect(html).toContain("-grid");
    expect(SRC.codegen).toContain("grid.addEventListener('keydown'");
    expect(SRC.codegen).toContain("selectCell(t)");
  });

  test("方向键 ±1 / ±7，Enter/Space 选中", () => {
    expect(SRC.codegen).toContain("e.key === 'ArrowLeft' ? -1");
    expect(SRC.codegen).toContain("e.key === 'ArrowUp' ? -7 : 7");
    expect(SRC.codegen).toContain("e.key === 'Enter' || e.key === ' '");
  });

  test("编辑区与发布端是同一套键位映射（不是各画各的）", () => {
    expect(SRC.renderer).toContain('e.key === "ArrowLeft"');
    expect(SRC.renderer).toContain('e.key === "ArrowUp"');
    expect(SRC.renderer).toContain('e.key === "Enter" || e.key === " "');
    expect(SRC.renderer).toContain("moveFocus(el, 0, -1)");
  });

  test("可点选判据是 canPickCell（只读才不吃焦点；编辑区也要能点格联��属性栏）", () => {
    // 曾经锁的是 interactive —— 那是"预览态才可交互"，导致编辑区点日历毫无反应。
    // 2026-10-06 拆成两个判据：canPickCell 管点选（编辑+预览都成立），interactive 管事件绑定/hover。
    expect(SRC.renderer).toContain("const canPickCell = !disabled;");
    expect(SRC.renderer).toContain("tabIndex={canPickCell ? 0 : -1}");
    expect(SRC.renderer).toContain("if (!canPickCell || !el) return;");
    // interactive 仍在，但只该出现在导航/今天按钮那几处（改视图的副作用不该在编辑区发生）
    const interactiveLines = SRC.renderer.split("\n").filter((l) => l.includes("interactive"));
    expect(interactiveLines.length).toBeGreaterThan(0);
    expect(interactiveLines.every((l) => !l.includes("tabIndex") && !l.includes("selectCell")))
      .toBe(true);
  });

  test("编辑区点格会写 store.focusedCell（属性栏联动的数据来源）", () => {
    expect(SRC.renderer).toContain("useEditorStore");
    expect(SRC.renderer).toContain("setFocusedCell({ componentId, date: dateKey })");
  });

  test("重建后焦点还回同一格（innerHTML 会丢焦点）", () => {
    expect(SRC.codegen).toContain("getAttribute('data-day')");
    expect(SRC.codegen).toContain("back.focus()");
  });
});

/* ══════════════════════════════════════════════
 * 9. 每格自定义：图标名必须能查得到（不静默兜底成占位圆点）
 * ══════════════════════════════════════════════ */
describe("日历：override 图标名 diagnose", () => {
  test("收录表里的图标名 → 不报问题（material: 前缀也算）", () => {
    expect(calendarOverrideDiagnose(JSON.stringify([{ date: "2026-12-25", icon: "celebration" }]))).toEqual([]);
    expect(calendarOverrideDiagnose(JSON.stringify([{ date: "2026-12-25", icon: "material:celebration" }]))).toEqual([]);
  });

  test("没收录的图标名 → 明确说会变成占位圆点", () => {
    const out = calendarOverrideDiagnose(JSON.stringify([{ date: "2026-12-25", icon: "not_a_real_icon_name" }]));
    expect(out.some((t) => t.includes("占位圆点"))).toBe(true);
  });

  test("收录表本身就是发布端几何表（下拉与 diagnose 用同一份真源）", () => {
    expect(CALENDAR_ICON_NAMES.length).toBeGreaterThan(100);
    expect(CALENDAR_ICON_NAMES).toContain("celebration");
  });
});

/* ══════════════════════════════════════════════
   日历图标：风格统一（单一 material 风格 / 单一候选清单 / 单一渲染路径）
   ══════════════════════════════════════════════ */
describe("日历图标：风格统一", () => {
  test("候选清单只有一份，且全部来自发布端几何表（混不进 emoji/自定义/URL）", () => {
    expect(CALENDAR_ICON_OPTIONS.length).toBe(CALENDAR_ICON_NAMES.length);
    for (const o of CALENDAR_ICON_OPTIONS) {
      // 值必须是 material:xxx —— 这是「单一 material 风格」的机器判据
      expect(o.value.startsWith("material:"), `${o.value} 应带 material: 前缀`).toBe(true);
      // 且该名字真的在发布端几何表里（不会出现「面板能选、发布端变圆点」）
      expect(CALENDAR_ICON_NAMES, `${o.value} 应被发布端收录`).toContain(o.label);
    }
  });

  test("两处图标入口（每格自定义列表 / 单日设置）用的是同一份清单", () => {
    const cellOverrides = calendarDef().configSchema!.find((f) => f.key === "cellOverrides")!;
    const listEditorIcon = cellOverrides.itemFields!.find((f) => f.key === "icon")!;
    expect(listEditorIcon.type).toBe("icon-picker");
    // options 就是那份共享清单（内容相等 = 两处不可能漂移）
    expect(listEditorIcon.options).toEqual(CALENDAR_ICON_OPTIONS);
  });

  test("清单里的值格式与共享 IconPicker 产出格式一致（都是 material: 前缀）", () => {
    // IconPicker 选中时产出 `material:{key}`（见 ICON_SOURCE_PREFIX.material）
    expect(CALENDAR_ICON_OPTIONS[0].value).toBe(`material:${CALENDAR_ICON_OPTIONS[0].label}`);
  });

  test("格子图标复用共享渲染器 renderMenuIcon（不重复实现）", () => {
    const html = renderAll({ cellOverrides: [{ date: "2026-12-25", label: "Christmas", icon: "material:celebration" }] });
    // 编译期已烘成 HTML → 产物里就是真图形（注入时 < 被转义成 <，由 JS 解析还原）
    const m = html.match(/var OVERRIDE_ICON_HTML = (\{.*?\});/);
    expect(m, "产物应注入 OVERRIDE_ICON_HTML").toBeTruthy();
    const map = new Function(`return ${m![1]}`)() as Record<string, string>;
    const baked = map["2026-12-25"];
    expect(baked, "该日期应已烘出图标 HTML").toBeTruthy();
    expect(baked.startsWith("<svg"), `应是 <svg，实际 ${JSON.stringify(baked.slice(0, 24))}`).toBe(true);
    expect(baked).toContain("<path");
    // 取用方式是「按 date 查表」
    expect(html).toContain("OVERRIDE_ICON_HTML[name]");
    // ⚠️ 关键反向锁：日历绝不能自带一套运行时图标渲染器。
    // `RUNTIME_ICON_RENDERER_JS`（iconPipeline.ts）已经是全站运行时图标真源，
    // icon / iconList / iconButton 三个组件都在用它；日历再写一份就是重复实现，
    // 必然与共享那份漂移（这正是 2026-10-06 那版手写实现的问题）。
    expect(html, "不该再有自建运行时图标渲染器").not.toContain("function materialIconSvg(");
    expect(html, "不该再有自建 escTxt").not.toContain("function escTxt(");
  });

  test("格子图标与导航箭头出自同一个渲染器（风格不会一半一半）", () => {
    const html = renderAll({ cellOverrides: [{ date: "2026-12-25", label: "Christmas", icon: "material:celebration" }] });
    // 两者都走 renderMenuIcon → 同一份 SVG 模板。
    // ⚠️ 判据要**解析注入变量**后比，而不是在整段产物里找裸 `<svg` ——
    // 注入时 `<` 被转义成 \u003c，裸找一定找不到（实测踩过）。
    const m = html.match(/var OVERRIDE_ICON_HTML = (\{.*?\});/);
    const map = new Function(`return ${m![1]}`)() as Record<string, string>;
    const baked = map["2026-12-25"];
    // 格子图标与导航箭头（html 里的 ArrowDropDownIcon）模板特征一致
    expect(baked).toContain('viewBox="0 0 24 24"');
    expect(baked).toContain("fill:currentColor");
    // 导航箭头也在同一份产物里（证明两者共存，且都是 currentColor 跟随文字色）
    expect(html).toMatch(/<svg[^>]*fill:currentColor/);
  });

  /**
   * 回归锁：注入 JSON 的转义曾多一层反斜杠，浏览器把几何解析成字面量文本
   * 「\u003cpath」而不是图形（图标整个不显示）。
   *
   * 判据是**产物级 + 真解析**：把注入的那行抠出来用 JS 解析（等价浏览器做的事），
   * 看内容是不是以 `<svg` 开头。
   * 只断言「产物里出现了那行」抓不到 —— 那行一直在，坏的是里面的反斜杠层数。
   *
   * 注：变量名已从 ICON_PATHS 改成 OVERRIDE_ICON_HTML（复用共享渲染器后不再注入几何表）。
   */
  test("注入的图标 HTML 转义层数正确（浏览器里是真图形，不是字面量文本）", () => {
    const html = renderAll({ cellOverrides: [{ date: "2026-12-25", label: "Christmas", icon: "material:celebration" }] });
    const m = html.match(/var OVERRIDE_ICON_HTML = (\{.*?\});/);
    expect(m, "产物应注入 OVERRIDE_ICON_HTML").toBeTruthy();
    const map = new Function(`return ${m![1]}`)() as Record<string, string>;
    const baked = map["2026-12-25"];
    expect(baked, "该日期应已烘出图标 HTML").toBeTruthy();
    expect(baked.startsWith("<svg"), `烘出的图标应以 <svg 开头，实际 ${JSON.stringify(baked.slice(0, 24))}`).toBe(true);
    // 反向确认：不能把转义序列当正文留在里面
    expect(baked).not.toContain("\\u003c");
  });
});

/* ══════════════════════════════════════════════
 * 10. 「默认日期」改动必须两端同步（曾经只有发布端跟着变）
 * ══════════════════════════════════════════════ */
describe("日历：默认日期与选中态同步", () => {
  test("编辑区面板改默认日期时，选中格一起走", () => {
    expect(SRC.renderer).toContain("setSelectedDate(toDateKey(initial.year, initial.month, initial.day));");
  });

  test("发布端 selectedKey 由三个字段一起决定（与上面那条同源）", () => {
    expect(SRC.codegen).toContain("var selectedKey = ");
    expect(SRC.codegen).toContain("selectedKey = n.getAttribute('data-day');");
  });
});

/* ══════════════════════════════════════════════
 * 5. 面板去 JSON 化：普通用户不该被要求手写数组
 * ══════════════════════════════════════════════ */

describe("日历：面板不暴露 JSON", () => {
  const schema = () => calendarDef().configSchema as unknown as Record<string, unknown>[];
  const fieldOf = (key: string) => schema().find((f) => f.key === key) as Record<string, unknown>;

  test("marks / cellOverrides 都是 list-editor，且没有同名 textarea 重复声明", () => {
    for (const key of ["marks", "cellOverrides"]) {
      const all = schema().filter((f) => f.key === key);
      expect(all, `${key} 只能声明一个字段`).toHaveLength(1);
      expect(all[0].type, `${key} 必须是可视化列表编辑器`).toBe("list-editor");
      expect(String(all[0].label)).not.toContain("JSON");
      expect(String(all[0].help ?? "")).not.toContain("JSON 数组");
    }
  });

  test("快捷添加面板（calendar-override-edit）已下线，类型登记同步删除", () => {
    expect(schema().some((f) => f.type === "calendar-override-edit")).toBe(false);
    expect(fs.existsSync(path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarOverrideEditor.tsx"))).toBe(false);
    expect(SRC.renderer).not.toContain("CalendarOverrideEditor");
  });

  test("itemNormalize 复用 data/tableData 真源：老配置（对象映射 / JSON 串）读得出来", () => {
    for (const key of ["marks", "cellOverrides"]) {
      const f = fieldOf(key);
      const norm = f.itemNormalize as (raw: unknown) => Record<string, unknown>[];
      expect(typeof norm, `${key} 缺 itemNormalize`).toBe("function");
      // 老页面里存的三种形态都必须读得出同一条
      const fromArray = norm([{ date: "2026-12-25", label: "Christmas" }]);
      const fromJson = norm(JSON.stringify([{ date: "2026-12-25", label: "Christmas" }]));
      const fromMap = norm({ "2026-12-25": { label: "Christmas" } });
      const fromMapStr = norm({ "2026-12-25": "Christmas" });
      expect(fromArray).toHaveLength(1);
      expect(fromJson).toEqual(fromArray);
      expect(fromMap).toEqual(fromArray);
      // 对象映射的值是字符串（老配置另一种写法）也必须读出同一条
      expect(fromMapStr).toEqual(fromArray);
    }
  });

  test("子字段覆盖全部能力项，且日期用 date 控件（不用手打 YYYY-MM-DD）", () => {
    const keys = (fieldOf("cellOverrides").itemFields as Array<Record<string, unknown>>).map((f) => f.key);
    for (const k of ["date", "label", "subLabel", "icon", "bgColor", "textColor", "borderColor", "fontSize", "labelFontSize", "iconSize"]) {
      expect(keys, `cellOverrides 少了 ${k}`).toContain(k);
    }
    const dateField = (fieldOf("cellOverrides").itemFields as Array<Record<string, unknown>>).find((f) => f.key === "date")!;
    expect(dateField.type).toBe("date");
  });

  test("图标下拉只列发布端真收录的图标（不给「选了但不生效」的选项）", () => {
    const iconField = (fieldOf("cellOverrides").itemFields as Array<Record<string, unknown>>).find((f) => f.key === "icon")!;
    expect(iconField.type).toBe("icon-picker");
    const opts = iconField.options as Array<{ value: string }>;
    expect(opts.length).toBe(CALENDAR_ICON_NAMES.length);
    for (const o of opts) {
      const name = String(o.value).replace(/^material:/, "");
      expect(CALENDAR_ICON_NAMES, `图标 ${name} 不在发布端收录表里`).toContain(name);
    }
  });

  test("面板写回的数组形态，发布端 normalize 吃得下（零回归：老字符串 / 新数组同产物）", () => {
    const rec = { date: "2026-12-25", label: "Christmas", icon: "material:celebration" };
    const fromArray = stripUid(renderAll({ cellOverrides: [rec] }));
    const fromJson = stripUid(renderAll({ cellOverrides: JSON.stringify([rec]) }));
    expect(fromArray).toBe(fromJson);
    expect(fromArray).toContain("Christmas");
  });

  test("marks 同理：数组形态与 JSON 串形态产物逐字相同", () => {
    const rec = { date: "2026-10-01", label: "Launch", color: "#ff0000" };
    const fromArray = stripUid(renderAll({ marks: [rec] }));
    expect(fromArray).toBe(stripUid(renderAll({ marks: JSON.stringify([rec]) })));
    expect(fromArray).toContain("Launch");
  });
});

/* ══════════════════════════════════════════════
 * 11. 标题「今天完整日期 + 星期」（动态时间展示增强）
 *     严格判 === true，defaultConfig 不预置 → 默认关（老页面零回归）。
 *     复用 render 现取的 new Date()，午夜定时器触发 render 时自动刷新，零新依赖。
 *
 * 断言口径同本文件其他档位：codegen 产物是**运行时 JS 字符串**（DOM 由浏览器执行脚本时
 * 才生成），所以不能断「渲染后的文案字面量」，只能锁**注入变量** + **两端源码同构**。
 * 实际渲染文案已用 headless Chrome 单独验证（zh「今天 10月6日 周二」/ en「Today, October 6」）。
 * ══════════════════════════════════════════════ */
describe("日历：标题今天完整日期 + 星期", () => {
  test("默认（没有 showTodayDate 键）→ 关，注入 SHOW_TODAY_DATE=false（老页面零回归）", () => {
    const html = renderAll({});
    expect(html).toContain("var SHOW_TODAY_DATE = false;");
  });

  test("显式开（zh）→ 注入 true；todayDateLabel 中文模板产出「今天 X月X日 周X」", () => {
    const html = renderAll({ showTodayDate: true, locale: "zh" });
    expect(html).toContain("var SHOW_TODAY_DATE = true;");
    // 函数源码锁中文格式（运行时由 new Date() 现取，午夜定时器重渲染即刷新）
    expect(SRC.codegen).toContain("return '今天 ' + (t.getMonth() + 1) + '月' + t.getDate() + '日 周' + WEEK_LABELS[dow];");
  });

  test("英文档（en）→ todayDateLabel 英文模板产出 Today, Month D", () => {
    const html = renderAll({ showTodayDate: true, locale: "en" });
    expect(html).toContain("var SHOW_TODAY_DATE = true;");
    expect(SRC.codegen).toContain("return 'Today, ' + MONTH_LABELS[t.getMonth()] + ' ' + t.getDate();");
  });

  test("切换档位真的改变产物（防「写了开关但没消费」的假绿）", () => {
    const off = stripUid(renderAll({ showTodayDate: false }));
    const on = stripUid(renderAll({ showTodayDate: true }));
    expect(off).not.toBe(on);
    expect(off).toContain("var SHOW_TODAY_DATE = false;");
    expect(on).toContain("var SHOW_TODAY_DATE = true;");
  });

  test("发布端 todayDateLabel 自包含 + 在标题 nav 区被调用（SHOW_TODAY_DATE 守卫）", () => {
    expect(SRC.codegen).toContain("function todayDateLabel()");
    expect(SRC.codegen).toContain("(SHOW_TODAY_DATE ? '<span");
    expect(SRC.codegen).toContain("todayDateLabel()");
  });

  test("两端同源算法：编辑区 CalendarRenderer 用同一套中文「今天 … 周」/ 英文「Today, …」口径", () => {
    expect(SRC.renderer).toContain("const showTodayDate = config.showTodayDate === true;");
    expect(SRC.renderer).toContain("今天 ${t.getMonth() + 1}月${t.getDate()}日 周${weekShortZh");
    expect(SRC.renderer).toContain("Today, ${monthShortEn");
  });

  test("面板「今天日期」开关挂上（手写的 nav 组，与今天按钮并列）", () => {
    const basic = fs.readFileSync(path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarBasicEditor.tsx"), "utf8");
    expect(basic).toContain('label={i18n.t("editor:CalendarBasicEditor.s_32")}');
    expect(basic).toContain('onChange("showTodayDate", e.target.checked)');
  });
});

describe("日历图标：放开自定义后仍要两端同源且不回归", () => {
  /**
   * 背景：上一轮为了「风格统一」把日历图标锁成 materialOnly（纯 Material），
   * 等于把「自定义图标」这个能力从日历里砍掉了。用户明确指出「我们的图标可以自定义的」。
   *
   * 放开的关键不在面板，而在**两端渲染**：
   * 早期实现无条件给裸名加 `material:` 前缀
   * （`ovr.icon.startsWith("material:") ? ovr.icon : "material:" + ovr.icon`），
   * 于是 `custom-abc` / emoji 会被洗成 `material:custom-abc` / `material:🎉`，
   * 几何表查不到 → 占位圆点。面板能选、发布端不显示，且零报错。
   *
   * 现在判据统一走 `calendarIconValue`（编辑区与发布端**同一个函数**）。
   */

  test("calendarIconValue：裸名补前缀，其余形态原样保留", () => {
    // 老配置存的是裸名 → 必须补前缀（零回归）
    expect(calendarIconValue("star")).toBe("material:star");
    expect(calendarIconValue("  star  ")).toBe("material:star");
    // 已带前缀 → 原样
    expect(calendarIconValue("material:celebration")).toBe("material:celebration");
    // 自定义图标 → 绝不能被洗成 material:custom-xxx（那正是变圆点的根因）
    expect(calendarIconValue("custom-abc")).toBe("custom-abc");
    // emoji / 图片 URL → 原样交给图标管线
    expect(calendarIconValue("🎉")).toBe("🎉");
    expect(calendarIconValue("data:image/svg+xml,%3Csvg/%3E")).toBe("data:image/svg+xml,%3Csvg/%3E");
    expect(calendarIconValue("https://x.com/a.png")).toBe("https://x.com/a.png");
    // 空值
    expect(calendarIconValue("")).toBe("");
    expect(calendarIconValue(undefined)).toBe("");
  });

  test("两端都用 calendarIconValue（不允许某端自己拼前缀）", () => {
    const RENDERER = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/CalendarRenderer.tsx"),
      "utf8",
    );
    const CODEGEN = fs.readFileSync(
      path.resolve(__dirname, "../components/calendar.ts"),
      "utf8",
    );
    expect(RENDERER, "编辑区渲染器必须用共享判据").toContain("calendarIconValue(ovr.icon)");
    expect(CODEGEN, "发布端必须用共享判据").toContain("calendarIconValue(ovr.icon)");
    // 旧的无条件加前缀写法必须已经绝迹
    expect(RENDERER).not.toMatch(/`material:\$\{String\(ovr\.icon\)/);
  });

  test("发布端复用 renderMenuIcon 解析自定义图标（不再自建 data URL 表）", () => {
    const CODEGEN = fs.readFileSync(
      path.resolve(__dirname, "../components/calendar.ts"),
      "utf8",
    );
    // 自定义图标的 data URL 由共享渲染器查 ctx.iconData 拿（编译期），
    // 日历只管把结果烘成 HTML —— 不该自己维护一张 CUSTOM_ICON_DATA 表。
    expect(CODEGEN, "必须调用共享 renderMenuIcon").toContain("renderMenuIcon(val, size, ctx)");
    expect(CODEGEN, "不该再有自建的 custom data URL 表").not.toContain("customIconMap");
    expect(CODEGEN, "不该再有自建的几何表收集").not.toContain("iconPathMap");
  });

  test("diagnose 不再把 custom- / emoji 误报成「会变占位圆点」", () => {
    // 这些形态由图标管线各自解析，拿去比几何表会假警报
    const warns = calendarOverrideDiagnose([
      { date: "2026-12-25", icon: "custom-abc" },
      { date: "2026-12-26", icon: "🎉" },
    ]);
    expect(warns, `不该报 custom/emoji：${warns.join("；")}`).toEqual([]);
    // 但 material 裸名没收录仍要报（那是真的会变圆点）
    const bad = calendarOverrideDiagnose([{ date: "2026-12-25", icon: "no_such_icon_xyz" }]);
    expect(bad.length, "未收录的 material 名仍应报出").toBeGreaterThan(0);
  });
});
