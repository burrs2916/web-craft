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
  parseTestimonialWallItems,
  resolveTestimonialWallLook,
  testimonialCardCss,
  testimonialAuthorCss,
  testimonialAvatarCss,
  TESTIMONIAL_COL_TRACK_CSS,
  TESTIMONIAL_COL_GAP,
  TESTIMONIAL_NAME_FONT_SIZE,
  TESTIMONIAL_ROLE_FONT_SIZE,
  TESTIMONIAL_QUOTE_FONT_SIZE,
} from "../../editor/renderers/testimonialWallShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 H（r232）· testimonial-wall 契约锁（内容站桥接第八词）。
 * 病根回顾（对账表区块层顺位 7）：证言墙高频但 role 词表无 testimonial 专席 ⇒
 * 落 section 摊平成 band 壳 + avatar/text 碎片，署名与引文失配。本件对六层：注册在位 /
 * band 族与标题槽契约**逐字同名**（section-band / site-footer / stat-band / logo-marquee
 * 四方对照）/ 枚举闭合 + defaultConfig⊆schema + 链接·渐变·hover·星级·列键·动画词表
 * 零携带 / 出码诚实性（幽灵证言丢弃、空署名子行不出、空槽不出标签、转义、零 <a>/零
 * <style>/零 script、引文出 <blockquote>）/ 三处同构单一事实源（testimonialWallShared +
 * band 族函数复用）/ Mapper 并词（section 四件并存、按落刀序追加不重排）+ 判读痕通道在位。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // section 提示表含 container（闸门同源过滤需要真注册表）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "tw1",
    type: "testimonial-wall",
    name: "testimonial-wall",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 420 }),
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
  const fn = getCodegen("testimonial-wall");
  expect(fn, "缺少 testimonial-wall 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("testimonial-wall")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `testimonial-wall 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = () => ({ ...(def().defaultConfig ?? {}) } as Record<string, unknown>);
/** 判据先剥注释（r231 立的全局口径）：头注裁决文案点名"零携带 link/gradient/星级"这类
 *  拒收表述不算正文引用；真 import/使用回潮照样红。 */
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const itemFieldsOf = () => (fieldOf("items").itemFields ?? []) as Array<Record<string, any>>;
const optionsOf = (f: Record<string, any>) => (f.options ?? []).map((o: any) => o.value).sort();

// ───────────────────────── 注册与契约 ─────────────────────────

describe("testimonial-wall：注册与契约逐字同名", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("testimonial-wall"), "testimonial-wall 未注册").toBeTruthy();
  });

  it("band 版式六键与 section-band / site-footer / stat-band / logo-marquee 逐字同名（四方对照）", () => {
    const sb = componentRegistry.get("section-band")!.configSchema! as unknown as Array<Record<string, any>>;
    const sf = componentRegistry.get("site-footer")!.configSchema! as unknown as Array<Record<string, any>>;
    const st = componentRegistry.get("stat-band")!.configSchema! as unknown as Array<Record<string, any>>;
    const lm = componentRegistry.get("logo-marquee")!.configSchema! as unknown as Array<Record<string, any>>;
    for (const key of ["bgKind", "bgColor", "align", "contentMaxWidth", "paddingY", "paddingX"]) {
      expect(fieldOf(key), `testimonial-wall 缺 band 族键 ${key}`).toBeTruthy();
      expect(sb.find((f) => f.key === key), `section-band.${key} 先例失踪`).toBeTruthy();
      expect(sf.find((f) => f.key === key), `site-footer.${key} 先例失踪`).toBeTruthy();
      expect(st.find((f) => f.key === key), `stat-band.${key} 先例失踪`).toBeTruthy();
      expect(lm.find((f) => f.key === key), `logo-marquee.${key} 先例失踪`).toBeTruthy();
    }
    expect(optionsOf(fieldOf("bgKind")), "bgKind 值域漂移").toEqual(
      optionsOf(sb.find((f) => f.key === "bgKind")!),
    );
    expect(optionsOf(fieldOf("align")), "align 值域漂移").toEqual(
      optionsOf(sb.find((f) => f.key === "align")!),
    );
  });

  it("标题/引导语槽六键与 section-band / stat-band / logo-marquee 同名同尺（字号夹取 min/max 一致）", () => {
    const sb = componentRegistry.get("section-band")!.configSchema! as unknown as Array<Record<string, any>>;
    const st = componentRegistry.get("stat-band")!.configSchema! as unknown as Array<Record<string, any>>;
    const lm = componentRegistry.get("logo-marquee")!.configSchema! as unknown as Array<Record<string, any>>;
    for (const key of ["title", "titleFontSize", "lead", "leadFontSize", "titleColor", "leadColor"]) {
      expect(fieldOf(key), `testimonial-wall 缺标题槽键 ${key}`).toBeTruthy();
      expect(sb.find((f) => f.key === key), `section-band.${key} 先例失踪`).toBeTruthy();
      expect(st.find((f) => f.key === key), `stat-band.${key} 先例失踪`).toBeTruthy();
      expect(lm.find((f) => f.key === key), `logo-marquee.${key} 先例失踪`).toBeTruthy();
    }
    for (const key of ["titleFontSize", "leadFontSize"]) {
      expect(fieldOf(key).min).toBe(sb.find((f) => f.key === key)!.min);
      expect(fieldOf(key).max).toBe(sb.find((f) => f.key === key)!.max);
    }
  });

  it("source 键与 image 顶层 config.source / logo-marquee 条目 source 同名（媒体路径契约旁证）", () => {
    const img = componentRegistry.get("image")!.configSchema! as unknown as Array<Record<string, any>>;
    expect(img.find((f) => f.key === "source"), "image.source 先例失踪").toBeTruthy();
    const lm = componentRegistry.get("logo-marquee")!.configSchema! as unknown as Array<Record<string, any>>;
    const lmItems = (lm.find((f) => f.key === "items")!.itemFields ?? []) as Array<Record<string, any>>;
    expect(lmItems.find((f) => f.key === "source"), "logo-marquee items.source 先例失踪").toBeTruthy();
    expect(itemFieldsOf().find((f) => f.key === "source"), "本件 items.source 失踪").toBeTruthy();
  });

  it("枚举闭合：bgKind/align 值域钉死；itemFields 键集封闭 = {text,name,role,source}", () => {
    expect(optionsOf(fieldOf("bgKind"))).toEqual(["color", "none"]);
    expect(optionsOf(fieldOf("align"))).toEqual(["center", "left"]);
    expect(itemFieldsOf().map((f) => f.key).sort()).toEqual(["name", "role", "source", "text"]);
  });

  it("词表零携带：链接/渐变/悬停/星级/动画/列键/卡面键都不出现（回潮锁，裁决见 shared 头注）", () => {
    const banned = /gradient|hover|link|lift|glow|count|animat|marquee|sticky|rating/i;
    // 星级单独精确判据：flex-start/startsWith 里的 "star" 是 CSS/JS 词汇，不是星级键
    const starBanned = /(^|[^-a-z])stars?([^a-z]|$)|rating/i;
    const offenders = schemaOf().map((f) => f.key).filter((k) => banned.test(k) || starBanned.test(k));
    expect(offenders, "testimonial-wall 不该出现链接/渐变/悬停/星级系键").toEqual([]);
    const itemOffenders = itemFieldsOf().map((f) => f.key).filter((k) => banned.test(k) || starBanned.test(k));
    expect(itemOffenders, "items 条目不该出现链接/渐变/悬停/星级系键").toEqual([]);
    // 列宽/列数/格距/卡面键不立（STAT/FOOTER 同款裁决，撞了再开）
    const colOffenders = schemaOf()
      .map((f) => f.key)
      .filter((k) => /column|columns|colMin|colGap|cellGap|^gap$|cardBg|cardRadius|cardPadding|cardColor/i.test(k));
    expect(colOffenders, "列与卡面键本刀不立").toEqual([]);
    // 三处源码零引用第二套词表（剥注释判据）
    for (const rel of [
      "../../editor/renderers/testimonialWallShared.ts",
      "../../editor/renderers/TestimonialWallRenderer.tsx",
      "../components/testimonialWall.ts",
    ]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许引用 BAND_CTA_HOVERS`).not.toContain("BAND_CTA_HOVERS");
      expect(src, `${rel} 不许引用 linkButtonHoverCss`).not.toContain("linkButtonHoverCss");
      expect(src, `${rel} 不许携带渐变词表`).not.toMatch(/gradient(Enabled|From|To|Direction)/i);
      expect(src, `${rel} 不许携带链接契约词`).not.toMatch(/link|href/i);
      expect(src, `${rel} 不许携带动画/星级词表`).not.toMatch(/keyframes|animation|@keyframes|\bstar\b|rating/i);
    }
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；items 缺省项 ⊆ itemFields 且非幽灵", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    for (const k of Object.keys(defaultsOf())) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    // r229 教训：臆造 undefined 值键零容忍
    expect(Object.values(defaultsOf()).some((v) => v === undefined), "defaultConfig 不得混入 undefined 值键").toBe(false);
    const itemKeys = new Set(itemFieldsOf().map((f) => f.key));
    const items = defaultsOf().items as any[];
    expect(items.length, "缺省应带示例证言（所见即所得）").toBeGreaterThanOrEqual(3);
    for (const item of items) {
      for (const k of Object.keys(item)) expect(itemKeys.has(k), `items 缺省项键 ${k} 不在 itemFields`).toBe(true);
      expect(String(item.text ?? "").trim(), "缺省条目 text 不得为空（幽灵证言）").not.toBe("");
      // 缺省零造假：头像全空（不假图），有署名有身份（示例可读）
      expect(String(item.source ?? ""), "缺省不得造假头像").toBe("");
      expect(String(item.name ?? "").trim(), "缺省示例应带署名").not.toBe("");
    }
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("testimonial-wall：发布出码诚实性", () => {
  it("空标题/空引导语 ⇒ 不出 <h2>/<p>（引文是 <blockquote>，不误伤判据）", () => {
    const bare = render({ ...defaultsOf(), title: "", lead: "" });
    expect(bare).not.toContain("<h2");
    expect(bare).not.toContain("<p ");
    expect(bare).toContain("<blockquote"); // 有效条目仍在
  });

  it("items 解析不出 ⇒ 不画证言墙（宁缺勿假）：垃圾串/对象串/空串/空数组全零", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]"]) {
      const html = render({ ...defaultsOf(), items: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出证言墙`).not.toContain("display:grid");
    }
  });

  it("空 text 条目丢弃、有效条目保留（幽灵证言防线）；非对象条目丢弃（计数=卡 CSS 全串）", () => {
    const html = render({
      ...defaultsOf(),
      items: [
        { text: "   ", name: "空号", role: "", source: "" },
        { text: "活着", name: "张三", role: "", source: "" },
        null,
        42,
      ],
    });
    expect(html).not.toContain("空号");
    expect(html).toContain("活着");
    expect(html.split(`style="${testimonialCardCss()}"`).length - 1, "死条目不得占假卡位").toBe(1);
  });

  it("空姓名/空身份 ⇒ 子行不出；署名三者全空 ⇒ 署名行整体不出（引文独行也是诚实形态）", () => {
    const nameOnly = render({ ...defaultsOf(), items: [{ text: "甲", name: "张三", role: "  ", source: "" }] });
    expect(nameOnly).toContain("张三");
    expect(nameOnly).toContain(`style="${testimonialAuthorCss()}"`);
    expect(nameOnly).not.toContain(`font-size:${TESTIMONIAL_ROLE_FONT_SIZE}px`); // 身份行不出
    const quoteOnly = render({ ...defaultsOf(), items: [{ text: "独行引文", name: "", role: "", source: "" }] });
    expect(quoteOnly).toContain("独行引文");
    expect(quoteOnly).not.toContain(`style="${testimonialAuthorCss()}"`);
    expect(quoteOnly).not.toContain("<img");
  });

  it("头像仅随署名行出：有 source 无姓名/身份 ⇒ 头像出、alt 恒带（空名 = 装饰性 alt=\"\"）", () => {
    const html = render({ ...defaultsOf(), items: [{ text: "甲", name: "", role: "", source: "media/2026/11/a.png" }] });
    expect(html).toContain(`src="media/2026/11/a.png"`);
    expect(html).toContain(`alt=""`);
    expect(html).toContain(`style="${testimonialAvatarCss()}"`);
  });

  it("文字与属性转义：尖括号不炸结构", () => {
    const html = render({
      ...defaultsOf(),
      title: "<script>x</script>",
      items: [
        { text: "<b>&\"", name: "</p>", role: "\" onclick=x", source: "media/a<b>.png" },
      ],
    });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("a<b>");
    expect(html).not.toContain("onclick=x\"");
    expect(html).toContain("&lt;");
  });

  it("零可点/零样式表/零脚本：无 <a>、无 href、无 <style>、无 <script>（词表没立就不造）", () => {
    const html = render({ ...defaultsOf() });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
    expect(html).not.toContain("<style>");
    expect(html).not.toContain("<script");
  });

  it("色带留空 ⇒ 令牌回落；bgKind=none ⇒ transparent；显式填色/限宽/padding/align 真实落产物", () => {
    const token = render({ ...defaultsOf() });
    expect(token).toContain("background:var(--wc-surface, #1c2128)");
    const none = render({ ...defaultsOf(), bgKind: "none" });
    expect(none).toContain("background:transparent");
    const explicit = render({
      ...defaultsOf(),
      titleColor: "#123456",
      lead: "引导",
      leadColor: "#654321",
      bgColor: "#0a0a0a",
      align: "left",
      contentMaxWidth: 720,
      paddingY: 33,
      paddingX: 22,
    });
    expect(explicit).toContain("color:#123456");
    expect(explicit).toContain("color:#654321");
    expect(explicit).toContain("background:#0a0a0a");
    expect(explicit).toContain("text-align:left");
    expect(explicit).toContain("max-width:720px");
    expect(explicit).toContain("padding:33px 22px");
  });
});

// ───────────────────────── 纯函数裁决 ─────────────────────────

describe("testimonial-wall：解析与夹取的纯函数裁决", () => {
  it("数组 | JSON 串双形态同解（items 先例）；各键 trim；垃圾 ⇒ 空", () => {
    const arr = [{ text: " 引文 ", name: " 张三 ", role: " 架构师 ", source: " media/a.png " }];
    expect(parseTestimonialWallItems(JSON.stringify(arr))).toEqual(parseTestimonialWallItems(arr));
    expect(parseTestimonialWallItems(arr)[0]).toEqual({ text: "引文", name: "张三", role: "架构师", source: "media/a.png" });
    expect(parseTestimonialWallItems(undefined)).toEqual([]);
    expect(parseTestimonialWallItems("{\"a\":1}")).toEqual([]);
    expect(parseTestimonialWallItems("[1,\"x\",null]")).toEqual([]);
  });

  it("越界数字诚实夹取：band 键照 resolveBandLook 同尺；标题/引导语字号照 12–96 / 10–40", () => {
    const look = resolveTestimonialWallLook({
      contentMaxWidth: 99999,
      paddingY: -50,
      titleFontSize: 999,
      leadFontSize: 1,
    });
    expect(look.band.contentMaxWidth).toBe(3840);
    expect(look.band.paddingY).toBe(0);
    expect(look.titleFontSize).toBe(96);
    expect(look.leadFontSize).toBe(10);
    const fallback = resolveTestimonialWallLook({ titleFontSize: "abc" });
    expect(fallback.titleFontSize).toBe(30);
    expect(fallback.leadFontSize).toBe(15);
  });

  it("引文出 <blockquote> + 字号常量单源在码（非常量散写）", () => {
    const html = render({ ...defaultsOf(), items: [{ text: "甲", name: "", role: "", source: "" }] });
    expect(html).toContain(`<blockquote style="margin:0;font-size:${TESTIMONIAL_QUOTE_FONT_SIZE}px`);
    const named = render({ ...defaultsOf(), items: [{ text: "甲", name: "张三", role: "", source: "" }] });
    expect(named).toContain(`font-size:${TESTIMONIAL_NAME_FONT_SIZE}px`);
  });

  it("列轨道单源：TESTIMONIAL_COL_TRACK_CSS 常量出码直用；格距常量同值 feature-cards 惯例尺", () => {
    expect(TESTIMONIAL_COL_TRACK_CSS).toBe("repeat(auto-fit,minmax(260px,1fr))");
    const html = render({ ...defaultsOf() });
    expect(html).toContain(`grid-template-columns:${TESTIMONIAL_COL_TRACK_CSS}`);
    expect(html).toContain(`gap:${TESTIMONIAL_COL_GAP}px`);
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("testimonial-wall：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import testimonialWallShared（不许各自再算版式）", () => {
    for (const rel of ["../../editor/renderers/TestimonialWallRenderer.tsx", "../components/testimonialWall.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走共用裁决层`).toContain("testimonialWallShared");
    }
  });

  it("shared 复用 band 族裁决（resolveBandLook/bandClamp/BAND_TOKEN_COLORS），禁第二把尺回潮", () => {
    const sharedSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/testimonialWallShared.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain("resolveBandLook");
    expect(sharedSrc).toContain("bandClamp");
    expect(sharedSrc).toContain("BAND_TOKEN_COLORS");
    expect(sharedSrc, "版式计算只许在 sectionBandShared").toContain("from \"./sectionBandShared\"");
    expect(sharedSrc).not.toMatch(/320\s*,\s*3840/);
  });

  it("codegen 直用 band 族外壳/内容层函数；两端源码都不许手写限宽夹取", () => {
    const codegenSrc = fs.readFileSync(path.resolve(__dirname, "../components/testimonialWall.ts"), "utf8");
    expect(codegenSrc).toContain("bandShellCss");
    expect(codegenSrc).toContain("bandInnerCss");
    const rendererSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/TestimonialWallRenderer.tsx"),
      "utf8",
    );
    for (const [name, src] of [["codegen", codegenSrc], ["renderer", rendererSrc]] as const) {
      expect(src, `${name} 不许自带第二把限宽尺`).not.toMatch(/320\s*,\s*3840/);
    }
  });

  it("本件无可点语义的码面自证（禁导航分支「非省略」判据）：渲染器零 isEdit/pointerEvents", () => {
    const rendererSrc = codeOnly(
      fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/TestimonialWallRenderer.tsx"), "utf8"),
    );
    expect(rendererSrc, "零链接件不该出现导航分支（出现 = 词表回潮）").not.toMatch(/isEdit|pointerEvents/);
  });
});

// ───────────────────────── Mapper 并词 + 判读痕 ─────────────────────────

describe("testimonial-wall：Mapper 词表并白（拆墙的桥枕）+ 判读痕", () => {
  it("section 提示表并词在位：四件并存序位钉死（壳首/stat 次/marquee 三/证言四，追加不重排）", () => {
    expect(ROLE_HINT_TYPES.section[0]).toBe("section-band");
    expect(ROLE_HINT_TYPES.section[1]).toBe("stat-band");
    expect(ROLE_HINT_TYPES.section[2]).toBe("logo-marquee");
    expect(ROLE_HINT_TYPES.section[3]).toBe("testimonial-wall");
  });

  it("并词零假型：section 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const t of ROLE_HINT_TYPES.section) {
      expect(componentRegistry.get(t), `section 提示表含未注册型 ${t}`).toBeTruthy();
    }
  });

  it("其它角色不并 testimonial-wall（证言墙不越界抢 hero/cta/footer/unknown/media/feature-grid/pricing 的地盘）", () => {
    for (const role of ["hero", "cta", "footer", "unknown", "media", "feature-grid", "pricing"] as const) {
      expect(ROLE_HINT_TYPES[role], `${role} 不该出现 testimonial-wall`).not.toContain("testimonial-wall");
    }
  });

  it("判读痕通道在位：runPipeline 的 types_landed 行（testimonial-wall 真机落地的读数口）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/pipeline/runPipeline.ts"), "utf8");
    expect(src).toContain("types_landed");
    expect(src).toMatch(/deps\.log\?\.\("INFO",\s*"types_landed"/);
  });
});
