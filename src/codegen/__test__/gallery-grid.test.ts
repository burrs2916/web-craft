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
  parseGalleryGridItems,
  galleryCellCss,
  galleryFigureCss,
  galleryImgCss,
  GALLERY_COL_TRACK_CSS,
  GALLERY_COL_GAP,
  GALLERY_CAPTION_FONT_SIZE,
} from "../../editor/renderers/galleryGridShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 J（r234）· gallery-grid 契约锁（内容站桥接第十词）。
 * 病根回顾（对账表区块层顺位 10）：role=gallery 专席现由 carousel/list 薄承 ⇒ 图片墙被拉成
 * 幻灯片或摊平成 media/text 碎片。本件对六层：注册在位 / **顶层 schema 键集与 testimonial-wall
 * 逐字同名等值**（band 纯内容成员 = 零新版式键的源码级判据）+ link/linkTarget 六方同名 +
 * source 三方同名 / 枚举闭合 + defaultConfig⊆schema + 渐变·hover·动画·灯箱·datetime 零携带 /
 * 出码诚实性（双空丢弃、空槽不出标签、无链不造假 href、_blank 必带 rel、alt 口径、转义）/
 * 三处同构单一事实源（galleryGridShared + band 族函数）/ Mapper 并词（gallery 专席置首、
 * 规则提案通道不动）+ 判读痕通道在位。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // carousel/list 件在此（并词零假型判据要真注册表）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "gg1",
    type: "gallery-grid",
    name: "gallery-grid",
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
  const fn = getCodegen("gallery-grid");
  expect(fn, "缺少 gallery-grid 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("gallery-grid")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `gallery-grid 缺字段 ${key}`).toBeTruthy();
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
/** 他件条目容器取键：items（多数件）/ ctaItems（钮组）/ columns（页脚列×行，行级在嵌套 links 下）*/
const itemFieldsOfRef = (type: string) => {
  const schema = (componentRegistry.get(type)!.configSchema ?? []) as unknown as Array<Record<string, any>>;
  let itemsField = schema.find((f) => f.key === "items" || f.key === "ctaItems");
  if (type === "site-footer") {
    itemsField = schema.find((f) => f.key === "columns");
    const colLinks = (itemsField?.itemFields ?? []).find((f: any) => f.key === "links");
    expect(colLinks, "site-footer columns 缺嵌套 links 行容器（先例改名需连本锁一起对账）").toBeTruthy();
    return (colLinks!.itemFields ?? []) as Array<Record<string, any>>;
  }
  expect(itemsField, `${type} 条目容器键失踪（先例改名需连本锁一起对账）`).toBeTruthy();
  return (itemsField!.itemFields ?? []) as Array<Record<string, any>>;
};

// ───────────────────────── 注册与契约 ─────────────────────────

describe("gallery-grid：注册与契约逐字同名", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("gallery-grid"), "gallery-grid 未注册").toBeTruthy();
  });

  it("顶层 schema 键集与 testimonial-wall 逐字同名**等值**（band 纯内容成员 = 零新版式键的源码级判据）", () => {
    const mine = schemaKeysOf("gallery-grid");
    const ref = schemaKeysOf("testimonial-wall");
    expect(mine, "本件 schema 键集必须与 testimonial-wall 等值（v1 裁决零新键，撞了再连表开词）").toEqual(ref);
  });

  it("bgKind/align 值域与 testimonial-wall 逐字一致（枚举闭合，零第二套词汇）", () => {
    const ref = (componentRegistry.get("testimonial-wall")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
    for (const key of ["bgKind", "align"]) {
      expect(optionsOf(fieldOf(key)), `${key} 值域漂移`).toEqual(
        optionsOf(ref.find((f) => f.key === key)!),
      );
    }
    expect(optionsOf(fieldOf("bgKind"))).toEqual(["color", "none"]);
    expect(optionsOf(fieldOf("align"))).toEqual(["center", "left"]);
  });

  it("字号槽夹取 min/max 与 band 族逐字同尺（12–96 / 10–40）", () => {
    const ref = (componentRegistry.get("testimonial-wall")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
    for (const key of ["titleFontSize", "leadFontSize"]) {
      expect(fieldOf(key).min).toBe(ref.find((f) => f.key === key)!.min);
      expect(fieldOf(key).max).toBe(ref.find((f) => f.key === key)!.max);
    }
  });

  it("link/linkTarget 与 image / hero-band / feature-cards / site-footer / logo-marquee / article-list-card 逐字同名（六方旁证）", () => {
    const img = (componentRegistry.get("image")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
    expect(img.find((f) => f.key === "link"), "image.link 先例失踪").toBeTruthy();
    expect(img.find((f) => f.key === "linkTarget"), "image.linkTarget 先例失踪").toBeTruthy();
    for (const type of ["hero-band", "feature-cards", "site-footer", "logo-marquee", "article-list-card"] as const) {
      const fields = itemFieldsOfRef(type);
      expect(fields.find((f) => f.key === "link"), `${type} 条目 link 先例失踪`).toBeTruthy();
      expect(fields.find((f) => f.key === "linkTarget"), `${type} 条目 linkTarget 先例失踪`).toBeTruthy();
    }
    const mine = itemFieldsOf();
    expect(mine.find((f) => f.key === "link"), "本件 items.link 失踪").toBeTruthy();
    const target = mine.find((f) => f.key === "linkTarget")!;
    expect((target.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
  });

  it("source 与 image 顶层 / logo-marquee 条目 / testimonial 条目逐字同名（三方旁证）", () => {
    const img = (componentRegistry.get("image")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
    expect(img.find((f) => f.key === "source"), "image.source 先例失踪").toBeTruthy();
    for (const type of ["logo-marquee", "testimonial-wall"] as const) {
      expect(
        itemFieldsOfRef(type).find((f) => f.key === "source"),
        `${type} 条目 source 先例失踪`,
      ).toBeTruthy();
    }
    expect(itemFieldsOf().find((f) => f.key === "source"), "本件 items.source 失踪").toBeTruthy();
  });

  it("itemFields 键集封闭 = {caption,link,linkType,linkTarget,source,sourceUrl}（灯箱/zoom/aspect/分组/列键本刀不立；2026-11-19 视图收口补 linkType/sourceUrl 四键契约）", () => {
    expect(itemFieldsOf().map((f) => f.key).sort()).toEqual([
      "caption",
      "link",
      "linkTarget",
      "linkType",
      "source",
      "sourceUrl",
    ]);
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；items 缺省项 ⊆ itemFields 且非幽灵、缺省零造假链零假图路径", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    for (const k of Object.keys(defaultsOf())) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    expect(Object.values(defaultsOf()).some((v) => v === undefined), "defaultConfig 不得混入 undefined 值键").toBe(false);
    const itemKeys = new Set(itemFieldsOf().map((f) => f.key));
    const items = defaultsOf().items as any[];
    expect(items.length, "缺省应带示例图格（所见即所得）").toBeGreaterThanOrEqual(3);
    for (const item of items) {
      for (const k of Object.keys(item)) expect(itemKeys.has(k), `items 缺省项键 ${k} 不在 itemFields`).toBe(true);
      expect(String(item.link ?? ""), "缺省不得造假链").toBe("");
      // 图路径缺省必须留空：媒体只进真机 asset_import/上传通路（r231 判据），缺省写路径 = 假图假 404
      expect(String(item.source ?? ""), "缺省不得造假图路径").toBe("");
      // 双空会被解析层丢弃 ⇒ 缺省条目必须 caption 有值（画布默认可见）
      expect(String(item.caption ?? "").trim(), "缺省条目不得双空（幽灵图格会被丢弃）").not.toBe("");
    }
  });

  it("词表零携带：渐变/sticky/动画/灯箱/hover/星级/datetime/列键不出现（回潮锁，裁决见 shared 头注）", () => {
    const banned = /gradient|sticky|animat|count|marquee|countdown|rating|stars?|lightbox|zoom|aspect|column|gap|radius|track/i;
    const offenders = schemaOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(offenders, "顶层不该出现渐变/吸顶/动画/灯箱/版式数值系键").toEqual([]);
    const itemOffenders = itemFieldsOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(itemOffenders, "items 条目不该出现渐变/灯箱/列键/格距系键").toEqual([]);
    for (const rel of [
      "../../editor/renderers/galleryGridShared.ts",
      "../../editor/renderers/GalleryGridRenderer.tsx",
      "../components/galleryGrid.ts",
    ]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许携带渐变词表`).not.toMatch(/gradient(Enabled|From|To|Direction)/i);
      expect(src, `${rel} 不许携带动画词表（本件非 logo-marquee，灯箱/zoom 属运行时交互面）`).not.toMatch(/@keyframes|animation-play|animation:/i);
      expect(src, `${rel} 不许 datetime 造假`).not.toMatch(/datetime\s*=|<time[\s>]/i);
      expect(src, `${rel} 不许自带第二套悬停词表（box-shadow 手写）`).not.toMatch(/box-shadow|boxShadow|:hover/);
      expect(src, `${rel} 不许造灯箱假壳`).not.toMatch(/dialog|<light|overlay/i);
    }
    // codegen 零样式表（非动画件判据，stat/testimonial 同款）
    const codegenSrc = codeOnly(fs.readFileSync(path.resolve(__dirname, "../components/galleryGrid.ts"), "utf8"));
    expect(codegenSrc, "本件零 hover/零动画 ⇒ codegen 不许出 <style>").not.toContain("<style");
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("gallery-grid：发布出码诚实性", () => {
  it("空标题/空引导语 ⇒ 不出 <h2>/<p>（图格阵列不受误伤）", () => {
    const bare = render({ ...defaultsOf(), title: "", lead: "" });
    expect(bare).not.toContain("<h2");
    expect(bare).not.toContain("<p ");
    expect(bare).toContain("display:grid"); // 有效条目仍在
  });

  it("items 解析不出 ⇒ 不画图廊（宁缺勿假）：垃圾串/对象串/空串/空数组全零", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]"]) {
      const html = render({ ...defaultsOf(), items: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出画廊`).not.toContain("display:grid");
    }
  });

  it("source+caption 双空条目丢弃、有值条目保留（幽灵图格防线）；非对象条目丢弃（计数 = 格 CSS 全串）", () => {
    const html = render({
      ...defaultsOf(),
      items: [
        { source: "", caption: "  ", link: "/ghost", linkTarget: "_self" },
        { source: "", caption: "只有图注", link: "", linkTarget: "_self" },
        { source: "media/2026/11/a.jpg", caption: "", link: "", linkTarget: "_self" },
        null,
        42,
      ],
    });
    expect(html).not.toContain("/ghost"); // 死条目连假链一起丢
    expect(html).toContain("只有图注");
    expect(html).toContain("media/2026/11/a.jpg");
    expect(html.split(`style="${galleryCellCss()}"`).length - 1, "死条目不得占假格位").toBe(2);
  });

  it("source 空 ⇒ 零 <img> 零假路径（只出图注行，logo-marquee wordmark 同判据镜像）", () => {
    const html = render({ ...defaultsOf(), title: "", lead: "", items: [{ source: "   ", caption: "纯图注格", link: "", linkTarget: "_self" }] });
    expect(html).not.toContain("<img");
    expect(html).toContain("纯图注格");
    expect(html).toContain("<figcaption");
  });

  it("caption 空 ⇒ 图直出：零 figcaption、不套 figure 假壳", () => {
    const html = render({ ...defaultsOf(), title: "", lead: "", items: [{ source: "media/a.jpg", caption: "", link: "", linkTarget: "_self" }] });
    expect(html).toContain("<img");
    expect(html).not.toContain("<figure");
    expect(html).not.toContain("<figcaption");
  });

  it("有图注 ⇒ 语义化 <figure>+<figcaption>（blockquote 先例的图注版）；alt = 图注原文；无图注 ⇒ alt=\"\" 装饰性口径", () => {
    const withCap = render({ ...defaultsOf(), items: [{ source: "media/a.jpg", caption: "晨雾", link: "", linkTarget: "_self" }] });
    expect(withCap).toContain("<figure");
    expect(withCap).toContain("<figcaption");
    expect(withCap).toContain("alt=\"晨雾\"");
    const noCap = render({ ...defaultsOf(), items: [{ source: "media/a.jpg", caption: "", link: "", linkTarget: "_self" }] });
    expect(noCap).toContain("alt=\"\"");
  });

  it("有链 ⇒ <a href；无链 ⇒ <div 零 href；_blank 必带 rel；本件零 <style>（无 hover 无动画）", () => {
    const linked = render({ ...defaultsOf(), items: [{ source: "media/a.jpg", caption: "", link: "/gallery/a", linkTarget: "_blank" }] });
    expect(linked).toContain("href=\"/gallery/a\"");
    expect(linked).toContain("target=\"_blank\"");
    expect(linked).toContain("rel=\"noopener noreferrer\"");
    const plain = render({ ...defaultsOf(), items: [{ source: "media/a.jpg", caption: "", link: "", linkTarget: "_self" }] });
    expect(plain).not.toContain("<a ");
    expect(plain).not.toContain("href=");
    const anyCase = render({ ...defaultsOf() });
    expect(anyCase).not.toContain("<style>");
    expect(anyCase).not.toContain("<script");
  });

  it("文字与属性转义：尖括号不炸结构（title/caption/source/link 全量）", () => {
    const html = render({
      ...defaultsOf(),
      title: "<script>x</script>",
      items: [
        { source: "a<b>.jpg", caption: "<b>&\"", link: "a<b>", linkTarget: "_self" },
      ],
    });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("a<b>.jpg");
    expect(html).not.toContain("a<b>\"");
    expect(html).toContain("&lt;");
  });

  it("零 pageScripts 注入（静态网格零 JS）；常量单源直出（轨/格距/图注尺在码）", () => {
    const scripts: string[] = [];
    const liveCtx = { pageScripts: scripts, pageStyles: [] as string[] } as never;
    const fn = getCodegen("gallery-grid")!;
    fn(comp({ ...defaultsOf() }), liveCtx);
    expect(scripts, "本件非动画件，不许注入运行时脚本").toHaveLength(0);
    const html = render({ ...defaultsOf() });
    expect(html).toContain(`grid-template-columns:${GALLERY_COL_TRACK_CSS}`);
    expect(html).toContain(`gap:${GALLERY_COL_GAP}px`);
    expect(html).toContain(`font-size:${GALLERY_CAPTION_FONT_SIZE}px`);
    expect(galleryFigureCss()).toContain("margin:0");
    expect(galleryImgCss()).toContain("object-fit:cover");
  });
});

// ───────────────────────── 纯函数裁决 ─────────────────────────

describe("gallery-grid：解析裁决的纯函数判据", () => {
  it("数组 | JSON 串双形态同解（items 先例）；各键 trim；垃圾 ⇒ 空；双空丢弃", () => {
    const arr = [{ source: " media/a.jpg ", caption: " 晨雾 ", link: " /a ", linkTarget: "_blank" }];
    expect(parseGalleryGridItems(JSON.stringify(arr))).toEqual(parseGalleryGridItems(arr));
    const [one] = parseGalleryGridItems(arr);
    expect(one).toEqual({ source: "media/a.jpg", caption: "晨雾", link: "/a", linkType: "url", linkTarget: "_blank", sourceUrl: "" });
    expect(parseGalleryGridItems(undefined)).toEqual([]);
    expect(parseGalleryGridItems("{\"a\":1}")).toEqual([]);
    expect(parseGalleryGridItems("[1,\"x\",null]")).toEqual([]);
    expect(parseGalleryGridItems([{ source: "", caption: "" }])).toEqual([]);
    expect(parseGalleryGridItems([{ source: "   ", caption: "   ", link: "/keep-but-dead" }])).toEqual([]);
  });

  it("越界 linkTarget 落 _self（闭合枚举防线）；source 有值 caption 空 ⇒ 保留", () => {
    const [one] = parseGalleryGridItems([{ source: "media/a.jpg", linkTarget: "new-window" }]);
    expect(one.linkTarget).toBe("_self");
    expect(one.caption).toBe("");
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("gallery-grid：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import galleryGridShared（不许各自再算外观）", () => {
    for (const rel of ["../../editor/renderers/GalleryGridRenderer.tsx", "../components/galleryGrid.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走条目/格外观单源`).toContain("galleryGridShared");
    }
  });

  it("codegen 直用 band 族外壳/内容层函数（零第二套 shell/inner，stat/marquee/testimonial 同款）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../components/galleryGrid.ts"), "utf8");
    expect(src).toContain("bandShellCss");
    expect(src).toContain("bandInnerCss");
  });

  it("渲染器/codegen 零手写夹取数对与常量面值（尺与常量只许在 shared/sectionBandShared）", () => {
    for (const rel of ["../../editor/renderers/GalleryGridRenderer.tsx", "../components/galleryGrid.ts"]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许自带第二把限宽尺`).not.toMatch(/320\s*,\s*3840|12\s*,\s*96/);
      expect(src, `${rel} 不许把 aspect/圆角面值写成第二处字面量`).not.toMatch(/"4\/3"|'4\/3'|borderRadius:\s*"16px"/);
    }
  });

  it("本件有可点语义 ⇒ 画布禁导航分支必须在位（携链件判据，与 testimonial 零链件相反）", () => {
    const src = codeOnly(fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/GalleryGridRenderer.tsx"), "utf8"));
    expect(src, "有链件不许省略编辑态导航禁用").toMatch(/isEdit/);
    expect(src).toMatch(/pointerEvents/);
  });
});

// ───────────────────────── Mapper 并词 + 判读痕 ─────────────────────────

describe("gallery-grid：Mapper 词表并白（拆墙的桥枕）+ 判读痕", () => {
  it("gallery 提示表并词在位：专席置首判据（gallery-grid 首 / carousel 二 / list 三，现承位相对位次不重排）", () => {
    expect(ROLE_HINT_TYPES.gallery[0]).toBe("gallery-grid");
    expect(ROLE_HINT_TYPES.gallery[1]).toBe("carousel");
    expect(ROLE_HINT_TYPES.gallery[2]).toBe("list");
  });

  it("并词零假型：gallery 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const t of ROLE_HINT_TYPES.gallery) {
      expect(componentRegistry.get(t), `gallery 提示表含未注册型 ${t}`).toBeTruthy();
    }
  });

  it("其它角色不并 gallery-grid（画廊网格不越界抢 hero/cta/footer/section/unknown/media/feature-grid/pricing/faq/list/table 的地盘）", () => {
    for (const role of ["hero", "cta", "footer", "section", "unknown", "media", "feature-grid", "pricing", "faq", "list", "table"] as const) {
      expect(ROLE_HINT_TYPES[role], `${role} 不该出现 gallery-grid`).not.toContain("gallery-grid");
    }
  });

  it("规则提案通道不动：case \"gallery\" 照旧产 carousel（等真机证据再焊，同刀 B–I 口径）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/mapper/roleRules.ts"), "utf8");
    expect(src).toMatch(/case "gallery": \{[\s\S]*?proposal\(\s*block,\s*"carousel"/);
  });

  it("判读痕通道在位：runPipeline 的 types_landed 行（gallery-grid 真机落地的读数口）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/pipeline/runPipeline.ts"), "utf8");
    expect(src).toContain("types_landed");
    expect(src).toMatch(/deps\.log\?\.\("INFO",\s*"types_landed"/);
  });
});
