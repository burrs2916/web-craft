/**
 * 字段值级校验口径（fieldValueGate.ts）回归锁（2026-11-19）。
 *
 * 锁的是什么：键白名单只拦「键名不存在」，拦不住「键存在但值非法」——
 * Agent 写路径（gateConfig）与反推闸门（validateProposal）共用 judgeFieldValue
 * 单一裁决口径。本文件锁裁决规则的形状；三端接入各自的行为锁分别在
 * executor.test.ts（Agent API）与 validateProposal.test.ts（反推 Stage3）。
 *
 * 设计哲学（与 fieldDiagnose 一致）：宁漏报不误报 —— 只对声明明确的字段形态出手，
 * 无 schema/复合键/图表映射键不猜放行；清空（undefined）= 未设置语义，恒放行。
 */
import { describe, test, expect } from "vitest";

import { judgeFieldValue, type FieldValueRuleInput } from "../data/fieldValueGate";

const num = (over: Partial<FieldValueRuleInput> = {}): FieldValueRuleInput => ({
  type: "number",
  ...over,
});

describe("judgeFieldValue：通用裁决（undefined / 无声明 / virtual）", () => {
  test("undefined = 清空未设置语义，恒放行（消费端 ?? 默认值回退）", () => {
    expect(judgeFieldValue(num({ min: 0, max: 1 }), undefined)).toEqual({ action: "accept" });
    expect(judgeFieldValue(undefined, undefined)).toEqual({ action: "accept" });
  });

  test("无字段声明（复合配对键 / chartMap* 展开键）→ 不猜，放行", () => {
    expect(judgeFieldValue(undefined, "anything")).toEqual({ action: "accept" });
    expect(judgeFieldValue(undefined, { deep: { nest: 1 } })).toEqual({ action: "accept" });
  });

  test("virtual 字段丢弃（面板虚拟键没有消费点）", () => {
    const v = judgeFieldValue({ type: "number", virtual: true }, 12);
    expect(v.action).toBe("drop");
    if (v.action === "drop") expect(v.reason).toContain("virtual");
  });
});

describe("judgeFieldValue：number", () => {
  test("有限数值放行", () => {
    expect(judgeFieldValue(num(), 16)).toEqual({ action: "accept" });
    expect(judgeFieldValue(num(), -5.5)).toEqual({ action: "accept" });
    expect(judgeFieldValue(num(), 0)).toEqual({ action: "accept" });
  });

  test("数值串按渲染器 Number() 容差归一为数值（与面板提交行为一致）", () => {
    expect(judgeFieldValue(num(), "16")).toEqual({
      action: "coerce",
      value: 16,
      reason: expect.stringContaining("归一"),
    });
    expect(judgeFieldValue(num(), " 1.5 ")).toMatchObject({ action: "coerce", value: 1.5 });
    expect(judgeFieldValue(num(), "1e3")).toMatchObject({ action: "coerce", value: 1000 });
  });

  test("非数值（含空串/NaN/Infinity/对象）丢弃", () => {
    for (const bad of ["abc", "", "  ", Number.NaN, Number.POSITIVE_INFINITY, { a: 1 }, ["16"], true]) {
      const v = judgeFieldValue(num(), bad);
      expect(v.action).toBe("drop");
      if (v.action === "drop") expect(v.reason).toContain("number 字段要求数值");
    }
  });

  test("越界夹取进 [min,max]（与面板失焦行为一致，不拒绝）", () => {
    const v = judgeFieldValue(num({ min: 10, max: 30 }), 99);
    expect(v).toEqual({ action: "coerce", value: 30, clamped: true, reason: expect.stringContaining("[10, 30]") });
    expect(judgeFieldValue(num({ min: 10, max: 30 }), 5)).toMatchObject({ action: "coerce", value: 10 });
    // 数值串越界同样夹取
    expect(judgeFieldValue(num({ min: 10, max: 30 }), "5")).toMatchObject({ action: "coerce", value: 10 });
  });

  test("只有单边边界时按另一边无穷夹取", () => {
    expect(judgeFieldValue(num({ min: 0 }), -1)).toMatchObject({ action: "coerce", value: 0 });
    expect(judgeFieldValue(num({ max: 100 }), 200)).toMatchObject({ action: "coerce", value: 100 });
  });
});

describe("judgeFieldValue：toggle", () => {
  test("布尔放行，非布尔丢弃", () => {
    expect(judgeFieldValue({ type: "toggle" }, true)).toEqual({ action: "accept" });
    expect(judgeFieldValue({ type: "toggle" }, false)).toEqual({ action: "accept" });
    expect(judgeFieldValue({ type: "toggle" }, "true").action).toBe("drop");
    expect(judgeFieldValue({ type: "toggle" }, 1).action).toBe("drop");
  });
});

describe("judgeFieldValue：color", () => {
  test("hex / 命名色 / 渐变 / transparent / none 放行（宁漏报不误报）", () => {
    for (const ok of ["#fff", "#FFFFFF", "#ffffff80", "#ffaa00", "red", "transparent", "none", "linear-gradient(90deg, #a, #b)"]) {
      expect(judgeFieldValue({ type: "color" }, ok)).toEqual({ action: "accept" });
    }
  });

  test("非法 hex 丢弃", () => {
    for (const bad of ["#", "#ff", "#fffff", "#zzzzzz", "#GGG"]) {
      expect(judgeFieldValue({ type: "color" }, bad).action).toBe("drop");
    }
  });

  test("rgb()/rgba() 只做语法校验（parseColor 通不过才丢）", () => {
    expect(judgeFieldValue({ type: "color" }, "rgb(251, 191, 36)")).toEqual({ action: "accept" });
    expect(judgeFieldValue({ type: "color" }, "rgba(0,0,0,0.5)")).toEqual({ action: "accept" });
    expect(judgeFieldValue({ type: "color" }, "rgb(999)").action).toBe("drop");
    expect(judgeFieldValue({ type: "color" }, "rgba(a,b,c,1)").action).toBe("drop");
  });

  test("非字符串丢弃", () => {
    expect(judgeFieldValue({ type: "color" }, 0xff0000).action).toBe("drop");
    expect(judgeFieldValue({ type: "color" }, null).action).toBe("drop");
  });
});

describe("judgeFieldValue：select", () => {
  const field: FieldValueRuleInput = {
    type: "select",
    options: [{ value: "solid", label: "实线" }, { value: "outline", label: "描边" }, { value: 16, label: "16" }],
  };

  test("候选成员放行（含数字型）", () => {
    expect(judgeFieldValue(field, "solid")).toEqual({ action: "accept" });
    expect(judgeFieldValue(field, 16)).toEqual({ action: "accept" });
  });

  test('等值不同型归一成选项原值（16 vs "16"）', () => {
    const v = judgeFieldValue(field, "16");
    expect(v).toEqual({ action: "coerce", value: 16, reason: expect.stringContaining("等值不同型") });
    // 反向归一：字符串候选对数字入值同样生效（"solid" 无数字等价，"16" 有）
    expect(judgeFieldValue({ type: "select", options: [{ value: "16" }] }, 16)).toMatchObject({
      action: "coerce",
      value: "16",
    });
    // String() 归一后仍无候选 → 丢弃
    expect(judgeFieldValue(field, 0)).toMatchObject({ action: "drop" });
  });

  test("越出枚举丢弃并点名候选（最多 8 个 + 省略号）", () => {
    const v = judgeFieldValue(field, "dashed");
    expect(v.action).toBe("drop");
    if (v.action === "drop") {
      expect(v.reason).toContain("solid");
      expect(v.reason).toContain("outline");
      expect(v.reason).toContain("16");
    }
    const many: FieldValueRuleInput = {
      type: "select",
      options: Array.from({ length: 10 }, (_, i) => ({ value: `v${i}` })),
    };
    const vm = judgeFieldValue(many, "zzz");
    if (vm.action === "drop") expect(vm.reason).toContain("…");
  });

  test("editable / dynamicOptions 是自由输入语义：静态候选只是提示，放行", () => {
    const editable = judgeFieldValue({ ...field, editable: true }, "anything");
    expect(editable).toEqual({ action: "accept" });
    const dynamic = judgeFieldValue({ ...field, dynamicOptions: true }, "anything");
    expect(dynamic).toEqual({ action: "accept" });
  });

  test("无静态候选（空 options / 运行时候选）→ 放行", () => {
    expect(judgeFieldValue({ type: "select" }, "whatever")).toEqual({ action: "accept" });
    expect(judgeFieldValue({ type: "select", options: [] }, "whatever")).toEqual({ action: "accept" });
  });
});

describe("judgeFieldValue：未声明形态的类型（text/json 等）", () => {
  test("无可靠静态声明，不猜，一律放行", () => {
    expect(judgeFieldValue({ type: "text" }, 123)).toEqual({ action: "accept" });
    expect(judgeFieldValue({ type: "json" }, { a: [1, 2] })).toEqual({ action: "accept" });
    expect(judgeFieldValue({ type: "list-editor" }, [{ x: 1 }])).toEqual({ action: "accept" });
    expect(judgeFieldValue({ type: "mystery-type" }, "x")).toEqual({ action: "accept" });
  });
});
