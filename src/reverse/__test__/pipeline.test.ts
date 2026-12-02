/**
 * M4-B 管线编排层锁测试：
 * - runDeterministicPipeline：采集 → IR → 规则提案 → 闸门 → 物化 → report → LEDGER 全链；
 * - 磁盘优先：已有 blocks.map.json 不覆盖（usedDiskBlocksMap）；
 * - 确定性重放：同输入两次运行，scene.draft.json / report.md 字节级一致；
 * - importScene / wizardModel 纯函数面。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CapturedDomJson, CapturedMeta, CapturedDomNode } from "../structure/buildSiteIr";
import {
  runDeterministicPipeline,
  groupCapturedPages,
  collectRoleMap,
  mergeLlmOntoRules,
  type PipelineIo,
} from "../pipeline/runPipeline";
import type { MappingProposal } from "../siteIr";
import type { ComponentSpecSource } from "../mapper/validateProposal";
import type { ComponentDefaultsSource } from "../mapper/materialize";
import type { SiteIR } from "../siteIr";
import type { SceneDSL as SceneDSLTest } from "../../types/scene";
import { prepareImportedScene, parseSceneDraftJson } from "../pipeline/importScene";
import {
  suggestJobId,
  entrySlugFor,
  isHttpUrl,
  captureRows,
  proposalRows,
  diskStageLabel,
} from "../pipeline/wizardModel";
import type { CaptureJobStatus } from "../capture/artifacts";

// ───────── 采集 JSON 夹具（字段形状 = collector_script.rs） ─────────

class DomFixture {
  nodes: CapturedDomNode[] = [];
  private seq = 0;
  meta(patch: Partial<CapturedMeta> = {}): CapturedMeta {
    return {
      title: "T", description: "", favicon: "", url: "https://example.com/",
      contentWidth: 1440, contentHeight: 1200, dpr: 1, viewport: 1440,
      links: [], images: [], stylesheets: [], ...patch,
    };
  }
  add(p: number, tag: string, opts: { rect?: [number, number, number, number]; txt?: string; attrs?: Record<string, unknown> } = {}): number {
    const i = this.seq++;
    this.nodes.push({
      i, p, tag, sel: p < 0 ? "body" : `body > ${tag}:nth-child(${i})`.replace("nth-child", "nth-child"),
      rect: opts.rect ?? [0, 0, 100, 20], disp: "block", attrs: opts.attrs ?? {}, txt: opts.txt,
    });
    return i;
  }
  dom(patch: Partial<CapturedMeta> = {}): CapturedDomJson {
    return { meta: this.meta(patch), nodes: this.nodes };
  }
}

function homeDom(): CapturedDomJson {
  const f = new DomFixture();
  const body = f.add(-1, "body");
  f.add(body, "header", { rect: [0, 0, 1440, 72] });
  const hero = f.add(body, "section", { rect: [0, 72, 1440, 400], attrs: { class: "hero" } });
  f.add(hero, "h1", { rect: [320, 120, 800, 56], txt: "标题" });
  f.add(hero, "p", { rect: [320, 200, 800, 40], txt: "副标题" });
  const foot = f.add(body, "footer", { rect: [0, 1000, 1440, 200] });
  f.add(foot, "p", { rect: [320, 1080, 800, 30], txt: "版权" });
  return f.dom({ url: "https://example.com/" });
}

function pricingDom(): CapturedDomJson {
  const f = new DomFixture();
  const body = f.add(-1, "body");
  f.add(body, "header", { rect: [0, 0, 1440, 72] });
  f.add(body, "h1", { rect: [0, 100, 1440, 48], txt: "定价" });
  return f.dom({ url: "https://example.com/pricing" });
}

// ───────── 内存 IO ─────────

class MemIo implements PipelineIo {
  files = new Map<string, string>();
  ledger: Array<{ stage: string; status: string; nextAction: string; logLine?: string }> = [];
  constructor(public pages: string[]) {}
  async listCapturedPages() {
    return this.pages;
  }
  async readJobFile(rel: string) {
    return this.files.has(rel) ? this.files.get(rel)! : null;
  }
  async writeJobFile(rel: string, content: string) {
    this.files.set(rel, content);
  }
  async ledgerWrite(e: { stage: string; status: string; nextAction: string; notes?: string; logLine?: string }) {
    this.ledger.push(e);
  }
  seed(rel: string, obj: unknown) {
    this.files.set(rel, typeof obj === "string" ? obj : JSON.stringify(obj));
  }
}

function seedHome(io: MemIo) {
  io.seed("capture/home/1440/dom.json", homeDom());
  io.seed("capture/home/1440/computed.json", { nodeStyles: [], samples: [] });
}
function seedPricing(io: MemIo) {
  io.seed("capture/pricing/1440/dom.json", pricingDom());
  io.seed("capture/pricing/1440/computed.json", { nodeStyles: [], samples: [] });
}

const SPEC_KEYS: Record<string, string[]> = {
  container: ["backgroundEnabled", "backgroundColor"],
  text: ["content", "fontSize", "color"],
  "navbar-horizontal": ["menuItems"],
  list: ["items"],
  accordion: ["items"],
};
const fakeSpec: ComponentSpecSource = {
  has: (t) => t in SPEC_KEYS,
  configKeys: (t) => (t in SPEC_KEYS ? new Set(SPEC_KEYS[t]) : null),
};
const fakeDefaults: ComponentDefaultsSource = { defaults: (type) => ({ __def: type }) };
const deps = { spec: fakeSpec, defaults: fakeDefaults, now: () => 1793000000 };

// ───────── 用例 ─────────

describe("groupCapturedPages / collectRoleMap", () => {
  it("slug+视口分组排序确定性", () => {
    const g = groupCapturedPages(["pricing@768", "home@1440", "home@390", "bad", "x@abc"]);
    expect([...g.keys()]).toEqual(["home", "pricing"]);
    expect(g.get("home")).toEqual([390, 1440]);
  });
  it("角色表覆盖嵌套与归并残件（命名空间键）", () => {
    const ir: SiteIR = {
      version: 1, jobId: "j", source: { kind: "url", capturedAt: 0, viewports: [1440] },
      siteMap: { pages: [], entryIndex: 0 }, stats: { pageCount: 1, blockCount: 0, mergedGroups: 0, unresolvedCount: 0 },
      pages: [{
        viewSlug: "home", url: "", viewport: { width: 1440, height: 900 }, unresolved: [],
        root: { id: "root", role: "section", tag: "body", provenance: { sourcePageUrl: "", sourceSelector: "body", sourceRect: { x: 0, y: 0, width: 1, height: 1 } }, content: [], children: [
          { id: "n1", role: "hero", tag: "div", provenance: { sourcePageUrl: "", sourceSelector: ".hero", sourceRect: { x: 0, y: 0, width: 1, height: 1 } }, content: [], children: [], items: [{ selector: ".a", content: [], blocks: [{ id: "n9", role: "form", tag: "form", provenance: { sourcePageUrl: "", sourceSelector: ".f", sourceRect: { x: 0, y: 0, width: 1, height: 1 } }, content: [], children: [] }] }] },
        ] },
      }],
    } as unknown as SiteIR;
    const roles = collectRoleMap(ir);
    expect(roles.get("home#n1")).toBe("hero");
    expect(roles.get("home#n9")).toBe("form");
  });
});

describe("runDeterministicPipeline", () => {
  it("无采集 → 明确报错（不静默产空草稿）", async () => {
    const io = new MemIo([]);
    await expect(runDeterministicPipeline({ jobId: "j1" }, io, deps)).rejects.toThrow(/WC_REVERSE_NO_CAPTURE/);
  });

  it("单页全链：四产物 + LEDGER handoff", async () => {
    const io = new MemIo(["home@1440"]);
    seedHome(io);
    const out = await runDeterministicPipeline({ jobId: "j1" }, io, deps);
    expect(out.usedDiskBlocksMap).toBe(false);
    expect(out.artifactsWritten).toEqual([
      "site.ir.json", "mapping-hints.json", "blocks.map.json", "scene.draft.json", "report.md", "fidelity.json",
    ]);
    expect(io.files.has("site.ir.json")).toBe(true);
    const map = JSON.parse(io.files.get("blocks.map.json")!);
    expect(map.source).toBe("rules");
    // mapping-hints：规则词表 × 注入注册表过滤（fakeSpec 只有 container/text/navbar-horizontal/list/accordion）
    const hints = JSON.parse(io.files.get("mapping-hints.json")!);
    expect(hints.version).toBe(1);
    expect(hints.types.header).toEqual(["navbar-horizontal", "container"]);
    expect(hints.types.hero).toEqual(["container", "text"]);
    // steps 主件不在 fakeSpec，但 list 退化档在 → 过滤只删不存在的主件，不退掉兜底
    expect(hints.types.steps).toEqual(["list"]);
    expect(hints.types.gallery).toEqual(["list"]);
    expect(out.scene.views?.length).toBe(1);
    expect(out.scene.views?.[0].canvasConfig?.fitMode).toBe("width-fill");
    expect(out.report.totalComponents).toBeGreaterThan(0);
    expect(io.ledger[0].stage).toBe("handoff");
    expect(io.ledger[0].nextAction).toContain("导入为可运维网站");
    expect(out.reportMd).toContain("复刻保真度报告 — j1");
  });

  it("fidelity.json 是 Agent 可直接消费的结构化账本，与 report.md 同源", async () => {
    const io = new MemIo(["home@1440"]);
    seedHome(io);
    const out = await runDeterministicPipeline({ jobId: "j-fidelity" }, io, deps);
    const raw = io.files.get("fidelity.json");
    expect(raw).toBeDefined();
    const f = JSON.parse(raw!);
    expect(f.schema).toBe("web-craft/reverse-fidelity@1");
    expect(f.jobId).toBe("j-fidelity");
    // 与 report/validation 同源：组件数、闸门统计逐字对齐
    expect(f.validation).toEqual(out.validation.stats);
    expect(f.views.reduce((n: number, v: { componentCount: number }) => n + v.componentCount, 0)).toBe(
      out.report.totalComponents,
    );
    // needsReview 逐条结构化：raw 保留原文、code 派生、severity 二值
    expect(f.needsReview).toHaveLength(out.report.needsReviewTotal);
    for (const n of f.needsReview) {
      expect(typeof n.raw).toBe("string");
      expect(typeof n.code).toBe("string");
      expect(["capability-gap", "data-quality"]).toContain(n.severity);
    }
    // code 分组计数与明细条数守恒
    expect((Object.values(f.needsReviewByCode) as number[]).reduce((a, b) => a + b, 0)).toBe(
      f.needsReview.length,
    );
    // 无样式采集证据结构完整（clean 也给出 verdict，Agent 无需判字段有无）
    expect(["clean", "suspect"]).toContain(f.capture.styleless.verdict);
    expect(Array.isArray(f.capture.styleless.suspectPages)).toBe(true);
    // 返回值里也带上同一份，调用方不必再读盘
    expect(out.fidelity.schema).toBe("web-craft/reverse-fidelity@1");
  });

  it("多页：home 为入口，pricing 成第二视图", async () => {
    const io = new MemIo(["home@1440", "pricing@1440"]);
    seedHome(io);
    seedPricing(io);
    const out = await runDeterministicPipeline({ jobId: "j2" }, io, deps);
    expect(out.scene.views?.map((v) => v.id)).toEqual(["view_home", "view_pricing"]);
    expect(out.scene.activeViewId).toBe("view_home");
  });

  it("rules 档按当前 IR 重生成：续跑覆盖落盘、同输入产物字节同源；LLM 档才磁盘优先", async () => {
    const io = new MemIo(["home@1440"]);
    seedHome(io);
    const first = await runDeterministicPipeline({ jobId: "j3" }, io, deps);
    expect(first.usedDiskBlocksMap).toBe(false);
    const mapText = io.files.get("blocks.map.json")!;
    // 纯 rules 档在盘 + 重跑：按当前 IR 重生成（不是原样复用）——
    // 原样复用会让续采新页零提案 → 走出厂白底容器 → 发布页整页白屏（实测 en-about 白屏根因）。
    // 同输入重生成 = 字节级同源，对旧页零回归。
    const io2 = new MemIo(["home@1440"]);
    seedHome(io2);
    io2.seed("blocks.map.json", mapText);
    const second = await runDeterministicPipeline({ jobId: "j3" }, io2, deps);
    expect(second.usedDiskBlocksMap).toBe(false);
    expect(second.artifactsWritten).toContain("blocks.map.json");
    expect(io2.files.get("blocks.map.json")).toBe(mapText);
    expect(io2.files.get("scene.draft.json")).toBe(io.files.get("scene.draft.json"));
  });

  it("确定性重放：同输入两次运行产物字节级一致", async () => {
    const a = new MemIo(["home@1440"]);
    seedHome(a);
    await runDeterministicPipeline({ jobId: "j4" }, a, deps);
    const b = new MemIo(["home@1440"]);
    seedHome(b);
    await runDeterministicPipeline({ jobId: "j4" }, b, deps);
    expect(b.files.get("scene.draft.json")).toBe(a.files.get("scene.draft.json"));
    expect(b.files.get("report.md")).toBe(a.files.get("report.md"));
    expect(b.files.get("fidelity.json")).toBe(a.files.get("fidelity.json"));
    expect(b.files.get("mapping-hints.json")).toBe(a.files.get("mapping-hints.json"));
    // 重放时 blocks.map 已在上一次生成 → 第二次走磁盘优先分支，结果仍同字节
  });

  it("mergeLlmOntoRules：同块原位覆盖、新块追加、两侧入参不动", () => {
    const p = (blockId: string, componentType: string, config: Record<string, unknown>): MappingProposal => ({
      blockId, componentType, config, confidence: 0.6, unresolved: [],
    });
    const rules = { proposals: [p("home#a", "container", {}), p("home#b", "container", {})] };
    const disk = { proposals: [p("home#b", "text", { content: "LLM 覆写" }), p("home#c", "text", { content: "补充块" })] };
    const m = mergeLlmOntoRules(rules, disk);
    expect(m.map.proposals.map((x) => x.blockId)).toEqual(["home#a", "home#b", "home#c"]);
    expect(m.overwritten).toBe(1);
    expect(m.appended).toBe(1);
    expect(m.map.proposals[1].config).toEqual({ content: "LLM 覆写" });
    // 入参只读：基座与模型文件都不被改写（"不回写模型作者文件"的纯函数保证）
    expect(rules.proposals[1].componentType).toBe("container");
    expect(disk.proposals[0].componentType).toBe("text");
  });

  it("LLM 提案合并链：规则打底 + 盘上 llm 覆盖生效，模型文件原样保留", async () => {
    const io = new MemIo(["home@1440"]);
    seedHome(io);
    await runDeterministicPipeline({ jobId: "j6" }, io, deps);
    const rulesMap = JSON.parse(io.files.get("blocks.map.json")!);
    // 模拟 site_reverse.submit_proposals 的产物：全量转 text 覆写 + source=llm
    const llmMap = {
      version: 1,
      jobId: "j6",
      source: "llm",
      proposals: rulesMap.proposals.map((x: MappingProposal) => ({
        ...x, componentType: "text", config: { content: "LLM 覆写文案" }, confidence: 0.9, reason: "llm:manual",
      })),
    };
    const io2 = new MemIo(["home@1440"]);
    seedHome(io2);
    io2.seed("blocks.map.json", JSON.stringify(llmMap));
    const out = await runDeterministicPipeline({ jobId: "j6" }, io2, deps);
    expect(out.usedDiskBlocksMap).toBe(true);
    expect(out.mergedLlmProposals).toBe(rulesMap.proposals.length);
    // 模型作者文件不被管线回写（磁盘优先的"不覆盖"语义对 LLM 文件同样成立）
    expect(io2.files.get("blocks.map.json")).toBe(JSON.stringify(llmMap));
    // 覆盖内容真的进了草稿与报告（闸门 → 物化 → report 三点同链）
    expect(JSON.stringify(out.scene)).toContain("LLM 覆写文案");
    expect(out.reportMd).toContain("LLM 覆盖");
    // 重放同字节：合并本身确定性
    const io3 = new MemIo(["home@1440"]);
    seedHome(io3);
    io3.seed("blocks.map.json", JSON.stringify(llmMap));
    const out2 = await runDeterministicPipeline({ jobId: "j6" }, io3, deps);
    expect(io3.files.get("scene.draft.json")).toBe(io2.files.get("scene.draft.json"));
    expect(out2.mergedLlmProposals).toBe(out.mergedLlmProposals);
  });
});

describe("forceRuleRemap — 陈旧 blocks.map.json 的显式失效入口", () => {
  const STALE = "STALE_MAP_TEXT";

  /** 先按规则版跑一次，再把每条提案改成带 STALE 文案的"旧 Mapper 产物"落盘 */
  async function seedStale(source: "rules" | "llm", staleFlag = true) {
    const base = new MemIo(["home@1440"]);
    seedHome(base);
    await runDeterministicPipeline({ jobId: "j-remap" }, base, deps);
    const rulesMap = JSON.parse(base.files.get("blocks.map.json")!);
    const staleMap = {
      ...rulesMap,
      source,
      proposals: staleFlag
        ? rulesMap.proposals.map((p: MappingProposal) => ({
            ...p, componentType: "text", config: { content: STALE }, confidence: 0.9,
          }))
        : rulesMap.proposals,
    };
    const io = new MemIo(["home@1440"]);
    seedHome(io);
    io.seed("blocks.map.json", JSON.stringify(staleMap));
    return { io, staleText: JSON.stringify(staleMap) };
  }

  it("rules 档过期：默认跑即被当前 Mapper 重生成治愈（STALE 文案消失），无 remap 痕", async () => {
    const a = await seedStale("rules");
    const b = await seedStale("rules");
    const plain = await runDeterministicPipeline({ jobId: "j-remap" }, a.io, deps);
    const explicitFalse = await runDeterministicPipeline({ jobId: "j-remap", forceRuleRemap: false }, b.io, deps);
    // rules 档是 IR 的确定性函数：必须按当前 IR 重生成，不让旧提案复活
    expect(plain.usedDiskBlocksMap).toBe(false);
    expect(plain.ruleRemapApplied).toBe(false);
    expect(plain.artifactsWritten).toContain("blocks.map.json");
    expect(JSON.stringify(plain.scene)).not.toContain(STALE);
    expect(a.io.files.get("blocks.map.json")).not.toBe(a.staleText);
    expect(explicitFalse.scene).toEqual(plain.scene);
    expect(explicitFalse.reportMd).toBe(plain.reportMd);
    expect(b.io.ledger[0].logLine).toBe(a.io.ledger[0].logLine);
    expect(a.io.ledger[0].logLine).not.toContain("remap=");
  });

  it("forceRuleRemap=true：规则档被当前 Mapper 覆盖落盘，旧文案从草稿消失", async () => {
    const { io } = await seedStale("rules");
    const out = await runDeterministicPipeline({ jobId: "j-remap", forceRuleRemap: true }, io, deps);
    expect(out.ruleRemapApplied).toBe(true);
    expect(out.usedDiskBlocksMap).toBe(false);
    expect(out.mergedLlmProposals).toBe(0);
    expect(out.artifactsWritten).toContain("blocks.map.json");
    expect(JSON.stringify(out.scene)).not.toContain(STALE);
    const map = JSON.parse(io.files.get("blocks.map.json")!);
    expect(map.source).toBe("rules");
    expect(JSON.stringify(map)).not.toContain(STALE);
    expect(io.ledger[0].logLine).toContain("remap=1");
    // 覆盖落盘后，后续默认跑继续按当前 IR 重生成（同输入字节同源，不会再退回旧文件）
    const again = await runDeterministicPipeline({ jobId: "j-remap" }, io, deps);
    expect(again.usedDiskBlocksMap).toBe(false);
    expect(JSON.stringify(again.scene)).not.toContain(STALE);
    expect(again.scene).toEqual(out.scene);
  });

  it("forceRuleRemap=true 撞上 LLM 作者档：仅内存重映射，作者文件一字不动", async () => {
    const { io, staleText } = await seedStale("llm");
    const out = await runDeterministicPipeline({ jobId: "j-remap", forceRuleRemap: true }, io, deps);
    expect(out.ruleRemapApplied).toBe(true);
    expect(out.usedDiskBlocksMap).toBe(false);
    expect(out.mergedLlmProposals).toBe(0);
    expect(out.artifactsWritten).not.toContain("blocks.map.json");
    expect(io.files.get("blocks.map.json")).toBe(staleText);
    expect(JSON.stringify(out.scene)).not.toContain(STALE);
    expect(io.ledger[0].logLine).toContain("remap=1");
  });

  it("显式重映射仍是确定性重放：同输入两次产物字节级一致", async () => {
    const a = await seedStale("rules");
    const b = await seedStale("rules");
    await runDeterministicPipeline({ jobId: "j-remap", forceRuleRemap: true }, a.io, deps);
    await runDeterministicPipeline({ jobId: "j-remap", forceRuleRemap: true }, b.io, deps);
    expect(b.io.files.get("blocks.map.json")).toBe(a.io.files.get("blocks.map.json"));
    expect(b.io.files.get("scene.draft.json")).toBe(a.io.files.get("scene.draft.json"));
    expect(b.io.files.get("report.md")).toBe(a.io.files.get("report.md"));
    expect(b.io.ledger[0].logLine).toBe(a.io.ledger[0].logLine);
  });

  it("触发链贯通锁：Rust emit_scene 参数/短路/事件 与 host 透传都在位", () => {
    // 跨层纯文本契约：管线本身测不到「App 里怎么调它」。三处任一被删，外部
    // 触发面就断，而单测仍全绿 —— 用源码锁把这座桥钉住。
    const src = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");
    const rust = src("src-tauri/src/plugins/ai_agent/site_reverse_tool.rs");
    const host = src("src/reverse/pipeline/host.tsx");
    expect(rust).toContain('"forceRuleRemap": { "type": "boolean"');
    expect(rust).toContain("!regen && !force_rule_remap && draft.is_file()");
    expect(rust).toContain('"forceRuleRemap": force_rule_remap');
    // 重放类请求必须绕过「旧产物冒充本轮完成」的误判
    expect(rust).toContain("if regen || force_rule_remap");
    expect(host).toContain("forceRuleRemap?: boolean");
    expect(host).toContain("forceRuleRemap: req.forceRuleRemap === true");
  });
});

describe("importScene / wizardModel 纯函数面", () => {
  const draft = {
    id: "scene_rev_j1", name: "反推导入 j1", status: "draft", tags: ["reverse-import"],
    metadata: { reverse: { jobId: "j1" } }, views: [{ id: "view_home", name: "h", components: [], layers: [] }],
    createdAt: 1, updatedAt: 1,
  } as unknown as SceneDSLTest;

  it("prepareImportedScene：换唯一 id / 名称 / metadata 联动与清洗", () => {
    const out = prepareImportedScene(draft, {
      existingIds: new Set(["scene_1793000000_dup1"]),
      name: "  我的官网  ", boundSiteId: "site-9", localWorkDir: "/proj/site",
      now: () => 1793000000, nonce: () => "abc123",
    });
    expect(out.id).toBe("scene_1793000000_abc123");
    expect(out.name).toBe("我的官网");
    expect(out.metadata.boundSiteId).toBe("site-9");
    expect(out.metadata.localWorkDir).toBe("/proj/site");
    expect(out.metadata.reverse).toEqual({ jobId: "j1" });
    expect(out.status).toBe("draft");
  });

  it("prepareImportedScene：不选站点时 metadata 不留残键", () => {
    const dirty: SceneDSLTest = { ...draft, metadata: { reverse: { jobId: "j1" }, boundSiteId: "old", localWorkDir: "/x" } };
    const out = prepareImportedScene(dirty, { existingIds: new Set(), now: () => 2, nonce: () => "n" });
    expect(out.metadata.boundSiteId).toBeUndefined();
    expect(out.metadata.localWorkDir).toBeUndefined();
  });

  it("parseSceneDraftJson：结构门槛（views 数组 + reverse 审计）", () => {
    expect(parseSceneDraftJson("not json")).toBeNull();
    expect(parseSceneDraftJson(JSON.stringify({ views: [] }))).toBeNull();
    expect(parseSceneDraftJson(JSON.stringify({ views: [1], metadata: {} }))).toBeNull();
    expect(parseSceneDraftJson(JSON.stringify(draft))?.id).toBe("scene_rev_j1");
  });

  it("suggestJobId / entrySlugFor / isHttpUrl", () => {
    const id = suggestJobId("https://Store.Example.com/pricing?a=1", 1793000000);
    expect(id).toMatch(/^rev-store-example-com-\d{12}$/);
    expect(entrySlugFor("https://a.com/pricing")).toBe("pricing");
    expect(entrySlugFor("https://a.com/")).toBe("home");
    expect(entrySlugFor("garbage")).toBe("home");
    expect(isHttpUrl("file:///x")).toBe(false);
    expect(isHttpUrl("https://a.com")).toBe(true);
  });

  it("captureRows 对账：done/failed/in_flight 三态", () => {
    const status: CaptureJobStatus = {
      exists: true,
      job: {
        jobId: "j", captureRoot: "/x",
        expected: [{ pageSlug: "home", viewport: 1440 }, { pageSlug: "home", viewport: 768 }, { pageSlug: "pricing", viewport: 1440 }],
        received: { "home@768": ["dom"] },
        completed: [{ jobId: "j", pageSlug: "home", viewport: 1440, domPath: "", computedPath: "" }],
        failed: [{ jobId: "j", pageSlug: "pricing", viewport: 1440, message: "timeout" }],
      },
    };
    const rows = captureRows(status);
    expect(rows.map((r) => r.state)).toEqual(["done", "in_flight", "failed"]);
    expect(rows[2].detail).toBe("timeout");
  });

  it("proposalRows：视图归属 + 降级标记透传", async () => {
    const io = new MemIo(["home@1440"]);
    seedHome(io);
    const out = await runDeterministicPipeline({ jobId: "j5" }, io, deps);
    const rows = proposalRows(out.validation, out.ir);
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.viewSlug))).toEqual(new Set(["home"]));
    for (const r of rows) expect(r.componentType).toBeTruthy();
  });

  it("diskStageLabel 词表外原样回显（不硬猜）", () => {
    expect(diskStageLabel("handoff")).toBe("待确认落库");
    expect(diskStageLabel("mystery")).toBe("mystery");
  });
});
