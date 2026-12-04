/**
 * 面板/Agent/反推三端共用的 **字段值级校验口径** —— 单一事实源。
 *
 * 为什么必须独立成模块：键白名单只能拦「键名不存在」，拦不住「键存在但值非法」。
 * 此前 Agent 写路径（gateConfig）与反推闸门（validateProposal）对值零校验 ——
 * number 字段写 "abc"、select 写越 options 值一律静默入库，编辑器/发布端行为未定义。
 * 三端一旦各写一份判定必然漂移（本项目已在下拉解析、圆角倍数上真实发生过），故收口。
 *
 * 设计哲学与 fieldDiagnose 一致：**宁漏报不误报** ——
 * 只对声明明确的字段形态出手：
 * - `number`：数值或可解析数值串；越界按面板语义夹取进 [min,max]（diagnoseNumberValue
 *   承诺"离开输入框会被夹取"，这里兑现同一行为，不拒绝）；
 * - `toggle`：布尔；
 * - `color`：字符串；只对 `#` / `rgb()` 形态做语法校验 —— 命名色/渐变/transparent/none
 *   放行（实测 39 个合法默认值是这些形态，逐个误报等于把闸门变成墙壁）；
 * - `select`：仅当字段声明了**静态 options** 且非 editable 非 dynamicOptions 时才裁决成员资格；
 *   等值不同型（16 vs "16"）归一成选项原值，与面板行为一致；
 * - 其余类型（text/textarea/json/list-editor/复合键/图表映射键）：无可靠声明，不猜，放行。
 * - `undefined`：清空 = 未设置语义，放行（消费端 `?? 默认值` 回退）。
 */

import i18n from "../../core/i18n";
import { parseColor } from "./colorValue";

/** 值级校验所需的字段最小视图（宿主按此结构透传，不带函数） */
export interface FieldValueRuleInput {
  type?: string;
  /** select 的静态候选（runtime dynamicOptions 不在此列） */
  options?: Array<{ value: unknown; label?: unknown }>;
  min?: number;
  max?: number;
  /** 自由输入型 select（如级联「默认选中路径」）—— 候选是提示不是约束 */
  editable?: boolean;
  /** 候选由 config 运行时计算的字段（如内容面板 panes）—— 静态 options 不完整 */
  dynamicOptions?: boolean;
  /** 面板虚拟键：没有消费点，写它无效 */
  virtual?: boolean;
}

export type FieldValueVerdict =
  | { action: "accept" }
  | { action: "coerce"; value: unknown; reason: string; clamped?: boolean }
  | { action: "drop"; reason: string };

// 合法 CSS hex 只有 3/4/6/8 位（#rgb / #rgba / #rrggbb / #rrggbbaa）；
// 5 位、7 位是浏览器不认的死色，同样拦下
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function judgeFieldValue(field: FieldValueRuleInput | undefined, value: unknown): FieldValueVerdict {
  // 清空 = 未设置：消费端 `?? 默认值` 回退，不属于值类型问题
  if (value === undefined) return { action: "accept" };
  // 无字段声明（复合配对键 / chartMap* / 展开键表里没有 schema 对应项）→ 不猜，放行
  if (!field) return { action: "accept" };
  if (field.virtual) {
    return { action: "drop", reason: i18n.t("editor:fieldValueGate.reason_1") };
  }

  if (field.type === "number") {
    let n: number | null = null;
    let fromString = false;
    if (typeof value === "number" && Number.isFinite(value)) n = value;
    else if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      // 数值串按渲染器的 Number() 容差归一，不当作非法
      n = Number(value);
      fromString = true;
    }
    if (n === null) {
      return { action: "drop", reason: i18n.t(`editor:fieldValueGate.t_2`, { p0: JSON.stringify(value) ?? String(value) }) };
    }
    const min = typeof field.min === "number" ? field.min : -Infinity;
    const max = typeof field.max === "number" ? field.max : Infinity;
    if (n < min || n > max) {
      return {
        action: "coerce",
        value: Math.min(max, Math.max(min, n)),
        clamped: true,
        reason: i18n.t(`editor:fieldValueGate.t_3`, { p0: field.min ?? "-∞", p1: field.max ?? "+∞" }),
      };
    }
    // 数值串在范围内也归一成数值（面板提交 Number() 后落库，Agent 写路径保持同一形状）
    if (fromString) {
      return { action: "coerce", value: n, reason: i18n.t("editor:fieldValueGate.reason_4") };
    }
    return { action: "accept" };
  }

  if (field.type === "toggle") {
    if (typeof value !== "boolean") {
      return { action: "drop", reason: i18n.t(`editor:fieldValueGate.t_5`, { p0: JSON.stringify(value) ?? String(value) }) };
    }
    return { action: "accept" };
  }

  if (field.type === "color") {
    if (typeof value !== "string") {
      return { action: "drop", reason: i18n.t(`editor:fieldValueGate.t_6`, { p0: JSON.stringify(value) ?? String(value) }) };
    }
    const v = value.trim();
    if (v.startsWith("#") && !HEX_COLOR_RE.test(v)) {
      return { action: "drop", reason: i18n.t(`editor:fieldValueGate.t_7`, { p0: v }) };
    }
    if ((v.startsWith("rgb") || v.startsWith("rgba")) && parseColor(v) === null) {
      return { action: "drop", reason: i18n.t(`editor:fieldValueGate.t_8`, { p0: v }) };
    }
    // 命名色 / 渐变 / transparent / none：合法形态，放行（宁漏报不误报）
    return { action: "accept" };
  }

  if (field.type === "select") {
    const opts = Array.isArray(field.options) ? field.options : [];
    // editable（如级联「默认选中路径」）/ dynamicOptions（候选随 config 运行时计算）
    // 的 select 是自由输入语义，静态 options 不是完整约束 → 放行
    if (opts.length === 0 || field.editable || field.dynamicOptions) return { action: "accept" };
    if (opts.some((o) => o.value === value)) return { action: "accept" };
    // 值等价不同型（16 vs "16"）→ 归一成选项原值，与面板写入行为逐字一致
    const loose = opts.find((o) => String(o.value) === String(value));
    if (loose) {
      return { action: "coerce", value: loose.value, reason: i18n.t("editor:fieldValueGate.reason_9") };
    }
    const shown = opts.map((o) => String(o.value)).slice(0, 8).join(" / ");
    return { action: "drop", reason: i18n.t(`editor:fieldValueGate.t_10`, { p0: shown, p1: opts.length > 8 ? " …" : "", p2: JSON.stringify(value) ?? String(value) }) };
  }

  // 其余类型：无可靠静态声明，不猜
  return { action: "accept" };
}
