import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { registerLayoutComponents } from "../../editor/registerLayoutComponents";
import { componentRegistry } from "../../editor/registryCore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import {
  resolveFeatureCardsLook,
  parseFeatureCardItems,
  featureGridTemplateColumns,
  FEATURE_COLUMN_MODES,
} from "../../editor/renderers/featureCardsShared";
import { BAND_CTA_HOVERS } from "../../editor/renderers/sectionBandShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 C（r225）· feature-cards 契约锁（内容站桥接第四词）。
 * 病根回顾（r220）：role=feature-grid/pricing 只有 list/container 薄承 ⇒ 价值卡/产品卡/
 * 定价三列全拆成 text 碎片堆。本件对五层：注册在位 / 契约逐字同名（link/linkTarget 落
 * items 每项，照 image / hero-band ctaItems 先例）/ 枚举闭合 + defaultConfig⊆schema +
 * 禁渐变第二语境 / 出码诚实性（无链不造假 href、空槽不出标签、悬停走类规则）/
 * 三处同构单一事实源（featureCardsShared + BAND_CTA_HOVERS + linkButtonHoverCss）/ Mapper 并词。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // feature-grid/pricing 提示表含 list/container（闸门同源过滤需要真注册表）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "fc1",
    type: "feature-cards",
    name: "feature-cards",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 520 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config,
    children: [],
    parentId: null,
  };
}

function render(config: Record<string, unknown>): string {
  const fn = getCodegen("feature-cards");
  expect(fn, "缺少 feature-cards 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("feature-cards")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `feature-cards 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = () => ({ ...(def().defaultConfig ?? {}) } as Record<string, unknown>);
const itemFieldsOf = () => (fieldOf("items").itemFields ?? []) as Array<Record<string, any>>;

// ───────────────────────── 注册与契约 ─────────────────────────

describe("feature-cards：注册与契约逐字同名", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("feature-cards"), "feature-cards 未注册").toBeTruthy();
  });

  it("items 每项携带 link/linkTarget(_self|_blank) —— 与 image / hero-band ctaItems 逐字同名", () => {
    const keys = itemFieldsOf().map((f) => f.key);
    expect(keys).toContain("link");
    expect(keys).toContain("linkTarget");
    const linkTarget = itemFieldsOf().find((f) => f.key === "linkTarget")!;
    expect((linkTarget.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
    // image 先例同键名同值域
    const imgLinkTarget = (componentRegistry.get("image")!.configSchema ?? []).find(
      (f) => f.key === "linkTarget",
    ) as unknown as Record<string, any>;
    expect(imgLinkTarget).toBeTruthy();
    expect((imgLinkTarget.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
    // hero-band ctaItems 条目级契约同构（同键名、同值域）
    const heroItem = (componentRegistry.get("hero-band")!.configSchema ?? []).find(
      (f) => f.key === "ctaItems",
    ) as unknown as Record<string, any>;
    const heroItemKeys = (heroItem.itemFields ?? []).map((f: any) => f.key);
    expect(heroItemKeys).toContain("link");
    expect(heroItemKeys).toContain("linkTarget");
  });

  it("本件不携渐变键 —— 渐变四键唯一语境在标题渐变字，卡网格禁第二语境（禁第二套词汇回潮）", () => {
    const offenders = schemaOf()
      .map((f) => f.key)
      .filter((k) => /gradient/i.test(k));
    expect(offenders, "feature-cards 不该出现任何 gradient 键").toEqual([]);
    const itemOffenders = itemFieldsOf()
      .map((f) => f.key)
      .filter((k) => /gradient/i.test(k));
    expect(itemOffenders, "items 条目不该出现 gradient 键").toEqual([]);
  });

  it("枚举闭合：columnMode / cardHoverEffect / align / linkTarget 值域 = 真源词表，无自由输入", () => {
    expect((fieldOf("columnMode").options ?? []).map((o: any) => o.value)).toEqual([
      ...FEATURE_COLUMN_MODES,
    ]);
    expect((fieldOf("cardHoverEffect").options ?? []).map((o: any) => o.value)).toEqual([
      ...BAND_CTA_HOVERS,
    ]); // 悬停不立第二套
    expect((fieldOf("align").options ?? []).map((o: any) => o.value).sort()).toEqual(["center", "left"]);
    const linkTarget = itemFieldsOf().find((f) => f.key === "linkTarget")!;
    expect((linkTarget.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；items 缺省项 ⊆ itemFields 且 linkTarget 合法", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    for (const k of Object.keys(defaultsOf())) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    const itemKeys = new Set(itemFieldsOf().map((f) => f.key));
    const items = defaultsOf().items as any[];
    expect(items.length, "缺省应带示例卡（所见即所得）").toBeGreaterThan(0);
    for (const item of items) {
      for (const k of Object.keys(item)) expect(itemKeys.has(k), `items 缺省项键 ${k} 不在 itemFields`).toBe(true);
      expect(["_self", "_blank"]).toContain(item.linkTarget);
    }
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("feature-cards：发布出码诚实性", () => {
  const card = (over: Record<string, unknown> = {}) => [
    { icon: "⚡", title: "快速", desc: "描述", link: "/projects", linkTarget: "_blank", ...over },
  ];

  it("有链整卡 ⇒ <a href>；新窗口带 target+rel=noopener（安全词不许省）", () => {
    const html = render({ ...defaultsOf(), items: card() });
    expect(html).toContain('href="/projects"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("noopener noreferrer");
  });

  it("无链卡 ⇒ 诚实 <div>，绝不造假 href", () => {
    const html = render({ ...defaultsOf(), items: [{ icon: "", title: "看看", desc: "", link: "", linkTarget: "_self" }] });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
  });

  it("items 解析不出 ⇒ 不画网格（宁缺勿假）：垃圾串/非数组全零卡片", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]"]) {
      const html = render({ ...defaultsOf(), items: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出卡片`).not.toContain("display:grid");
    }
    for (const bad of [{ title: "  ", link: "/x" }, null, 42]) {
      const html = render({ ...defaultsOf(), items: [bad] });
      expect(html, `条目 ${JSON.stringify(bad)} 不该造出卡片`).not.toContain("display:grid");
    }
  });

  it("空标题条目丢弃、有标题条目保留（幽灵卡防线）", () => {
    const html = render({
      ...defaultsOf(),
      items: [
        { icon: "🚫", title: "", desc: "没有标题", link: "/x", linkTarget: "_self" },
        { icon: "", title: "有名字", desc: "", link: "", linkTarget: "_self" },
      ],
    });
    expect(html).not.toContain("没有标题");
    expect(html).toContain("有名字");
    expect((html.match(/<a /g) ?? []).length).toBe(0); // 留下的那张无链
  });

  it("icon/desc 空槽 ⇒ 不出标签；title/lead 空槽 ⇒ 不出 <h2>/<p>", () => {
    const bare = render({ ...defaultsOf(), title: "", lead: "", items: [{ title: "只有标题" }] });
    expect(bare).not.toContain("<h2");
    expect(bare).not.toContain("<p ");
    expect(bare).not.toContain("font-size:26px"); // 无图标槽
    expect(bare).not.toContain("font-size:13px"); // 无描述槽
    const full = render({ ...defaultsOf(), items: [{ icon: "🚀", title: "有图标", desc: "有描述", link: "", linkTarget: "_self" }] });
    expect(full).toContain("font-size:26px");
    expect(full).toContain("font-size:13px");
  });

  it("文字转义：尖括号不炸结构", () => {
    const html = render({ ...defaultsOf(), title: "<script>x</script>", items: [{ title: "a<b", desc: "</div>", link: "", linkTarget: "_self" }] });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("a<b");
  });

  it("卡片底/描边留空 ⇒ 令牌回落；cardBorderWidth=0 ⇒ border:none", () => {
    const html = render({ ...defaultsOf(), cardBg: "", cardBorderColor: "" });
    expect(html).toContain("background:var(--wc-surface, #1c2128)");
    expect(html).toContain("1px solid var(--wc-border, rgba(255,255,255,0.14))");
    const noBorder = render({ ...defaultsOf(), cardBorderWidth: 0 });
    expect(noBorder).toContain("border:none");
  });

  it("hover=none 不出 <style>；liftGlow 出类规则（transform+box-shadow 走类不写 inline）", () => {
    expect(render({ ...defaultsOf(), cardHoverEffect: "none" })).not.toContain("<style>");
    const html = render({ ...defaultsOf(), cardHoverEffect: "liftGlow" });
    expect(html).toContain("<style>");
    expect(html).toContain(":hover");
    expect(html).toContain("translateY(-2px)");
    expect(html).toContain("box-shadow");
  });
});

// ───────────────────────── 网格与裁决纯函数 ─────────────────────────

describe("feature-cards：网格裁决与越界诚实", () => {
  it("auto ⇒ 参考站 minmax 响应网格；fixed ⇒ 定列", () => {
    expect(featureGridTemplateColumns(resolveFeatureCardsLook({}))).toBe(
      "repeat(auto-fit,minmax(260px,1fr))",
    );
    expect(
      featureGridTemplateColumns(resolveFeatureCardsLook({ columnMode: "fixed", columns: 4 })),
    ).toBe("repeat(4,minmax(0,1fr))");
  });

  it("越界值诚实落回/夹取：columnMode/masonry hover 垃圾 ⇒ 默认；数字越界 ⇒ clamp", () => {
    const look = resolveFeatureCardsLook({
      columnMode: "masonry",
      cardHoverEffect: "spin",
      columns: 99,
      cardMinWidth: 99999,
      paddingY: -50,
      gap: 999,
    });
    expect(look.columnMode).toBe("auto"); // 越界词 ⇒ auto，不猜
    expect(look.hover).toBe("liftGlow");
    expect(look.columns).toBe(8);
    expect(look.cardMinWidth).toBe(640);
    expect(look.paddingY).toBe(0);
    expect(look.gap).toBe(64);
  });

  it("parseFeatureCardItems：数组与 JSON 串双形态同解（ctaItems/accordion 先例）", () => {
    const arr = [{ icon: "⚡", title: "了解", desc: "", link: "/a", linkTarget: "_blank" }];
    const fromArr = parseFeatureCardItems(arr);
    const fromStr = parseFeatureCardItems(JSON.stringify(arr));
    expect(fromStr).toEqual(fromArr);
    expect(fromArr[0].linkTarget).toBe("_blank");
    // 越界 linkTarget 落 _self（闭合枚举）
    expect(parseFeatureCardItems([{ title: "x", linkTarget: "_top" }])[0].linkTarget).toBe("_self");
    // 非数组/垃圾 ⇒ 空
    expect(parseFeatureCardItems(undefined)).toEqual([]);
    expect(parseFeatureCardItems("{\"a\":1}")).toEqual([]);
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("feature-cards：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import featureCardsShared（不许各自再算版式）", () => {
    for (const rel of ["../../editor/renderers/FeatureCardsRenderer.tsx", "../components/featureCards.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走共用裁决层`).toContain("featureCardsShared");
    }
  });

  it("悬停单源：codegen 走 linkButtonHoverCss；shared 复用 BAND_CTA_HOVERS（禁第二套悬停词表）", () => {
    const genSrc = fs.readFileSync(path.resolve(__dirname, "../components/featureCards.ts"), "utf8");
    expect(genSrc).toContain("linkButtonHoverCss");
    const sharedSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/featureCardsShared.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain("BAND_CTA_HOVERS");
    // shared 里不许再写一遍 ["none","lift"…] 悬停数组（第二套词表回潮锁）
    expect(sharedSrc).not.toMatch(/\[\s*"none"\s*,\s*"lift"/);
  });

  it("网格出码形态：grid-template-columns 值来自 shared（fixed/auto 都验一遍）", () => {
    const autoHtml = render({ ...defaultsOf(), columnMode: "auto", cardMinWidth: 300 });
    expect(autoHtml).toContain("grid-template-columns:repeat(auto-fit,minmax(300px,1fr))");
    const fixedHtml = render({ ...defaultsOf(), columnMode: "fixed", columns: 2 });
    expect(fixedHtml).toContain("grid-template-columns:repeat(2,minmax(0,1fr))");
  });
});

// ───────────────────────── Mapper 并词 ─────────────────────────

describe("feature-cards：Mapper 词表并白（拆墙的桥枕）", () => {
  it("feature-grid 与 pricing 提示表首位 = feature-cards（优先级信号）", () => {
    expect(ROLE_HINT_TYPES["feature-grid"][0]).toBe("feature-cards");
    expect(ROLE_HINT_TYPES.pricing[0]).toBe("feature-cards");
  });

  it("faq 不并词（accordion 专席不动，卡片形不该抢问答）", () => {
    expect(ROLE_HINT_TYPES.faq).not.toContain("feature-cards");
    expect(ROLE_HINT_TYPES.faq[0]).toBe("accordion");
  });

  it("并词零假型：feature-grid/pricing 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const role of ["feature-grid", "pricing"] as const) {
      for (const t of ROLE_HINT_TYPES[role]) {
        expect(componentRegistry.get(t), `${role} 提示表含未注册型 ${t}`).toBeTruthy();
      }
    }
  });
});
