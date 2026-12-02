import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { buildSiteIr } from "../structure/buildSiteIr";
import { buildRuleBlocksMap } from "../mapper/roleRules";
import { parseMenuItems } from "../../editor/utils/menuItems";

/**
 * 回归锁：单页反推下，navbar 的同源**站内**链接必须识别成 linkType:"page"
 * （命中 siteMap 已知页，含 captured 与同源 skipped 候选），而不是退化成 url。
 *
 * 这是「反推 navbar 在每个页面都把『首页』钉死」根因的修复：
 * 菜单里只要有 page 类型链接，两端 navbar 渲染器的 route 兜底（#47）就会生效，
 * 高亮跟随当前视图而不是被 activeKey 钉死。
 *
 * 用真实 e2e 采集作为 fixture（稳存在的参考作业）；缺失时跳过而非伪造。
 */
const DOM =
  "/Volumes/HPFX900固态盘/web_test/.webcraft/reverse/agent-e2e-20261109/capture/home/1440/dom.json";

describe("navbar 站内链接识别为 page（真实 e2e 采集）", () => {
  it("同源站内链接命中 siteMap（含 skipped）→ 全部 linkType:page", () => {
    if (!existsSync(DOM)) {
      // 参考作业 fixture 不在本机时不伪造，直接跳过
      return;
    }
    const dom = JSON.parse(readFileSync(DOM, "utf8"));
    const ir: any = buildSiteIr({
      jobId: "probe",
      source: { kind: "url", capturedAt: 0, viewports: [1440] },
      entryPageSlug: "home",
      pages: [{ pageSlug: "home", dom }],
    });
    const map = buildRuleBlocksMap(ir);
    const navs = map.proposals.filter((p: any) => p.componentType === "navbar-horizontal");
    expect(navs.length).toBeGreaterThan(0);

    let pageLinks = 0;
    let total = 0;
    const seenHrefs = new Set<string>();
    for (const n of navs) {
      const menu = parseMenuItems(n.config.menuItems);
      for (const m of menu) {
        total += 1;
        if (m.linkType === "page") pageLinks += 1;
        if (typeof m.href === "string") seenHrefs.add(m.href);
      }
    }
    expect(total).toBeGreaterThan(0);
    // 站内链接全部识别成 page（不再有 loopback / 退化 url）
    expect(pageLinks).toBe(total);
    // 站内路由指向 siteMap 已知 slug（view_<slug>）
    expect([...seenHrefs].some((h) => /^view_/.test(h))).toBe(true);
  });
});
