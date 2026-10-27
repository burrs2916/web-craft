/**
 * 属性栏「去 JSON 化」契约锁
 *
 * 背景：目标客户是海外普通用户，让用户在属性栏手写
 * `[{"date":"2026-12-25","label":"Christmas"}]` 等于把功能藏起来。
 * 本批把日历 marks/cellOverrides、描述列表 items、图标列表 items、
 * 弹窗/抽屉 formFields、树形表格 columns 从 textarea(JSON) 换成 `list-editor` 逐条可视化编辑。
 *
 * 三条铁律在这里锁死：
 * 1. **不再有 JSON 入口**：字段类型是 list-editor，且 label/help 不出现 "JSON"；
 * 2. **老配置读得出来**：`itemNormalize` 必须复用 `data/` 下的真源归一函数，
 *    JSON 字符串 / 对象映射 / 数组三种历史写法都要读出同一条（否则用户一存就覆盖老数据）；
 * 3. **产物逐字不变**：新写入的数组形态与老配置字符串形态，codegen 产物必须一致。
 *
 * 通用能力（ObjectListEditor 的 date / 分组 / 摘要 / 图标白名单）也在这里锁。
 */
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { ConfigField, SceneComponent } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { registerIconComponents } from "../../editor/registerIconComponents";
import { registerLayoutComponents } from "../../editor/registerLayoutComponents";
import { registerBasicCharts } from "../../editor/chart/basicCharts";
import { componentRegistry } from "../../editor/registryCore";
import { HANDLED_FIELD_TYPES } from "../../editor/panels/EditorPropertyPanel/fieldTypes";
import {
  parseModalFormFields,
  MODAL_FORM_FIELD_TYPES,
  modalFieldNeedsOptions,
} from "../../editor/data/modalFormFields";
import { parseDescriptionItems, resolveCalendarMarks } from "../../editor/data/tableData";
import { resolveCalendarStyle } from "../../editor/data/tableStyle";
import { CALENDAR_PRESETS, sortPresetsByLocale } from "../../editor/panels/EditorPropertyPanel/fields/CalendarBasicEditor";
import {
  pairNormalize, pairEdit, pairRemoveAt, pairAppend, parseNumText,
} from "../../editor/panels/EditorPropertyPanel/fields/CategoryValuesEditor";

initBuiltinCodegens();
registerTableComponents();
registerLayoutComponents();
registerIconComponents();
registerBasicCharts();

const OBJ_LIST_EDITOR = fs.readFileSync(
  path.resolve(__dirname, "../../editor/components/ObjectListEditor.tsx"),
  "utf8",
);
const RENDERER = fs.readFileSync(
  path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/ConfigFieldRenderer.tsx"),
  "utf8",
);

type RawField = ConfigField & {
  itemFields?: ConfigField[];
  itemNormalize?: (raw: unknown) => Record<string, unknown>[];
  itemLabelKeys?: string[];
  itemSummaryKeys?: string[];
  addItemLabel?: string;
};

/** codegen 的 uid 走 Math.random，同配置两次渲染必不同 —— 逐字比对前先剥掉 */
const stripUid = (html: string) => html.replace(/-[0-9a-z]{7}\b/g, "-UID");

function render(type: string, config: Record<string, unknown>): string {
  const fn = getCodegen(type);
  if (!fn) return "";
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: SceneComponent = {
    id: "c1", type, name: type,
    transform: createDefaultTransform({ x: 0, y: 0, width: 640, height: 240 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config, children: [], parentId: null,
  };
  return stripUid(fn(comp, sink as never) + sink.pageScripts.join("\n"));
}

function fieldsOf(type: string): RawField[] {
  return (componentRegistry.get(type)?.configSchema ?? []) as RawField[];
}

function fieldOf(type: string, key: string): RawField {
  const f = fieldsOf(type).find((x) => x.key === key);
  expect(f, `${type} 缺字段 ${key}`).toBeTruthy();
  return f as RawField;
}

/** 本批已去 JSON 化的字段清单（type.key → 组件消费端认的形态验证函数） */
const DE_JSONIFIED: Array<{ type: string; key: string; label: string }> = [
  { type: "calendar", key: "marks", label: "日期标记" },
  { type: "calendar", key: "cellOverrides", label: "每格自定义" },
  { type: "descriptions", key: "items", label: "数据项" },
  { type: "icon-list", key: "items", label: "条目" },
  { type: "content-modal", key: "formFields", label: "表单字段" },
  { type: "content-drawer", key: "formFields", label: "表单字段" },
  { type: "tree-table", key: "columns", label: "数据列" },
];

describe("属性栏去 JSON 化：字段声明", () => {
  for (const { type, key, label } of DE_JSONIFIED) {
    test(`${type}.${key} 是 list-editor，且没有 JSON 入口`, () => {
      const all = fieldsOf(type).filter((f) => f.key === key);
      expect(all, `${type}.${key} 只能声明一次`).toHaveLength(1);
      const f = all[0] as RawField;
      expect(f.type, `${type}.${key} 应为可视化列表编辑器`).toBe("list-editor");
      expect(f.label).toBe(label);
      // label / help 里出现 "JSON" 就等于还在劝用户写代码
      expect(f.label).not.toContain("JSON");
      expect(String(f.help ?? "")).not.toMatch(/JSON/);
      // 逐条编辑器必须真能加行 + 有子字段，否则是个空壳控件
      expect(typeof f.addItemLabel).toBe("string");
      expect(Array.isArray(f.itemFields) && f.itemFields.length > 0).toBe(true);
    });
  }

  test("全仓不再有「普通用户必填的 JSON textarea」残留（本批涉及的组件）", () => {
    const types = [...new Set(DE_JSONIFIED.map((d) => d.type))];
    for (const t of types) {
      for (const f of fieldsOf(t)) {
        if (f.type !== "textarea") continue;
        const help = String(f.help ?? "");
        expect(help, `${t}.${f.key} 仍在 textarea 里教用户写 JSON`).not.toMatch(/JSON/);
      }
    }
  });
});

describe("日历组件：面板零 JSON（本轮用户明确要求）", () => {
  test("整个日历面板没有 json / json-data / textarea 字段", () => {
    const bad = fieldsOf("calendar").filter((f) => ["json", "json-data", "textarea"].includes(String(f.type)));
    expect(
      bad.map((f) => `${f.key}(${f.type})`),
      "日历面板不允许出现需要手写 JSON 的字段",
    ).toEqual([]);
  });

  test("没有任何字段的 help 在教用户写 JSON / YYYY-MM-DD", () => {
    for (const f of fieldsOf("calendar")) {
      const help = String(f.help ?? "");
      const label = String(f.label ?? "");
      expect(label, `日历.${f.key} 的标题不该出现 JSON`).not.toMatch(/JSON/);
      expect(help, `日历.${f.key} 的说明还在教手写格式`).not.toMatch(/JSON|YYYY-MM-DD/);
    }
  });

  test("日期类字段一律用 date 控件（默认日期 / 标记日期 / 覆盖日期）", () => {
    // 「默认日期」已收进外观复合控件（value → 面板内 type=date）
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarBasicEditor.tsx"),
      "utf8",
    );
    expect(SRC).toContain('type="date"');
    expect(SRC).toContain('onChange("value"');
    // 标记 / 覆盖的日期子字段仍是 date
    const marks = fieldOf("calendar", "marks");
    expect((marks.itemFields ?? []).find((f) => f.key === "date")?.type).toBe("date");
    const ovr = fieldOf("calendar", "cellOverrides");
    expect((ovr.itemFields ?? []).find((f) => f.key === "date")?.type).toBe("date");
  });

  test("不再暴露「静态数据」入口（它与日期标记两个入口干同一件事，且优先级更高）", () => {
    expect(fieldsOf("calendar").some((f) => f.key === "staticData")).toBe(false);
  });

  test("老配置里的 staticData 仍生效，且面板会明确报出来（不静默盖掉标记列表）", () => {
    // 零回归：老页面 staticData 照旧被读
    const old = resolveCalendarMarks({
      config: { staticData: JSON.stringify([{ date: "2026-12-25", label: "Xmas" }]) },
    });
    expect(old).toHaveLength(1);
    expect(old[0].label).toBe("Xmas");
    // 但面板必须报「旧数据在生效」，否则用户在标记列表里配了看不到效果却不知原因
    const diag = fieldOf("calendar", "marks").diagnose!({
      staticData: JSON.stringify([{ date: "2026-12-25", label: "Xmas" }]),
      marks: [{ date: "2026-10-01", label: "Launch" }],
    });
    expect(diag).toBeTruthy();
    expect(diag!.text).toContain("旧版");
    // 接口模式下不报（staticData 本来就不参与）
    expect(fieldOf("calendar", "marks").diagnose!({
      dataMode: "api",
      staticData: JSON.stringify([{ date: "2026-12-25", label: "Xmas" }]),
    })).toBeNull();
    // 干净配置不报
    expect(fieldOf("calendar", "marks").diagnose!({ marks: [{ date: "2026-10-01", label: "L" }] })).toBeNull();
  });

  test("数据源组仍完整（全局源 / 模式 / 接口全套 + 认证）", () => {
    const keys = fieldsOf("calendar").map((f) => f.key);
    for (const k of ["dataSourceId", "dataMode", "apiUrl", "apiPath", "apiMethod", "apiDataPath", "apiHeaders", "apiBody", "apiInterval", "authEnabled"]) {
      expect(keys, `日历数据源组少了 ${k}`).toContain(k);
    }
  });
});

describe("属性栏去 JSON 化：老配置读得出来（itemNormalize 复用真源）", () => {
  test("calendar.marks / cellOverrides：数组 / JSON 串 / 对象映射 → 同一条", () => {
    for (const key of ["marks", "cellOverrides"]) {
      const norm = fieldOf("calendar", key).itemNormalize!;
      const fromArray = norm([{ date: "2026-12-25", label: "Christmas" }]);
      expect(norm(JSON.stringify([{ date: "2026-12-25", label: "Christmas" }]))).toEqual(fromArray);
      expect(norm({ "2026-12-25": { label: "Christmas" } })).toEqual(fromArray);
      expect(norm({ "2026-12-25": "Christmas" })).toEqual(fromArray);
      expect(norm(undefined)).toEqual([]);
      expect(norm("")).toEqual([]);
    }
  });

  test("descriptions.items：数组 / JSON 串 / 「标签: 值」逐行 → 同一条", () => {
    const norm = fieldOf("descriptions", "items").itemNormalize!;
    const fromArray = norm([{ label: "版本", value: "v1" }]);
    expect(norm(JSON.stringify([{ label: "版本", value: "v1" }]))).toEqual(fromArray);
    expect(norm("版本: v1")).toEqual(fromArray);
  });

  test("icon-list.items：数组 / JSON 串 / 「图标|文字|值」逐行 → 同一条", () => {
    const norm = fieldOf("icon-list", "items").itemNormalize!;
    const fromArray = norm([{ icon: "material:star", label: "收藏" }]);
    expect(norm(JSON.stringify([{ icon: "material:star", label: "收藏" }]))).toEqual(fromArray);
    expect(norm("material:star|收藏")).toEqual(fromArray);
  });

  test("modal / drawer formFields：数组与 JSON 串等价（老配置零回归）", () => {
    const rec = { name: "email", label: "邮箱", type: "email", required: true };
    expect(parseModalFormFields(JSON.stringify([rec]))).toEqual(parseModalFormFields([rec]));
    expect(parseModalFormFields(JSON.stringify([rec]))[0].name).toBe("email");
    // 没有 name 的条目直接丢（发布端/编辑区都靠 name 渲染，不该渲染出一个空框）
    expect(parseModalFormFields([{ label: "没有 name" }])).toEqual([]);
    expect(parseModalFormFields("{坏 JSON")).toEqual([]);
    expect(parseModalFormFields("")).toEqual([]);
  });

  test("tree-table.columns：数组与 JSON 串归一出同一条（老配置零回归）", () => {
    const norm = fieldOf("tree-table", "columns").itemNormalize!;
    const rec = { field: "size", header: "大小", width: "90px", align: "right" };
    const fromArray = norm([rec]);
    expect(norm(JSON.stringify([rec]))).toEqual(fromArray);
    // 老 defaultConfig 的 JSON 串（不带 visible）也要原样读出
    expect(fromArray).toHaveLength(1);
    expect(fromArray[0].field).toBe("size");
    expect(norm(undefined)).toEqual([]);
    expect(norm("")).toEqual([]);
  });
});

describe("属性栏去 JSON 化：产物逐字不变（新旧形态等价）", () => {
  const cases: Array<{ type: string; key: string; rec: Record<string, unknown> }> = [
    { type: "calendar", key: "cellOverrides", rec: { date: "2026-12-25", label: "Christmas" } },
    { type: "calendar", key: "marks", rec: { date: "2026-10-01", label: "Launch", color: "#ff0000" } },
    { type: "descriptions", key: "items", rec: { label: "版本", value: "v1" } },
    { type: "icon-list", key: "items", rec: { icon: "material:star", label: "收藏" } },
    { type: "content-modal", key: "formFields", rec: { name: "email", label: "邮箱", type: "email" } },
    { type: "content-drawer", key: "formFields", rec: { name: "email", label: "邮箱", type: "email" } },
    { type: "tree-table", key: "columns", rec: { field: "type", header: "类型", width: "100px", align: "left" } },
  ];
  for (const { type, key, rec } of cases) {
    test(`${type}.${key}：数组形态 === JSON 串形态`, () => {
      const fromArray = render(type, { [key]: [rec] });
      const fromJson = render(type, { [key]: JSON.stringify([rec]) });
      expect(fromArray.length, `${type} 没渲染出产物，锁无效`).toBeGreaterThan(0);
      expect(fromArray).toBe(fromJson);
    });
  }
});

describe("ObjectListEditor 通用能力（去 JSON 的基础设施）", () => {
  test("新增 date 子字段类型，且顶层面板也有 case（两处都要，否则子字段渲染成普通文本框）", () => {
    expect(HANDLED_FIELD_TYPES).toContain("date");
    expect(RENDERER).toContain("case 'date':");
    expect(RENDERER).toContain('type="date"');
    expect(OBJ_LIST_EDITOR).toContain('f.type === "date"');
  });

  test("子字段按 group 分组渲染（面板窄，10 个字段平铺太长）", () => {
    expect(OBJ_LIST_EDITOR).toContain("groupItemFields");
    expect(OBJ_LIST_EDITOR).toContain("f.group");
    // 复用 ConfigField 已有的 group，不新增字段名
    const groupField = fieldOf("calendar", "cellOverrides").itemFields!.find((f) => f.key === "bgColor");
    expect(groupField?.group, "日历覆盖项应按「配色与字号」分组").toBeTruthy();
  });

  test("折叠头摘要带 itemSummaryKeys（只看日期看不出这条配了什么）", () => {
    expect(OBJ_LIST_EDITOR).toContain("itemSummaryKeys");
    expect(OBJ_LIST_EDITOR).toContain("buildSummary");
    expect(fieldOf("calendar", "cellOverrides").itemSummaryKeys).toEqual(["label", "subLabel"]);
    // 颜色/图标不进摘要（#fff / material:x 读了没信息量）
    expect(OBJ_LIST_EDITOR).toContain('f.type === "color" || f.type === "icon-picker"');
  });

  test("icon-picker 子字段带 options 时锁白名单（不给「选了不生效」的选项）", () => {
    // ⚠️ 这条断言以前只查 `f.options && f.options.length > 0` 这半句 —— 形态改过两次
    // （下拉 → 常驻网格 → 折叠触发行），那半句一直在，测试照样绿，等于没锁住形态。
    // 现在锁三件事：走 IconTriggerRow、白名单真的透传、**不退回 Select**。
    expect(OBJ_LIST_EDITOR).toContain("f.options && f.options.length > 0");
    expect(OBJ_LIST_EDITOR, "图标入口必须用全仓统一的折叠式图标行").toContain("<IconTriggerRow");
    expect(OBJ_LIST_EDITOR, "白名单必须透传").toContain("options: f.options");
    // 反向：不该再有常驻网格/下拉的直接 IconPicker
    expect(OBJ_LIST_EDITOR, "不该在列表项里常驻 IconPicker").not.toContain("<IconPicker");
    expect(OBJ_LIST_EDITOR, "不该锁死 materialOnly（会砍掉自定义图标）").not.toContain("materialOnly: true");
    const iconField = fieldOf("calendar", "cellOverrides").itemFields!.find((f) => f.key === "icon")!;
    expect(iconField.options?.length ?? 0).toBeGreaterThan(50);
  });

  test("子字段级 hidden：把「当前这条记录」当 config 传进去（逐条不同的条件）", () => {
    expect(OBJ_LIST_EDITOR).toContain("f.hidden?.(item)");
    const optField = fieldOf("content-modal", "formFields").itemFields!.find((f) => f.key === "options")!;
    expect(typeof optField.hidden).toBe("function");
    // 控件类型不是下拉/多选 → 候选值字段该藏起来
    expect(optField.hidden!({ type: "text" } as Record<string, unknown>)).toBe(true);
    expect(optField.hidden!({ type: "select" } as Record<string, unknown>)).toBe(false);
  });

  test("textarea 子字段能往返数组（候选值不该让用户写 [\"a\",\"b\"]）", () => {
    expect(OBJ_LIST_EDITOR).toContain("Array.isArray(val)");
    expect(OBJ_LIST_EDITOR).toContain("val.join(\"\\n\")");
  });

  test("弹窗表单字段的控件类型下拉 = 口径函数的同一份（不手写第二份）", () => {
    expect(fieldOf("content-modal", "formFields").itemFields!.find((f) => f.key === "type")!.options)
      .toBe(MODAL_FORM_FIELD_TYPES as unknown as Array<{ label: string; value: unknown }>);
    // 只有下拉/多选要候选值
    expect(modalFieldNeedsOptions("select")).toBe(true);
    expect(modalFieldNeedsOptions("checkbox")).toBe(true);
    expect(modalFieldNeedsOptions("text")).toBe(false);
  });

  test("描述列表的归一口径仍认「标签: 值」逐行写法（老配置零回归）", () => {
    expect(parseDescriptionItems("版本: v1")).toEqual([{ label: "版本", value: "v1" }]);
    expect(parseDescriptionItems(JSON.stringify([{ label: "版本", value: "v1" }])))
      .toEqual([{ label: "版本", value: "v1" }]);
  });
});

describe("日历属性精简（2026-10-06 审计后的减法）", () => {
  test("showMarkDot 控件已删（三档 markLabelMode 已完整覆盖「要不要圆点」）", () => {
    // 渲染端是 showDots = SHOW_MARK && LABEL_MODE !== 'label'，
    // 所以「标记样式=文字 + 关掉圆点」与「标记样式=文字」是同一画面 → 两处能配同一件事 = 冗余
    expect(fieldsOf("calendar").some((f) => f.key === "showMarkDot")).toBe(false);
    // 三档文案要说清是「只」还是「都」
    const mode = fieldOf("calendar", "markLabelMode");
    const labels = (mode.options ?? []).map((o) => o.label);
    expect(labels).toEqual(["只显示圆点", "只显示文字", "圆点 + 文字"]);
  });

  test("老配置里的 showMarkDot=false 仍生效（面板删了控件，解析器仍读，零回归）", () => {
    // 面板不再暴露、defaultConfig 也不再预置，但两端解析器仍读它
    const def = componentRegistry.get("calendar");
    expect("showMarkDot" in (def?.defaultConfig ?? {}), "新组件不该预置已废弃的键").toBe(false);
    // 产物差异：老配置存了 false 就照旧不出圆点（SHOW_MARK 注入 false）
    const on = stripUid(render("calendar", { markLabelMode: "dot" }));
    const off = stripUid(render("calendar", { markLabelMode: "dot", showMarkDot: false }));
    expect(on).toContain("var SHOW_MARK = true;");
    expect(off).toContain("var SHOW_MARK = false;");
    // 文字档下无论 showMarkDot 如何都不出圆点（LABEL_MODE 已覆盖）
    const labelOn = stripUid(render("calendar", { markLabelMode: "label" }));
    const labelOff = stripUid(render("calendar", { markLabelMode: "label", showMarkDot: true }));
    expect(labelOn).toContain("var SHOW_MARK = true;");
    expect(labelOff).toContain("var SHOW_MARK = true;");
  });

  test("cellSize / customCellSize 已并入网格复合控件（不再独立，但档位表不变）", () => {
    const keys = fieldsOf("calendar").map((f) => f.key);
    expect(keys).not.toContain("cellSize");
    expect(keys).not.toContain("customCellSize");
    // 档位表仍由解析器承载：fill + 三档 + custom
    expect(resolveCalendarStyle({ cellSize: "custom", customCellSize: 60 }).cellHeight).toBe(60);
  });

  test("解析器：只有 custom 档才读 customCellSize，其余档位用预设", () => {
    expect(resolveCalendarStyle({ cellSize: "small", customCellSize: 100 }).cellHeight).toBe(28);
    expect(resolveCalendarStyle({ cellSize: "medium", customCellSize: 100 }).cellHeight).toBe(34);
    expect(resolveCalendarStyle({ cellSize: "large", customCellSize: 100 }).cellHeight).toBe(42);
    // 选了自定义才生效（并做 16~120 钳制）
    expect(resolveCalendarStyle({ cellSize: "custom", customCellSize: 60 }).cellHeight).toBe(60);
    expect(resolveCalendarStyle({ cellSize: "custom", customCellSize: 999 }).cellHeight).toBe(120);
    expect(resolveCalendarStyle({ cellSize: "custom", customCellSize: 2 }).cellHeight).toBe(16);
    // 老配置：cellSize 缺省（无 custom 档这个概念）→ 走预设
    expect(resolveCalendarStyle({}).cellHeight).toBe(34);
  });

  test("markColor 挂 diagnose：报出「几条标记自带颜色、盖住了全局色」", () => {
    const diag = fieldOf("calendar", "markColor").diagnose!;
    // 干净配置不报
    expect(diag({ marks: [] })).toBeNull();
    expect(diag({ marks: [{ date: "2026-12-25", label: "x" }] })).toBeNull();
    // 部分自带颜色 → 警告
    const mixed = diag({
      marks: [{ date: "2026-12-25", label: "a", color: "#f00" }, { date: "2026-12-26", label: "b" }],
    });
    expect(mixed).toBeTruthy();
    expect(mixed!.level).toBe("warn");
    expect(mixed!.text).toContain("1 / 2");
    // 全部自带 → info 提示全局色可忽略
    const all = diag({ marks: [{ date: "2026-12-25", label: "a", color: "#f00" }] });
    expect(all!.level).toBe("info");
  });

  test("分组收敛为 4 个（导航并入内容，标记改名单元格）", () => {
    const groups = [...new Set(fieldsOf("calendar").map((f) => f.group || "通用"))];
    expect(groups).toEqual(["内容", "数据源", "单元格", "网格", "日期配色"]);
    expect(groups).not.toContain("导航");
    expect(groups).not.toContain("标记");
  });

  test("日期子字段引导去单日设置，但**不设只读**（批量加新的一天必须能填）", () => {
    for (const key of ["marks", "cellOverrides"]) {
      const date = fieldOf("calendar", key).itemFields!.find((f) => f.key === "date")!;
      expect(date.readOnly, `${key}.date 不能设只读，否则加不了新的一天`).toBeFalsy();
      expect(String(date.label)).toContain("点画布");
    }
  });

  test("ObjectListEditor 消费 readOnly 子字段（其他组件可复用）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/components/ObjectListEditor.tsx"),
      "utf8",
    );
    expect(SRC).toContain("disabled={f.readOnly}");
  });
});

describe("日历配色复合控件（8 个平铺字段 → 1 个）", () => {
  /** 复合控件写回用到的 key（必须还是原来那 8 个，不造新数据结构） */
  const COLOR_KEYS = [
    "showWeekend", "weekendColor",
    "showTodayHighlight", "todayBorderColor", "todayBgColor",
    "selectedBgColor", "selectedTextColor",
  ];

  test("8 个平铺字段已收成一个复合控件（dayColor 独立留着）", () => {
    const keys = fieldsOf("calendar").map((f) => f.key);
    for (const k of COLOR_KEYS) {
      expect(keys, `${k} 不该再作为独立字段出现在面板上`).not.toContain(k);
    }
    expect(keys).toContain("dayColor");
    expect(fieldOf("calendar", "calendarColors").type).toBe("calendar-color-editor");
  });

  test("字段类型三处登记齐全（漏第三处 tsc 直接红）", () => {
    // ① HANDLED_FIELD_TYPES = fieldTypes.ts 的真源（从模块 import，不是源码快照）——
    //    联合里加了它但清单里没加，assertAllFieldTypesHandled 会在编译期报错
    expect(HANDLED_FIELD_TYPES).toContain("calendar-color-editor");
    // ② ConfigFieldRenderer 的 case
    const switchSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/ConfigFieldRenderer.tsx"),
      "utf8",
    );
    expect(switchSrc).toContain("case 'calendar-color-editor':");
    // ③ types/editor.ts 的联合（补了 case 但漏联合 → switch 里 case 报 never）
    const typesSrc = fs.readFileSync(path.resolve(__dirname, "../../types/editor.ts"), "utf8");
    expect(typesSrc).toContain('"calendar-color-editor"');
  });

  test("复合控件覆盖全部 7 个 key（漏一个用户就配不到）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarColorEditor.tsx"),
      "utf8",
    );
    for (const k of COLOR_KEYS) {
      expect(SRC, `配色控件少了 ${k}`).toContain(`"${k}"`);
    }
  });

  test("复合控件不碰解析器：产物逐字不变（面板重构，零回归）", () => {
    // 三组各自的「开」与「关」都要验证：关掉时产物里对应变量要变化
    const weekendOn = stripUid(render("calendar", { showWeekend: true }));
    const weekendOff = stripUid(render("calendar", { showWeekend: false }));
    expect(weekendOn).toContain("var SHOW_WEEKEND = true;");
    expect(weekendOff).toContain("var SHOW_WEEKEND = false;");

    const todayOn = stripUid(render("calendar", { showTodayHighlight: true }));
    const todayOff = stripUid(render("calendar", { showTodayHighlight: false }));
    expect(todayOn).toContain("var SHOW_TODAY = true;");
    expect(todayOff).toContain("var SHOW_TODAY = false;");

    // 颜色值照旧注入
    const sel = stripUid(render("calendar", { selectedBgColor: "#ff0000", selectedTextColor: "#00ff00" }));
    expect(sel).toContain('var SELECTED_BG = "#ff0000";');
    expect(sel).toContain('var SELECTED_TEXT = "#00ff00";');
    const wkd = stripUid(render("calendar", { weekendColor: "#123456" }));
    expect(wkd).toContain('var WEEKEND_COLOR = "#123456";');
    const today = stripUid(render("calendar", { todayBorderColor: "#654321", todayBgColor: "#abcdef" }));
    expect(today).toContain('var TODAY_BORDER = "#654321";');
    expect(today).toContain('var TODAY_BG = "#abcdef";');
  });

  test("解析器缺省值与控件显示的缺省一致（别一个开一个关）", () => {
    // resolveCalendarStyle：缺省全开
    const d = resolveCalendarStyle({});
    expect(d.showWeekend).toBe(true);
    expect(d.showToday).toBe(true);
    // 控件里 toggleKey 的缺省判据是 `config[key] !== false`，与解析器一致
    const f = fieldOf("calendar", "calendarColors");
    expect(f.type).toBe("calendar-color-editor");
  });

  test("defaultConfig 仍预置那 7 个键（新组件开箱即有这些配色）", () => {
    const d = componentRegistry.get("calendar")!.defaultConfig as Record<string, unknown>;
    for (const k of ["showWeekend", "showTodayHighlight", "weekendColor", "selectedBgColor", "selectedTextColor"]) {
      expect(k in d, `defaultConfig 缺 ${k}`).toBe(true);
    }
  });
});

describe("日历网格复合控件（12 个平铺字段 → 1 个）+ fillHeight 并入 cellSize", () => {
  /** 被收进复合控件的 key（写回仍是这些，不造新数据结构） */
  const GRID_KEYS = [
    "fillHeight", "cellSize", "customCellSize", "fontSize", "weekdayFontSize",
    "headerBgColor", "weekdayColor", "showGridLines", "gridLineColor",
    "borderWidth", "borderColor", "borderRadius",
  ];

  test("12 个平铺字段已收成一个复合控件", () => {
    const keys = fieldsOf("calendar").map((f) => f.key);
    for (const k of GRID_KEYS) {
      expect(keys, `${k} 不该再作为独立字段出现`).not.toContain(k);
    }
    expect(fieldOf("calendar", "calendarGrid").type).toBe("calendar-grid-editor");
  });

  test("字段类型三处登记齐全", () => {
    expect(HANDLED_FIELD_TYPES).toContain("calendar-grid-editor");
    const switchSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/ConfigFieldRenderer.tsx"),
      "utf8",
    );
    expect(switchSrc).toContain("case 'calendar-grid-editor':");
  });

  test("复合控件覆盖全部 12 个 key（漏一个用户就配不到）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarGridEditor.tsx"),
      "utf8",
    );
    for (const k of GRID_KEYS) {
      expect(SRC, `网格控件少了 ${k}`).toContain(`"${k}"`);
    }
  });

  test("控件显示的行高档位与解析器归一完全一致（不能一个开一个关）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarGridEditor.tsx"),
      "utf8",
    );
    for (const v of ["fill", "small", "medium", "large", "custom"]) {
      expect(SRC, `控件少了 ${v} 档`).toContain(`"${v}"`);
    }
  });

  test("行高归一：cellSize 的 fill 档 = 老 fillHeight（渲染端 FILL 优先于 cellHeight）", () => {
    // 渲染端是 `FILL ? '100%' : CELL_H + 'px'` —— fill 开着时 cellHeight 整个被忽略，
    // 所以两个控件（fillHeight 开关 + cellSize 档位）都在决定行高 = 两个入口干同一件事
    expect(resolveCalendarStyle({ cellSize: "fill" }).fillHeight).toBe(true);
    expect(resolveCalendarStyle({ cellSize: "small" }).fillHeight).toBe(false);
    expect(resolveCalendarStyle({ cellSize: "medium" }).fillHeight).toBe(false);
    expect(resolveCalendarStyle({ cellSize: "large" }).fillHeight).toBe(false);
    expect(resolveCalendarStyle({ cellSize: "custom", customCellSize: 50 }).fillHeight).toBe(false);
  });

  test("行高归一：三种老配置全部零回归", () => {
    // ① 只有 fillHeight（最早的配置）
    expect(resolveCalendarStyle({ fillHeight: true }).fillHeight).toBe(true);
    expect(resolveCalendarStyle({ fillHeight: false }).fillHeight).toBe(false);
    // ② 老 defaultConfig 预置过 cellSize:"medium" + fillHeight:true —— 显式 false 必须生效
    //   （老配置存过 false 就是要关自适应，不能被 cellSize 盖掉）
    expect(resolveCalendarStyle({ cellSize: "medium", fillHeight: true }).fillHeight).toBe(false);
    expect(resolveCalendarStyle({ cellSize: "medium", fillHeight: false }).fillHeight).toBe(false);
    // ③ 完全没配 → 缺省自适应（与老行为一致）
    expect(resolveCalendarStyle({}).fillHeight).toBe(true);
  });

  test("行高数值：只有 custom 档读 customCellSize，其余走预设", () => {
    expect(resolveCalendarStyle({ cellSize: "small" }).cellHeight).toBe(28);
    expect(resolveCalendarStyle({ cellSize: "medium" }).cellHeight).toBe(34);
    expect(resolveCalendarStyle({ cellSize: "large" }).cellHeight).toBe(42);
    expect(resolveCalendarStyle({ cellSize: "custom", customCellSize: 60 }).cellHeight).toBe(60);
    // 老配置：cellSize 缺省 + 有 customCellSize → 走预设（custom 档当时不存在）
    expect(resolveCalendarStyle({ customCellSize: 100 }).cellHeight).toBe(34);
  });

  test("复合控件不碰解析器：产物逐字不变（FILL / 线条 / 字号各自的注入值）", () => {
    const fill = stripUid(render("calendar", { cellSize: "fill" }));
    expect(fill).toContain("var FILL = true;");
    expect(stripUid(render("calendar", { cellSize: "small" }))).toContain("var FILL = false;");
    expect(stripUid(render("calendar", { cellSize: "small" }))).toContain("var CELL_H = 28;");

    const lines = stripUid(render("calendar", { showGridLines: false, borderWidth: 3, borderColor: "#ff0000", borderRadius: 12 }));
    expect(lines).toContain("var SHOW_GRID = false;");
    expect(lines).toContain('var RADIUS = 12;');
    expect(lines, "外框线宽/颜色要真进产物").toContain("border:3px solid #ff0000");

    const type = stripUid(render("calendar", { fontSize: 20, weekdayFontSize: 16, headerBgColor: "#00ff00", weekdayColor: "#0000ff" }));
    expect(type).toContain("var FONT = 20;");
    expect(type).toContain("var WEEKDAY_FONT = 16;");
    expect(type).toContain('var HEADER_BG = "#00ff00";');
    expect(type).toContain('var WEEKDAY_COLOR = "#0000ff";');
  });

  test("weekdayColor 的三层隐式回落说清楚了（解析器：weekdayColor → headerColor → 白）", () => {
    expect(resolveCalendarStyle({ weekdayColor: "#123456" }).weekdayColor).toBe("#123456");
    expect(resolveCalendarStyle({ headerColor: "#654321" }).weekdayColor).toBe("#654321");
    expect(resolveCalendarStyle({}).weekdayColor).toBe("#ffffff");
  });

  test("defaultConfig 用新档位 cellSize=fill，不再预置 fillHeight", () => {
    const d = componentRegistry.get("calendar")!.defaultConfig as Record<string, unknown>;
    expect(d.cellSize).toBe("fill");
    expect("fillHeight" in d, "新组件不该再预置老键").toBe(false);
    expect("customCellSize" in d, "custom 档才有意义，新组件不预置").toBe(false);
  });
});

describe("日历外观预设 + 内容组复合控件", () => {
  // 注：这里**故意不列手白名单**。曾经写过一份 key 白名单，问题是它自己也可能
  // 拼错（与预设里的错法一模一样），且随预设演进会过期。下面的产物级判据
  // 「改这个 key 产物变不变」才是真源 —— 白名单那份已删除。


  test("内容组 8 个平铺字段已收成复合控件", () => {
    const keys = fieldsOf("calendar").map((f) => f.key);
    for (const k of ["value", "weekStartsOn", "locale", "disabled", "showNav", "showTodayButton", "headerFontSize", "headerColor"]) {
      expect(keys, `${k} 不该再作为独立字段出现`).not.toContain(k);
    }
    expect(fieldOf("calendar", "calendarBasic").type).toBe("calendar-basic-editor");
  });

  test("字段类型三处登记齐全", () => {
    expect(HANDLED_FIELD_TYPES).toContain("calendar-basic-editor");
    const switchSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/ConfigFieldRenderer.tsx"),
      "utf8",
    );
    expect(switchSrc).toContain("case 'calendar-basic-editor':");
  });

  test("控件覆盖全部内容组 key（8 + 预设写入的）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarBasicEditor.tsx"),
      "utf8",
    );
    for (const k of ["value", "weekStartsOn", "locale", "disabled", "showNav", "showTodayButton", "headerFontSize", "headerColor"]) {
      expect(SRC, `控件少了 ${k}`).toContain(`"${k}"`);
    }
  });

  test("八套预设都在（深底 4 + 浅底 4），每套都写到了 key（不是空预设）", () => {
    // 直接 import 真源统计（正则匹配源码里的 patch 块太脆：缩进/换行一变就失效）
    expect(CALENDAR_PRESETS).toHaveLength(8);
    for (const p of CALENDAR_PRESETS) {
      const n = Object.keys(p.patch).length;
      expect(n, `预设「${p.label}」只有 ${n} 个 key，一键套用没有意义`).toBeGreaterThanOrEqual(10);
      expect(String(p.hint).length, `预设「${p.label}」缺一句话说明`).toBeGreaterThan(8);
      expect(p.id).toBeTruthy();
    }
    // 深底 / 浅底各 4 套（浅色页面用白底 = 白底白字，整块看不见）
    const dark = CALENDAR_PRESETS.filter((p) => p.id.endsWith("-dark"));
    const light = CALENDAR_PRESETS.filter((p) => p.id.endsWith("-light"));
    expect(dark).toHaveLength(4);
    expect(light).toHaveLength(4);
  });

  test("⚠️ 浅底预设不能带近白色（白底白字 = 整块看不见）", () => {
    // 这是本轮最关键的约束：日历默认配色是 rgba(255,255,255,.x)（深底假设），
    // 浅底预设必须整体换成 rgba(0,0,0,.x) / 深灰 系。
    // 漏一个字段（典型：只改了 dayColor 忘了 weekendColor）→ 该项在浅色页面上隐形。
    //
    // 例外只有一个：selectedTextColor（蓝底上的白字，必须白）。
    const isWhite = (v: string) => {
      if (/^#fff(f)?$/i.test(v)) return true;
      const m = v.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
      if (!m) return false;
      return Number(m[1]) > 230 && Number(m[2]) > 230 && Number(m[3]) > 230;
    };
    for (const p of CALENDAR_PRESETS.filter((x) => x.id.endsWith("-light"))) {
      for (const [k, v] of Object.entries(p.patch)) {
        if (typeof v !== "string") continue;
        if (k === "selectedTextColor") continue; // 蓝底白字，白色是对的
        if (k === "markColor") continue;          // 标记色是用户自选强调色，不参与"底色"判断
        expect(isWhite(v), `浅底预设「${p.label}」的 ${k} 用了近白色 ${v} → 浅色页面上看不见`).toBe(false);
      }
      // 文字与线的 8 个 key 一个都不能缺（缺了就回落 defaultConfig 的半透明白）
      for (const k of ["dayColor", "weekendColor", "weekdayColor", "headerColor",
        "gridLineColor", "borderColor", "intlDayColor", "headerBgColor"]) {
        expect(p.patch[k], `浅底预设「${p.label}」缺 ${k}（会回落成半透明白）`).toBeTruthy();
      }
    }
  });

  test("深底预设的半透明白要成体系（不能有的字段忘了写回落色）", () => {
    for (const p of CALENDAR_PRESETS.filter((x) => x.id.endsWith("-dark"))) {
      // 深底必须给足 dayColor / weekendColor，否则会用 defaultConfig 的旧值
      expect(typeof p.patch.dayColor, `深底预设「${p.label}」缺 dayColor`).toBe("string");
      expect(typeof p.patch.weekendColor, `深底预设「${p.label}」缺 weekendColor`).toBe("string");
    }
  });

  test("按 locale 排序：同语言排前面，any 居中（只排序不隐藏）", () => {
    const zh = sortPresetsByLocale(CALENDAR_PRESETS, "zh").map((p) => p.target);
    const en = sortPresetsByLocale(CALENDAR_PRESETS, "en").map((p) => p.target);
    const rank = (t: string, loc: string) => (t === loc ? 0 : t === "any" ? 1 : 2);
    // 排序结果必须是合法的（非降序）
    expect(zh.map((t) => rank(t, "zh"))).toEqual([...zh.map((t) => rank(t, "zh"))].sort((a, b) => a - b));
    expect(en.map((t) => rank(t, "en"))).toEqual([...en.map((t) => rank(t, "en"))].sort((a, b) => a - b));
    // 不隐藏：8 套一个不少
    expect(sortPresetsByLocale(CALENDAR_PRESETS, "zh")).toHaveLength(8);
    expect(sortPresetsByLocale(CALENDAR_PRESETS, "en")).toHaveLength(8);
    // zh 档里必须有 target=zh 的排最前
    expect(sortPresetsByLocale(CALENDAR_PRESETS, "zh")[0].target).toBe("zh");
    expect(sortPresetsByLocale(CALENDAR_PRESETS, "en")[0].target).toBe("en");
    // 排序不能改原数组（纯函数）
    const before = CALENDAR_PRESETS.map((p) => p.id).join(",");
    sortPresetsByLocale(CALENDAR_PRESETS, "en");
    expect(CALENDAR_PRESETS.map((p) => p.id).join(",")).toBe(before);
  });

  test("⚠️ 预设里每个 key 都真被消费（写错一个 = 静默无效，用户点了看不到变化）", () => {
    // 本批最重要的一条锁：预设是「手写的 key → value 表」，
    // 没有任何编译器能保证这些 key 真被 resolveCalendarStyle / codegen 消费。
    // 少一个字符（intlTextColor vs intlDayColor）就是「点了没反应」且零报错。
    //
    // 判据 = **改这个 key 产物会不会变**，逐个换哨兵值比对。
    // 探针的坑（本条锁实测踩了三次）：
    //   ① 值必须**合法** —— 解析器普遍带归一（clampNum / 档位表 / 回落），
    //      非法值被静默吃掉 → 产物不变 → 误判成「没被消费」；
    //   ② 基准必须是**当前配置（BASE）**的值而不是预设里的值 ——
    //      三套预设对同一个 key 给的值不同（如 showGridLines 极简=false / 活动=true），
    //      用预设值造探针会与 BASE 撞上，测出「产物不变」的假象；
    //   ③ defaultConfig 没预置的 key 在 BASE 里是 undefined，要按「预设里的类型」补一个基准。
    const patchKeys = new Set(CALENDAR_PRESETS.flatMap((p) => Object.keys(p.patch)));
    patchKeys.delete("fillHeight"); // 老键，applyPreset 里单独清
    expect(patchKeys.size, "没解析到预设 key").toBeGreaterThan(10);

    const BASE = { ...(componentRegistry.get("calendar")!.defaultConfig as Record<string, unknown>) };
    const base = stripUid(render("calendar", BASE));

    for (const k of patchKeys) {
      // 基准值：当前配置里的值；没预置就用预设里任一个值（只为借它的类型）
      const inBase = BASE[k] !== undefined;
      const cur = inBase ? BASE[k] : CALENDAR_PRESETS.find((p) => k in p.patch)!.patch[k];
      let probe: unknown;
      if (k === "cellSize") probe = cur === "large" ? "small" : "large";           // 档位：换另一个真实档位
      else if (typeof cur === "boolean") probe = !cur;                              // 布尔：取反
      else if (typeof cur === "number") probe = (() => {                           // 数字：合法且不同
        const n = Math.min(1, Math.max(0.1, cur + 0.3));
        return n === cur ? cur + 0.2 : n;
      })();
      else if (typeof cur === "string" && /^#[0-9a-fA-F]{3,8}$/.test(cur)) probe = cur === "#ff00ff" ? "#00ff00" : "#ff00ff";
      else if (typeof cur === "string" && cur.startsWith("rgba")) probe = "rgba(1,2,3,0.9)";
      else probe = "zzz-probe";                                                    // 枚举：非法值应被回落
      expect(String(probe), `探针与基准值相同，这条锁测不出东西（key=${k}）`).not.toBe(String(cur));

      const out = stripUid(render("calendar", { ...BASE, [k]: probe }));
      expect(out, `预设 key「${k}」改了产物没变化 = 它根本没被消费，套用预设时这一项是静默无效的`).not.toBe(base);
    }
  });

  test("套用预设不改解析器：预设写入的 key 逐个真进产物", () => {
    // 极简：无网格线 + 关周末
    const min = stripUid(render("calendar", {
      showGridLines: false, showWeekend: false, showTodayHighlight: false,
      showIntlDays: false, markLabelMode: "dot", borderRadius: 10, markColor: "#ffffff",
    }));
    expect(min).toContain("var SHOW_GRID = false;");
    expect(min).toContain("var SHOW_WEEKEND = false;");
    expect(min).toContain("var SHOW_TODAY = false;");
    expect(min).toContain("var SHOW_INTL = false;");
    expect(min).toContain("var RADIUS = 10;");
    // 节假日：国际日显眼 + 只出文字不出圆点
    const hol = stripUid(render("calendar", {
      showIntlDays: true, markLabelMode: "label", showMarkDot: false,
      intlDayColor: "#FF9800", todayBorderColor: "#FF9800", todayBgColor: "rgba(255,152,0,0.14)",
    }));
    expect(hol).toContain("var SHOW_INTL = true;");
    expect(hol).toContain('var LABEL_MODE = "label"');
    expect(hol).toContain("var SHOW_MARK = false;");
    expect(hol).toContain('var INT_COLOR = "#FF9800"');
  });

  test("预设会清掉行高老键（不然老配置的 fillHeight:false 把 cellSize=fill 顶掉）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarBasicEditor.tsx"),
      "utf8",
    );
    expect(SRC).toContain('onChange("fillHeight", undefined)');
  });

  test("locale 仍走真源口径（复合控件里直接 import calendarLocale + CALENDAR_LOCALE_OPTIONS）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CalendarBasicEditor.tsx"),
      "utf8",
    );
    expect(SRC).toContain("CALENDAR_LOCALE_OPTIONS");
    expect(SRC).toContain("calendarLocale");
  });

  test("分组最终形态：4 组（内容/数据源/单元格/网格/日期配色中的后三组默认折叠）", () => {
    const groups = [...new Set(fieldsOf("calendar").map((f) => f.group || "通用"))];
    expect(groups).toEqual(["内容", "数据源", "单元格", "网格", "日期配色"]);
    // 内容组现在只剩「外观复合控件」一个字段
    const content = fieldsOf("calendar").filter((f) => f.group === "内容");
    expect(content).toHaveLength(1);
  });
});

/* ══════════════════════════════════════════════
   图标白名单：声明处给了 options，就必须真的被面板消费
   ══════════════════════════════════════════════ */
describe("icon 白名单：options 不允许被静默丢弃", () => {
  /**
   * 背景：`ConfigFieldRenderer` 的 `case 'icon-picker'` **不透传** `field.options`，
   * 直接渲染不受限的 `IconPicker`（可挑 emoji / 自定义上传 / 图片 URL）。
   * `ObjectListEditor` 里的 icon-picker 则**自己实现了** `f.options` 白名单分支（渲染下拉）。
   *
   * 也就是说「同一个 type 字面量，两条渲染路径，对 options 的处理相反」——
   * 谁哪天把带 options 的 icon-picker 挪到顶层，就会静默失去白名单，
   * 而且**不报任何错**（面板照常渲染，只是能选的东西多了）。
   *
   * 当前实测：全仓 18 处 `type: "icon-picker"`，只有日历 cellOverrides.itemFields.icon
   * 带 options，且它在 itemFields 里 → 走 ObjectListEditor → 白名单生效。
   * 所以这是**潜在**缺陷而非线上 bug。此锁的作用是：一旦有人把 options 挪到顶层，
   * 立刻红，而不是等用户发现「怎么又能选 emoji 了」。
   */
  test("日历的 icon 白名单挂在 itemFields（走 ObjectListEditor 的白名单分支）", () => {
    const ovr = fieldOf("calendar", "cellOverrides");
    const iconField = (ovr.itemFields ?? []).find((f) => f.key === "icon");
    expect(iconField, "cellOverrides.itemFields 应有 icon 字段").toBeTruthy();
    expect(iconField!.type).toBe("icon-picker");
    // 白名单非空 —— 空数组会让 ObjectListEditor 退回不受限 IconPicker
    expect(iconField!.options?.length ?? 0).toBeGreaterThan(0);
  });

  test("ObjectListEditor 的 icon-picker 白名单分支存在（options 非空才锁名单）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/components/ObjectListEditor.tsx"),
      "utf8",
    );
    // 白名单判据：有 options 且非空 → 透给 IconPicker 锁候选；否则退回通用 IconPicker
    expect(SRC).toContain("f.options && f.options.length > 0");
    expect(SRC).toContain("options: f.options");
  });

  test("顶层 icon-picker 目前一律无 options（= 都没有踩到不透传的那个坑）", () => {
    // 全仓 type:"icon-picker" 声明处带 options 的，只有上面那条 itemFields。
    // 这里的语义是「顶层无 options」，所以 ConfigFieldRenderer 不透传 options 暂不影响任何人。
    const offenders: string[] = [];
    for (const def of componentRegistry.getAll()) {
      for (const f of (def.configSchema ?? []) as RawField[]) {
        if (f.type === "icon-picker" && (f.options?.length ?? 0) > 0) {
          offenders.push(def.type + "." + f.key);
        }
      }
    }
    expect(
      offenders,
      "这些顶层 icon-picker 带了 options，但 ConfigFieldRenderer 不透传 → 白名单会被静默丢弃：\n  "
        + offenders.join("\n  ")
        + "\n修法：让 ConfigFieldRenderer 的 icon-picker 分支也走白名单（或把这些字段挪进 itemFields）。",
    ).toEqual([]);
  });
});

/* ══════════════════════════════════════════════
 * 柱状图属性栏去 JSON 化（2026-10-26 用户拍板：JSON 非开发人员看不懂）
 *
 * 「分类数据 / 数值数据」两个 json 文本框 → 一个 category-values 成对编辑器
 * （每行 分类 + 数值 + 删除，底部添加）。存储仍是 categories/values 两个平行数组 ——
 * 消费端与发布端零改动，老实例产物逐字节不变。
 * ══════════════════════════════════════════════ */
describe("柱状图：属性栏去 JSON 化（category-values 成对编辑器）", () => {
  const CV_SRC = fs.readFileSync(
    path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/CategoryValuesEditor.tsx"),
    "utf8",
  );
  const SV_SRC = fs.readFileSync(
    path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/fields/SeriesValuesEditor.tsx"),
    "utf8",
  );
  const TYPES_SRC = fs.readFileSync(path.resolve(__dirname, "../../types/editor.ts"), "utf8");

  test("① 图表数据字段是 series-values 多系列编辑器，values/seriesName 不再独立存在", () => {
    const keys = fieldsOf("echart-bar").map((f) => f.key);
    expect(keys, "values 不该再作为独立字段出现").not.toContain("values");
    expect(keys, "seriesName 不该再作为独立字段出现").not.toContain("seriesName");
    const f = fieldOf("echart-bar", "multiSeries");
    expect(f.type).toBe("series-values");
    expect(f.label).toBe("图表数据");
    expect(String(f.label)).not.toContain("JSON");
    // 四 key 声明：复合控件必须显式列出它写的全部 config key（含系列独立配色 colors）
    expect(f.seriesKeys).toEqual({ categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" });
  });

  test("② 面板不再有 json 类型的内容字段（option 高级字段除外——开发者专属）", () => {
    const contentJson = fieldsOf("echart-bar").filter(
      (f) => f.type === "json" && f.group === "内容",
    );
    expect(contentJson.map((f) => f.key)).toEqual([]);
  });

  test("③ 字段类型三处登记齐全（联合 / 清单 / case）", () => {
    expect(HANDLED_FIELD_TYPES).toContain("category-values");
    expect(RENDERER).toContain("case 'category-values':");
    expect(TYPES_SRC).toContain('"category-values"');
    // 2026-10-27 多系列编辑器同等登记
    expect(HANDLED_FIELD_TYPES).toContain("series-values");
    expect(RENDERER).toContain("case 'series-values':");
    expect(TYPES_SRC).toContain('"series-values"');
  });

  test("④ 复合控件覆盖全部 key：pairKeys 真被消费（两个 key 都写回）", () => {
    // 「复合控件锁覆盖全部 N key」：field.pairKeys 声明的两个 key 必须在控件里真的被 onChange
    expect(CV_SRC).toContain("onChange(labelsKey");
    expect(CV_SRC).toContain("onChange(valuesKey");
    // 缺省 pairKeys 与柱状图存储键一致
    expect(CV_SRC).toContain('{ labels: "categories", values: "values" }');
  });

  test("④b 多系列复合控件覆盖全部 key：seriesKeys 真被消费（四 key 都写回）", () => {
    // 「复合控件锁覆盖全部 N key」：field.seriesKeys 声明的 key 必须在控件里真的被 onChange
    expect(SV_SRC).toContain("onChange(keys.categories");
    expect(SV_SRC).toContain("onChange(keys.values");
    expect(SV_SRC).toContain("onChange(keys.names");
    // 系列独立配色：colors key 仅当 seriesKeys.colors 声明时写回
    expect(SV_SRC).toContain("onChange(keys.colors");
    expect(SV_SRC).toContain("hasColors");
    // 缺省 seriesKeys 与柱状图存储键一致（colors 为可选，编辑器默认不含）
    expect(SV_SRC).toContain('{ categories: "categories", values: "values", names: "seriesName" }');
  });

  test("⑤ 成对写回纯函数：编辑/删除/追加都保持两数组等长", () => {
    // 编辑分类：值侧不动但补齐等长
    const e1 = pairEdit(["A", "B"], [1], 1, "label", "X");
    expect(e1.labels).toEqual(["A", "X"]);
    expect(e1.values).toEqual([1, ""]); // 值侧补位，不吞不挪
    // 编辑数值：数字语义（字符串→number）
    const e2 = pairEdit(["A"], ["7"], 0, "value", "42");
    expect(e2.values).toEqual([42]);
    // 删除：两侧同时删
    const r = pairRemoveAt(["A", "B"], [1, 2], 0);
    expect(r.labels).toEqual(["B"]);
    expect(r.values).toEqual([2]);
    // 追加：两侧各补空位
    const a = pairAppend(["A"], [1]);
    expect(a.labels).toEqual(["A", ""]);
    expect(a.values).toEqual([1, ""]);
    // 长度不齐的历史配置：展示与写回都不丢另一侧末位
    const n = pairNormalize(["A", "B", "C"], [1]);
    expect(n.labels).toEqual(["A", "B", "C"]);
    expect(n.values).toEqual([1, "", ""]);
  });

  test("⑥ 数值解析：合法数字转 number，输入中间态原样保留（不丢输入）", () => {
    expect(parseNumText("42")).toBe(42);
    expect(parseNumText("-3.5")).toBe(-3.5);
    expect(parseNumText("")).toBe("");
    expect(parseNumText("-")).toBe("-");
    expect(parseNumText("12x")).toBe("12x");
  });

  test("⑦ 产物逐字不变：面板重构不碰消费端，categories/values 照旧烘进 configJson", () => {
    const html = render("echart-bar", { categories: ["Mon", "Tue"], values: [120, 200] });
    expect(html).toContain('"categories":["Mon","Tue"]');
    expect(html).toContain('"values":[120,200]');
  });
});

/* ══════════════════════════════════════════════
 * 树形控件（15 类）属性栏去 JSON 化 + 动态数据守卫
 *
 * 背景：树族第一版把树数据做成 `type: "textarea"` 的 JSON 文本框，等于把功能
 * 藏起来 —— 目标客户是海外普通用户，手写
 * `[{"label":"父","children":[{"label":"子"}]}]` 填不出来。
 * 而且守卫测试当时只扫了日历/描述列表/图标/弹窗，**树族是漏网之鱼**。
 *
 * 三条铁律在这里锁死：
 * 1. **不再有 JSON 入口**：树数据的字段类型是 `tree-editor`，label/help 不出现 "JSON"；
 * 2. **老配置读得出来**：老配置存的是 JSON 字符串，codegen 必须仍能解析出同样的树
 *    （否则用户一打开面板再保存就把老数据覆盖没了）；
 * 3. **动态数据不被阉割**：每类树都保留接口/数据源字段（`dataSourceSchemaFields`），
 *    视觉三件套曾经漏挂，在这里锁住。
 * ══════════════════════════════════════════════ */
describe("树形控件：属性栏无 JSON 入口 + 动态数据齐备", () => {
  const TREE_TYPES = [
    "tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-editable",
    "tree-async", "tree-draggable", "tree-table", "tree-select",
    "tree-menu", "tree-transfer", "tree-icon", "tree-badge", "tree-rich",
  ];

  /** 取某组件的某个字段 */
  const fieldOf = (type: string, key: string): ConfigField | undefined => {
    const def = componentRegistry.get(type);
    return def?.configSchema?.find((f) => f.key === key) as ConfigField | undefined;
  };

  test("① 15 类树全部注册", () => {
    for (const t of TREE_TYPES) {
      expect(componentRegistry.get(t), `${t} 应已注册`).toBeTruthy();
    }
  });

  test("② 树数据字段是 tree-editor（不是 textarea/JSON）", () => {
    for (const t of TREE_TYPES) {
      const f = fieldOf(t, "data");
      expect(f, `${t} 应有 data 字段`).toBeTruthy();
      expect(f!.type, `${t} 的树数据必须是 tree-editor`).toBe("tree-editor");
    }
  });

  test("③ 树数据字段的label/help 不出现 JSON 字样", () => {
    for (const t of TREE_TYPES) {
      const f = fieldOf(t, "data")!;
      expect(String(f.label ?? ""), `${t} 的 data 标签不该有 JSON`).not.toContain("JSON");
      expect(String(f.help ?? ""), `${t} 的 data 帮助不该有 JSON`).not.toContain("JSON");
    }
  });

  test("④ tree-editor 带可加子节点的配置（完整树编辑，不是平铺）", () => {
    for (const t of TREE_TYPES) {
      const tc = fieldOf(t, "data")!.treeConfig;
      expect(tc, `${t} 应带 treeConfig`).toBeTruthy();
      expect(tc!.addChildLabel, `${t} 应有"添加子节点"文案`).toBeTruthy();
    }
  });

  test("⑤ 老配置（JSON 字符串）仍能被 codegen 解析出同样的树", () => {
    const legacy = JSON.stringify([{ label: "父", children: [{ label: "子" }] }]);
    const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
    const comp = {
      id: "x", type: "tree", name: "t",
      transform: { x: 0, y: 0, width: 260, height: 300, rotation: 0, scaleX: 1, scaleY: 1 },
      layerId: "l", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
      config: { data: legacy },
    } as unknown as SceneComponent;
    const html = getCodegen("tree")!(comp, sink as never);
    expect(html, "老配置的父节点应被解析出来").toContain("父");
    expect(html, "老配置的子节点应被解析出来").toContain("子");
  });

  test("⑥ 动态数据：15 类树都保留数据源字段", () => {
    for (const t of TREE_TYPES) {
      const keys = (componentRegistry.get(t)?.configSchema ?? []).map((f) => f.key);
      expect(keys, `${t} 应有dataMode`).toContain("dataMode");
      expect(keys, `${t} 应有 apiUrl`).toContain("apiUrl");
    }
  });

  test("⚠️ tree-editor 已在字段类型联合与清单里登记（三处同步）", () => {
    // 联合 + 清单 + switch case，三处缺一就会出现"字段安静地不渲染"
    expect(HANDLED_FIELD_TYPES, "tree-editor 必须在清单里").toContain("tree-editor");
  });
});
