/**
 * M9 第三来源（本地静态包 / 已绑定接管项目）的锁测试。
 *
 * 覆盖三处新事实：
 * 1. `irSourceFromArtifact`：{jobDir}/source.json → SiteIR.source（缺文件/坏数据一律回退 url）；
 * 2. 管线端到端：本地来源的 source.kind 真的进了 site.ir.json（老作业行为不变）；
 * 3. 向导纯逻辑：静态根挑选、入口 slug、jobId 派生、采集按钮门控。
 */
import { describe, expect, it } from "vitest";
import {
  irSourceFromArtifact,
  runDeterministicPipeline,
  SOURCE_ARTIFACT_REL,
  type PipelineIo,
} from "../pipeline/runPipeline";
import type { CapturedDomJson, CapturedDomNode, CapturedMeta } from "../structure/buildSiteIr";
import type { ComponentSpecSource } from "../mapper/validateProposal";
import type { ComponentDefaultsSource } from "../mapper/materialize";
import {
  entriesUnderCandidate,
  localBuildOffer,
  localCaptureBlock,
  localEntrySlug,
  pickDefaultCandidate,
  suggestJobIdForLocal,
} from "../pipeline/wizardModel";
import { isSafeIdent } from "../capture/artifacts";

// ───────── 采集夹具（形状 = collector_script.rs 产物） ─────────

function homeDom(url: string): CapturedDomJson {
  const nodes: CapturedDomNode[] = [
    { i: 0, p: -1, tag: "body", sel: "body", rect: [0, 0, 1440, 1200], disp: "block", attrs: {} },
    { i: 1, p: 0, tag: "header", sel: "body > header", rect: [0, 0, 1440, 72], disp: "block", attrs: {} },
    { i: 2, p: 0, tag: "section", sel: "body > section", rect: [0, 72, 1440, 400], disp: "block", attrs: { class: "hero" } },
    { i: 3, p: 2, tag: "h1", sel: "body > section > h1", rect: [320, 120, 800, 56], disp: "block", attrs: {}, txt: "标题" },
  ];
  const meta: CapturedMeta = {
    title: "T", description: "", favicon: "", url,
    contentWidth: 1440, contentHeight: 1200, dpr: 1, viewport: 1440,
    links: [], images: [], stylesheets: [],
  };
  return { meta, nodes };
}

class MemIo implements PipelineIo {
  files = new Map<string, string>();
  ledger: Array<{ stage: string; status: string; nextAction: string }> = [];
  async listCapturedPages() {
    return ["home@1440"];
  }
  async readJobFile(rel: string) {
    return this.files.has(rel) ? this.files.get(rel)! : null;
  }
  async writeJobFile(rel: string, content: string) {
    this.files.set(rel, content);
  }
  async ledgerWrite(e: { stage: string; status: string; nextAction: string }) {
    this.ledger.push(e);
  }
  seed(rel: string, obj: unknown) {
    this.files.set(rel, typeof obj === "string" ? obj : JSON.stringify(obj));
  }
}

const SPEC_KEYS: Record<string, string[]> = {
  container: ["backgroundEnabled", "backgroundColor"],
  text: ["content", "fontSize", "color"],
  "navbar-horizontal": ["menuItems"],
};
const fakeSpec: ComponentSpecSource = {
  has: (t) => t in SPEC_KEYS,
  configKeys: (t) => (t in SPEC_KEYS ? new Set(SPEC_KEYS[t]) : null),
};
const fakeDefaults: ComponentDefaultsSource = { defaults: (type) => ({ __def: type }) };
const deps = { spec: fakeSpec, defaults: fakeDefaults, now: () => 1793000000 };

function seededIo(source?: unknown): MemIo {
  const io = new MemIo();
  io.seed("capture/home/1440/dom.json", homeDom("http://127.0.0.1:5599/"));
  io.seed("capture/home/1440/computed.json", { nodeStyles: [], samples: [] });
  if (source !== undefined) io.seed(SOURCE_ARTIFACT_REL, source);
  return io;
}

// ───────── irSourceFromArtifact ─────────

describe("irSourceFromArtifact（来源事实 → SiteIR.source）", () => {
  it("缺文件 = M9 之前的老作业 → 回退 url，entryUrl 用实测值", () => {
    expect(irSourceFromArtifact(null, "https://a.example.com/")).toEqual({
      kind: "url",
      entryUrl: "https://a.example.com/",
    });
  });

  it("坏 JSON / kind 不在词表 → 一律回退 url（不猜）", () => {
    expect(irSourceFromArtifact("{ not json").kind).toBe("url");
    expect(irSourceFromArtifact(JSON.stringify({ kind: "ftp" })).kind).toBe("url");
    expect(irSourceFromArtifact(JSON.stringify({}))).toEqual({ kind: "url" });
  });

  it("local-dir 带出 localPath 与投影地址（本地采集记录的是当时真实采了什么）", () => {
    const raw = JSON.stringify({
      kind: "local-dir",
      localPath: "/Users/dev/site/dist",
      entryUrl: "http://127.0.0.1:5599/pricing.html",
      entryRel: "pricing.html",
    });
    expect(irSourceFromArtifact(raw, "http://被忽略/")).toEqual({
      kind: "local-dir",
      entryUrl: "http://127.0.0.1:5599/pricing.html",
      localPath: "/Users/dev/site/dist",
    });
  });

  it("url 来源即便写了脏 localPath 也不污染 IR", () => {
    const raw = JSON.stringify({ kind: "url", localPath: "/etc" });
    expect(irSourceFromArtifact(raw)).toEqual({ kind: "url" });
  });

  it("adopted-project 是同词表的第三种来源", () => {
    const ok = irSourceFromArtifact(JSON.stringify({ kind: "adopted-project", localPath: "/p" }));
    expect(ok).toEqual({ kind: "adopted-project", localPath: "/p" });
  });

  it("新作业带出 referenceDir / deployRoot，且不与 localPath 混成一个路径", () => {
    const raw = JSON.stringify({
      kind: "local-dir",
      referenceDir: "/Users/dev/site",
      localPath: "/Users/dev/site/.svelte-kit/cloudflare",
      deployRoot: "/Users/dev/site/.svelte-kit/cloudflare",
      entryUrl: "http://127.0.0.1:5599/zh/index.html",
    });
    expect(irSourceFromArtifact(raw)).toEqual({
      kind: "local-dir",
      entryUrl: "http://127.0.0.1:5599/zh/index.html",
      referenceDir: "/Users/dev/site",
      localPath: "/Users/dev/site/.svelte-kit/cloudflare",
      deployRoot: "/Users/dev/site/.svelte-kit/cloudflare",
    });
  });

  it("老作业没有新字段 → 逐字保持 M9 形状（零回归）", () => {
    const raw = JSON.stringify({ kind: "local-dir", localPath: "/Users/dev/site/dist" });
    expect(irSourceFromArtifact(raw)).toEqual({ kind: "local-dir", localPath: "/Users/dev/site/dist" });
  });

  it("url 来源即便写了脏 referenceDir / deployRoot 也不污染 IR", () => {
    expect(irSourceFromArtifact(JSON.stringify({
      kind: "url", referenceDir: "/etc", deployRoot: "/etc", localPath: "/etc",
    }))).toEqual({ kind: "url" });
  });
});

// ───────── 管线端到端 ─────────

describe("管线：来源事实进 site.ir.json", () => {
  it("本地来源跑完整管线 → ir.source.kind = local-dir 且带 localPath", async () => {
    const io = seededIo({
      kind: "local-dir",
      localPath: "/Volumes/proj/dist",
      entryUrl: "http://127.0.0.1:5599/",
      entryRel: "",
    });
    const out = await runDeterministicPipeline({ jobId: "job-local" }, io, deps);
    expect(out.ir.source.kind).toBe("local-dir");
    expect(out.ir.source.localPath).toBe("/Volumes/proj/dist");
    expect(out.ir.source.entryUrl).toBe("http://127.0.0.1:5599/");
    // 其余字段仍由采集事实派生（来源只换 kind/入口，不改结构规则）
    expect(out.ir.source.viewports).toEqual([1440]);
    expect(out.ir.source.capturedAt).toBe(1793000000);
    expect(out.report.totalComponents).toBeGreaterThan(0);
  });

  it("本地来源的两路径口径真的写进 site.ir.json（外部 Agent 靠它找参考网站目录）", async () => {
    const io = seededIo({
      kind: "local-dir",
      referenceDir: "/Volumes/proj",
      localPath: "/Volumes/proj/dist",
      deployRoot: "/Volumes/proj/dist",
      entryUrl: "http://127.0.0.1:5599/",
    });
    const out = await runDeterministicPipeline({ jobId: "job-two-paths" }, io, deps);
    const written = JSON.parse(io.files.get("site.ir.json")!);
    expect(out.ir.source.referenceDir).toBe("/Volumes/proj");
    expect(out.ir.source.deployRoot).toBe("/Volumes/proj/dist");
    expect(written.source.referenceDir).toBe("/Volumes/proj");
    expect(written.source.localPath).toBe("/Volumes/proj/dist");
  });

  it("没有 source.json → 行为与 M9 之前完全一致（url + 实测 entryUrl）", async () => {
    const io = seededIo();
    const out = await runDeterministicPipeline({ jobId: "job-url" }, io, deps);
    expect(out.ir.source.kind).toBe("url");
    expect(out.ir.source.entryUrl).toBe("http://127.0.0.1:5599/");
    expect(out.ir.source.localPath).toBeUndefined();
  });

  it("source.json 写坏不影响出图（回退 url，闸门照常裁决）", async () => {
    const io = seededIo("{ broken");
    const out = await runDeterministicPipeline({ jobId: "job-broken" }, io, deps);
    expect(out.ir.source.kind).toBe("url");
    expect(out.report.totalComponents).toBeGreaterThan(0);
  });
});

// ───────── 向导纯逻辑 ─────────

describe("向导本地来源逻辑", () => {
  const cands = [
    { rel: "dist", exists: true, hasIndexHtml: true, htmlCount: 3 },
    { rel: "public", exists: true, hasIndexHtml: false, htmlCount: 1 },
    { rel: "build", exists: false, hasIndexHtml: false, htmlCount: 0 },
    { rel: "", exists: true, hasIndexHtml: false, htmlCount: 0 },
  ];

  it("默认静态根只认磁盘事实，不返回不可用候选", () => {
    expect(pickDefaultCandidate(cands)?.rel).toBe("dist");
    expect(pickDefaultCandidate(cands.slice(1))?.rel).toBe("public");
    expect(pickDefaultCandidate([cands[2], cands[3]])).toBeNull();
    expect(pickDefaultCandidate(undefined)).toBeNull();
    expect(pickDefaultCandidate([])).toBeNull();
  });

  it("入口列表按静态根切分并去掉前缀", () => {
    const entries = ["index.html", "dist/index.html", "dist/about.html", "public/x.html"];
    expect(entriesUnderCandidate(entries, "dist")).toEqual(["index.html", "about.html"]);
    expect(entriesUnderCandidate(entries, "")).toEqual(entries);
    expect(entriesUnderCandidate(undefined, "dist")).toEqual([]);
  });

  it("入口 → 页面 slug：index 归 home，目录型入口取目录名", () => {
    expect(localEntrySlug("")).toBe("home");
    expect(localEntrySlug("index.html")).toBe("home");
    expect(localEntrySlug("about.html")).toBe("about");
    expect(localEntrySlug("pricing/index.html")).toBe("pricing");
    expect(localEntrySlug("blog/post-1.html")).toBe("blog-post-1");
    expect(localEntrySlug("中文页面.html")).not.toBe("");
    expect(isSafeIdent(localEntrySlug("a/b/index.HTML"))).toBe(true);
  });

  it("jobId 派生过白名单，非 ASCII 目录名也不炸", () => {
    const id = suggestJobIdForLocal("/Users/dev/My Site", 1793000000);
    expect(isSafeIdent(id)).toBe(true);
    expect(id.startsWith("rev-my-site-")).toBe(true);
    expect(isSafeIdent(suggestJobIdForLocal("/项目/中文站", 1793000000))).toBe(true);
    expect(isSafeIdent(suggestJobIdForLocal("", 1793000000))).toBe(true);
  });

  it("采集门控给的是「下一步怎么改」，不是笼统的禁用", () => {
    expect(localCaptureBlock({ localPath: "", candidatePath: "", entry: "", jobId: "j1" })).toContain("选择本地前端项目目录");
    expect(localCaptureBlock({ localPath: "/a/b", candidatePath: "relative", entry: "i.html", jobId: "j1" })).toContain("绝对路径");
    expect(localCaptureBlock({ localPath: "/a/b", candidatePath: "/a/b/dist", entry: "", jobId: "j1" })).toContain("index.html");
    expect(localCaptureBlock({ localPath: "/a/b", candidatePath: "/a/b/dist", entry: "i.html", jobId: "bad id" })).toContain("jobId");
    expect(localCaptureBlock({ localPath: "/a/b", candidatePath: "/a/b/dist", entry: "i.html", jobId: "j1" })).toBeNull();
  });

  it("框架项目缺产物 = 先构建再反推（M13 转向：项目语义，不是「目录错了」）", () => {
    const vue = localCaptureBlock({ localPath: "/a/b", candidatePath: "/a/b", entry: "", jobId: "j1", framework: "vue" });
    expect(vue).toContain("vue");
    expect(vue).toContain("构建");
    expect(vue).toContain("探测");
    // static-html / unknown 没有"构建"可建议：仍指回 index.html 事实
    expect(localCaptureBlock({ localPath: "/a/b", candidatePath: "/a/b", entry: "", jobId: "j1", framework: "static-html" })).toContain("index.html");
    expect(localCaptureBlock({ localPath: "/a/b", candidatePath: "/a/b", entry: "", jobId: "j1", framework: "unknown" })).toContain("index.html");
    // 不传 framework（老调用）走静态文案，零破坏
    expect(localCaptureBlock({ localPath: "/a/b", candidatePath: "/a/b", entry: "", jobId: "j1" })).toContain("index.html");
  });

  it("一键构建门控：只在「可构建 + 无产物」时出现，有产物或不符构建的目录都不打扰（M14）", () => {
    const dist = [{ exists: true, hasIndexHtml: true, htmlCount: 1 }];
    const empty = [{ exists: false, hasIndexHtml: false, htmlCount: 0 }];
    // 已有可用产物 → 不打扰（即便有 package.json）
    expect(localBuildOffer({ hasPackageJson: true, framework: "vue", candidates: dist }).show).toBe(false);
    // 有 package.json 但无产物 → 提供构建
    const offer = localBuildOffer({ hasPackageJson: true, framework: "react", candidates: empty });
    expect(offer.show).toBe(true);
    expect(offer.reason).toBe("");
    // 无 package.json（纯静态/非项目）→ 不提供构建，给原因
    const nope = localBuildOffer({ hasPackageJson: false, framework: "static-html", candidates: empty });
    expect(nope.show).toBe(false);
    expect(nope.reason).toContain("package.json");
    // candidates 缺省（老探测数据形状）不炸：按无产物裁决
    expect(localBuildOffer({ hasPackageJson: true, framework: "angular" }).show).toBe(true);
  });
});
