import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { registerLayoutComponents } from "../../editor/registerLayoutComponents";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { componentRegistry } from "../../editor/registryCore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import {
  parseArticleListItems,
  articleMetaCss,
  ARTICLE_META_FONT_SIZE,
  ARTICLE_META_GAP,
} from "../../editor/renderers/articleListShared";
import {
  resolveFeatureCardsLook,
  featureCardCss,
  featureGridTemplateColumns,
} from "../../editor/renderers/featureCardsShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 I（r233）· article-list-card 契约锁（内容站桥接第九词）。
 * 病根回顾（对账表区块层顺位 9）：role=list 专席现裸承（list/table 无卡语义）⇒
 * 博客/资讯页文章卡阵列（标题+摘要+日期/标签+入口）摊平成 text 碎片。本件对六层：
 * 注册在位 / **版式键集与 feature-cards 逐字同名等值**（同一把尺的源码级证明）+
 * link/linkTarget 五方同名 / 枚举闭合 + defaultConfig⊆schema + 渐变·动画·datetime
 * 零携带 / 出码诚实性（幽灵卡丢弃、空段不出、无链不造假 href、_blank 必带 rel、
 * 转义、date 原文直出）/ 三处同构单一事实源（featureCardsShared + articleListShared）/
 * Mapper 并词（list 双件并存序位钉死）+ 判读痕通道在位。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // list 件在此（并词零假型判据要真注册表）
  registerTableComponents(); // table 件在此（同上）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "alc1",
    type: "article-list-card",
    name: "article-list-card",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 460 }),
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
  const fn = getCodegen("article-list-card");
  expect(fn, "缺少 article-list-card 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("article-list-card")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `article-list-card 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = () => ({ ...(def().defaultConfig ?? {}) } as Record<string, unknown>);
/** 判据先剥注释（r231 立的全局口径）：头注裁决文案点名"零携带"的拒收表述不算正文引用 */
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const itemFieldsOf = () => (fieldOf("items").itemFields ?? []) as Array<Record<string, any>>;
const optionsOf = (f: Record<string, any>) => (f.options ?? []).map((o: any) => o.value).sort();
const schemaKeysOf = (type: string) =>
  ((componentRegistry.get(type)?.configSchema ?? []) as unknown as Array<Record<string, any>>)
    .map((f) => f.key)
    .sort();

// ───────────────────────── 注册与契约 ─────────────────────────

describe("article-list-card：注册与契约逐字同名", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("article-list-card"), "article-list-card 未注册").toBeTruthy();
  });

  it("顶层 schema 键集与 feature-cards 逐字同名**等值**（版式/卡片零新键 = 同一把尺的源码级判据）", () => {
    const mine = schemaKeysOf("article-list-card");
    const ref = schemaKeysOf("feature-cards");
    expect(mine, "本件 schema 键集必须与 feature-cards 等值（v1 裁决零新键，撞了再连表开词）").toEqual(ref);
  });

  it("columnMode/align/cardHoverEffect 值域与 feature-cards 逐字一致（枚举闭合，零第二套词汇）", () => {
    for (const key of ["columnMode", "align", "cardHoverEffect"]) {
      const ref = (componentRegistry.get("feature-cards")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
      expect(
        optionsOf(fieldOf(key)),
        `${key} 值域漂移`,
      ).toEqual(optionsOf(ref.find((f) => f.key === key)!));
    }
    expect(optionsOf(fieldOf("cardHoverEffect"))).toEqual(["glow", "lift", "liftGlow", "none"]);
  });

  it("字号槽夹取 min/max 与 feature-cards 逐字同尺（12–96 / 10–40）", () => {
    const ref = (componentRegistry.get("feature-cards")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
    for (const key of ["titleFontSize", "leadFontSize"]) {
      expect(fieldOf(key).min).toBe(ref.find((f) => f.key === key)!.min);
      expect(fieldOf(key).max).toBe(ref.find((f) => f.key === key)!.max);
    }
  });

  it("link/linkTarget 与 image / hero-band ctaItems / feature-cards items / site-footer columns 行级四键逐字同名（五方旁证）", () => {
    const img = (componentRegistry.get("image")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
    expect(img.find((f) => f.key === "link"), "image.link 先例失踪").toBeTruthy();
    expect(img.find((f) => f.key === "linkTarget"), "image.linkTarget 先例失踪").toBeTruthy();
    for (const type of ["hero-band", "feature-cards", "site-footer"] as const) {
      const schema = (componentRegistry.get(type)!.configSchema ?? []) as unknown as Array<Record<string, any>>;
      // 条目容器键各件照形态命名：ctaItems（钮组）/ items（卡网格）/ columns（页脚列×行，行级四键在嵌套 links 下）
      let itemsField = schema.find((f) => f.key === "items" || f.key === "ctaItems");
      if (type === "site-footer") {
        itemsField = schema.find((f) => f.key === "columns");
        const colLinks = (itemsField!.itemFields ?? []).find((f: any) => f.key === "links");
        expect(colLinks, "site-footer columns 缺嵌套 links 行容器（先例改名需连本锁一起对账）").toBeTruthy();
        itemsField = colLinks as any;
      }
      expect(itemsField, `${type} 条目容器键失踪（先例改名需连本锁一起对账）`).toBeTruthy();
      const itemFields = (itemsField!.itemFields ?? []) as Array<Record<string, any>>;
      expect(itemFields.find((f) => f.key === "link"), `${type} 条目 link 先例失踪`).toBeTruthy();
      expect(itemFields.find((f) => f.key === "linkTarget"), `${type} 条目 linkTarget 先例失踪`).toBeTruthy();
    }
    const mine = itemFieldsOf();
    expect(mine.find((f) => f.key === "link"), "本件 items.link 失踪").toBeTruthy();
    const target = mine.find((f) => f.key === "linkTarget")!;
    expect((target.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
  });

  it("itemFields 键集封闭 = 内容四键 + 整卡链接四键（author/头像/多标签/卡面图槽本刀不立）", () => {
    expect(itemFieldsOf().map((f) => f.key).sort()).toEqual([
      "date",
      "excerpt",
      "link",
      "linkTarget",
      "linkType",
      "sourceUrl",
      "tag",
      "title",
    ]);
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；items 缺省项 ⊆ itemFields 且非幽灵、缺省零造假链", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    for (const k of Object.keys(defaultsOf())) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    expect(Object.values(defaultsOf()).some((v) => v === undefined), "defaultConfig 不得混入 undefined 值键").toBe(false);
    const itemKeys = new Set(itemFieldsOf().map((f) => f.key));
    const items = defaultsOf().items as any[];
    expect(items.length, "缺省应带示例文章卡（所见即所得）").toBeGreaterThanOrEqual(3);
    for (const item of items) {
      for (const k of Object.keys(item)) expect(itemKeys.has(k), `items 缺省项键 ${k} 不在 itemFields`).toBe(true);
      expect(String(item.title ?? "").trim(), "缺省条目 title 不得为空（幽灵卡）").not.toBe("");
      expect(String(item.link ?? ""), "缺省不得造假链").toBe("");
      // 文章卡形态示例：date/tag 有值（卡面信息行的存在意义）
      expect(String(item.date ?? "").trim(), "缺省示例应带日期").not.toBe("");
      expect(String(item.tag ?? "").trim(), "缺省示例应带标签").not.toBe("");
    }
  });

  it("词表零携带：渐变/sticky/动画/countUp 键与源码引用都不出现（回潮锁，裁决见 shared 头注）", () => {
    const banned = /gradient|sticky|animat|count|marquee|countdown|rating|stars?/i;
    const offenders = schemaOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(offenders, "不该出现渐变/吸顶/动画/星级系键").toEqual([]);
    const itemOffenders = itemFieldsOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(itemOffenders, "items 条目不该出现渐变/吸顶/动画/星级系键").toEqual([]);
    for (const rel of [
      "../../editor/renderers/articleListShared.ts",
      "../../editor/renderers/ArticleListCardRenderer.tsx",
      "../components/articleListCard.ts",
    ]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许携带渐变词表`).not.toMatch(/gradient(Enabled|From|To|Direction)/i);
      expect(src, `${rel} 不许携带动画词表（本件非 logo-marquee，动画键无上游生产者）`).not.toMatch(/@keyframes|animation-play|animation:/i);
      expect(src, `${rel} 不许 datetime 造假`).not.toMatch(/datetime\s*=|<time[\s>]/i);
    }
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("article-list-card：发布出码诚实性", () => {
  it("空标题/空引导语 ⇒ 不出 <h2>/<p>（卡阵列不受误伤）", () => {
    const bare = render({ ...defaultsOf(), title: "", lead: "" });
    expect(bare).not.toContain("<h2");
    expect(bare).not.toContain("<p ");
    expect(bare).toContain("display:grid"); // 有效条目仍在
  });

  it("items 解析不出 ⇒ 不画文章列表（宁缺勿假）：垃圾串/对象串/空串/空数组全零", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]"]) {
      const html = render({ ...defaultsOf(), items: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出文章列表`).not.toContain("display:grid");
    }
  });

  it("空 title 条目丢弃、有效条目保留（幽灵卡防线）；非对象条目丢弃（计数=卡 CSS 全串）", () => {
    const look = resolveFeatureCardsLook({});
    const cardCss = `${featureCardCss(look)};text-align:left;text-decoration:none;color:inherit`;
    const html = render({
      ...defaultsOf(),
      items: [
        { title: "   ", excerpt: "无题摘要", date: "2026-11-01", tag: "", link: "/ghost", linkTarget: "_self" },
        { title: "活着", excerpt: "", date: "", tag: "", link: "", linkTarget: "_self" },
        null,
        42,
      ],
    });
    expect(html).not.toContain("无题摘要");
    expect(html).not.toContain("/ghost"); // 死条目连假链一起丢
    expect(html).toContain("活着");
    expect(html.split(`style="${cardCss}"`).length - 1, "死条目不得占假卡位").toBe(1);
  });

  it("空摘要 ⇒ 段不出；tag/date 各自空 ⇒ 段不出；两者全空 ⇒ meta 行整体不出", () => {
    const full = render({ ...defaultsOf(), items: [{ title: "甲", excerpt: "摘", date: "今天", tag: "公告", link: "", linkTarget: "_self" }] });
    expect(full).toContain("公告");
    expect(full).toContain("今天");
    expect(full).toContain(`style="${articleMetaCss()};`);
    const noExcerpt = render({ ...defaultsOf(), title: "", lead: "", items: [{ title: "甲", excerpt: "  ", date: "今天", tag: "", link: "", linkTarget: "_self" }] });
    expect(noExcerpt.split("white-space:pre-wrap").length - 1, "纯空白摘要不得占 pre-wrap 段（lead 已清空排除误伤）").toBe(0);
    const titleOnly = render({ ...defaultsOf(), items: [{ title: "独行标题", excerpt: "", date: "", tag: "", link: "", linkTarget: "_self" }] });
    expect(titleOnly).toContain("独行标题");
    expect(titleOnly).not.toContain(`style="${articleMetaCss()};`); // meta 行整体不出
  });

  it("有链 ⇒ <a href；无链 ⇒ <div 零 href；_blank 必带 rel；hover=none ⇒ 零 <style>，缺省 liftGlow ⇒ 类规则出 <style>", () => {
    const linked = render({ ...defaultsOf(), items: [{ title: "甲", excerpt: "", date: "", tag: "", link: "/blog/a", linkTarget: "_blank" }] });
    expect(linked).toContain("href=\"/blog/a\"");
    expect(linked).toContain("target=\"_blank\"");
    expect(linked).toContain("rel=\"noopener noreferrer\"");
    const plain = render({ ...defaultsOf(), items: [{ title: "甲", excerpt: "", date: "", tag: "", link: "", linkTarget: "_self" }] });
    expect(plain).not.toContain("<a ");
    expect(plain).not.toContain("href=");
    const noHover = render({ ...defaultsOf(), cardHoverEffect: "none" });
    expect(noHover).not.toContain("<style>");
    const withHover = render({ ...defaultsOf() });
    expect(withHover).toContain("<style>"); // 缺省 liftGlow（整卡可点 ⇒ feature-cards 悬停同判据）
    expect(withHover).not.toContain("<script");
  });

  it("date 原文直出：不装 <time>、不造 datetime；「3天前」类非标准日期照出", () => {
    const html = render({ ...defaultsOf(), items: [{ title: "甲", excerpt: "", date: "3天前", tag: "评测", link: "", linkTarget: "_self" }] });
    expect(html).toContain("3天前");
    expect(html).not.toMatch(/<time|datetime\s*=/i);
  });

  it("文字与属性转义：尖括号不炸结构（title/excerpt/date/tag/link 全量）", () => {
    const html = render({
      ...defaultsOf(),
      title: "<script>x</script>",
      items: [
        { title: "标<题", excerpt: "<b>&\"", date: "</p>", tag: "\" onclick=x", link: "a<b>", linkTarget: "_self" },
      ],
    });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("a<b>");
    expect(html).not.toContain("onclick=x\"");
    expect(html).toContain("&lt;");
  });
});

// ───────────────────────── 纯函数裁决 ─────────────────────────

describe("article-list-card：解析与版式裁决的纯函数判据", () => {
  it("数组 | JSON 串双形态同解（items 先例）；各键 trim（excerpt 内部换行保留）；垃圾 ⇒ 空", () => {
    const arr = [{ title: " 标题 ", excerpt: " 第一行\n第二行 ", date: " 今天 ", tag: " 公告 ", link: " /a ", linkTarget: "_blank" }];
    expect(parseArticleListItems(JSON.stringify(arr))).toEqual(parseArticleListItems(arr));
    const [one] = parseArticleListItems(arr);
    expect(one).toEqual({
      title: "标题", excerpt: "第一行\n第二行", date: "今天", tag: "公告",
      link: "/a", linkTarget: "_blank", linkType: "url", sourceUrl: "",
    });
    expect(parseArticleListItems(undefined)).toEqual([]);
    expect(parseArticleListItems("{\"a\":1}")).toEqual([]);
    expect(parseArticleListItems("[1,\"x\",null]")).toEqual([]);
  });

  it("越界 linkTarget 落 _self（闭合枚举防线）；纯空白段 = 无该段", () => {
    const [one] = parseArticleListItems([{ title: "甲", linkTarget: "new-window" }]);
    expect(one.linkTarget).toBe("_self");
    expect(one.excerpt).toBe("");
    expect(one.date).toBe("");
    expect(one.tag).toBe("");
  });

  it("版式夹取走 feature-cards 同一 resolveFeatureCardsLook（零第二把尺的函数级判据）", () => {
    const look = resolveFeatureCardsLook({ columnMode: "乱写", cardMinWidth: 99999, gap: -5, columns: 0 });
    expect(look.columnMode).toBe("auto");
    expect(look.cardMinWidth).toBe(640);
    expect(look.gap).toBe(0);
    expect(look.columns).toBe(1);
    expect(featureGridTemplateColumns(look)).toBe("repeat(auto-fit,minmax(640px,1fr))");
    const fixed = resolveFeatureCardsLook({ columnMode: "fixed", columns: 4 });
    expect(featureGridTemplateColumns(fixed)).toBe("repeat(4,minmax(0,1fr))");
  });

  it("meta 行常量单源在码（非常量散写）：字号/格距常量直出、恒左排 text-align:left 在卡 CSS 拼接位", () => {
    const html = render({ ...defaultsOf(), items: [{ title: "甲", excerpt: "", date: "今天", tag: "公告", link: "", linkTarget: "_self" }] });
    expect(html).toContain(`font-size:${ARTICLE_META_FONT_SIZE}px`);
    expect(html).toContain(`gap:${ARTICLE_META_GAP}px`);
    expect(articleMetaCss()).toContain("flex-wrap:wrap");
    const cardHtml = render({ ...defaultsOf(), items: [{ title: "甲", excerpt: "", date: "", tag: "", link: "/a", linkTarget: "_self" }] });
    expect(cardHtml).toContain(";text-align:left;"); // 格内恒左排（testimonial 同款恒定排向裁决）
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("article-list-card：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import featureCardsShared + articleListShared（不许各自再算版式）", () => {
    for (const rel of ["../../editor/renderers/ArticleListCardRenderer.tsx", "../components/articleListCard.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走 feature-cards 版式单源`).toContain("featureCardsShared");
      expect(src, `${rel} 未走条目裁决单源`).toContain("articleListShared");
    }
  });

  it("articleListShared 零版式计算（只出条目解析 + meta 常量；第二把尺回潮锁）", () => {
    const src = codeOnly(fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/articleListShared.ts"), "utf8"));
    expect(src).not.toContain("bandClamp(");
    expect(src).not.toContain("resolveFeatureCardsLook(");
    expect(src).not.toMatch(/320\s*,\s*3840|200\s*,\s*640/);
  });

  it("渲染器/codegen 零手写限宽与卡宽夹取数对（版式计算只许在 featureCardsShared/sectionBandShared）", () => {
    for (const rel of ["../../editor/renderers/ArticleListCardRenderer.tsx", "../components/articleListCard.ts"]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许自带第二把限宽尺`).not.toMatch(/320\s*,\s*3840|200\s*,\s*640/);
    }
  });

  it("codegen 直用 feature-cards 外壳/内容层函数（零第二套 shell/inner）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../components/articleListCard.ts"), "utf8");
    expect(src).toContain("featureCardsShellCss");
    expect(src).toContain("featureCardsInnerCss");
  });

  it("本件有可点语义 ⇒ 画布禁导航分支必须在位（携链件判据，与 testimonial 零链件相反）", () => {
    const src = codeOnly(fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/ArticleListCardRenderer.tsx"), "utf8"));
    expect(src, "有链件不许省略编辑态导航禁用").toMatch(/isEdit/);
    expect(src).toMatch(/pointerEvents/);
  });

  it("hover 词表零第二套：codegen 只走 linkButtonHoverCss，三处源码零自定义 transform/阴影 hover 规则", () => {
    for (const rel of [
      "../../editor/renderers/articleListShared.ts",
      "../../editor/renderers/ArticleListCardRenderer.tsx",
      "../components/articleListCard.ts",
    ]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许自带第二套悬停词表（box-shadow 手写）`).not.toMatch(/box-shadow|boxShadow/);
    }
    const codegenSrc = fs.readFileSync(path.resolve(__dirname, "../components/articleListCard.ts"), "utf8");
    expect(codegenSrc).toContain("linkButtonHoverCss");
  });
});

// ───────────────────────── Mapper 并词 + 判读痕 ─────────────────────────

describe("article-list-card：Mapper 词表并白（拆墙的桥枕）+ 判读痕", () => {
  it("list 提示表并词在位：多件并存序位钉死（裸列表首 / 文章卡墙次 / table 末，table 相对位次不重排；刀 K r235 起 check-list 追加三席、本锁随之换席——本件一/二位与 table 末位判据不动）", () => {
    expect(ROLE_HINT_TYPES.list[0]).toBe("list");
    expect(ROLE_HINT_TYPES.list[1]).toBe("article-list-card");
    expect(ROLE_HINT_TYPES.list[ROLE_HINT_TYPES.list.length - 1]).toBe("table");
  });

  it("并词零假型：list 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const t of ROLE_HINT_TYPES.list) {
      expect(componentRegistry.get(t), `list 提示表含未注册型 ${t}`).toBeTruthy();
    }
  });

  it("其它角色不并 article-list-card（文章卡墙不越界抢 hero/cta/footer/section/unknown/media/feature-grid/pricing/faq/gallery 的地盘）", () => {
    for (const role of ["hero", "cta", "footer", "section", "unknown", "media", "feature-grid", "pricing", "faq", "gallery"] as const) {
      expect(ROLE_HINT_TYPES[role], `${role} 不该出现 article-list-card`).not.toContain("article-list-card");
    }
  });

  it("判读痕通道在位：runPipeline 的 types_landed 行（article-list-card 真机落地的读数口）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/pipeline/runPipeline.ts"), "utf8");
    expect(src).toContain("types_landed");
    expect(src).toMatch(/deps\.log\?\.\("INFO",\s*"types_landed"/);
  });
});
