/**
 * M12-B（第二十九轮）：回归对照结论上作业审查面 —— 纯逻辑锁。
 *
 * 锁三件事：
 * 1. 无对照 = null（表格显示 —，不给假徽章）；
 * 2. 两侧语义（regression/baseline）的文案与色档；structural 必须红（引导处置）；
 * 3. jobQueueLabel 的向后兼容：无对照/same 档不追加后缀（老 label 消费方零变化）。
 */
import { describe, expect, it } from "vitest";
import {
  jobQueueLabel,
  regressionBadge,
  regressionSeverityLabel,
  type RegressionBadge,
} from "../pipeline/wizardModel";
import type { ReverseJobQueueEntry } from "../pipeline/artifactIo";

const entry = (over: Partial<ReverseJobQueueEntry>): ReverseJobQueueEntry => ({
  jobId: "siteA",
  root: "/root",
  diskStage: "handoff",
  consistency: "ok",
  suggestedNextAction: "落库",
  ...over,
});

describe("regressionSeverityLabel", () => {
  it("四档中文；词表外原样不猜；缺失明说", () => {
    expect(regressionSeverityLabel("structural")).toBe("结构性漂移");
    expect(regressionSeverityLabel("content")).toBe("内容漂移");
    expect(regressionSeverityLabel("cosmetic")).toBe("样式漂移");
    expect(regressionSeverityLabel("same")).toBe("无变化");
    expect(regressionSeverityLabel("weird-v2")).toBe("weird-v2");
    expect(regressionSeverityLabel(undefined)).toBe("结论缺失");
  });
});

describe("regressionBadge", () => {
  it("无对照 = null（不造字段也不造徽章）", () => {
    expect(regressionBadge(null)).toBeNull();
    expect(regressionBadge(undefined)).toBeNull();
  });

  it("回归侧：文案带基线，structural 红", () => {
    const b: RegressionBadge | null = regressionBadge({
      role: "regression",
      severity: "structural",
      baselineJobId: "siteA",
      changeCount: 3,
    });
    expect(b?.text).toBe("对照 siteA：结构性漂移");
    expect(b?.tone).toBe("error");
  });

  it("基线侧：文案带对照方；same 绿", () => {
    const b = regressionBadge({ role: "baseline", checkedBy: "siteA-reg-20261031", severity: "same" });
    expect(b?.text).toBe("已被 siteA-reg-20261031 对照：无变化");
    expect(b?.tone).toBe("success");
  });

  it("severity 缺失（=?/无）：default 档、文案说结论缺失", () => {
    const b = regressionBadge({ role: "baseline", checkedBy: "j-reg", severity: "?" });
    expect(b?.tone).toBe("default");
    expect(b?.text).toContain("结论缺失");
  });
});

describe("jobQueueLabel 向后兼容", () => {
  it("无对照 = 旧形状", () => {
    expect(jobQueueLabel(entry({}))).toBe("siteA · 待确认落库");
    expect(jobQueueLabel(entry({ regression: null }))).toBe("siteA · 待确认落库");
  });
  it("same 不占字数；漂移必须出现在选择器", () => {
    expect(jobQueueLabel(entry({ regression: { role: "baseline", checkedBy: "x", severity: "same" } }))).toBe(
      "siteA · 待确认落库",
    );
    expect(
      jobQueueLabel(entry({ regression: { role: "regression", severity: "structural", baselineJobId: "b" } })),
    ).toBe("siteA · 待确认落库 · 回归:structural");
  });
});
