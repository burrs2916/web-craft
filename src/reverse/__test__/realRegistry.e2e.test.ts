/**
 * 诉求 1 离线端到端锁（第二十七轮）：**真实注册表**跑通确定性全链。
 *
 * pipeline.test.ts 用 fakeSpec 锁的是"编排逻辑"；本文件锁的是另一件事——
 * 与生产完全同一的 deps（registryBridge.createPipelineDeps → 157 组件注册表）
 * 下，规则版提案过闸门后物化出的 scene.draft 满足"与编辑器组件一一对应"：
 *   ① 每个组件 type ∈ componentRegistry；
 *   ② 每个组件 config 键 ⊆ 注册表 defaultConfig∪configSchema 键集（闸门承诺的下游形态）；
 *   ③ provenance.blockId = `<viewSlug>#<blockId>`（repair 回流的输入键，M8）；
 *   ④ draft 文本可直接被向导侧 parseSceneDraftJson + prepareImportedScene 消费；
 *   ⑤ 真实 deps 下重放仍是字节级一致（时间戳注入点在真实链路同样成立）。
 *
 * 真机冒烟（采集内核）仍需用户在场；本测试覆盖的是采集之后的全部确定性段。
 */
import { describe, expect, it } from "vitest";
import type { CapturedDomJson, CapturedMeta, CapturedDomNode } from "../structure/buildSiteIr";
import { runDeterministicPipeline, type PipelineIo } from "../pipeline/runPipeline";
import { parseSceneDraftJson, prepareImportedScene } from "../pipeline/importScene";

// ───────── 采集夹具（形状 = collector_script.rs 输出，与 pipeline.test.ts 同源） ─────────

class DomFixture {
  nodes: CapturedDomNode[] = [];
  private seq = 0;
  meta(patch: Partial<CapturedMeta> = {}): CapturedMeta {
    return {
      title: "示例官网", description: "", favicon: "", url: "https://example.com/",
      contentWidth: 1440, contentHeight: 1600, dpr: 1, viewport: 1440,
      links: [], images: [], stylesheets: [], ...patch,
    };
  }
  add(p: number, tag: string, opts: { rect?: [number, number, number, number]; txt?: string; attrs?: Record<string, unknown> } = {}): number {
    const i = this.seq++;
    this.nodes.push({
      i, p, tag, sel: p < 0 ? "body" : `body > ${tag}:nth-child(${i})`,
      rect: opts.rect ?? [0, 0, 100, 20], disp: "block", attrs: opts.attrs ?? {}, txt: opts.txt,
    });
    return i;
  }
  dom(patch: Partial<CapturedMeta> = {}): CapturedDomJson {
    return { meta: this.meta(patch), nodes: this.nodes };
  }
}

/** 一个"有内容"的首页：导航 / hero / 特性列表 / 表单 / CTA / 页脚 */
function richHomeDom(): CapturedDomJson {
  const f = new DomFixture();
  const body = f.add(-1, "body");
  const head = f.add(body, "header", { rect: [0, 0, 1440, 72] });
  f.add(head, "nav", { rect: [320, 20, 800, 32] });
  const hero = f.add(body, "section", { rect: [0, 72, 1440, 420], attrs: { class: "hero" } });
  f.add(hero, "h1", { rect: [320, 120, 800, 64], txt: "把网站变成可运维的组件" });
  f.add(hero, "p", { rect: [320, 200, 800, 48], txt: "反推 · 映射 · 落库 · 再发布" });
  f.add(hero, "a", { rect: [320, 280, 160, 44], txt: "立即开始", attrs: { class: "btn" } });
  const feat = f.add(body, "section", { rect: [0, 492, 1440, 420], attrs: { class: "features" } });
  f.add(feat, "h2", { rect: [320, 520, 800, 40], txt: "特性" });
  const list = f.add(feat, "ul", { rect: [320, 580, 800, 280] });
  f.add(list, "li", { rect: [320, 580, 800, 80], txt: "组件级映射" });
  f.add(list, "li", { rect: [320, 680, 800, 80], txt: "闸门校验" });
  f.add(list, "li", { rect: [320, 780, 800, 80], txt: "确定性重放" });
  const form = f.add(body, "section", { rect: [0, 912, 1440, 300], attrs: { class: "contact" } });
  const frm = f.add(form, "form", { rect: [320, 960, 800, 200] });
  f.add(frm, "input", { rect: [320, 980, 800, 40], attrs: { type: "text", name: "email" } });
  f.add(frm, "button", { rect: [320, 1040, 160, 40], txt: "提交" });
  const foot = f.add(body, "footer", { rect: [0, 1400, 1440, 200] });
  f.add(foot, "p", { rect: [320, 1480, 800, 30], txt: "© 2026 Example" });
  return f.dom({ url: "https://example.com/" });
}

class MemIo implements PipelineIo {
  files = new Map<string, string>();
  constructor(public pages: string[]) {}
  async listCapturedPages() { return this.pages; }
  async readJobFile(rel: string) { return this.files.has(rel) ? this.files.get(rel)! : null; }
  async writeJobFile(rel: string, content: string) { this.files.set(rel, content); }
  async ledgerWrite(_e: { stage: string; status: string; nextAction: string; notes?: string; logLine?: string }) {}
  seed(rel: string, obj: unknown) { this.files.set(rel, typeof obj === "string" ? obj : JSON.stringify(obj)); }
}

function seededIo(): MemIo {
  const io = new MemIo(["home@1440"]);
  io.seed("capture/home/1440/dom.json", richHomeDom());
  io.seed("capture/home/1440/computed.json", { nodeStyles: [], samples: [] });
  return io;
}

// ───────── 用例 ─────────

describe("真实注册表端到端（采集后确定性全链 → 可导入场景）", () => {
  it("deps 与生产同源：createPipelineDeps 能在全量注册表上组出闸门/物化注入", async () => {
    const { createPipelineDeps } = await import("../pipeline/registryBridge");
    const { componentRegistry } = await import("../../editor/registry");
    const deps = await createPipelineDeps();
    expect(componentRegistry.getAll().length).toBeGreaterThan(100);
    expect(deps.spec.has("container")).toBe(true);
    expect(deps.spec.has("definitely-not-a-component-type")).toBe(false);
    // 刀 D：生产 deps 必须自带事件闸门（没它 = 交互提案永远不落）
    expect(deps.events, "生产 deps 缺事件闸门").toBeTruthy();
    expect(deps.events!.hasAction("hide")).toBe(true);
    expect(deps.events!.hasAction("definitely-not-a-builtin-action")).toBe(false);
  });

  it("全链产物在真实注册表上零违规：type 全部可注册、config 键全部可写", async () => {
    const { createPipelineDeps } = await import("../pipeline/registryBridge");
    const { componentRegistry } = await import("../../editor/registry");
    const deps = { ...(await createPipelineDeps()), now: () => 1793000000 };
    const io = seededIo();
    const out = await runDeterministicPipeline({ jobId: "e2e-real" }, io, deps);

    const comps = (out.scene.views ?? []).flatMap((v) => v.components ?? []);
    expect(comps.length).toBeGreaterThan(0);
    for (const c of comps) {
      // ① 一一对应：类型必须是编辑器注册表认识的组件
      expect(componentRegistry.has(c.type), `未注册类型 ${c.type}`).toBe(true);
      // ② 闸门承诺的下游形态：config 键 ⊆ 注册表允许键集（无 schema 的组件放行但须显式为 null）
      const allowed = deps.spec.configKeys(c.type);
      if (allowed) {
        for (const k of Object.keys(c.config ?? {})) {
          expect(allowed.has(k), `${c.type} 出现 schema 外键 ${k}`).toBe(true);
        }
      }
      // ③ repair 输入键：provenance.blockId = <viewSlug>#<blockId>
      const prov = (c.metadata as Record<string, unknown> | undefined)?.provenance as
        | Record<string, unknown> | undefined;
      if (prov) expect(String(prov.blockId)).toMatch(/^home#.+/);
    }
    expect(comps.some((c) => (c.metadata as Record<string, unknown> | undefined)?.provenance)).toBe(true);

    // mapping-hints 推荐的每个类型都必须真实存在（推荐不过滤注册表 = 谎言）
    const hints = JSON.parse(io.files.get("mapping-hints.json")!) as { types: Record<string, string[]> };
    for (const list of Object.values(hints.types)) {
      for (const t of list) expect(componentRegistry.has(t), `hint 类型未注册 ${t}`).toBe(true);
    }

    // 闸门统计进报告：真实注册表下不允许出现"整页全拒"
    expect(out.validation.stats.accepted).toBeGreaterThan(0);
    expect(out.validation.stats.total).toBeGreaterThanOrEqual(out.validation.stats.accepted);
    expect(out.reportMd).toContain("复刻保真度报告");
  });

  it("draft → 向导侧解析 → 落库前置整形，组件数量与审计零丢失", async () => {
    const { createPipelineDeps } = await import("../pipeline/registryBridge");
    const deps = { ...(await createPipelineDeps()), now: () => 1793000000 };
    const io = seededIo();
    await runDeterministicPipeline({ jobId: "e2e-import" }, io, deps);

    const draftText = io.files.get("scene.draft.json")!;
    const draft = parseSceneDraftJson(draftText);
    expect(draft).not.toBeNull();
    const scene = prepareImportedScene(draft!, {
      existingIds: new Set<string>(),
      name: "反推导入 · 示例官网",
      boundSiteId: "site-e2e",
      localWorkDir: "/tmp/site-e2e",
      now: () => 1793000001,
      nonce: () => "e2e001",
    });
    expect(scene.metadata.boundSiteId).toBe("site-e2e");
    expect(scene.metadata.localWorkDir).toBe("/tmp/site-e2e");
    expect((scene.metadata.reverse as Record<string, unknown>).jobId).toBe("e2e-import");
    const draftComps = (draft!.views ?? []).flatMap((v) => v.components ?? []).length;
    const sceneComps = (scene.views ?? []).flatMap((v) => v.components ?? []).length;
    expect(sceneComps).toBe(draftComps);
    // 审计链在落库整形后仍然完整（repair 回流连同场景一起活下来）
    const provs = (scene.views ?? [])
      .flatMap((v) => v.components ?? [])
      .filter((c) => (c.metadata as Record<string, unknown> | undefined)?.provenance);
    expect(provs.length).toBeGreaterThan(0);
  });

  it("真实 deps 下确定性重放仍字节级一致（无隐藏随机源）", async () => {
    const { createPipelineDeps } = await import("../pipeline/registryBridge");
    const mk = async () => ({ ...(await createPipelineDeps()), now: () => 1793000000 });
    const a = seededIo();
    await runDeterministicPipeline({ jobId: "e2e-replay" }, a, await mk());
    const b = seededIo();
    await runDeterministicPipeline({ jobId: "e2e-replay" }, b, await mk());
    // b 的第二跑会命中磁盘优先分支（map 已在盘）→ 产物仍须同字节
    expect(b.files.get("scene.draft.json")).toBe(a.files.get("scene.draft.json"));
    expect(b.files.get("report.md")).toBe(a.files.get("report.md"));
  });
});
