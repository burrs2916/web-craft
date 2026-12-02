/**
 * 暗盒反推 harness（沙箱/CI 版，无 Tauri GUI）
 *
 * 消费 scripts/reverse-capture.mjs 产出的采集文件：
 *   /tmp/reverse-job/capture/{slug}/{viewport}/{dom,computed}.json
 * 用真实组件注册表跑确定性管线（与真实反推同一条链），然后 codegen 出
 * 发布端 HTML 到 /tmp/reverse-job/dist/，供 headless 截图与参考站对比。
 *
 * 运行：
 *   npx vitest run src/reverse/pipeline/__test__/reverseHarness.test.ts
 */
import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";

import { componentRegistry, registerBuiltinComponents } from "../../../editor/registry";
import { registrySpecSource } from "../../mapper/validateProposal";
import { registryDefaultsSource } from "../../mapper/materialize";
import { runDeterministicPipeline, type PipelineIo } from "../runPipeline";
import { generateHTML } from "../../../codegen";

const JOB = "/tmp/reverse-job";

/** 扫描 capture/ 下 dom+computed 齐备的 slug@viewport */
function listCapturedPages(): string[] {
  const capRoot = resolve(JOB, "capture");
  if (!existsSync(capRoot)) return [];
  const out: string[] = [];
  for (const slug of readdirSync(capRoot)) {
    const slugDir = resolve(capRoot, slug);
    if (!existsSync(slugDir) || !readdirSync(slugDir)) continue;
    for (const vp of readdirSync(slugDir)) {
      const vpDir = resolve(slugDir, vp);
      const hasDom = existsSync(resolve(vpDir, "dom.json"));
      const hasComp = existsSync(resolve(vpDir, "computed.json"));
      if (hasDom && hasComp && /^\d+$/.test(vp)) out.push(`${slug}@${vp}`);
    }
  }
  return out.sort();
}

const io: PipelineIo = {
  listCapturedPages: async () => listCapturedPages(),
  readJobFile: async (rel: string) => {
    const p = resolve(JOB, rel);
    if (!existsSync(p)) return null;
    return readFileSync(p, "utf8");
  },
  writeJobFile: async (rel: string, content: string) => {
    const p = resolve(JOB, rel);
    mkdirSync(resolve(p, ".."), { recursive: true });
    writeFileSync(p, content);
  },
  ledgerWrite: async (entry) => {
    writeFileSync(resolve(JOB, "ledger.log"), `${new Date().toISOString()} ${JSON.stringify(entry)}\n`, { flag: "a" });
  },
};

function buildDeps() {
  if (componentRegistry.getAll().length === 0) registerBuiltinComponents();
  return {
    spec: registrySpecSource(componentRegistry),
    defaults: registryDefaultsSource(componentRegistry),
  };
}

describe("reverse pipeline harness (headless)", () => {
  const hasCapture = existsSync(resolve(JOB, "capture"));
  it.skipIf(!hasCapture)("runs deterministic pipeline on captured biosphere-static and emits HTML", async () => {
    const pages = listCapturedPages();
    console.log("[harness] captured pages:", pages);
    expect(pages.length).toBeGreaterThan(0);

    const deps = buildDeps();
    const outcome = await runDeterministicPipeline(
      { jobId: "cli-headless", entryPageSlug: "home", preferViewport: 1440 },
      io,
      deps,
    );

    console.log("[harness] ir pages:", outcome.ir.pages.map((p) => p.viewSlug));
    console.log("[harness] validation:", JSON.stringify(outcome.validation.stats));
    console.log("[harness] components:", outcome.report.totalComponents, "needsReview:", outcome.report.needsReviewTotal);
    console.log("[harness] accepted types:", [...new Set(outcome.validation.accepted.map((a) => a.componentType))].join(" "));
    console.log("[harness] fitMode:", (outcome.scene.views ?? []).map((v) => `${v.id}:${v.canvasConfig?.fitMode ?? "unset"}`).join(", "));

    // codegen → HTML
    const pages2 = generateHTML(outcome.scene, { framework: "static-html", preview: false });
    const distDir = resolve(JOB, "dist");
    mkdirSync(distDir, { recursive: true });
    // 清掉上一轮残留的 .html（视图重排后文件名会变，避免脏文件混进对比）
    for (const old of readdirSync(distDir)) {
      if (old.endsWith(".html")) unlinkSync(resolve(distDir, old));
    }
    for (const pg of pages2) {
      writeFileSync(resolve(distDir, pg.filename), pg.html);
      console.log("[harness] wrote", pg.filename, "(", pg.html.length, "bytes )");
    }
    expect(pages2.length).toBeGreaterThan(0);
    expect(existsSync(resolve(distDir, "index.html"))).toBe(true);

    // P0 契约：入口/活动视图（home）必须发布成 index.html，而不是按 slug 字母序落到 about。
    // 反推产物 views 顺序为 [about, home, projects]（字母序），activeViewId=view_home（不在首位）。
    const indexPage = pages2.find((p) => p.filename === "index.html");
    expect(indexPage, "入口视图必须发布成 index.html").toBeTruthy();
    expect(indexPage!.viewId, "index.html 必须对应 activeViewId 指向的入口视图").toBe(outcome.scene.activeViewId);
    // 首页文案必须是 Home 的 hero，不是 About 的
    expect(indexPage!.html).toContain("Projects by burrs2916");
    expect(indexPage!.html).not.toContain("Hi, I&#39;m burrs2916");
    // 全链路同源：__WC_NAV_MAP 里 home 也必须指向 index.html（菜单 href 不烘旧文件名）
    const navMatch = indexPage!.html.match(/window\.__WC_NAV_MAP=(\{.*?\});/);
    expect(navMatch, "首页应注入导航映射").toBeTruthy();
    expect(JSON.parse(navMatch![1]).views[outcome.scene.activeViewId!]).toBe("index.html");

    // sanity: at least the entry view is present
    expect((outcome.scene.views ?? []).length).toBeGreaterThan(0);
  });
});
