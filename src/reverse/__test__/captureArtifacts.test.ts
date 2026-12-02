/**
 * Stage 1 采集产物 helper 单测（纯函数，零 Tauri 依赖）
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  captureArtifactPathsRel,
  capturePageDirRel,
  capturePageKey,
  captureRootRel,
  DEFAULT_CAPTURE_VIEWPORTS,
  isSafeIdent,
  missingCapturePages,
  parseCapturePageDone,
  parseCapturePageError,
  parseCaptureStartResult,
  parseCaptureStatus,
  PRIMARY_CAPTURE_VIEWPORT,
  type CapturePageDone,
} from "../capture/artifacts";

describe("isSafeIdent（与 Rust 白名单同步）", () => {
  it("接受常规 slug", () => {
    expect(isSafeIdent("home")).toBe(true);
    expect(isSafeIdent("job-2026_10.1")).toBe(true);
  });
  it("拒绝空/点开头/路径符/中文/超长", () => {
    expect(isSafeIdent("")).toBe(false);
    expect(isSafeIdent(".hidden")).toBe(false);
    expect(isSafeIdent("a/b")).toBe(false);
    expect(isSafeIdent("中文")).toBe(false);
    expect(isSafeIdent("x".repeat(65))).toBe(false);
  });
});

describe("产物目录派生", () => {
  it("capture 根与 REVERSE_JOB_LAYOUT 同源", () => {
    expect(captureRootRel()).toBe("capture");
  });
  it("页目录 = capture/{slug}/{viewport}", () => {
    expect(capturePageDirRel("home", 1440)).toBe("capture/home/1440");
  });
  it("两个产物文件路径齐全", () => {
    expect(captureArtifactPathsRel("pricing", 768)).toEqual({
      dom: "capture/pricing/768/dom.json",
      computed: "capture/pricing/768/computed.json",
    });
  });
  it("对账 key 与 Rust status 分组键一致", () => {
    expect(capturePageKey("home", 390)).toBe("home@390");
  });
  it("默认采样宽度含桌面主宽度且主宽度在列", () => {
    expect(DEFAULT_CAPTURE_VIEWPORTS).toContain(PRIMARY_CAPTURE_VIEWPORT);
    expect(DEFAULT_CAPTURE_VIEWPORTS.length).toBeGreaterThanOrEqual(2);
  });
});

describe("事件与状态解析（防御脏数据）", () => {
  const donePayload = {
    jobId: "j1",
    pageSlug: "home",
    viewport: 1440,
    domPath: "/abs/capture/home/1440/dom.json",
    computedPath: "/abs/capture/home/1440/computed.json",
  };

  it("parseCapturePageDone 正常/异常", () => {
    expect(parseCapturePageDone(donePayload)?.domPath).toContain("dom.json");
    expect(parseCapturePageDone(null)).toBeNull();
    expect(parseCapturePageDone({ ...donePayload, viewport: "x" })).toBeNull();
    expect(parseCapturePageDone({ ...donePayload, domPath: 1 })).toBeNull();
  });

  it("parseCapturePageError 可选字段", () => {
    const e = parseCapturePageError({ jobId: "j1", message: "boom" });
    expect(e?.message).toBe("boom");
    expect(e?.pageSlug).toBeUndefined();
    expect(parseCapturePageError({ jobId: "j1" })).toBeNull();
  });

  it("parseCaptureStartResult 结构校验", () => {
    expect(
      parseCaptureStartResult({ jobId: "j", ingestUrl: "http://127.0.0.1:1/ingest/t", windows: ["w1"] })
        ?.windows
    ).toEqual(["w1"]);
    expect(parseCaptureStartResult({ jobId: "j" })).toBeNull();
  });

  it("parseCaptureStatus exists:false 与脏 job", () => {
    expect(parseCaptureStatus(null).exists).toBe(false);
    expect(parseCaptureStatus({ exists: false }).exists).toBe(false);
    expect(parseCaptureStatus({ exists: true }).exists).toBe(false);
    const ok = parseCaptureStatus({
      exists: true,
      job: {
        jobId: "j1",
        captureRoot: "/abs",
        expected: [
          { pageSlug: "home", viewport: 1440 },
          { pageSlug: "home", viewport: 768, extra: 1 },
          { pageSlug: 2 },
        ],
        received: { "home@1440": ["dom", "styles"] },
        completed: [donePayload],
        failed: [{ jobId: "j1", message: "m" }],
      },
    });
    expect(ok.exists).toBe(true);
    expect(ok.job?.expected).toHaveLength(2);
    expect(ok.job?.completed[0]?.pageSlug).toBe("home");
    expect(ok.job?.failed[0]?.message).toBe("m");
  });
});

describe("missingCapturePages（LEDGER 续跑对账）", () => {
  const done: CapturePageDone = {
    jobId: "j1",
    pageSlug: "home",
    viewport: 1440,
    domPath: "a",
    computedPath: "b",
  };
  it("已完成的剔除，剩余按宽度降序（主宽度优先补齐）", () => {
    const expected = [
      { pageSlug: "home", viewport: 390 },
      { pageSlug: "home", viewport: 1440 },
      { pageSlug: "home", viewport: 768 },
      { pageSlug: "about", viewport: 1440 },
    ];
    expect(missingCapturePages(expected, [done])).toEqual([
      { pageSlug: "about", viewport: 1440 },
      { pageSlug: "home", viewport: 768 },
      { pageSlug: "home", viewport: 390 },
    ]);
  });
  it("全齐 → 空", () => {
    expect(
      missingCapturePages([{ pageSlug: "home", viewport: 1440 }], [done])
    ).toEqual([]);
  });
});

describe(":hover 采集两端同算法（防生产/headless 漂移）", () => {
  // 生产侧由 collector_script.rs 的 Rust 模板锁覆盖；这里锁 headless 侧，
  // 两端必须都从 CSSOM 读 :hover 声明值、都跳过 var(--x)，否则同一 Mapper
  // 在不同采集路径上会写出不同三色键（CI 过、真机不过的经典陷阱）。
  it("headless 脚本实现 hoverStyleOf 并挂进 extractStyle", () => {
    const src = readFileSync(resolve(process.cwd(), "scripts/reverse-capture.mjs"), "utf8");
    expect(src).toContain("function hoverStyleOf(el)");
    expect(src).toContain("s.hover = hover");
    expect(src).toContain('selText.indexOf(":hover")');
    expect(src).toContain("out.backgroundColor");
    expect(src).toContain("out.borderColor");
    expect(src).toContain('c.indexOf("var(")');
  });
});
