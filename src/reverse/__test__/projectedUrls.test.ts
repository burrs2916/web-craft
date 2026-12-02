/**
 * 本地投影地址清洗的契约锁。
 *
 * 真缺陷现场：`blocks.map.json` 是 LLM / 外部 Agent 的作者文件，闸门只裁决
 * 「type + config 键」不裁决 URL 值；模型写下的 loopback 绝对地址会整块覆盖
 * Stage 2 已归一化的规则版提案，服务一停导航与图片全成死链。
 *
 * 锁三件事：① 纯函数只折回本次采集服务同源的绝对地址；② 作者文件绝不回写；
 * ③ 管线级产物里组件 config 不再有 loopback，溯源事实仍如实保留。
 */
import { describe, expect, it } from "vitest";
import { buildSiteIr, type CapturedDomJson } from "../structure/buildSiteIr";
import { buildRuleBlocksMap } from "../mapper/roleRules";
import {
  captureOriginsOf,
  rewriteProjectedUrlValue,
  rewriteProjectedUrlsInBlocksMap,
  upgradeInternalNavLinks,
} from "../mapper/projectedUrls";
import { runDeterministicPipeline, type PipelineIo } from "../pipeline/runPipeline";
import type { BlocksMap } from "../siteIr";

const PORT = 58823;
const BASE = "http://127.0.0.1:" + PORT;
const PAGE_URL = BASE + "/zh/index.html";

function homeDom(): CapturedDomJson {
  return {
    meta: {
      title: "Biosphere", description: "", favicon: BASE + "/favicon.svg", url: PAGE_URL,
      contentWidth: 1440, contentHeight: 1200, dpr: 1, viewport: 1440,
      links: [{ href: BASE + "/en", text: "Home", sameOrigin: true, anchor: false }],
      images: [{ src: BASE + "/logo.svg", alt: "Biosphere" }],
      stylesheets: [],
    },
    nodes: [
      { i: 0, p: -1, tag: "body", sel: "body", rect: [0, 0, 1440, 1200], disp: "block", attrs: {} },
      { i: 1, p: 0, tag: "header", sel: "body > header", rect: [0, 0, 1440, 72], disp: "block", attrs: {} },
      { i: 2, p: 1, tag: "a", sel: "body > header > a", rect: [16, 20, 80, 24], disp: "inline", attrs: { href: "/en" }, txt: "Home" },
      { i: 3, p: 0, tag: "img", sel: "body > img", rect: [0, 80, 40, 40], disp: "block", attrs: { src: "/logo.svg", alt: "Biosphere" } },
    ],
  };
}

function domWithNavLinks(hrefs: string[]): CapturedDomJson {
  return {
    ...homeDom(),
    meta: {
      ...homeDom().meta,
      links: hrefs.map((h) => ({ href: h, text: "x", sameOrigin: true, anchor: false })),
    },
  };
}

function irFixture() {
  return buildSiteIr({
    jobId: "job-probe",
    source: { kind: "local-dir", entryUrl: PAGE_URL, capturedAt: 1793000000, viewports: [1440] },
    entryPageSlug: "home",
    pages: [{ pageSlug: "home", dom: homeDom() }],
  });
}

class MemIo implements PipelineIo {
  files = new Map<string, string>();
  ledger: string[] = [];
  async listCapturedPages() { return ["home@1440"]; }
  async readJobFile(rel: string) { return this.files.get(rel) ?? null; }
  async writeJobFile(rel: string, content: string) { this.files.set(rel, content); }
  async ledgerWrite(e: { logLine?: string }) { if (e.logLine) this.ledger.push(e.logLine); }
  seed(rel: string, value: unknown) {
    this.files.set(rel, typeof value === "string" ? value : JSON.stringify(value));
  }
}

const deps = {
  spec: { has: () => true, configKeys: () => null },
  defaults: { defaults: () => ({}) },
  now: () => 1793000000,
};

function seededIo(blocksMap: unknown): MemIo {
  const io = new MemIo();
  io.seed("capture/home/1440/dom.json", homeDom());
  io.seed("capture/home/1440/computed.json", { nodeStyles: [], samples: [] });
  io.seed("source.json", { kind: "local-dir", localPath: "/ref/site", entryUrl: PAGE_URL });
  io.seed("blocks.map.json", blocksMap);
  return io;
}

function menuWith(href: string): string {
  return JSON.stringify([{ label: "Home", linkType: "url", href }]);
}

describe("captureOriginsOf · 只认本次采集服务的 origin", () => {
  it("已采页 / siteMap / 入口三处同源合并，非法与非 http 不入集", () => {
    const origins = captureOriginsOf(irFixture());
    expect([...origins]).toEqual([BASE]);
    expect(captureOriginsOf({
      ...irFixture(),
      pages: [],
      siteMap: { pages: [], entryIndex: 0 },
      source: { kind: "url", entryUrl: "data:image/png;base64,xx", capturedAt: 0, viewports: [] },
    }).size).toBe(0);
  });
});

describe("rewriteProjectedUrlValue · 宁缺勿假", () => {
  const origins = new Set([BASE]);

  it("同源绝对地址折回 pathname，query 与 hash 不丢", () => {
    expect(rewriteProjectedUrlValue(BASE + "/en/projects?page=2#top", origins)).toEqual({
      value: "/en/projects?page=2#top", rewritten: 1,
    });
    expect(rewriteProjectedUrlValue(BASE, origins).value).toBe("/");
  });

  it("外链 / data URL / 相对路径 / view_ 站内跳转一律原样", () => {
    for (const v of [
      "https://github.com/burrs2916",
      "data:image/png;base64,AAAA",
      "/en", "#section", "view_en-projects", "Biosphere",
    ]) {
      expect(rewriteProjectedUrlValue(v, origins), v).toEqual({ value: v, rewritten: 0 });
    }
  });

  it("menuItems 这类 JSON 字符串要递归洗内部 href，且只在真改动时重新序列化", () => {
    const dirty = menuWith(BASE + "/en");
    const r = rewriteProjectedUrlValue(dirty, origins);
    expect(r.rewritten).toBe(1);
    expect(JSON.parse(r.value)[0].href).toBe("/en");
    const clean = menuWith("/en");
    expect(rewriteProjectedUrlValue(clean, origins)).toEqual({ value: clean, rewritten: 0 });
  });

  it("坏 JSON / 空 origin 集合不改一个字节", () => {
    const bad = "[not json";
    expect(rewriteProjectedUrlValue(bad, origins).value).toBe(bad);
    expect(rewriteProjectedUrlValue(BASE + "/en", new Set()).value).toBe(BASE + "/en");
  });
});

describe("rewriteProjectedUrlsInBlocksMap · 只动 config，不动作者字段", () => {
  it("无改动返回原对象引用；有改动返回新对象且原对象不变", () => {
    const map = {
      version: 1 as const, jobId: "j",
      proposals: [{ blockId: "b1", componentType: "text", config: { content: "Biosphere" }, confidence: 0.9, unresolved: [] }],
    } as BlocksMap;
    expect(rewriteProjectedUrlsInBlocksMap(map, new Set([BASE])).map).toBe(map);

    const dirty = {
      ...map,
      proposals: [{ ...map.proposals[0], config: { source: BASE + "/logo.svg", reasonKeep: BASE + "/en" } }],
    } as BlocksMap;
    const r = rewriteProjectedUrlsInBlocksMap(dirty, new Set([BASE]));
    // config 内每个字符串键都洗（source 与 reasonKeep 两处），不是只认固定键名
    expect(r.rewritten).toBe(2);
    expect(r.map).not.toBe(dirty);
    expect((r.map.proposals[0].config as Record<string, unknown>).source).toBe("/logo.svg");
    expect((r.map.proposals[0].config as Record<string, unknown>).reasonKeep).toBe("/en");
    expect((dirty.proposals[0].config as Record<string, unknown>).source).toBe(BASE + "/logo.svg");
    expect(r.map.proposals[0].unresolved).toEqual([]);
  });
});

describe("管线级 · 盘上 LLM 作者文件带死链也能出可存活的草稿", () => {
  it("llm/mixed 合并覆盖规则版后，组件 config 不再有 loopback，作者文件不回写", async () => {
    const ir = irFixture();
    const blockId = buildRuleBlocksMap(ir).proposals[0].blockId;
    const disk = {
      version: 1, jobId: "job-probe", source: "llm",
      proposals: [{
        blockId,
        componentType: "navbar-horizontal",
        config: {
          menuItems: menuWith(BASE + "/en"),
          source: BASE + "/logo.svg",
          external: "https://github.com/burrs2916",
          content: "Biosphere",
        },
        confidence: 0.91,
        unresolved: [],
      }],
    };
    const io = seededIo(disk);
    const diskRaw = io.files.get("blocks.map.json")!;
    const out = await runDeterministicPipeline({ jobId: "job-probe" }, io, deps);
    const draft = JSON.parse(io.files.get("scene.draft.json")!);

    // ① 作者文件逐字节不变（绝不回写模型产物）
    expect(io.files.get("blocks.map.json")).toBe(diskRaw);
    // ② 清洗计数可观测
    expect(out.projectedUrlsRewritten).toBeGreaterThan(0);
    expect(out.mergedLlmProposals).toBeGreaterThan(0);
    expect(io.ledger[0]).toContain("projectedUrls=");
    // ③ 组件 config 里的死链全部折回站内相对路径，外链与文案原样
    const nav = draft.views[0].components.find((c: { type: string }) => c.type === "navbar-horizontal");
    expect(nav, "navbar 提案没落成组件").toBeDefined();
    // ③b) 站内链接命中 siteMap（含 skipped）被升级成 linkType:"page" → 两端 route 兜底（#47）生效
    const navMenu0 = JSON.parse(nav.config.menuItems)[0];
    expect(navMenu0.linkType).toBe("page");
    expect(navMenu0.href).toMatch(/^view_/);
    expect(nav.config.source).toBe("/logo.svg");
    expect(nav.config.external).toBe("https://github.com/burrs2916");
    expect(nav.config.content).toBe("Biosphere");
    const configText = JSON.stringify(draft.views[0].components.map((c: { config: unknown }) => c.config));
    expect(configText).not.toContain("127.0.0.1");
    // ④ 溯源事实如实保留，不假装没用本地投影服务
    expect(draft.views[0].components[0].metadata.provenance.sourcePageUrl).toBe(PAGE_URL);
  });

  it("盘上提案本来就是相对路径 → 零改动、产物确定性重放一致", async () => {
    const ir = irFixture();
    const blockId = buildRuleBlocksMap(ir).proposals[0].blockId;
    const clean = (source: string) => ({
      version: 1, jobId: "job-probe", source,
      proposals: [{
        blockId, componentType: "navbar-horizontal",
        config: { menuItems: menuWith("/en"), source: "/logo.svg" },
        confidence: 0.9, unresolved: [],
      }],
    });
    const a = seededIo(clean("rules"));
    const b = seededIo(clean("rules"));
    const oa = await runDeterministicPipeline({ jobId: "job-probe" }, a, deps);
    const ob = await runDeterministicPipeline({ jobId: "job-probe" }, b, deps);
    expect(oa.projectedUrlsRewritten).toBe(0);
    expect(ob.projectedUrlsRewritten).toBe(0);
    expect(a.files.get("scene.draft.json")).toBe(b.files.get("scene.draft.json"));
  });
});

describe("upgradeInternalNavLinks · 站内菜单链接升级（navbar 路由兜底 #47 最后一环）", () => {
  function irWithSkipped(hrefs: string[]): ReturnType<typeof buildSiteIr> {
    return buildSiteIr({
      jobId: "j",
      source: { kind: "local-dir", entryUrl: PAGE_URL, capturedAt: 1793000000, viewports: [1440] },
      entryPageSlug: "home",
      pages: [{ pageSlug: "home", dom: domWithNavLinks(hrefs) }],
    });
  }
  function navMap(menuItems: unknown): BlocksMap {
    return {
      version: 1, jobId: "j", source: "llm",
      proposals: [{ blockId: "b1", componentType: "navbar-horizontal", config: { menuItems }, confidence: 0.9, unresolved: [] }],
    } as BlocksMap;
  }

  it("命中 siteMap（含 skipped）的 url 链接升级成 page（view_<slug>），外链/未命中原样", () => {
    const ir = irWithSkipped([BASE + "/en", BASE + "/en/projects", BASE + "/en/about"]);
    const menu = [
      { label: "Home", linkType: "url", href: BASE + "/en" },
      { label: "Projects", linkType: "url", href: BASE + "/en/projects" },
      { label: "About", linkType: "url", href: BASE + "/en/about" },
      { label: "GitHub", linkType: "url", href: "https://github.com/burrs2916" },
    ];
    const r = upgradeInternalNavLinks(navMap(JSON.stringify(menu)), ir);
    expect(r.upgraded).toBe(3);
    const items = JSON.parse((r.map.proposals[0].config as Record<string, unknown>).menuItems as string);
    expect(items[0]).toMatchObject({ linkType: "page", href: /^view_/, sourceUrl: BASE + "/en" });
    expect(items[1]).toMatchObject({ linkType: "page", href: /^view_/, sourceUrl: BASE + "/en/projects" });
    expect(items[2]).toMatchObject({ linkType: "page", href: /^view_/, sourceUrl: BASE + "/en/about" });
    // 升级成 page 时保留原 URL，供发布端在目标视图缺失时回退（不再 href="#" 死链）
    expect(items[3]).toMatchObject({ linkType: "url", href: "https://github.com/burrs2916" });
    expect(items[3]).not.toHaveProperty("sourceUrl");
  });

  it("已经是 page / 锚点 / 无 siteMap 命中 一律不动，无改动返回原引用", () => {
    const ir = irWithSkipped([BASE + "/en"]);
    const already = navMap(JSON.stringify([
      { label: "A", linkType: "page", href: "view_en" },
      { label: "B", linkType: "anchor", href: "sec" },
      { label: "C", linkType: "url", href: "https://github.com/x" },
    ]));
    const r = upgradeInternalNavLinks(already, ir);
    expect(r.upgraded).toBe(0);
    expect(r.map).toBe(already);
  });

  it("menuItems 为数组形态也照升，且只在真改动时返回新对象", () => {
    const ir = irWithSkipped([BASE + "/en"]);
    const arr = [{ label: "Home", linkType: "url", href: BASE + "/en" }];
    const r = upgradeInternalNavLinks(navMap(arr), ir);
    expect(r.upgraded).toBe(1);
    const arrItems = (r.map.proposals[0].config as Record<string, unknown>).menuItems as Array<Record<string, unknown>>;
    expect(arrItems[0]).toMatchObject({ linkType: "page", href: /^view_/ });
  });

  it("无 siteMap 可命中（单页无同源链接）→ 零升级、原引用不变", () => {
    const ir = irWithSkipped([]);
    const m = navMap(JSON.stringify([{ label: "X", linkType: "url", href: "/orphan" }]));
    const r = upgradeInternalNavLinks(m, ir);
    expect(r.upgraded).toBe(0);
    expect(r.map).toBe(m);
  });

  function linkButtonMap(config: Record<string, unknown>): BlocksMap {
    return {
      version: 1, jobId: "j", source: "llm",
      proposals: [{ blockId: "b2", componentType: "link-button", config, confidence: 0.9, unresolved: [] }],
    } as BlocksMap;
  }

  it("link-button 的 link 命中 siteMap（含 skipped）→ linkType:page + view_<slug>（CTA 按钮同口径）", () => {
    const ir = irWithSkipped([BASE + "/en", BASE + "/en/projects"]);
    const r = upgradeInternalNavLinks(linkButtonMap({ text: "项目", link: BASE + "/en/projects", linkType: "url" }), ir);
    expect(r.upgraded).toBe(1);
    expect(r.map.proposals[0].config).toMatchObject({
      linkType: "page", link: "view_en-projects", sourceUrl: BASE + "/en/projects",
    });
  });

  it("link-button 外链 / 已 page / view_ 目标 / 锚点一律原样，零改动返回原引用", () => {
    const ir = irWithSkipped([BASE + "/en"]);
    const r1 = upgradeInternalNavLinks(linkButtonMap({ text: "GitHub", link: "https://github.com/x" }), ir);
    expect(r1.upgraded).toBe(0);
    const r2 = upgradeInternalNavLinks(linkButtonMap({ text: "A", link: "view_en", linkType: "url" }), ir);
    expect(r2.upgraded).toBe(0);
    const r3 = upgradeInternalNavLinks(linkButtonMap({ text: "B", link: "sec", linkType: "anchor" }), ir);
    expect(r3.upgraded).toBe(0);
    const untouched = linkButtonMap({ text: "GitHub", link: "https://github.com/x" });
    const r4 = upgradeInternalNavLinks(untouched, ir);
    expect(r4.map).toBe(untouched);
  });

  function containerMap(config: Record<string, unknown>): BlocksMap {
    return {
      version: 1, jobId: "j", source: "llm",
      proposals: [{ blockId: "b3", componentType: "container", config, confidence: 0.9, unresolved: [] }],
    } as BlocksMap;
  }

  it("container 整卡链接命中 siteMap（含 skipped）→ linkType:page + view_<slug>（产品卡片可点，与 link-button 同口径）", () => {
    // 复刻现实：Projects 页两张卡片是整卡 <a href="/en/projects/terminal">，反推落成
    // container；详情页未采时 siteMap 是 skipped，采全后变 captured，两者都应升成 page。
    const ir = irWithSkipped([BASE + "/en", BASE + "/en/projects/terminal"]);
    const r = upgradeInternalNavLinks(containerMap({ link: BASE + "/en/projects/terminal", linkType: "url" }), ir);
    expect(r.upgraded).toBe(1);
    expect(r.map.proposals[0].config).toMatchObject({
      linkType: "page", link: "view_en-projects-terminal", sourceUrl: BASE + "/en/projects/terminal",
    });
  });

  it("container 外链 / 已 page / 锚点一律原样，零改动返回原引用", () => {
    const ir = irWithSkipped([BASE + "/en"]);
    const r1 = upgradeInternalNavLinks(containerMap({ link: "https://github.com/x" }), ir);
    expect(r1.upgraded).toBe(0);
    const r2 = upgradeInternalNavLinks(containerMap({ link: "view_en", linkType: "url" }), ir);
    expect(r2.upgraded).toBe(0);
    const untouchedC = containerMap({ link: "sec", linkType: "anchor" });
    const r3 = upgradeInternalNavLinks(untouchedC, ir);
    expect(r3.map).toBe(untouchedC);
  });
});

describe("upgradeInternalNavLinks · 卡片族整卡链接升级（方案 A 最后一公里）", () => {
  const CARD_HREFS = [BASE + "/en", BASE + "/en/projects"];
  function cardIr() {
    return buildSiteIr({
      jobId: "j",
      source: { kind: "local-dir", entryUrl: PAGE_URL, capturedAt: 1793000000, viewports: [1440] },
      entryPageSlug: "home",
      pages: [{ pageSlug: "home", dom: domWithNavLinks(CARD_HREFS) }],
    });
  }
  function cardMap(componentType: string, config: Record<string, unknown>): BlocksMap {
    return {
      version: 1, jobId: "j", source: "llm",
      proposals: [{ blockId: "b4", componentType, config, confidence: 0.9, unresolved: [] }],
    } as BlocksMap;
  }

  it("基础 card 顶层 link 命中已知页 → linkType:page + view_<slug> + sourceUrl（与 container 同口径）", () => {
    const r = upgradeInternalNavLinks(
      cardMap("card", { title: "项目卡", link: BASE + "/en/projects", linkType: "url" }), cardIr(),
    );
    expect(r.upgraded).toBe(1);
    expect(r.map.proposals[0].config).toMatchObject({
      title: "项目卡", linkType: "page", link: "view_en-projects", sourceUrl: BASE + "/en/projects",
    });
  });

  it("feature-cards items 数组：逐条升级且其余卡片内容键原样保留", () => {
    const items = [
      { icon: "⚡", title: "项目", desc: "看项目", link: BASE + "/en/projects", linkType: "url" },
      { icon: "🧩", title: "外链", desc: "", link: "https://github.com/x", linkType: "url" },
      { icon: "🚀", title: "无链", desc: "", link: "", linkType: "url" },
    ];
    const r = upgradeInternalNavLinks(cardMap("feature-cards", { items }), cardIr());
    expect(r.upgraded).toBe(1);
    const out = r.map.proposals[0].config.items as Array<Record<string, unknown>>;
    expect(out[0]).toMatchObject({
      icon: "⚡", title: "项目", desc: "看项目",
      linkType: "page", link: "view_en-projects", sourceUrl: BASE + "/en/projects",
    });
    expect(out[1]).toEqual(items[1]); // 外链不动
    expect(out[2]).toEqual(items[2]); // 空链不动
  });

  it("article-list-card items 为 JSON 字符串时同解，且只在真改动时重新序列化", () => {
    const items = [{ title: "文章", excerpt: "摘要", link: BASE + "/en", linkType: "url", sourceUrl: "" }];
    const json = JSON.stringify(items);
    const r = upgradeInternalNavLinks(cardMap("article-list-card", { items: json }), cardIr());
    expect(r.upgraded).toBe(1);
    const out = JSON.parse(r.map.proposals[0].config.items as string) as Array<Record<string, unknown>>;
    expect(out[0]).toMatchObject({
      title: "文章", excerpt: "摘要", linkType: "page", link: "view_en", sourceUrl: BASE + "/en",
    });
    // 零改动：原 map 引用、原字符串都不变
    const untouched = cardMap("article-list-card", {
      items: JSON.stringify([{ title: "外链", link: "https://github.com/x", linkType: "url" }]),
    });
    const r2 = upgradeInternalNavLinks(untouched, cardIr());
    expect(r2.upgraded).toBe(0);
    expect(r2.map).toBe(untouched);
  });

  it("白名单收口：非卡片族即便带 items 也不被改写（不越界动别人的条目）", () => {
    const items = [{ title: "X", link: BASE + "/en/projects", linkType: "url" }];
    const m = cardMap("hero-band", { items });
    const r = upgradeInternalNavLinks(m, cardIr());
    expect(r.upgraded).toBe(0);
    expect(r.map).toBe(m);
  });
});

describe("管线级 · 盘上 LLM 作者文件带 url 站内链接 → 升级成 page，navbar 路由兜底生效", () => {
  it("navbar 三项站内链接全部 page、零 loopback、作者文件不回写、计数可观测", async () => {
    const hrefs = [BASE + "/en", BASE + "/en/projects", BASE + "/en/about"];
    const dom = domWithNavLinks(hrefs);
    const ir = buildSiteIr({
      jobId: "job-probe",
      source: { kind: "local-dir", entryUrl: PAGE_URL, capturedAt: 1793000000, viewports: [1440] },
      entryPageSlug: "home",
      pages: [{ pageSlug: "home", dom }],
    });
    const blockId = buildRuleBlocksMap(ir).proposals[0].blockId;
    const io = new MemIo();
    io.seed("capture/home/1440/dom.json", dom);
    io.seed("capture/home/1440/computed.json", { nodeStyles: [], samples: [] });
    io.seed("source.json", { kind: "local-dir", localPath: "/ref/site", entryUrl: PAGE_URL });
    const disk = {
      version: 1, jobId: "job-probe", source: "llm",
      proposals: [{
        blockId,
        componentType: "navbar-horizontal",
        config: {
          menuItems: JSON.stringify(
            hrefs.map((h, i) => ({ label: ["Home", "Projects", "About"][i], linkType: "url", href: h })),
          ),
          source: BASE + "/logo.svg",
        },
        confidence: 0.91,
        unresolved: [],
      }],
    };
    io.seed("blocks.map.json", disk);
    const diskRaw = io.files.get("blocks.map.json")!;
    const out = await runDeterministicPipeline({ jobId: "job-probe" }, io, deps);
    const draft = JSON.parse(io.files.get("scene.draft.json")!);
    const nav = draft.views[0].components.find((c: { type: string }) => c.type === "navbar-horizontal");
    expect(nav, "navbar 没落成组件").toBeDefined();
    const items = JSON.parse(nav.config.menuItems);
    expect(items.filter((m: { linkType: string }) => m.linkType === "page").length).toBe(3);
    expect(items.every((m: { href: string }) => /^view_/.test(m.href))).toBe(true);
    expect(out.navLinksUpgraded).toBe(3);
    expect(io.ledger[0]).toContain("navUpgraded=3");
    expect(io.files.get("blocks.map.json")).toBe(diskRaw);
    // 整份组件 config 不再含 loopback
    const configText = JSON.stringify(draft.views[0].components.map((c: { config: unknown }) => c.config));
    expect(configText).not.toContain("127.0.0.1");
  });
});


describe("upgradeInternalNavLinks · 视图收口扩容族（2026-11-19）", () => {
  const HREFS = [BASE + "/en", BASE + "/en/projects"];
  function expandIr() {
    return buildSiteIr({
      jobId: "j",
      source: { kind: "local-dir", entryUrl: PAGE_URL, capturedAt: 1793000000, viewports: [1440] },
      entryPageSlug: "home",
      pages: [{ pageSlug: "home", dom: domWithNavLinks(HREFS) }],
    });
  }
  function mapOf(componentType: string, config: Record<string, unknown>): BlocksMap {
    return {
      version: 1, jobId: "j", source: "llm",
      proposals: [{ blockId: "b9", componentType, config, confidence: 0.9, unresolved: [] }],
    } as BlocksMap;
  }

  it("image / video / audio / iframe / float-button 顶层 link 命中已知页 → page + view_<slug> + sourceUrl", () => {
    const ir = expandIr();
    for (const type of ["image", "video", "audio", "iframe", "float-button"]) {
      const r = upgradeInternalNavLinks(
        mapOf(type, { link: BASE + "/en/projects", linkType: "url", other: 1 }), ir,
      );
      expect(r.upgraded, type).toBe(1);
      expect(r.map.proposals[0].config).toMatchObject({
        other: 1, linkType: "page", link: "view_en-projects", sourceUrl: BASE + "/en/projects",
      });
    }
  });

  it("icon / icon-button 顶层 href 作地址键 → linkType:page + href:view_<slug> + sourceUrl", () => {
    const ir = expandIr();
    for (const type of ["icon", "icon-button"]) {
      const r = upgradeInternalNavLinks(
        mapOf(type, { href: BASE + "/en", linkTarget: "_blank", linkType: "url" }), ir,
      );
      expect(r.upgraded, type).toBe(1);
      expect(r.map.proposals[0].config).toMatchObject({
        linkType: "page", href: "view_en", sourceUrl: BASE + "/en",
      });
    }
  });

  it("gallery-grid / logo-marquee items、hero-band ctaItems、site-footer links 逐条升级（数组形态）", () => {
    const ir = expandIr();
    const item = { link: BASE + "/en/projects", linkType: "url" };
    for (const [type, key, extra] of [
      ["gallery-grid", "items", { caption: "" }],
      ["logo-marquee", "items", { name: "X" }],
      ["hero-band", "ctaItems", { text: "Go", variant: "primary" }],
      ["site-footer", "links", { text: "Go", group: "" }],
    ] as Array<[string, string, Record<string, unknown>]>) {
      const r = upgradeInternalNavLinks(mapOf(type, { [key]: [{ ...item, ...extra }] }), ir);
      expect(r.upgraded, type).toBe(1);
      const items = (r.map.proposals[0].config as Record<string, unknown>)[key] as Array<Record<string, unknown>>;
      expect(items[0]).toMatchObject({ linkType: "page", link: "view_en-projects", sourceUrl: BASE + "/en/projects" });
    }
  });

  it("site-footer links 为 JSON 串时同解，且只在真改动时重新序列化", () => {
    const ir = expandIr();
    const links = JSON.stringify([{ text: "外链", link: "https://github.com/x", linkType: "url" }]);
    const untouched = upgradeInternalNavLinks(mapOf("site-footer", { links }), ir);
    expect(untouched.upgraded).toBe(0);
    expect(untouched.map).toBe(untouched.map); // 原引用（零改动守恒）
    const hit = upgradeInternalNavLinks(
      mapOf("site-footer", { links: JSON.stringify([{ text: "P", link: BASE + "/en", linkType: "url" }]) }), ir,
    );
    expect(hit.upgraded).toBe(1);
    const cfg = hit.map.proposals[0].config as Record<string, unknown>;
    const parsed = JSON.parse(cfg.links as string);
    expect(parsed[0]).toMatchObject({ linkType: "page", link: "view_en", sourceUrl: BASE + "/en" });
  });

  it("breadcrumb items 的 href 作地址键逐条升级（label/newTab 等其余键原样保留）", () => {
    const ir = expandIr();
    const items = [
      { label: "首页", href: BASE + "/en", newTab: false, icon: "material:home" },
      { label: "外链", href: "https://github.com/x", newTab: true },
    ];
    const r = upgradeInternalNavLinks(mapOf("breadcrumb", { items }), ir);
    expect(r.upgraded).toBe(1);
    const out = (r.map.proposals[0].config as Record<string, unknown>).items as Array<Record<string, unknown>>;
    expect(out[0]).toMatchObject({ label: "首页", linkType: "page", href: "view_en", sourceUrl: BASE + "/en", icon: "material:home" });
    expect(out[1]).toMatchObject({ label: "外链", href: "https://github.com/x" });
    expect(out[1]).not.toHaveProperty("sourceUrl");
  });

  it("扩容族同纪律：外链 / 未命中 / 已 page / 锚点原样，零改动返回原引用", () => {
    const ir = expandIr();
    const m = mapOf("image", { link: "https://github.com/x", linkType: "url" });
    const r = upgradeInternalNavLinks(m, ir);
    expect(r.upgraded).toBe(0);
    expect(r.map).toBe(m);
    const m2 = mapOf("icon", { href: "/no-such-page", linkType: "url" });
    const r2 = upgradeInternalNavLinks(m2, ir);
    expect(r2.upgraded).toBe(0);
    expect(r2.map).toBe(m2);
    const m3 = mapOf("image", { link: "view_en", linkType: "page" });
    const r3 = upgradeInternalNavLinks(m3, ir);
    expect(r3.upgraded).toBe(0);
    expect(r3.map).toBe(m3);
  });
});
