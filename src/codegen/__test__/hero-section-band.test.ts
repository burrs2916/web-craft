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
  resolveBandLook,
  resolveBandTitleGradient,
  parseBandCtaItems,
  BAND_CTA_VARIANTS,
  BAND_CTA_HOVERS,
  BAND_GRADIENT_DIRECTION_VALUES,
} from "../../editor/renderers/sectionBandShared";
import { resolveLinkButtonLook } from "../../editor/renderers/linkButtonShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 B（r224）· hero-band + section-band 契约锁（内容站桥接配套件）。
 * 病根回顾（r220）：role=hero/section 有专席但白名单只有 container/text/image ⇒
 * 内容站骨架被拆成碎片堆。本件对五层：注册在位 / 契约逐字同名（link/linkTarget 落 CTA 每项、
 * 渐变四键唯一语境 = 标题）/ 枚举闭合 + defaultConfig⊆schema / 出码诚实性 /
 * 三处同构单一事实源（sectionBandShared + linkButtonShared）/ Mapper 并词。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // hero/section 提示表含 container（闸门同源过滤需要真注册表）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(type: string, config: Record<string, unknown>): SceneComponent {
  return {
    id: "b1",
    type,
    name: type,
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 480 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config,
    children: [],
    parentId: null,
  };
}

function render(type: string, config: Record<string, unknown>): string {
  const fn = getCodegen(type);
  expect(fn, `缺少 ${type} 的 codegen`).toBeTruthy();
  return fn!(comp(type, config), ctx) ?? "";
}

const schemaOf = (type: string) => componentRegistry.get(type)!.configSchema ?? [];
const fieldOf = (type: string, key: string) => {
  const f = schemaOf(type).find((x) => x.key === key);
  expect(f, `${type} 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = (type: string) =>
  ({ ...((componentRegistry.get(type)!.defaultConfig ?? {}) as Record<string, unknown>) });

// ───────────────────────── 注册与契约 ─────────────────────────

describe("band 配套件：注册与契约逐字同名", () => {
  it("hero-band / section-band 注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("hero-band"), "hero-band 未注册").toBeTruthy();
    expect(componentRegistry.get("section-band"), "section-band 未注册").toBeTruthy();
  });

  it("CTA 每项携带 link/linkTarget(_self|_blank) —— 与 image 顶层契约逐字同名", () => {
    const itemFields: any[] = fieldOf("hero-band", "ctaItems").itemFields ?? [];
    const keys = itemFields.map((f) => f.key);
    expect(keys).toContain("link");
    expect(keys).toContain("linkTarget");
    const linkTarget = itemFields.find((f) => f.key === "linkTarget");
    expect((linkTarget.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
    // image 先例同键名同值域
    const imgLinkTarget = (componentRegistry.get("image")!.configSchema ?? []).find(
      (f) => f.key === "linkTarget",
    ) as unknown as Record<string, any>;
    expect(imgLinkTarget).toBeTruthy();
    expect((imgLinkTarget.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
  });

  it("两件的顶层渐变契约键 = gradientEnabled/From/To/Direction（text 先例同名），唯一语境=标题", () => {
    for (const t of ["hero-band", "section-band"]) {
      const keys = schemaOf(t).map((f) => f.key);
      for (const k of ["gradientEnabled", "gradientFrom", "gradientTo", "gradientDirection"]) {
        expect(keys, `${t} 缺契约键 ${k}`).toContain(k);
      }
      // 禁第二套渐变词汇（bgGradientFrom / gradientEnabled2 之类一律不许出现）
      const offenders = keys.filter(
        (k) => /gradient/i.test(k) && !["gradientEnabled", "gradientFrom", "gradientTo", "gradientDirection"].includes(k),
      );
      expect(offenders, `${t} 出现第二套渐变词汇`).toEqual([]);
    }
  });

  it("渐变方向枚举照 text 先例闭合（值表与 shared 真源逐字一致）", () => {
    const opt = (fieldOf("hero-band", "gradientDirection").options ?? []).map((o: any) => o.value);
    expect(opt).toEqual([...BAND_GRADIENT_DIRECTION_VALUES]);
    const opt2 = (fieldOf("section-band", "gradientDirection").options ?? []).map((o: any) => o.value);
    expect(opt2).toEqual([...BAND_GRADIENT_DIRECTION_VALUES]);
  });

  it("枚举闭合：bgKind / align / variant / ctaHoverEffect 值域 = shared 词表，无自由输入", () => {
    for (const t of ["hero-band", "section-band"]) {
      expect((fieldOf(t, "bgKind").options ?? []).map((o: any) => o.value).sort()).toEqual(["color", "none"]);
      expect((fieldOf(t, "align").options ?? []).map((o: any) => o.value).sort()).toEqual(["center", "left"]);
    }
    const variantOpts = (fieldOf("hero-band", "ctaItems").itemFields ?? [])
      .find((f: any) => f.key === "variant")!.options!.map((o: any) => o.value);
    expect(variantOpts).toEqual([...BAND_CTA_VARIANTS]); // link-button 四风格逐字同名
    expect((fieldOf("hero-band", "ctaHoverEffect").options ?? []).map((o: any) => o.value))
      .toEqual([...BAND_CTA_HOVERS]);
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；CTA 缺省项 ⊆ itemFields 且枚举合法", () => {
    for (const t of ["hero-band", "section-band"]) {
      const keys = new Set(schemaOf(t).map((f) => f.key));
      for (const k of Object.keys(defaultsOf(t))) expect(keys.has(k), `${t}.defaultConfig.${k} 不在 schema`).toBe(true);
    }
    const itemKeys = new Set(
      (fieldOf("hero-band", "ctaItems").itemFields ?? []).map((f: any) => f.key),
    );
    for (const item of defaultsOf("hero-band").ctaItems as any[]) {
      for (const k of Object.keys(item)) expect(itemKeys.has(k), `ctaItems 缺省项键 ${k} 不在 itemFields`).toBe(true);
      expect([...BAND_CTA_VARIANTS]).toContain(item.variant);
      expect(["_self", "_blank"]).toContain(item.linkTarget);
    }
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("section-band：发布出码诚实性", () => {
  it("空标题/空引导语 ⇒ 不出 <h2>/<p>（空槽不造假）", () => {
    const html = render("section-band", { ...defaultsOf("section-band"), title: "", lead: "" });
    expect(html).not.toContain("<h2");
    expect(html).not.toContain("<p ");
  });

  it("渐变未开 ⇒ 无 linear-gradient；开启 ⇒ to right 词表落进 style", () => {
    expect(render("section-band", { ...defaultsOf("section-band"), gradientEnabled: false })).not.toContain(
      "linear-gradient",
    );
    const html = render("section-band", {
      ...defaultsOf("section-band"),
      gradientEnabled: true,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "to-right",
    });
    expect(html).toContain("linear-gradient(to right, #fbbf24, #ef9f27)");
    expect(html).toContain("background-clip:text");
  });

  it("分隔线默认关 ⇒ 无 border-bottom；开 ⇒ 出（值走裁决层）", () => {
    expect(render("section-band", { ...defaultsOf("section-band"), dividerEnabled: false })).not.toContain(
      "border-bottom",
    );
    expect(render("section-band", { ...defaultsOf("section-band"), dividerEnabled: true })).toContain(
      "border-bottom:1px solid",
    );
  });

  it("标题转义：尖括号不炸结构", () => {
    const html = render("section-band", { ...defaultsOf("section-band"), title: "<script>x</script>" });
    expect(html).not.toContain("<script>x");
  });

  it("bgKind=none ⇒ 透明（透出页面背景），color+留空 ⇒ 令牌回落", () => {
    expect(render("section-band", { ...defaultsOf("section-band"), bgKind: "none" })).toContain(
      "background:transparent",
    );
    expect(render("section-band", { ...defaultsOf("section-band"), bgKind: "color", bgColor: "" })).toContain(
      "background:var(--wc-surface, #1c2128)",
    );
  });
});

describe("hero-band：发布出码诚实性", () => {
  const cta = (over: Record<string, unknown> = {}) => [
    { text: "开始了解", link: "/projects", linkTarget: "_blank", variant: "primary", ...over },
  ];

  it("有链 ⇒ <a href>；新窗口带 target+rel=noopener（安全词不许省）", () => {
    const html = render("hero-band", { ...defaultsOf("hero-band"), ctaItems: cta() });
    expect(html).toContain('href="/projects"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("noopener noreferrer");
  });

  it("无链 CTA ⇒ 诚实 span，绝不造假 href", () => {
    const html = render("hero-band", {
      ...defaultsOf("hero-band"),
      ctaItems: [{ text: "看看", link: "", linkTarget: "_self", variant: "primary" }],
    });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
  });

  it("ctaItems 解析不出 ⇒ 不画按钮组（宁缺勿假）：垃圾串/非数组/空文条目全零 CTA", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]", [{ text: "  ", link: "/x" }] as any]) {
      const html = render("hero-band", { ...defaultsOf("hero-band"), ctaItems: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出按钮`).not.toContain("<a ");
    }
  });

  it("嵌卡 CTA 外观 = resolveLinkButtonLook 单源（primary 预设底三处一致）", () => {
    const look = resolveLinkButtonLook({ variant: "primary" });
    const html = render("hero-band", { ...defaultsOf("hero-band"), ctaItems: cta({ linkTarget: "_self" }) });
    expect(html).toContain(look.background);
    expect(html).toContain(look.color);
  });

  it("hover=none 不出 <style>；liftGlow 出类规则（transform+box-shadow 走类不写 inline）", () => {
    expect(
      render("hero-band", { ...defaultsOf("hero-band"), ctaItems: cta(), ctaHoverEffect: "none" }),
    ).not.toContain("<style>");
    const html = render("hero-band", { ...defaultsOf("hero-band"), ctaItems: cta(), ctaHoverEffect: "liftGlow" });
    expect(html).toContain("<style>");
    expect(html).toContain(":hover");
    expect(html).toContain("translateY(-2px)");
    expect(html).toContain("box-shadow");
  });

  it("badge 留空 ⇒ 不出胶囊；标题渐变与顶层契约键联动（唯一语境）", () => {
    expect(render("hero-band", { ...defaultsOf("hero-band"), badgeText: "" })).not.toContain("border-radius:999px");
    const html = render("hero-band", { ...defaultsOf("hero-band"), gradientEnabled: true });
    expect(html).toContain("linear-gradient(to right, #fbbf24, #ef9f27)");
    expect(html).toContain("background-clip:text");
  });

  it("CTA 标题渐变互染防线：ctaItems 条目不含渐变键 ⇒ 嵌钮永不继承顶层标题渐变", () => {
    const item = parseBandCtaItems([{ text: "a", link: "", linkTarget: "_self", variant: "ghost" }])[0];
    const look = resolveLinkButtonLook({ ...item, gradientEnabled: undefined });
    // 顶层 gradientEnabled:true 也不许渗进嵌钮（bandCtaLookInput 只带条目键）
    const html = render("hero-band", {
      ...defaultsOf("hero-band"),
      gradientEnabled: true,
      ctaItems: [{ text: "a", link: "", linkTarget: "_self", variant: "ghost" }],
    });
    const ghost = resolveLinkButtonLook({ variant: "ghost" });
    expect(look.background).toBe(ghost.background);
    // 渐变声明只出现在标题一次（数出现次数）
    expect((html.match(/linear-gradient/g) ?? []).length).toBe(1);
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("band 配套件：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import sectionBandShared（不许各自再算版式）", () => {
    const files = [
      "../../editor/renderers/SectionBandRenderer.tsx",
      "../../editor/renderers/HeroBandRenderer.tsx",
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走共用裁决层`).toContain("sectionBandShared");
    }
    for (const rel of ["../components/sectionBand.ts", "../components/heroBand.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走共用裁决层`).toContain("sectionBandShared");
    }
  });

  it("hero-band 的 CTA 出码 import linkButtonShared（刀 107 单源，不造第二套按钮词汇）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../components/heroBand.ts"), "utf8");
    expect(src).toContain("linkButtonShared");
  });

  it("resolveBandLook 纯函数：bgKind 越界值诚实落 none；clamp 生效", () => {
    expect(resolveBandLook({ bgKind: "gradient" }).background).toBe("transparent"); // 越界词 ⇒ none，不猜
    const band = resolveBandLook({ contentMaxWidth: 99999, paddingY: -50 });
    expect(band.contentMaxWidth).toBe(3840);
    expect(band.paddingY).toBe(0);
  });

  it("resolveBandTitleGradient：越界方向落回 to right（枚举闭合，不产非法 CSS）", () => {
    const tg = resolveBandTitleGradient({ gradientEnabled: true, gradientDirection: "45deg" });
    expect(tg.css).toContain("to right");
  });

  it("parseBandCtaItems：数组与 JSON 串双形态同解（accordion 先例）", () => {
    const arr = [{ text: "了解", link: "/a", linkTarget: "_blank", variant: "outline" }];
    const fromArr = parseBandCtaItems(arr);
    const fromStr = parseBandCtaItems(JSON.stringify(arr));
    expect(fromStr).toEqual(fromArr);
    expect(fromArr[0].linkTarget).toBe("_blank");
    expect(fromArr[0].variant).toBe("outline");
    // 越界 variant 落 primary（闭合枚举），非法 linkTarget 落 _self
    expect(parseBandCtaItems([{ text: "x", linkTarget: "_top", variant: "weird" }])[0]).toMatchObject({
      linkTarget: "_self",
      variant: "primary",
    });
  });
});

// ───────────────────────── Mapper 并词 ─────────────────────────

describe("band 配套件：Mapper 词表并白（拆墙的桥枕）", () => {
  it("hero 角色白名单已含 hero-band；section 已含 section-band", () => {
    expect(ROLE_HINT_TYPES.hero).toContain("hero-band");
    expect(ROLE_HINT_TYPES.section).toContain("section-band");
  });

  it("并词零假型：hero/section 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const role of ["hero", "section"] as const) {
      for (const t of ROLE_HINT_TYPES[role]) {
        expect(componentRegistry.get(t), `${role} 提示表含未注册型 ${t}`).toBeTruthy();
      }
    }
  });
});
