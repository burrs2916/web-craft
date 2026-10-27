/**
 * 日历标记/交互契约锁（calendar · markLabelMode / showTodayButton / wc:date-select）
 *
 * 背景：日历此前有三处「面板骗人 / 静默截断 / 无对外事件」——
 * 1. marks 的 label 两端都不渲染（配了看不见）→ markLabelMode 三档（dot/label/both）；
 * 2. 每格静默截断到 3 个标记 → marks 字段挂 diagnose warn；
 * 3. 选中日期是纯内部状态 → 派发冒泡的 wc:date-select（detail 带 date，两端同构）。
 * 另加「今天」按钮（showTodayButton：defaultConfig 预置 true + 消费点判 === true
 * → 新组件开箱即有、老配置零回归）。
 *
 * 断言口径：发布端日历是运行时 JS 渲染（所有分支源码恒在产物里），所以档位差异
 * 只能锁 **注入变量**（var LABEL_MODE = "dot";）与 **两端源码**，别断 HTML 字面量。
 */
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { componentRegistry } from "../../editor/registryCore";
import { normalizeCalendarMarks, maxMarksPerDate } from "../../editor/data/tableData";

initBuiltinCodegens();
registerTableComponents();

const SRC = {
  codegen: fs.readFileSync(path.resolve(__dirname, "../components/calendar.ts"), "utf8"),
  renderer: fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/CalendarRenderer.tsx"), "utf8"),
  iconResolver: fs.readFileSync(path.resolve(__dirname, "../../editor/plugins/IconResolver.ts"), "utf8"),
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

const calendarDef = () => {
  const def = componentRegistry.get("calendar");
  if (!def) throw new Error("calendar 未注册");
  return def;
};

/* ══════════════════════════════════════════════
 * 1. 口径函数：maxMarksPerDate（截断诊断唯一真源）
 * ══════════════════════════════════════════════ */

describe("日历：maxMarksPerDate 口径", () => {
  test("空标记 → 0", () => {
    expect(maxMarksPerDate([])).toBe(0);
  });

  test("同日 4 条 → 4（触发截断）", () => {
    const marks = normalizeCalendarMarks([
      { date: "2026-09-20", label: "a" },
      { date: "2026-09-20", label: "b" },
      { date: "2026-09-20", label: "c" },
      { date: "2026-09-20", label: "d" },
    ]);
    expect(marks.length).toBe(4);
    expect(maxMarksPerDate(marks)).toBe(4);
  });

  test("分散日期 → 1", () => {
    const marks = normalizeCalendarMarks([
      { date: "2026-09-20" },
      { date: "2026-09-21" },
      { date: "2026-09-22" },
    ]);
    expect(maxMarksPerDate(marks)).toBe(1);
  });

  test("对象形态 {date: label} 也走同一口径", () => {
    const marks = normalizeCalendarMarks({ "2026-09-20": "x", "2026-10-01": "y" });
    expect(marks.length).toBe(2);
    expect(maxMarksPerDate(marks)).toBe(1);
  });
});

/* ══════════════════════════════════════════════
 * 2. 面板：marks diagnose（静默截断要说出来）
 * ══════════════════════════════════════════════ */

describe("日历：marks 截断 diagnose", () => {
  const marksField = () => {
    const f = (calendarDef().configSchema ?? []).find((x) => x.key === "marks") as
      | { diagnose?: (c: Record<string, unknown>) => { level: string; text: string; detail?: string } | null }
      | undefined;
    if (!f?.diagnose) throw new Error("marks 字段未挂 diagnose");
    return f;
  };

  test("单日 >3 条 → warn（不许静默截断）", () => {
    const d = marksField().diagnose!({
      marks: JSON.stringify([
        { date: "2026-09-20", label: "a" },
        { date: "2026-09-20", label: "b" },
        { date: "2026-09-20", label: "c" },
        { date: "2026-09-20", label: "d" },
      ]),
    });
    expect(d).not.toBeNull();
    expect(d!.level).toBe("warn");
    expect(d!.text).toContain("4");
  });

  test("≤3 条 / 空数据 → 不打扰", () => {
    expect(marksField().diagnose!({ marks: JSON.stringify([{ date: "2026-09-20" }, { date: "2026-09-20" }, { date: "2026-09-20" }]) })).toBeNull();
    expect(marksField().diagnose!({ marks: "" })).toBeNull();
  });
});

/* ══════════════════════════════════════════════
 * 3. markLabelMode 三档（注入变量是档位唯一可见证据）
 * ══════════════════════════════════════════════ */

describe("日历：markLabelMode 档位契约", () => {
  test("面板有 select 三档且 defaultConfig 预置 dot（零回归）", () => {
    const f = (calendarDef().configSchema ?? []).find((x) => x.key === "markLabelMode") as
      | { options?: Array<{ label: string; value: string }> }
      | undefined;
    expect(f?.options?.map((o) => o.value)).toEqual(["dot", "label", "both"]);
    expect((calendarDef().defaultConfig as Record<string, unknown>).markLabelMode).toBe("dot");
  });

  test("老配置（无 markLabelMode 键）→ 注入 dot（老行为 = 只画圆点）", () => {
    const product = renderAll({ marks: JSON.stringify([{ date: "2026-09-20", label: "发布会" }]) });
    expect(product).toContain('var LABEL_MODE = "dot";');
  });

  test("label / both 档 → 注入对应档位", () => {
    expect(renderAll({ markLabelMode: "label" })).toContain('var LABEL_MODE = "label";');
    expect(renderAll({ markLabelMode: "both" })).toContain('var LABEL_MODE = "both";');
  });

  test("label 文本两端都进渲染路径（源码级：编辑区 JSX + 发布端 esc 转义）", () => {
    expect(SRC.renderer).toContain("showMarkLabel");
    expect(SRC.codegen).toContain("LABEL_MODE === 'label'");
    // 本轮统一单元格提示文字后，发布端只认一个 labelText（自定义 > 标记 > 国际重点日），
    // 标记文字必须真的参与它的取值链，否则这个开关就是空壳
    expect(SRC.codegen).toContain("var labelText = ''");
    expect(SRC.codegen).toContain("else if (lm) labelText = lm.label;");
    expect(SRC.codegen).toContain("esc(labelText)");
  });
});

/* ══════════════════════════════════════════════
 * 4. showTodayButton（预置 true + 消费判 === true）
 * ══════════════════════════════════════════════ */

describe("日历：今天按钮契约", () => {
  test("defaultConfig 预置 true（新组件开箱即有）", () => {
    expect((calendarDef().defaultConfig as Record<string, unknown>).showTodayButton).toBe(true);
  });

  test("老配置（无 showTodayButton 键）→ TODAY_BTN=false（老页面零回归）", () => {
    expect(renderAll({})).toContain("var TODAY_BTN = false;");
  });

  test("showTodayButton:true → 注入 true + 两端都渲染「今天」", () => {
    const product = renderAll({ showTodayButton: true });
    expect(product).toContain("var TODAY_BTN = true;");
    expect(SRC.renderer).toContain("showTodayButton");
    expect(SRC.codegen).toContain("data-today");
  });
});

/* ══════════════════════════════════════════════
 * 5. wc:date-select 事件（两端同构 + 冒泡）
 * ══════════════════════════════════════════════ */

describe("日历：wc:date-select 事件契约", () => {
  test("两端源码都派发 wc:date-select，detail 带 date", () => {
    for (const [name, src] of [["编辑区", SRC.renderer], ["发布端", SRC.codegen]] as const) {
      expect(src.includes('"wc:date-select"') || src.includes("'wc:date-select'")).toBe(true);
      expect(src.includes("bubbles: true") || src.includes("bubbles: true")).toBe(true);
      expect(src).toContain("date:");
      void name;
    }
  });

  test("发布端派发必须赶在 render() 之前（innerHTML 重建会断冒泡链）", () => {
    // 选中逻辑收在 selectCell 里（鼠标点击与键盘 Enter/Space 共用同一条路径），
    // 锁的意图是「派发先于重建」，而不是「派发粘在 bind 里面」——
    // 挪进 selectCell 后仍必须保持 dispatch → render() 的顺序。
    const selIdx = SRC.codegen.indexOf("function selectCell");
    const dispatchIdx = SRC.codegen.indexOf("wc:date-select");
    const renderCallIdx = SRC.codegen.indexOf("render();", dispatchIdx);
    expect(selIdx).toBeGreaterThan(0);
    expect(dispatchIdx).toBeGreaterThan(selIdx);
    expect(renderCallIdx).toBeGreaterThan(dispatchIdx);
    // 点击与键盘都走这条路径，别出现两套各派各的
    expect(SRC.codegen).toContain("selectCell(n)");
    expect(SRC.codegen).toContain("selectCell(t)");
  });
});

/* ══════════════════════════════════════════════
 * 6. 脚本安全：marks JSON 串进 <script> 必须 \u003c
 * ══════════════════════════════════════════════ */

describe("日历：脚本注入安全", () => {
  test("label 含 < 时 JSON 以 \\u003c 形态进脚本（防 </script> 截断）", () => {
    const product = renderAll({ marks: JSON.stringify([{ date: "2026-09-20", label: "<b>x</b>" }]) });
    expect(product).toContain("\\u003c");
  });
});

/* ══════════════════════════════════════════════
 * 7. 两端一致性：分割线不双拼 + 导航 chevron 同源
 * ══════════════════════════════════════════════ */

describe("日历：两端一致性", () => {
  test("发布端产物禁止 '1px solid 1px solid' 双拼（曾致分割线整体失效）", () => {
    for (const gridOn of [true, false]) {
      const product = renderAll({ showGridLines: gridOn });
      expect(product).not.toContain("1px solid 1px solid");
    }
  });

  test("编辑区 chevron 必须命中 LIGATURE_MAP（未映射会 fallback 成 widgets 拼图图标）", () => {
    expect(SRC.iconResolver).toContain("chevron_left: ChevronLeftIcon");
    expect(SRC.iconResolver).toContain("chevron_right: ChevronRightIcon");
  });

  test("CalendarRenderer 不许把颜色传进 resolveIcon 的 fallback 位（签名误用史）", () => {
    expect(SRC.renderer).toContain('resolveIcon("material:chevron_left", "chevron_left", 18)');
    expect(SRC.renderer).toContain('resolveIcon("material:chevron_right", "chevron_right", 18)');
    expect(SRC.renderer).not.toContain('resolveIcon("material:chevron_left", s.headerColor');
    expect(SRC.renderer).not.toContain('resolveIcon("material:chevron_right", s.headerColor');
  });

  test("外框两端同源：编辑区与发布端都只读 resolveCalendarStyle 的 borderWidth/borderColor", () => {
    expect(SRC.renderer).toContain("s.borderWidth");
    expect(SRC.renderer).toContain("s.borderColor");
    expect(SRC.codegen).toContain("s.borderWidth");
    expect(SRC.codegen).toContain("s.borderColor");
  });

  test("defaultConfig 与解析器缺省都是 1px 外框（老实例没这个键也能看见框）", () => {
    const dc = calendarDef().defaultConfig as Record<string, unknown>;
    expect(dc.borderWidth).toBe(1);
    expect(typeof dc.borderColor).toBe("string");
    // 老实例 config 无 borderWidth → 解析器缺省兜住，仍出框
    expect(renderAll({})).toMatch(/border:1px solid/);
    expect(renderAll({ borderWidth: 0 })).toContain("border:none");
    expect(renderAll({ borderWidth: 3 })).toMatch(/border:3px solid/);
  });
});
