/**
 * M13（第三十一轮）：守护任务排期入向导 —— 纯逻辑锁。
 *
 * 锁三件事（全部对着 Rust core/automation.rs 的既有契约）：
 * 1. schedule_* 三字段的形状：kind ∈ off/hourly/daily/interval；daily 走 at_minute(0..1439)；
 *    interval 走 secs。周/月落 interval（调度器无原生周/月 kind，用现有语义表达）。
 * 2. guardScheduleFields 的取值正确 + 词表外回退 off（fail-closed：宁可手动触发）。
 * 3. 返回值每次是新对象（防多个守护共享同一引用被相互改写）。
 */
import { describe, expect, it } from "vitest";
import {
  GUARD_SCHEDULE_DEFAULTS,
  GUARD_SCHEDULE_OPTIONS,
  guardScheduleFields,
  guardScheduleLabel,
} from "../pipeline/wizardModel";

const KIND_WHITELIST = new Set(["off", "hourly", "daily", "interval"]);

describe("guardScheduleFields", () => {
  it("每个选项都产出合法的三字段形状（对 Rust 契约负责）", () => {
    for (const opt of GUARD_SCHEDULE_OPTIONS) {
      const f = guardScheduleFields(opt.value);
      expect(KIND_WHITELIST.has(f.schedule_kind)).toBe(true);
      expect(Number.isInteger(f.schedule_interval_secs)).toBe(true);
      expect(Number.isInteger(f.schedule_at_minute)).toBe(true);
      // 边界：daily 的分钟必须落在一天内；interval 的秒数为正
      if (f.schedule_kind === "daily") {
        expect(f.schedule_at_minute).toBeGreaterThanOrEqual(0);
        expect(f.schedule_at_minute).toBeLessThanOrEqual(1439);
      }
      if (f.schedule_kind === "interval") {
        expect(f.schedule_interval_secs).toBeGreaterThan(0);
      }
    }
  });

  it("周/月落 interval，且时长精确", () => {
    expect(guardScheduleFields("weekly")).toEqual({
      schedule_kind: "interval",
      schedule_interval_secs: 604800,
      schedule_at_minute: 0,
    });
    expect(guardScheduleFields("monthly")).toEqual({
      schedule_kind: "interval",
      schedule_interval_secs: 2592000,
      schedule_at_minute: 0,
    });
  });

  it("daily=凌晨3点(180分) / hourly / off 语义逐一对齐", () => {
    expect(guardScheduleFields("daily")).toEqual({
      schedule_kind: "daily",
      schedule_interval_secs: 0,
      schedule_at_minute: 180,
    });
    expect(guardScheduleFields("hourly").schedule_kind).toBe("hourly");
    expect(guardScheduleFields("off")).toEqual({
      schedule_kind: "off",
      schedule_interval_secs: 0,
      schedule_at_minute: 0,
    });
  });

  it("词表外值回退 off（fail-closed，绝不凭猜测定时）", () => {
    expect(guardScheduleFields("every-5-min")).toEqual({
      schedule_kind: "off",
      schedule_interval_secs: 0,
      schedule_at_minute: 0,
    });
    expect(guardScheduleFields("weekly ").schedule_kind).toBe("off"); // 尾空格也不认
  });

  it("每次返回新对象（多个守护不共享引用）", () => {
    const a = guardScheduleFields("weekly");
    const b = guardScheduleFields("weekly");
    expect(a).not.toBe(b);
    a.schedule_interval_secs = 1;
    expect(b.schedule_interval_secs).toBe(604800);
  });
});

describe("guardScheduleLabel + defaults", () => {
  it("词表内有对应中文；词表外按 off 文案回退", () => {
    expect(guardScheduleLabel("weekly")).toContain("每周");
    expect(guardScheduleLabel("nope")).toBe(GUARD_SCHEDULE_OPTIONS[0].label);
  });

  it("缺省值本身必须在词表内（否则创建出的任务排期字段与展示不一致）", () => {
    const values = new Set(GUARD_SCHEDULE_OPTIONS.map((o) => o.value));
    expect(values.has(GUARD_SCHEDULE_DEFAULTS.advance)).toBe(true);
    expect(values.has(GUARD_SCHEDULE_DEFAULTS.regression)).toBe(true);
    // 回归守护缺省盯得更勤（每周），续跑守护缺省手动（避免频繁打扰）
    expect(GUARD_SCHEDULE_DEFAULTS.advance).toBe("off");
    expect(GUARD_SCHEDULE_DEFAULTS.regression).toBe("weekly");
  });
});
