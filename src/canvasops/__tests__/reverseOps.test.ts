/**
 * Architecture Phase 9 (P0-A) — the reverse pipeline must be reachable by an
 * EXTERNAL agent, not just the wizard / built-in AI tool. These tests lock the
 * two new actions' semantics without Tauri: argument gates, artifact summary
 * (pages / links / per-view background / images / theme), and the three honest
 * outcomes of a reverse run (draft produced / capture timeout / pipeline fail).
 *
 * Honesty contract: a timed-out capture must NOT be reported as a successful
 * reverse run, and no path may write to the editor scene or the database.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { CAPABILITY_ORDER, capabilityOf } from "../capabilities";
import { RULE_VERSION } from "../../reverse/ruleVersion";
import {
  gateReverseInspectArgs,
  gateReverseFromDirArgs,
  gateReverseRemapArgs,
  gateReverseApplyArgs,
  summarizeBackground,
  summarizeSiteIr,
  summarizeSceneDraft,
  viewPlanFromIr,
  runReverseInspect,
  runReverseFromDir,
  runReverseRemap,
  runReverseApply,
  type ReverseDeps,
  type ReverseApplyDeps,
  type ReversePipelineFacts,
} from "../reverseOps";

const REF = "/Volumes/HPFX900固态盘/web_test";

function fakeDeps(over: Partial<ReverseDeps> = {}): ReverseDeps {
  return {
    workdirRoot: () => "/work/dir",
    detectProject: async () => ({ framework: "sveltekit", htmlEntries: ["index.html"] }),
    jobList: async () => ({ jobs: [{ jobId: "job-1" }] }),
    jobScan: async () => ({ artifacts: ["site.ir.json"] }),
    artifactRead: async () => null,
    startCapture: async () => ({ jobId: "job-1", ingestUrl: "http://127.0.0.1:1" }),
    captureStatus: async () => ({
      exists: true,
      job: {
        completed: [{ pageSlug: "home", viewport: 1440 }],
        expected: [1440, 768, 390].map((viewport) => ({ pageSlug: "home", viewport })),
        failed: [],
      },
    }),
    closeCapture: async () => true,
    runPipeline: async () => undefined,
    sleep: async () => undefined,
    now: () => 1000,
    ...over,
  };
}

describe("P0-A — reverse action argument gates", () => {
  it("reverse_inspect requires referenceDir or jobId and rejects relative paths", () => {
    expect(gateReverseInspectArgs({}).ok).toBe(false);
    expect(gateReverseInspectArgs({ referenceDir: "relative/path" }).ok).toBe(false);
    const ok = gateReverseInspectArgs({ referenceDir: REF, detail: "full" });
    expect(ok).toMatchObject({ ok: true });
    if (ok.ok) expect(ok.value).toMatchObject({ referenceDir: REF, detail: "full" });
    expect(gateReverseInspectArgs({ jobId: "../evil" }).ok).toBe(false);
    expect(gateReverseInspectArgs({ jobId: "job-1" }).ok).toBe(true);
  });

  it("reverse_from_dir requires an absolute referenceDir and sanitizes entry/viewports/waitSecs", () => {
    expect(gateReverseFromDirArgs({}).ok).toBe(false);
    expect(gateReverseFromDirArgs({ referenceDir: "rel" }).ok).toBe(false);
    expect(gateReverseFromDirArgs({ referenceDir: REF, entry: "../secret" }).ok).toBe(false);
    expect(gateReverseFromDirArgs({ referenceDir: REF, viewports: [0, -4] }).ok).toBe(false);
    const ok = gateReverseFromDirArgs({ referenceDir: REF, entry: "src/index.html", viewports: [390, 1440, 390], waitSecs: 999 });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.viewports).toEqual([390, 1440]);
      expect(ok.value.waitSecs).toBe(180);
      expect(ok.value.entry).toBe("src/index.html");
    }
  });
});

describe("P0-A — artifact summary exposes every named detail", () => {
  it("summarizeBackground keeps type/color/image/gradient and never invents", () => {
    expect(summarizeBackground(null)).toBeNull();
    expect(summarizeBackground({ type: "solid", color: "#100c06", imageUrl: "" }))
      .toMatchObject({ type: "solid", color: "#100c06", imageUrl: null });
    expect(summarizeBackground({ type: "gradient", gradient: { direction: "to-bottom", colors: ["#a", "#b"] } }))
      .toMatchObject({ type: "gradient", gradient: { direction: "to-bottom", colors: ["#a", "#b"] } });
  });

  it("summarizeSiteIr exposes pages + SEO meta + theme + stats", () => {
    const ir = {
      version: 1, jobId: "j1", theme: { brand: "#ef9f27" }, stats: { pageCount: 2 },
      siteMap: { pages: [{}, {}] },
      pages: [
        { viewSlug: "home", url: "https://x.test/", meta: { title: "Home", description: "d", favicon: "/f.svg" }, unresolved: [{ selector: ".a" }] },
        { viewSlug: "pricing", url: "https://x.test/pricing", status: "captured" },
      ],
    };
    const s = summarizeSiteIr(ir) as Record<string, unknown>;
    expect(s.pageCount).toBe(2);
    expect(s.siteMapPages).toBe(2);
    expect((s.pages as Array<Record<string, unknown>>)[0]).toMatchObject({
      viewSlug: "home", title: "Home", favicon: "/f.svg", unresolvedCount: 1,
    });
    expect(s.theme).toMatchObject({ brand: "#ef9f27" });
  });

  it("summarizeSceneDraft exposes per-view background, links and image/logo sources", () => {
    const draft = {
      views: [{
        id: "v1", name: "首页", path: "/zh",
        canvasConfig: {
          background: { type: "gradient", color: "#100c06", gradient: { direction: "to-bottom", colors: ["#a", "#b"] }, imageUrl: "" },
          fitMode: "width-fill",
          metadata: { title: "T", description: "D", favicon: "/favicon.svg" },
        },
        components: [
          { type: "navbar-horizontal", config: { menuItems: JSON.stringify([
            { label: "首页", linkType: "page", href: "v1" },
            { label: "GitHub", linkType: "url", href: "https://github.com/x", newTab: true },
          ]) } },
          { type: "image", config: { source: "/logo.svg", alt: "Biosphere" } },
        ],
      }],
    };
    const s = summarizeSceneDraft(draft) as Record<string, unknown>;
    expect(s.componentCount).toBe(2);
    expect(s.backgroundCount).toBe(1);
    const v = (s.views as Array<Record<string, unknown>>)[0];
    expect(v.background).toMatchObject({ type: "gradient", color: "#100c06" });
    expect(v.fitMode).toBe("width-fill");
    expect(v.metadata).toMatchObject({ favicon: "/favicon.svg" });
    const links = s.links as Array<Record<string, unknown>>;
    expect(links.find((l) => l.target === "v1")).toMatchObject({ linkType: "page", label: "首页" });
    expect(links.find((l) => l.target === "https://github.com/x")).toMatchObject({ linkType: "url", newTab: true });
    expect(s.images).toContainEqual({ source: "/logo.svg", alt: "Biosphere" });
  });
});

describe("P0-A — read side: reverse_inspect", () => {
  it("probes the reference dir and flattens a job's artifacts into agent facts", async () => {
    const artifacts: Record<string, string> = {
      "site.ir.json": JSON.stringify({ jobId: "j1", pages: [{ viewSlug: "home", url: "/", meta: { title: "H" } }], siteMap: { pages: [{}] }, stats: {} }),
      "scene.draft.json": JSON.stringify({ views: [{ id: "v1", name: "首页", path: "/", canvasConfig: { background: { type: "solid", color: "#100c06" }, metadata: {} }, components: [{ type: "image", config: { source: "/logo.svg" } }] }] }),
      "report.md": "# report",
      "fidelity.json": JSON.stringify({ schema: "web-craft/reverse-fidelity@1", jobId: "j1", needsReview: [{ viewSlug: "home", code: "link-hover-flattened", severity: "capability-gap", raw: "[a] link-hover-flattened: hover" }] }),
    };
    const deps = fakeDeps({
      artifactRead: async (_jobId, rel) => artifacts[rel] ?? null,
    });
    const d = await runReverseInspect(deps, { referenceDir: REF, jobId: "j1", detail: "full" });
    expect(d.probe).toMatchObject({ framework: "sveltekit" });
    expect(d.jobs).toMatchObject({ jobs: [{ jobId: "job-1" }] });
    expect(d.artifactsPresent).toContain("site.ir.json");
    expect((d.ir as Record<string, unknown>).pageCount).toBe(1);
    expect(d.backgrounds).toMatchObject([{ viewId: "v1", background: { type: "solid", color: "#100c06" } }]);
    expect(d.images).toContainEqual({ source: "/logo.svg", alt: null });
    expect((d.artifacts as Record<string, unknown>)["report.md"]).toBe("# report");
    // 结构化保真度顶层回传，Agent 不必开 detail:"full" 就能消费 needs-review 明细
    expect(d.fidelityAvailable).toBe(true);
    expect(d.fidelity).toMatchObject({ schema: "web-craft/reverse-fidelity@1", jobId: "j1" });
    expect((d.fidelity as { needsReview: unknown[] }).needsReview).toHaveLength(1);
    expect((d.warnings as string[])).toHaveLength(0);
  });

  it("warns honestly when the job has no IR yet", async () => {
    const d = await runReverseInspect(fakeDeps(), { jobId: "j-empty" });
    expect(d.artifactsPresent).toEqual([]);
    const joined = String((d.warnings as string[]).join(" "));
    expect(joined).toContain("缺 site.ir.json");
    expect(joined).toContain("缺 fidelity.json");
    expect(d.fidelityAvailable).toBe(false);
    expect(d.fidelity).toBeNull();
  });

  it("ruleStale：旧作业的废弃 needs-review 文案被点名，并给出当前修法", async () => {
    // 没有 fidelity.json 的老作业：靠 report.md 文本扫废弃文案也能拦住
    const artifacts: Record<string, string> = {
      "site.ir.json": JSON.stringify({ pages: [], stats: {} }),
      "report.md": "- [a] key-not-in-schema:link-button.borderEnabled（提案字段越界，已丢弃）",
    };
    const d = await runReverseInspect(
      fakeDeps({ artifactRead: async (_j, rel) => artifacts[rel] ?? null }),
      { jobId: "j-stale" },
    );
    const stale = d.ruleStale as {
      stale: boolean;
      jobRuleVersion: string | null;
      matchedMarkers: Array<{ marker: string; currentFix: string }>;
      howToRefresh: string;
    };
    expect(stale.stale).toBe(true);
    expect(stale.jobRuleVersion).toBeNull();
    expect(stale.matchedMarkers.map((m) => m.marker)).toContain("borderEnabled");
    expect(stale.matchedMarkers[0].currentFix).toContain("borderWidth:0");
    expect(stale.howToRefresh).toContain("reverse_remap");
  });

  it("ruleStale：fidelity.ruleVersion 落后于当前版本也判 stale", async () => {
    const artifacts: Record<string, string> = {
      "site.ir.json": JSON.stringify({ pages: [], stats: {} }),
      "report.md": "# clean report",
      "fidelity.json": JSON.stringify({ schema: "web-craft/reverse-fidelity@1", ruleVersion: "2000-01-01.r0", needsReview: [] }),
    };
    const d = await runReverseInspect(
      fakeDeps({ artifactRead: async (_j, rel) => artifacts[rel] ?? null }),
      { jobId: "j-oldver" },
    );
    const stale = d.ruleStale as { stale: boolean; versionMismatch: boolean; jobRuleVersion: string };
    expect(stale.stale).toBe(true);
    expect(stale.versionMismatch).toBe(true);
    expect(stale.jobRuleVersion).toBe("2000-01-01.r0");
  });

  it("ruleStale：版本一致且无废弃文案时不报 stale", async () => {
    const artifacts: Record<string, string> = {
      "site.ir.json": JSON.stringify({ pages: [], stats: {} }),
      "report.md": "# current report",
      "fidelity.json": JSON.stringify({ schema: "web-craft/reverse-fidelity@1", ruleVersion: RULE_VERSION, needsReview: [] }),
    };
    const d = await runReverseInspect(
      fakeDeps({ artifactRead: async (_j, rel) => artifacts[rel] ?? null }),
      { jobId: "j-fresh" },
    );
    const stale = d.ruleStale as { stale: boolean; versionMismatch: boolean };
    expect(stale.stale).toBe(false);
    expect(stale.versionMismatch).toBe(false);
  });
});

describe("P0-A — write side: reverse_from_dir", () => {
  it("runs capture + the wizard pipeline and returns draft facts without touching the scene", async () => {
    const spy = vi.fn(async () => undefined);
    const deps = fakeDeps({
      runPipeline: spy,
      artifactRead: async (_jobId, rel) => rel === "scene.draft.json"
        ? JSON.stringify({ views: [{ id: "v1", name: "首页", path: "/", canvasConfig: { background: { type: "solid", color: "#100c06" } }, components: [] }] })
        : rel === "site.ir.json" ? JSON.stringify({ pages: [{ viewSlug: "home", url: "/" }], siteMap: { pages: [{}] } })
        : null,
    });
    const d = await runReverseFromDir(deps, { referenceDir: REF, waitSecs: 10 });
    expect(d.ok).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(d.jobDir)).toContain(".webcraft/reverse/agent-reverse-1000");
    expect(d.capture).toMatchObject({ completed: 1, expected: 3, failed: 0, timedOut: false });
    expect(String(d.note)).toContain("绝不自动写入当前场景");
    expect((d.howToApply as string[]).join(" ")).toContain("scene_reset");
  });

  it("a timed-out capture is NOT reported as success and never runs the pipeline", async () => {
    let tick = 0;
    const spy = vi.fn(async () => undefined);
    const deps = fakeDeps({
      now: () => { tick += 1000; return 1000 + tick; },
      captureStatus: async () => ({ exists: true, job: { completed: [], expected: [{ pageSlug: "home", viewport: 1440 }], failed: [] } }),
      runPipeline: spy,
    });
    const d = await runReverseFromDir(deps, { referenceDir: REF, waitSecs: 5 });
    expect(d.ok).toBe(false);
    expect(String(d.error)).toContain("WC_REVERSE_CAPTURE_TIMEOUT");
    expect(spy).not.toHaveBeenCalled();
    expect(String(d.howToContinue)).toContain("reverse_inspect");
  });

  it("a pipeline failure surfaces the real error", async () => {
    const deps = fakeDeps({ runPipeline: async () => { throw new Error("registry bridge down"); } });
    const d = await runReverseFromDir(deps, { referenceDir: REF, waitSecs: 10 });
    expect(d.ok).toBe(false);
    expect(String(d.error)).toContain("registry bridge down");
  });

  it("crawls same-origin skipped pages across rounds with append+pageUrl (P0-2 multi-page)", async () => {
    const capturedOrder: Array<{ pageSlug: string; append?: boolean; pageUrl?: string }> = [];
    let pipelineRuns = 0;
    const state = { aboutCaptured: false };
    const deps = fakeDeps({
      startCapture: async (input: Record<string, unknown>) => {
        if (input.pageSlug === "about") state.aboutCaptured = true;
        capturedOrder.push({
          pageSlug: String(input.pageSlug),
          append: input.append as boolean | undefined,
          pageUrl: input.pageUrl as string | undefined,
        });
        return { jobId: "job-1", ingestUrl: "http://127.0.0.1:1" };
      },
      runPipeline: async () => { pipelineRuns++; },
      captureStatus: async () => ({
        exists: true,
        job: { completed: [{ pageSlug: "home", viewport: 1440 }, { pageSlug: "about", viewport: 1440 }], expected: [], failed: [] },
      }),
      artifactRead: async (_jobId, rel) => {
        if (rel === "site.ir.json") {
          const aboutStatus = state.aboutCaptured ? "captured" : "skipped";
          return JSON.stringify({
            pages: [
              { viewSlug: "home", url: "http://127.0.0.1:1/", status: "captured" },
              { viewSlug: "about", url: "http://127.0.0.1:1/about", status: aboutStatus },
            ],
            siteMap: {
              pages: [
                { viewSlug: "home", url: "http://127.0.0.1:1/", status: "captured" },
                { viewSlug: "about", url: "http://127.0.0.1:1/about", status: aboutStatus },
              ],
            },
            stats: { pageCount: 2 },
          });
        }
        if (rel === "scene.draft.json") return JSON.stringify({ views: [] });
        return null;
      },
    });
    const d = await runReverseFromDir(deps, { referenceDir: REF, waitSecs: 10 });
    expect(d.ok).toBe(true);
    // home (entry) + about (continuation) = 2 captures
    expect(capturedOrder).toHaveLength(2);
    expect(capturedOrder[0]).toMatchObject({ pageSlug: "home" });
    expect(capturedOrder[0].append).toBeFalsy();
    expect(capturedOrder[1]).toMatchObject({
      pageSlug: "about", append: true, pageUrl: "http://127.0.0.1:1/about",
    });
    // entry pipeline + 1 rebuild after continuation = 2
    expect(pipelineRuns).toBe(2);
    expect(d.pagesCaptured).toBe(2);
    expect(d.continuationRounds).toBe(1);
  });

  it("does not loop forever when a skipped page keeps failing (attemptedSlugs guard)", async () => {
    let pipelineRuns = 0;
    const deps = fakeDeps({
      runPipeline: async () => { pipelineRuns++; },
      // about never completes nor fails → stays skipped
      captureStatus: async () => ({ exists: true, job: { completed: [{ pageSlug: "home", viewport: 1440 }], expected: [], failed: [] } }),
      artifactRead: async (_jobId, rel) => {
        if (rel === "site.ir.json") {
          return JSON.stringify({
            pages: [
              { viewSlug: "home", url: "http://127.0.0.1:1/", status: "captured" },
              { viewSlug: "about", url: "http://127.0.0.1:1/about", status: "skipped" },
            ],
            siteMap: {
              pages: [
                { viewSlug: "home", url: "http://127.0.0.1:1/", status: "captured" },
                { viewSlug: "about", url: "http://127.0.0.1:1/about", status: "skipped" },
              ],
            },
            stats: { pageCount: 2 },
          });
        }
        if (rel === "scene.draft.json") return JSON.stringify({ views: [] });
        return null;
      },
    });
    const d = await runReverseFromDir(deps, { referenceDir: REF, waitSecs: 10 });
    // about launched once (attempted), never done → capped rounds, no infinite loop
    expect(pipelineRuns).toBeLessThanOrEqual(5);
    expect(d.pagesCaptured).toBe(1);
    expect(String((d.warnings as string[]).join(" "))).toContain("续采");
  });

  it("主视口语义：只有次视口 record 配齐不判页完成 → 诚实超时（画布宽全站一致闸）", async () => {
    let pipelineRuns = 0;
    const deps = fakeDeps({
      now: () => 1000 + Math.random() * 1000, // 固定窗口内轮询，靠 maxIterations 兜底退出
      runPipeline: async () => { pipelineRuns++; },
      // home 只采齐了 768 次视口，1440 主视口始终缺席
      captureStatus: async () => ({
        exists: true,
        job: { completed: [{ pageSlug: "home", viewport: 768 }], expected: [{ pageSlug: "home", viewport: 1440 }], failed: [] },
      }),
    });
    const d = await runReverseFromDir(deps, { referenceDir: REF, waitSecs: 2 });
    expect(d.ok).toBe(false);
    expect(String(d.error)).toContain("WC_REVERSE_CAPTURE_TIMEOUT");
    expect(pipelineRuns).toBe(0);
  });

  it("收尾主视口对账：主视口样本丢失 → 按原 URL append 补采 1440（统一画布闸）", async () => {
    let phase: "capture" | "finalize" = "capture";
    const captures: Array<Record<string, unknown>> = [];
    const deps = fakeDeps({
      startCapture: async (input: Record<string, unknown>) => {
        captures.push({ ...input });
        // 补采启动后主视口恢复配齐（模拟重采成功）
        phase = "capture";
        return { jobId: "job-1", entryUrl: "http://127.0.0.1:1/", ingestUrl: "http://127.0.0.1:2" };
      },
      runPipeline: async () => { phase = "finalize"; },
      captureStatus: async () => ({
        exists: true,
        job: phase === "capture"
          ? { completed: [{ pageSlug: "home", viewport: 1440 }], expected: [], failed: [] }
          : { completed: [{ pageSlug: "home", viewport: 768 }], expected: [], failed: [] }, // 抖动：主视口样本丢失
      }),
    });
    const d = await runReverseFromDir(deps, { referenceDir: REF, waitSecs: 10 });
    expect(d.ok).toBe(true);
    expect(captures).toHaveLength(2); // 首采 + 主视口补采
    expect(captures[1]).toMatchObject({
      pageSlug: "home", append: true, pageUrl: "http://127.0.0.1:1/",
      viewports: [1440],
    });
    expect(d.pagesCaptured).toBe(1);
    // 补采成功 → 无「放弃该页」告警
    expect((d.warnings as string[]).join(" ")).not.toContain("放弃该页");
  });

  it("主视口补采仍失败 → 放弃该页（pagesCaptured 诚实扣减），占位视图承接", async () => {
    let phase: "capture" | "finalize" = "capture";
    const deps = fakeDeps({
      startCapture: async (input: Record<string, unknown>) => {
        // 补采（append）后主视口依然缺席 → 放弃；首采不影响 phase
        if (input.append) phase = "finalize";
        return { jobId: "job-1", entryUrl: "http://127.0.0.1:1/", ingestUrl: "http://127.0.0.1:2" };
      },
      runPipeline: async () => { phase = "finalize"; },
      captureStatus: async () => ({
        exists: true,
        job: phase === "capture"
          ? { completed: [{ pageSlug: "home", viewport: 1440 }], expected: [], failed: [] }
          : { completed: [{ pageSlug: "home", viewport: 768 }], expected: [], failed: [] },
      }),
    });
    const d = await runReverseFromDir(deps, { referenceDir: REF, waitSecs: 10 });
    expect(d.ok).toBe(true);
    expect(d.pagesCaptured).toBe(0);
    expect((d.warnings as string[]).join(" ")).toContain("主视口补采仍未配齐");
  });

  it("次视口收尾 drain：expected 全部了结 → 静默；残留未了结 → 诚实留痕不阻塞成败", async () => {
    // case 1：全了结（expected 空）→ 无 drain 告警
    const depsDone = fakeDeps({
      captureStatus: async () => ({
        exists: true,
        job: {
          completed: [{ pageSlug: "home", viewport: 1440 }, { pageSlug: "home", viewport: 768 }, { pageSlug: "home", viewport: 390 }],
          expected: [], failed: [],
        },
      }),
    });
    const d1 = await runReverseFromDir(depsDone, { referenceDir: REF, waitSecs: 10 });
    expect(d1.ok).toBe(true);
    expect((d1.warnings as string[]).join(" ")).not.toContain("次视口收尾等待超时");

    // case 2：768/390 一直没了结 → drain 超时留痕，但主视口产物不受影响、ok:true
    let tick = 0;
    const depsPending = fakeDeps({
      now: () => { tick += 5000; return tick; }, // 推进时钟让 drain 循环按时钟退出
      captureStatus: async () => ({
        exists: true,
        job: {
          completed: [{ pageSlug: "home", viewport: 1440 }],
          expected: [{ pageSlug: "home", viewport: 768 }, { pageSlug: "home", viewport: 390 }],
          failed: [],
        },
      }),
    });
    const d2 = await runReverseFromDir(depsPending, { referenceDir: REF, waitSecs: 10 });
    expect(d2.ok).toBe(true);
    expect((d2.warnings as string[]).join(" ")).toContain("次视口收尾等待超时");
    expect((d2.warnings as string[]).join(" ")).toContain("主视口产物");
  });
});

describe("reverse_remap — 已有作业的不重采重放（2026-11-13）", () => {
  const FACTS: ReversePipelineFacts = {
    pages: 3, views: 3, accepted: 96, degraded: 0, rejected: 0, needsReview: 2,
    usedDiskBlocksMap: false, ruleRemapApplied: true, mergedLlmProposals: 0,
    projectedUrlsRewritten: 0, navLinksUpgraded: 3,
    assetsInlined: 0, assetsFailed: 0,
    artifactsWritten: ["site.ir.json", "mapping-hints.json", "blocks.map.json", "scene.draft.json", "report.md"],
  };

  it("闸门：jobId 必填且合法，forceRuleRemap 缺省 true、显式 false 保留", () => {
    expect(gateReverseRemapArgs({}).ok).toBe(false);
    expect(gateReverseRemapArgs({ jobId: "../evil" }).ok).toBe(false);
    const a = gateReverseRemapArgs({ jobId: "job-1" });
    expect(a).toMatchObject({ ok: true });
    if (a.ok) expect(a.value).toEqual({ jobId: "job-1", forceRuleRemap: true });
    const b = gateReverseRemapArgs({ jobId: "job-1", forceRuleRemap: false });
    if (b.ok) expect(b.value.forceRuleRemap).toBe(false);
    // 非 boolean 不当真值，避免字符串 "true" 被当开关
    const c = gateReverseRemapArgs({ jobId: "job-1", forceRuleRemap: "true" });
    if (c.ok) expect(c.value.forceRuleRemap).toBe(false);
  });

  it("默认重映射：透传开关、回包带管线判读事实，且绝不重采", async () => {
    const runPipeline = vi.fn(async () => FACTS);
    const startCapture = vi.fn(async () => ({ jobId: "job-1" }));
    const closeCapture = vi.fn(async () => true);
    const d = await runReverseRemap(fakeDeps({ runPipeline, startCapture, closeCapture }), {
      jobId: "job-1", forceRuleRemap: true,
    });
    expect(d.ok).toBe(true);
    expect(d.forceRuleRemap).toBe(true);
    expect(runPipeline).toHaveBeenCalledTimes(1);
    expect(runPipeline).toHaveBeenCalledWith("job-1", "/work/dir", { forceRuleRemap: true });
    expect(startCapture).not.toHaveBeenCalled();
    expect(closeCapture).not.toHaveBeenCalled();
    expect(d.pipeline).toMatchObject({
      pages: 3, views: 3, accepted: 96, degraded: 0,
      ruleRemapApplied: true, usedDiskBlocksMap: false,
    });
    expect(String(d.note)).toContain("不重采");
    expect(String(d.warning)).toContain("DB WRITE RULE");
    expect(String(d.jobDir)).toContain(".webcraft/reverse/job-1");
  });

  it("显式 false：只重放现有提案，不替换映射", async () => {
    const runPipeline = vi.fn(async () => ({ ...FACTS, ruleRemapApplied: false, usedDiskBlocksMap: true }));
    const d = await runReverseRemap(fakeDeps({ runPipeline }), { jobId: "job-1", forceRuleRemap: false });
    expect(runPipeline).toHaveBeenCalledWith("job-1", "/work/dir", { forceRuleRemap: false });
    expect(String(d.note)).toContain("未替换映射");
    expect((d.pipeline as ReversePipelineFacts).ruleRemapApplied).toBe(false);
  });

  it("管线失败如实回 ok:false，不包成成功空草稿", async () => {
    const d = await runReverseRemap(fakeDeps({
      runPipeline: async () => { throw new Error("registry bridge down"); },
    }), { jobId: "job-1", forceRuleRemap: true });
    expect(d.ok).toBe(false);
    expect(String(d.error)).toContain("registry bridge down");
    expect(String(d.howToContinue)).toContain("reverse_inspect");
  });

  it("作业没采齐：错误码透传并指向 reverse_from_dir", async () => {
    const d = await runReverseRemap(fakeDeps({
      runPipeline: async () => { throw new Error("WC_REVERSE_NO_CAPTURE: 作业没有任何采齐的页面"); },
    }), { jobId: "job-1", forceRuleRemap: true });
    expect(d.ok).toBe(false);
    expect(String(d.error)).toContain("WC_REVERSE_NO_CAPTURE");
    expect(String(d.howToContinue)).toContain("reverse_from_dir");
  });

  it("老适配器不回传判读事实 → pipeline:null，不编造读数", async () => {
    const d = await runReverseRemap(fakeDeps({ runPipeline: async () => undefined }), {
      jobId: "job-1", forceRuleRemap: true,
    });
    expect(d.ok).toBe(true);
    expect(d.pipeline).toBeNull();
  });
});

/**
 * Wiring lock. A capability added to the live registry but NOT regenerated into
 * agent-api/actions.json is invisible to black-box agents (Rust build.rs embeds
 * that file). This is exactly the gap that made reverse_remap necessary.
 */
describe("reverse_remap — host 接线与静态契约同步锁（2026-11-13）", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

  it("host 编排、同步裁决器与 runPipeline 透传三处同口径", () => {
    const host = read("src/canvasops/host.tsx");
    expect(host).toContain('req.action === "reverse_remap"');
    expect(host).toContain("gateReverseRemapArgs(args)");
    expect(host).toContain("runReverseRemap(deps, gate.value)");
    // Explicit true only: the pipeline's default replay must stay byte-identical.
    expect(host).toContain("options?.forceRuleRemap === true ? { forceRuleRemap: true } : {}");
    const exec = read("src/canvasops/executor.ts");
    expect(exec).toContain('case "reverse_remap":');
    expect(exec).toContain("WC_CANVAS_ROUTED_IN_HOST");
    // Append-only vocabulary: never inserted into the frozen prefix.
    // （2026-11-18 design_guide/memory_read/memory_write 在 component_reparent 之后追加 —— 尾窗再次平移。）
    // 2026-11-24 追加 scene_create/rename/delete + breakpoint_list/get/switch + codegen_publish + component_batch_remove + icon_list + scene_duplicate，尾窗再移 10 位。
    // 2026-11-27 追加 event_definition_list/add/update/remove/refs（5 个），尾窗再移 5 位。
    // 2026-11-28 追加 checkpoint_delete，尾窗再移 1 位。
    // 2026-11-30 追加 scene_undo，尾窗再移 1 位。
    expect(CAPABILITY_ORDER.slice(-23, -20)).toEqual(["reverse_remap", "reverse_apply", "component_reparent"]);
    expect(CAPABILITY_ORDER.slice(-20, -17)).toEqual(["design_guide", "memory_read", "memory_write"]);
  });

  // agent-api/ is a local generated artefact; on a clean checkout without it,
  // skip instead of failing CI (build.rs already fails loudly in that case).
  const hasManifest = existsSync(resolve(process.cwd(), "agent-api/actions.json"));
  (hasManifest ? it : it.skip)(
    "agent-api/actions.json 与运行期词表同序同源（漏跑 npm run gen:api 会红）",
    () => {
      const manifest = JSON.parse(read("agent-api/actions.json")) as {
        actions: Array<Record<string, unknown> & { action: string }>;
      };
      expect(manifest.actions.map((a) => a.action)).toEqual([...CAPABILITY_ORDER]);
      const entry = manifest.actions.find((a) => a.action === "reverse_remap");
      expect(entry).toMatchObject({
        sideEffect: "write", executor: "orchestrated",
        planForbidden: true, sceneWrite: false, destructive: false,
      });
      expect(entry?.argsSchema).toMatchObject({ required: ["jobId"] });
      expect(Object.keys((entry?.argsSchema as { properties: Record<string, unknown> }).properties).sort())
        .toEqual(["forceRuleRemap", "jobId"]);
    },
  );
});

// ─────────── reverse_apply（2026-11-14 · 草稿显式落库） ───────────

describe("reverse_apply — 闸门与诚实回包", () => {
  const DRAFT = JSON.stringify({
    name: "复刻站",
    metadata: { reverse: { jobId: "job-1" } },
    views: [{ id: "view_home", name: "首页", components: [] }],
  });

  function applyDeps(over: Partial<ReverseApplyDeps> = {}): ReverseApplyDeps {
    return {
      workdirRoot: () => "/work/dir",
      artifactRead: async () => DRAFT,
      applySceneDraft: async () => ({
        sceneId: "scene_new", name: "复刻站", viewCount: 1, componentCount: 0,
      }),
      ...over,
    };
  }

  it("闸门只认 jobId / name / createNew；缺省 name 不落字段", () => {
    expect(gateReverseApplyArgs({ jobId: "job-1" })).toEqual({ ok: true, value: { jobId: "job-1" } });
    expect(gateReverseApplyArgs({ jobId: " job-1 ", name: "  新名字  " }))
      .toEqual({ ok: true, value: { jobId: "job-1", name: "新名字" } });
    expect(gateReverseApplyArgs({}).ok).toBe(false);
    expect(gateReverseApplyArgs({ jobId: "../escape" }).ok).toBe(false);
    expect(gateReverseApplyArgs({ jobId: "job-1", name: "  " }).ok).toBe(false);
    expect(gateReverseApplyArgs({ jobId: "job-1", name: "x".repeat(81) }).ok).toBe(false);
    // createNew（2026-11-20 脏卡片治理）：布尔透传，非布尔宁可拒绝也不猜
    expect(gateReverseApplyArgs({ jobId: "job-1", createNew: true }))
      .toEqual({ ok: true, value: { jobId: "job-1", createNew: true } });
    expect(gateReverseApplyArgs({ jobId: "job-1", createNew: false }).ok).toBe(true);
    expect(gateReverseApplyArgs({ jobId: "job-1", createNew: "yes" }).ok).toBe(false);
    expect(gateReverseApplyArgs({ jobId: "job-1", createNew: 1 }).ok).toBe(false);
  });

  it("正常落库：原文与 name 原样交给 host，回包带真实场景事实", async () => {
    const spy = vi.fn(async () => ({ sceneId: "scene_new" }));
    const out = await runReverseApply(applyDeps({ applySceneDraft: spy }), { jobId: "job-1", name: "自定义" });
    expect(out.ok).toBe(true);
    expect(out.scene).toEqual({ sceneId: "scene_new" });
    expect(out.draftViews).toBe(1);
    expect(spy).toHaveBeenCalledWith(DRAFT, "自定义", undefined);
  });

  it("缺草稿 / 坏草稿都不强塞，回 ok:false + howToContinue", async () => {
    const missing = await runReverseApply(applyDeps({ artifactRead: async () => null }), { jobId: "job-1" });
    expect(missing.ok).toBe(false);
    expect(String(missing.error)).toContain("WC_REVERSE_APPLY_NO_DRAFT");
    expect(String(missing.howToContinue)).toContain("reverse_from_dir");

    const broken = await runReverseApply(
      applyDeps({ artifactRead: async () => JSON.stringify({ views: [] }) }),
      { jobId: "job-1" },
    );
    expect(broken.ok).toBe(false);
    expect(String(broken.error)).toContain("WC_REVERSE_APPLY_BAD_DRAFT");
  });

  it("落库抛错不包成功信封", async () => {
    const out = await runReverseApply(
      applyDeps({ applySceneDraft: async () => { throw new Error("DB locked"); } }),
      { jobId: "job-1" },
    );
    expect(out.ok).toBe(false);
    expect(String(out.error)).toContain("WC_REVERSE_APPLY_FAILED");
    expect(String(out.error)).toContain("DB locked");
  });
});

describe("reverse_apply — 接线与静态契约同步锁", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

  it("capabilities → executor → host 三处同口径，落库复用向导通道", () => {
    const caps = read("src/canvasops/capabilities.ts");
    expect(caps).toContain('name: "reverse_apply"');
    const exec = read("src/canvasops/executor.ts");
    expect(exec).toContain('case "reverse_apply":');
    const host = read("src/canvasops/host.tsx");
    expect(host).toContain('req.action === "reverse_apply"');
    expect(host).toContain("gateReverseApplyArgs(args)");
    expect(host).toContain("runReverseApply(applyDeps, gate.value)");
    expect(host).toContain("prepareImportedScene");
    expect(host).toContain("st.createScene(prepared)");
  });

  it("host 落库通道按绑定目录匹配现有场景（脏卡片治理 2026-11-20）", () => {
    const host = read("src/canvasops/host.tsx");
    // 默认语义 = 原地更新绑定的网站，不是每次反推都新建卡片
    expect(host).toContain("WC_REVERSE_IMPORT_AMBIGUOUS");
    expect(host).toContain("WC_REVERSE_IMPORT_NO_TARGET");
    expect(host).toContain("REVERSE_APPLY_CONTENT_KEYS");
    expect(host).toContain("st.updateScene(target.id");
    expect(host).toContain('mode: "updated"');
    expect(host).toContain('mode: "created"');
    // 硬保证：零命中不显式 createNew 必须先抛错再落到 createScene
    const noTargetPos = host.indexOf("WC_REVERSE_IMPORT_NO_TARGET");
    const createPos = host.indexOf("st.createScene(prepared)");
    expect(noTargetPos).toBeGreaterThan(-1);
    expect(createPos).toBeGreaterThan(noTargetPos);
    // 身份字段不被替换的契约：内容键白名单不含 id/name/metadata.categoryId/tags/status
    const keys = host.slice(host.indexOf("REVERSE_APPLY_CONTENT_KEYS"));
    const block = keys.slice(0, keys.indexOf("] as const;"));
    for (const forbidden of ["id", "name", "categoryId", "tags", "status", "publishedAt"]) {
      expect(block).not.toContain('"' + forbidden + '"');
    }
  });

  const hasManifest = existsSync(resolve(process.cwd(), "agent-api/actions.json"));
  (hasManifest ? it : it.skip)("actions.json 里 reverse_apply 的 args schema 与闸门同键", () => {
    const manifest = JSON.parse(read("agent-api/actions.json")) as {
      actions: Array<Record<string, unknown> & { action: string }>;
    };
    expect(manifest.actions.map((a) => a.action)).toEqual([...CAPABILITY_ORDER]);
    const entry = manifest.actions.find((a) => a.action === "reverse_apply");
    expect(entry).toMatchObject({
      sideEffect: "write", executor: "orchestrated",
      planForbidden: true, sceneWrite: false, destructive: false,
    });
    expect(entry?.argsSchema).toMatchObject({ required: ["jobId"] });
    expect(Object.keys((entry?.argsSchema as { properties: Record<string, unknown> }).properties).sort())
      .toEqual(["createNew", "jobId", "name"]);
  });
});

// ───── 第十九轮：design_guide + 推进记忆（memory_write/memory_read）接线与契约锁 ─────
describe("design_guide + 推进记忆 — 接线与静态契约同步锁（2026-11-18）", () => {
  const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

  it("capabilities 注册（category/executor/sideEffect）与 ORDER 尾部一致", () => {
    const dg = capabilityOf("design_guide");
    expect(dg).toMatchObject({ sideEffect: "read", executor: "frontend", sceneWrite: false });
    expect(dg?.purpose).toContain("1440");
    expect(dg?.purpose).toContain("agent-memory");
    const mr = capabilityOf("memory_read");
    expect(mr).toMatchObject({ sideEffect: "read", executor: "orchestrated", sceneWrite: false });
    expect(mr?.argsKeys).toEqual(["date", "latestOnly"]);
    const mw = capabilityOf("memory_write");
    expect(mw).toMatchObject({ sideEffect: "write", executor: "orchestrated", sceneWrite: false });
    expect(mw?.argsKeys).toEqual(["content", "tag", "date"]);
    expect(mw?.argsRequired).toEqual(["content"]);
  });

  it("executor：design_guide 进同步裁决器；memory 走 routed-in-host，绝不假装写文件", () => {
    const exec = read("src/canvasops/executor.ts");
    expect(exec).toContain('case "design_guide"');
    expect(exec).toContain('case "memory_write":');
    expect(exec).toContain('case "memory_read":');
    // memory 的同步裁决器分支必须 fail（文件 IO 是 host 独占副作用）
    const mwAt = exec.indexOf('case "memory_write":');
    expect(exec.slice(mwAt, mwAt + 400)).toContain("WC_CANVAS_ROUTED_IN_HOST");
  });

  it("host：memory 编排消费的键都在契约里；平台绝不代写记忆（Agent 自己写）", () => {
    const host = read("src/canvasops/host.tsx");
    expect(host).toContain('invoke("agent_memory_write"');
    expect(host).toContain('invoke("agent_memory_read"');
    // 纠偏锁（2026-11-18）：平台不替第三方 Agent 写记忆——reverse_from_dir 回包只带 reminder 提示
    expect(host).toContain("reminder");
    expect(host).toContain("请自行调用 memory_write");
    // 且反推分支里没有 invoke agent_memory_write（平台代写已删）
    const rfdAt = host.indexOf('req.action === "reverse_from_dir"');
    const rfdBlock = host.slice(rfdAt, host.indexOf('req.action === "reverse_remap"'));
    expect(rfdBlock).not.toContain('invoke("agent_memory_write"');
  });

  it("Rust 侧命令存在且已注册 invoke_handler；project.json 暴露 memoryDir", () => {
    const rs = read("src-tauri/src/interface/commands/agent_memory.rs");
    expect(rs).toContain("pub async fn agent_memory_write");
    expect(rs).toContain("pub async fn agent_memory_read");
    expect(rs).toContain("agent-memory");
    const lib = read("src-tauri/src/lib.rs");
    expect(lib).toContain("agent_memory::agent_memory_write");
    expect(lib).toContain("agent_memory::agent_memory_read");
    const pc = read("src-tauri/src/interface/agent_api/project_context.rs");
    expect(pc).toContain('"memoryDir"');
    expect(pc).toContain("agent-memory");
  });
});

// ───── 第二十一轮：viewPlan（视图规划建议草案）锁 ─────
describe("viewPlanFromIr — 阶段③视图规划建议（事实搬运，不发明）", () => {
  it("从 IR 摘要直接给 name/id/path/source/status 草案", () => {
    const plan = viewPlanFromIr({
      pages: [
        { viewSlug: "home", url: "https://x.test/", isEntry: true, status: "captured", title: "首页" },
        { viewSlug: "en-about", url: "https://x.test/en/about", status: "captured", title: "About" },
        { viewSlug: "en-projects-terminal", url: "https://x.test/en/projects/terminal", status: "skipped" },
      ],
    });
    expect(plan).toEqual([
      { name: "首页", id: "view_home", path: "/", source: "entry", status: "captured" },
      { name: "About", id: "view_en-about", path: "/en/about", source: "siteMap/captured", status: "captured" },
      { name: "en-projects-terminal", id: "view_en-projects-terminal", path: "/en/projects/terminal", source: "siteMap/skipped（占位视图）", status: "skipped" },
    ]);
  });

  it("原始 IR 的 meta.title 也兼容；空/坏 URL 不猜 path", () => {
    const plan = viewPlanFromIr({
      pages: [
        { viewSlug: "raw", url: "/relative", meta: { title: "原始 IR 标题" } },
        { viewSlug: "bad", url: "not a url" },
      ],
    });
    expect(plan[0]).toMatchObject({ name: "原始 IR 标题", id: "view_raw", path: null });
    expect(plan[1].id).toBe("view_bad");
    expect(plan[1].path).toBeNull();
  });

  it("reverse_inspect 回包把 viewPlan 作为顶层事实给出（无 jobId 时空数组）", async () => {
    const deps = fakeDeps({
      artifactRead: async (_jobId, rel) => rel === "site.ir.json"
        ? JSON.stringify({ pages: [{ viewSlug: "home", url: "https://x.test/", status: "captured", title: "首页" }] })
        : null,
    });
    const d = await runReverseInspect(deps, { jobId: "j1" });
    expect(d.viewPlan).toEqual([
      { name: "首页", id: "view_home", path: "/", source: "siteMap/captured", status: "captured" },
    ]);
    const empty = await runReverseInspect(fakeDeps(), {});
    expect(empty.viewPlan).toEqual([]);
  });

  it("reverse_inspect nextActions 前置'读源码全貌'，并声明 IR/localPath 只是骨架/构建产物（第二十七轮 P0-1）", async () => {
    const d = await runReverseInspect(fakeDeps(), {});
    const joined = ((d.nextActions as string[]) ?? []).join(" ");
    expect(joined).toContain("referenceDir");
    expect(joined).toContain("源码");
    expect(joined).toContain("localPath");
    expect(joined).toContain("骨架");
  });
});
