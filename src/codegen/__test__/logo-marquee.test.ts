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
  parseLogoMarqueeItems,
  resolveLogoMarqueeLook,
  logoMarqueeTrackCss,
  logoMarqueeCellCss,
  logoMarqueeStyleCss,
  logoMarqueeAnimationValue,
  LOGO_MARQUEE_VIEWPORT_CSS,
  LOGO_MARQUEE_KEYFRAMES_NAME,
  LOGO_MARQUEE_TRACK_CLASS,
  LOGO_MARQUEE_TEXT_FONT_SIZE,
} from "../../editor/renderers/logoMarqueeShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 G（r231）· logo-marquee 契约锁（内容站桥接第七词 · 词表首枚动画件）。
 * 病根回顾（对账表区块层顺位 5）：合作 logo 带高频但 role 词表无 marquee 专席 ⇒
 * 落 section 摊平成 band 壳 + image/text 碎片，动画无处表达。本件对六层：注册在位 /
 * band 族与标题槽契约**逐字同名**（section-band / site-footer / stat-band / feature-cards
 * 四方对照）+ 链接契约与 feature-cards items 同名同值域 / 枚举闭合 + defaultConfig⊆schema /
 * 出码诚实性（幽灵 logo 丢弃、空槽不出标签、转义、无链零 <a>）/ **动画出码口径先例**
 * （items>0 必出 @keyframes + 双份拷贝 aria-hidden + 无缝数学：轨道零 gap、格距 margin-right）/
 * 三处同构单一事实源（logoMarqueeShared + band 族函数复用，keyframes 名零散写）/
 * Mapper 并词（section 三件并存）+ 判读痕通道在位。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // section 提示表含 container（闸门同源过滤需要真注册表）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "lm1",
    type: "logo-marquee",
    name: "logo-marquee",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 340 }),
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
  const fn = getCodegen("logo-marquee");
  expect(fn, "缺少 logo-marquee 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("logo-marquee")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `logo-marquee 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = () => ({ ...(def().defaultConfig ?? {}) } as Record<string, unknown>);
/** 判据先剥注释：裁决文案（头注里点名"不引用 BAND_CTA_HOVERS"这类拒收表述）不许被
 *  当成正文引用；真 import/使用回潮照样红 —— 口径不变，量的是代码不是文案。 */
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const itemFieldsOf = () => (fieldOf("items").itemFields ?? []) as Array<Record<string, any>>;
const optionsOf = (f: Record<string, any>) => (f.options ?? []).map((o: any) => o.value).sort();

// ───────────────────────── 注册与契约 ─────────────────────────

describe("logo-marquee：注册与契约逐字同名", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("logo-marquee"), "logo-marquee 未注册").toBeTruthy();
  });

  it("band 版式六键与 section-band / site-footer / stat-band 逐字同名（bgKind/align 值域一致）", () => {
    const sb = componentRegistry.get("section-band")!.configSchema! as unknown as Array<Record<string, any>>;
    const sf = componentRegistry.get("site-footer")!.configSchema! as unknown as Array<Record<string, any>>;
    const st = componentRegistry.get("stat-band")!.configSchema! as unknown as Array<Record<string, any>>;
    for (const key of ["bgKind", "bgColor", "align", "contentMaxWidth", "paddingY", "paddingX"]) {
      expect(fieldOf(key), `logo-marquee 缺 band 族键 ${key}`).toBeTruthy();
      expect(sb.find((f) => f.key === key), `section-band.${key} 先例失踪`).toBeTruthy();
      expect(sf.find((f) => f.key === key), `site-footer.${key} 先例失踪`).toBeTruthy();
      expect(st.find((f) => f.key === key), `stat-band.${key} 先例失踪`).toBeTruthy();
    }
    expect(optionsOf(fieldOf("bgKind")), "bgKind 值域漂移").toEqual(
      optionsOf(sb.find((f) => f.key === "bgKind")!),
    );
    expect(optionsOf(fieldOf("align")), "align 值域漂移").toEqual(
      optionsOf(sb.find((f) => f.key === "align")!),
    );
  });

  it("标题/引导语槽六键与 section-band / stat-band 同名同尺（字号夹取 min/max 一致）", () => {
    const sb = componentRegistry.get("section-band")!.configSchema! as unknown as Array<Record<string, any>>;
    const st = componentRegistry.get("stat-band")!.configSchema! as unknown as Array<Record<string, any>>;
    for (const key of ["title", "titleFontSize", "lead", "leadFontSize", "titleColor", "leadColor"]) {
      expect(fieldOf(key), `logo-marquee 缺标题槽键 ${key}`).toBeTruthy();
      expect(sb.find((f) => f.key === key), `section-band.${key} 先例失踪`).toBeTruthy();
      expect(st.find((f) => f.key === key), `stat-band.${key} 先例失踪`).toBeTruthy();
    }
    for (const key of ["titleFontSize", "leadFontSize"]) {
      expect(fieldOf(key).min).toBe(sb.find((f) => f.key === key)!.min);
      expect(fieldOf(key).max).toBe(sb.find((f) => f.key === key)!.max);
    }
  });

  it("链接契约：items.link/linkTarget 与 feature-cards items 同名同值域（image 顶层先例在位）", () => {
    const fc = componentRegistry.get("feature-cards")!.configSchema! as unknown as Array<Record<string, any>>;
    const fcItems = (fc.find((f) => f.key === "items")!.itemFields ?? []) as Array<Record<string, any>>;
    const mineLink = itemFieldsOf().find((f) => f.key === "link");
    const mineTarget = itemFieldsOf().find((f) => f.key === "linkTarget");
    expect(mineLink, "items 缺 link（契约键失踪）").toBeTruthy();
    expect(mineTarget, "items 缺 linkTarget（契约键失踪）").toBeTruthy();
    expect(optionsOf(mineTarget!)).toEqual(optionsOf(fcItems.find((f) => f.key === "linkTarget")!));
    // image 顶层先例（键名同名性旁证；词表四方同名的第四方）
    const img = componentRegistry.get("image")!.configSchema! as unknown as Array<Record<string, any>>;
    expect(img.find((f) => f.key === "link"), "image.link 先例失踪").toBeTruthy();
    expect(img.find((f) => f.key === "linkTarget"), "image.linkTarget 先例失踪").toBeTruthy();
  });

  it("枚举闭合：bgKind/align/direction 值域钉死；itemFields 键集封闭 = {link,linkType,linkTarget,name,source,sourceUrl}（2026-11-19 视图收口补四键契约）", () => {
    expect(optionsOf(fieldOf("bgKind"))).toEqual(["color", "none"]);
    expect(optionsOf(fieldOf("align"))).toEqual(["center", "left"]);
    expect(optionsOf(fieldOf("direction"))).toEqual(["left", "right"]);
    expect(itemFieldsOf().map((f) => f.key).sort()).toEqual(["link", "linkTarget", "linkType", "name", "source", "sourceUrl"]);
  });

  it("词表零携带：gradient / BAND_CTA_HOVERS 悬停词表 / 逐格配色键都不出现（回潮锁）", () => {
    const banned = /gradient|hover(Scale|Effect|Glow|Lift)|lift|glow/i;
    const offenders = schemaOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(offenders, "logo-marquee 不该出现渐变/悬停上浮系键").toEqual([]);
    const itemOffenders = itemFieldsOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(itemOffenders, "items 条目不该出现渐变/悬停上浮系键").toEqual([]);
    // pauseOnHover 是携链可达性键（非 hover 装饰词表）——它必须单独在位且不在回潮锁误伤里
    expect(fieldOf("pauseOnHover").type).toBe("toggle");
    // 三处源码零引用第二套 hover 词表 / 渐变词表
    for (const rel of [
      "../../editor/renderers/logoMarqueeShared.ts",
      "../../editor/renderers/LogoMarqueeRenderer.tsx",
      "../components/logoMarquee.ts",
    ]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许引用 BAND_CTA_HOVERS`).not.toContain("BAND_CTA_HOVERS");
      expect(src, `${rel} 不许引用 linkButtonHoverCss`).not.toContain("linkButtonHoverCss");
      expect(src, `${rel} 不许携带渐变词表`).not.toMatch(/gradient(Enabled|From|To|Direction)/i);
    }
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；items 缺省项 ⊆ itemFields 且非幽灵", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    for (const k of Object.keys(defaultsOf())) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    // r229 教训：臆造 undefined 值键零容忍
    expect(Object.values(defaultsOf()).some((v) => v === undefined), "defaultConfig 不得混入 undefined 值键").toBe(false);
    const itemKeys = new Set(itemFieldsOf().map((f) => f.key));
    const items = defaultsOf().items as any[];
    expect(items.length, "缺省应带示例品牌（所见即所得）").toBeGreaterThanOrEqual(3);
    for (const item of items) {
      for (const k of Object.keys(item)) expect(itemKeys.has(k), `items 缺省项键 ${k} 不在 itemFields`).toBe(true);
      expect(
        String(item.name ?? "").trim() !== "" || String(item.source ?? "").trim() !== "",
        "缺省条目不得是幽灵 logo（name+source 双空）",
      ).toBe(true);
    }
    // 缺省不造假入口/假图：source 与 link 全空（wordmark 形态），链一律 _self 闭合
    for (const item of items) {
      expect(String(item.link ?? ""), "缺省不得造假链接").toBe("");
      expect(["_self", "_blank"]).toContain(String(item.linkTarget ?? "_self"));
    }
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("logo-marquee：发布出码诚实性", () => {
  it("空标题/空引导语 ⇒ 不出 <h2>/<p>", () => {
    const bare = render({ ...defaultsOf(), title: "", lead: "" });
    expect(bare).not.toContain("<h2");
    expect(bare).not.toContain("<p ");
  });

  it("items 解析不出 ⇒ 不画跑马灯也不出样式表（宁缺勿假，零假动画）：垃圾串/对象串/空串/空数组全零", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]"]) {
      const html = render({ ...defaultsOf(), items: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出跑马灯`).not.toContain(LOGO_MARQUEE_TRACK_CLASS);
      expect(html, `输入 ${JSON.stringify(bad)} 不该带样式表`).not.toContain("<style>");
    }
  });

  it("name+source 双空条目丢弃、单边空的活条目保留（幽灵 logo 防线）；非对象条目丢弃", () => {
    const html = render({
      ...defaultsOf(),
      items: [
        { name: "   ", source: "" },
        { name: "活着", source: "" },
        { name: "", source: "media/2026/11/x.png" },
        null,
        42,
      ],
    });
    expect(html).toContain("活着");
    expect(html).toContain("media/2026/11/x.png");
    // 双份拷贝计数 = 有效格 2 × 2（wordmark 格 + 图格各一份，死条目不算）
    const cellCount = (html.match(/flex-shrink:0;display:inline-flex/g) ?? []).length;
    expect(cellCount, "有效格应出两遍（正份+无缝拷贝），死条目不得占位").toBe(4);
  });

  it("无链 ⇒ 零 <a>/href（诚实 span）；有链 ⇒ <a> 真 href，_blank 必带 rel=noopener noreferrer", () => {
    const noLink = render({ ...defaultsOf() });
    expect(noLink).not.toContain("<a ");
    expect(noLink).not.toContain("href=");
    const link = render({
      ...defaultsOf(),
      items: [
        { name: "甲", source: "", link: "https://a.example", linkTarget: "_blank" },
        { name: "乙", source: "", link: "/partners", linkTarget: "乱值" },
      ],
    });
    expect(link).toContain('href="https://a.example"');
    expect(link).toContain('target="_blank" rel="noopener noreferrer"');
    expect(link).toContain('href="/partners"');
    expect(link.split('href="/partners"').length - 1, "越界 linkTarget 落 _self：不带 target").toBe(2);
    expect(link).not.toContain('href="/partners" target');
  });

  it("wordmark 恒字转义 + src 转义：尖括号不炸结构", () => {
    const html = render({
      ...defaultsOf(),
      title: "<script>x</script>",
      items: [
        { name: "<b>&\"", source: "", link: "", linkTarget: "_self" },
        { name: "丙", source: "media/a<b>.png", link: "", linkTarget: "_self" },
      ],
    });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("a<b>");
    expect(html).toContain("&lt;");
  });

  it("色带留空 ⇒ 令牌回落；bgKind=none ⇒ transparent（band 族同尺实测）", () => {
    const token = render({ ...defaultsOf(), items: [{ name: "X", source: "", link: "", linkTarget: "_self" }] });
    expect(token).toContain("background:var(--wc-surface, #1c2128)");
    const none = render({ ...defaultsOf(), bgKind: "none", items: [{ name: "X", source: "", link: "", linkTarget: "_self" }] });
    expect(none).toContain("background:transparent");
  });
});

// ───────────────────────── 动画出码口径（词表第一枚动画件的先例锁） ─────────────────────────

describe("logo-marquee：动画即终态 —— @keyframes 出码口径先例", () => {
  const one = () => ({ ...defaultsOf(), items: [{ name: "甲", source: "", link: "", linkTarget: "_self" }] });

  it("items>0 ⇒ 必出 @keyframes + -50% 位移 + animation 简写（不跑 = 没复现）", () => {
    const html = render(one());
    expect(html).toContain("<style>");
    expect(html).toContain(`@keyframes ${LOGO_MARQUEE_KEYFRAMES_NAME}{from{transform:translateX(0)}to{transform:translateX(-50%)}}`);
    expect(html).toContain(`animation:${LOGO_MARQUEE_KEYFRAMES_NAME} 30s linear infinite normal`);
  });

  it("双份拷贝 = 无缝循环前提：正份无 aria-hidden，第二份 aria-hidden，链格第二份 tabindex=-1", () => {
    const html = render({
      ...defaultsOf(),
      items: [{ name: "甲", source: "", link: "https://a.example", linkTarget: "_self" }],
    });
    expect(html.split('aria-hidden="true"').length - 1).toBe(1);
    expect(html.split('href="https://a.example"').length - 1, "两份拷贝都带链（视觉无缝）").toBe(2);
    expect(html.split('tabindex="-1"').length - 1, "拷贝链不进 Tab 序（防双份焦点）").toBe(1);
  });

  it("direction=right ⇒ animation-direction reverse（同一份 keyframes 零第二套动画）；越界落 left", () => {
    const right = render({ ...one(), direction: "right" });
    expect(right).toContain(`animation:${LOGO_MARQUEE_KEYFRAMES_NAME} 30s linear infinite reverse`);
    expect(right.split(`@keyframes ${LOGO_MARQUEE_KEYFRAMES_NAME}`).length - 1, "keyframes 只此一份").toBe(1);
    const bad = render({ ...one(), direction: "up" });
    expect(bad).toContain("infinite normal");
  });

  it("pauseOnHover 默认开 ⇒ 悬停类规则；显式关 ⇒ 零 animation-play-state（状态属性走类不写 inline）", () => {
    expect(logoMarqueeStyleCss(resolveLogoMarqueeLook(one()))).toContain(
      ".wc-logo-marquee:hover .wc-logo-marquee-track{animation-play-state:paused}",
    );
    const off = render({ ...one(), pauseOnHover: false });
    expect(off).not.toContain("animation-play-state");
    expect(off).toContain("@keyframes"); // 动画本体不受悬停开关影响
  });

  it("无缝数学（回潮锁）：轨道 CSS 零 gap、格 CSS 走 margin-right —— track gap 会让 -50% 差半格距", () => {
    const look = resolveLogoMarqueeLook({});
    expect(logoMarqueeTrackCss(look)).not.toContain("gap:");
    expect(logoMarqueeCellCss(look)).toContain(`margin-right:${look.gap}px`);
    const html = render(one());
    // 产物级判据：全页只许 bandInnerCss 的一枚 gap:14px（内容层纵排，band 族单源）；
    // 轨道/格再引入任何 gap 声明 = 无缝数学被回潮，此处计数必红
    expect((html.match(/gap:/g) ?? []).length, "跑马灯不许引入第二处 gap 声明").toBe(1);
    expect(html).toContain("gap:14px");
    expect(logoMarqueeTrackCss(look), "animation 值必须经单源函数").toContain(logoMarqueeAnimationValue(look));
    expect(LOGO_MARQUEE_VIEWPORT_CSS).toBe("width:100%;overflow:hidden");
  });

  it("duration/gap/logoHeight 越界诚实夹取 + 缺省回落（bandClamp 同尺）", () => {
    const clamped = resolveLogoMarqueeLook({ duration: 999, gap: -5, logoHeight: 9999 });
    expect(clamped.duration).toBe(120);
    expect(clamped.gap).toBe(0);
    expect(clamped.logoHeight).toBe(120);
    const fb = resolveLogoMarqueeLook({ duration: "abc" });
    expect(fb.duration).toBe(30);
    expect(fb.gap).toBe(48);
    expect(fb.logoHeight).toBe(44);
    expect(fb.direction).toBe("left");
    expect(fb.pauseOnHover).toBe(true);
  });
});

// ───────────────────────── 纯函数裁决 ─────────────────────────

describe("logo-marquee：解析纯函数裁决", () => {
  it("数组 | JSON 串双形态同解（ctaItems/items 先例）；trim；垃圾 ⇒ 空", () => {
    const arr = [{ name: " 甲 ", source: " media/a.png ", link: " /x ", linkTarget: "_blank" }];
    expect(parseLogoMarqueeItems(JSON.stringify(arr))).toEqual(parseLogoMarqueeItems(arr));
    expect(parseLogoMarqueeItems(arr)[0]).toEqual({ name: "甲", source: "media/a.png", link: "/x", linkType: "url", linkTarget: "_blank", sourceUrl: "" });
    expect(parseLogoMarqueeItems(undefined)).toEqual([]);
    expect(parseLogoMarqueeItems("{\"a\":1}")).toEqual([]);
    expect(parseLogoMarqueeItems("[1,\"x\",null]")).toEqual([]);
  });

  it("越界 linkTarget 落 _self（闭合枚举，site-footer 同款）", () => {
    expect(parseLogoMarqueeItems([{ name: "甲", linkTarget: "top" }])[0].linkTarget).toBe("_self");
  });

  it("wordmark 字号常量在码（单源值非散写）", () => {
    const html = render({ ...defaultsOf(), items: [{ name: "甲", source: "", link: "", linkTarget: "_self" }] });
    expect(html).toContain(`font-size:${LOGO_MARQUEE_TEXT_FONT_SIZE}px`);
  });
});

// ───────────────────────── 三处同构单一事实源 ─────────────────────────

describe("logo-marquee：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import logoMarqueeShared（不许各自再算版式）", () => {
    for (const rel of ["../../editor/renderers/LogoMarqueeRenderer.tsx", "../components/logoMarquee.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走共用裁决层`).toContain("logoMarqueeShared");
    }
  });

  it("shared 复用 band 族裁决（resolveBandLook/bandClamp/BAND_TOKEN_COLORS），禁第二把尺回潮", () => {
    const sharedSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/logoMarqueeShared.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain("resolveBandLook");
    expect(sharedSrc).toContain("bandClamp");
    expect(sharedSrc).toContain("BAND_TOKEN_COLORS");
    expect(sharedSrc, "版式计算只许在 sectionBandShared").toContain("from \"./sectionBandShared\"");
    expect(sharedSrc).not.toMatch(/320\s*,\s*3840/);
  });

  it("codegen 直用 band 族外壳/内容层函数；三处源码 keyframes 名零散写（单源函数唯一出口）", () => {
    const codegenSrc = fs.readFileSync(path.resolve(__dirname, "../components/logoMarquee.ts"), "utf8");
    expect(codegenSrc).toContain("bandShellCss");
    expect(codegenSrc).toContain("bandInnerCss");
    for (const [name, src] of [
      ["codegen", codegenSrc],
      ["renderer", fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/LogoMarqueeRenderer.tsx"), "utf8")],
      ["shared", fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/logoMarqueeShared.ts"), "utf8")],
    ] as const) {
      expect(src, `${name} 不许自带第二把限宽尺`).not.toMatch(/320\s*,\s*3840/);
    }
    // keyframes 名只许出现在 shared 的定义处一处（渲染器/codegen 都经函数取值）
    const kfHits = [
      codegenSrc,
      fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/LogoMarqueeRenderer.tsx"), "utf8"),
    ].map((s) => (codeOnly(s).match(new RegExp(LOGO_MARQUEE_KEYFRAMES_NAME, "g")) ?? []).length);
    expect(kfHits, "渲染器与 codegen 都不许硬编码 keyframes 名").toEqual([0, 0]);
  });

  it("画布禁导航口径在位（feature-cards 先例）：edit 态有链也不出真 <a>", () => {
    const rendererSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/LogoMarqueeRenderer.tsx"),
      "utf8",
    );
    expect(rendererSrc).toContain("isEdit && item.link ? { pointerEvents: \"none\" }");
    expect(rendererSrc).toContain("!isEdit && item.link !== \"\"");
  });
});

// ───────────────────────── Mapper 并词 + 判读痕 ─────────────────────────

describe("logo-marquee：Mapper 词表并白（拆墙的桥枕）+ 判读痕", () => {
  it("section 提示表并词在位：三件并存判据（壳首位不动、stat/marquee 各归其位）", () => {
    expect(ROLE_HINT_TYPES.section[0]).toBe("section-band");
    expect(ROLE_HINT_TYPES.section[1]).toBe("stat-band");
    expect(ROLE_HINT_TYPES.section[2]).toBe("logo-marquee");
  });

  it("并词零假型：section 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const t of ROLE_HINT_TYPES.section) {
      expect(componentRegistry.get(t), `section 提示表含未注册型 ${t}`).toBeTruthy();
    }
  });

  it("其它角色不并 logo-marquee（合作带不越界抢 hero/cta/footer/unknown/media 的地盘）", () => {
    for (const role of ["hero", "cta", "footer", "unknown", "media", "feature-grid", "pricing"] as const) {
      expect(ROLE_HINT_TYPES[role], `${role} 不该出现 logo-marquee`).not.toContain("logo-marquee");
    }
  });

  it("判读痕通道在位：runPipeline 的 types_landed 行（logo-marquee 真机落地的读数口）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/pipeline/runPipeline.ts"), "utf8");
    expect(src).toContain("types_landed");
    expect(src).toMatch(/deps\.log\?\.\("INFO",\s*"types_landed"/);
  });
});
