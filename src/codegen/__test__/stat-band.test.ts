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
  parseStatBandItems,
  resolveStatBandLook,
  statCellCss,
  STAT_COL_TRACK_CSS,
  STAT_CELL_GAP,
  STAT_LABEL_FONT_SIZE,
} from "../../editor/renderers/statBandShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 F（r230）· stat-band 契约锁（内容站桥接第六词）。
 * 病根回顾（对账表区块层顺位 4）：营销站数字带高频但 role 词表无 stat 专席 ⇒
 * 落 section 摊平成 band 壳 + text 碎片，metric 逐枚摆不成带。本件对六层：注册在位 /
 * band 族与标题槽契约**逐字同名**（section-band / site-footer / feature-cards 三方对照）/
 * 枚举闭合 + defaultConfig⊆schema + 链接·渐变·hover·countUp 词表零携带 / 出码诚实性
 * （幽灵统计丢弃、空槽不出标签、转义、零 <a>/零 <style>/零 script）/ 三处同构单一事实源
 * （statBandShared + band 族函数复用）/ Mapper 并词（section 双件并存）+ 判读痕通道在位。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // section 提示表含 container（闸门同源过滤需要真注册表）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "sb1",
    type: "stat-band",
    name: "stat-band",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 320 }),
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
  const fn = getCodegen("stat-band");
  expect(fn, "缺少 stat-band 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("stat-band")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `stat-band 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = () => ({ ...(def().defaultConfig ?? {}) } as Record<string, unknown>);
const itemFieldsOf = () => (fieldOf("items").itemFields ?? []) as Array<Record<string, any>>;
const optionsOf = (f: Record<string, any>) => (f.options ?? []).map((o: any) => o.value).sort();

// ───────────────────────── 注册与契约 ─────────────────────────

describe("stat-band：注册与契约逐字同名", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("stat-band"), "stat-band 未注册").toBeTruthy();
  });

  it("band 版式六键与 section-band / site-footer 逐字同名（bgKind/align 值域三方式一致）", () => {
    const sb = componentRegistry.get("section-band")!.configSchema! as unknown as Array<Record<string, any>>;
    const sf = componentRegistry.get("site-footer")!.configSchema! as unknown as Array<Record<string, any>>;
    for (const key of ["bgKind", "bgColor", "align", "contentMaxWidth", "paddingY", "paddingX"]) {
      expect(fieldOf(key), `stat-band 缺 band 族键 ${key}`).toBeTruthy();
      expect(sb.find((f) => f.key === key), `section-band.${key} 先例失踪`).toBeTruthy();
      expect(sf.find((f) => f.key === key), `site-footer.${key} 先例失踪`).toBeTruthy();
    }
    const sbByKind = sb.find((f) => f.key === "bgKind")!;
    expect(optionsOf(fieldOf("bgKind")), "bgKind 值域漂移").toEqual(optionsOf(sbByKind));
    const sfByKind = sf.find((f) => f.key === "bgKind")!;
    expect(optionsOf(fieldOf("bgKind"))).toEqual(optionsOf(sfByKind));
    expect(optionsOf(fieldOf("align"))).toEqual(optionsOf(sb.find((f) => f.key === "align")!));
  });

  it("标题/引导语槽六键与 section-band / feature-cards 同名同尺（字号夹取 min/max 一致）", () => {
    const sb = componentRegistry.get("section-band")!.configSchema! as unknown as Array<Record<string, any>>;
    const fc = componentRegistry.get("feature-cards")!.configSchema! as unknown as Array<Record<string, any>>;
    for (const key of ["title", "titleFontSize", "lead", "leadFontSize", "titleColor", "leadColor"]) {
      expect(fieldOf(key), `stat-band 缺标题槽键 ${key}`).toBeTruthy();
      expect(sb.find((f) => f.key === key), `section-band.${key} 先例失踪`).toBeTruthy();
      expect(fc.find((f) => f.key === key), `feature-cards.${key} 先例失踪`).toBeTruthy();
    }
    for (const key of ["titleFontSize", "leadFontSize"]) {
      expect(fieldOf(key).min).toBe(sb.find((f) => f.key === key)!.min);
      expect(fieldOf(key).max).toBe(sb.find((f) => f.key === key)!.max);
    }
  });

  it("词表零携带：link/gradient/hover/countUp/marquee/sticky 全不出现（回潮锁，裁决见 shared 头注）", () => {
    const banned = /gradient|hover|link|count|animat|marquee|sticky/i;
    const offenders = schemaOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(offenders, "stat-band 不该出现链接/渐变/悬停/动画系键").toEqual([]);
    const itemOffenders = itemFieldsOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(itemOffenders, "items 条目不该出现链接/渐变/悬停/动画系键").toEqual([]);
  });

  it("枚举闭合：bgKind / align 值域 = band 族词表，无自由输入", () => {
    expect(optionsOf(fieldOf("bgKind"))).toEqual(["color", "none"]);
    expect(optionsOf(fieldOf("align"))).toEqual(["center", "left"]);
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；items 缺省项 ⊆ itemFields 且 value 非空", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    for (const k of Object.keys(defaultsOf())) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    // r229 教训：臆造 undefined 值键（defaultConfig 里塞 schema 外幽灵键）零容忍
    expect(Object.values(defaultsOf()).some((v) => v === undefined), "defaultConfig 不得混入 undefined 值键").toBe(false);
    const itemKeys = new Set(itemFieldsOf().map((f) => f.key));
    const items = defaultsOf().items as any[];
    expect(items.length, "缺省应带示例数字（所见即所得）").toBeGreaterThanOrEqual(3);
    for (const item of items) {
      for (const k of Object.keys(item)) expect(itemKeys.has(k), `items 缺省项键 ${k} 不在 itemFields`).toBe(true);
      expect(String(item.value ?? "").trim(), "缺省条目 value 不得为空").not.toBe("");
    }
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("stat-band：发布出码诚实性", () => {
  it("空标题/空引导语 ⇒ 不出 <h2>/<p>", () => {
    const bare = render({ ...defaultsOf(), title: "", lead: "" });
    expect(bare).not.toContain("<h2");
    expect(bare).not.toContain("<p ");
  });

  it("items 解析不出 ⇒ 不画数字带（宁缺勿假）：垃圾串/对象串/空串/空数组全零", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]"]) {
      const html = render({ ...defaultsOf(), items: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出数字带`).not.toContain("display:grid");
    }
  });

  it("空 value 条目丢弃、有效条目保留（幽灵统计防线）；非对象条目丢弃", () => {
    const html = render({
      ...defaultsOf(),
      items: [
        { value: "   ", label: "空号" },
        { value: "7", label: "活着" },
        null,
        42,
      ],
    });
    expect(html).not.toContain("空号");
    expect(html).toContain("活着");
    // 计数判据 = statCellCss 全串（bandInnerCss 在 align=center 时也含
    // "flex-direction:column;align-items:center"，半截串会假计数 —— 回读自查改钉全串）
    expect(html.split(`style="${statCellCss()}"`).length - 1).toBe(1);
  });

  it("空标签 ⇒ 数字在、标签行不出（假占位防线）", () => {
    const noLabel = render({ ...defaultsOf(), items: [{ value: "50%", label: "  " }] });
    expect(noLabel).toContain("50%");
    expect(noLabel).not.toContain(`font-size:${STAT_LABEL_FONT_SIZE}px`);
    const withLabel = render({ ...defaultsOf(), items: [{ value: "50%", label: "占比" }] });
    expect(withLabel).toContain("占比");
  });

  it("文字转义：尖括号不炸结构", () => {
    const html = render({
      ...defaultsOf(),
      title: "<script>x</script>",
      items: [{ value: "<b>&\"", label: "</p>" }],
    });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;");
  });

  it("零可点/零样式表/零脚本：无 <a>、无 href、无 <style>、无 <script>（词表没立就不造）", () => {
    const html = render({ ...defaultsOf() });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
    expect(html).not.toContain("<style>");
    expect(html).not.toContain("<script");
  });

  it("色带留空 ⇒ 令牌回落；bgKind=none ⇒ transparent", () => {
    const token = render({ ...defaultsOf(), bgColor: "" });
    expect(token).toContain("background:var(--wc-surface, #1c2128)");
    const none = render({ ...defaultsOf(), bgKind: "none" });
    expect(none).toContain("background:transparent");
  });

  it("显式填色 = 钉死；限宽/padding/align 真实落产物", () => {
    const html = render({
      ...defaultsOf(),
      titleColor: "#123456",
      leadColor: "#654321",
      bgColor: "#0a0a0a",
      align: "left",
      contentMaxWidth: 720,
      paddingY: 33,
      paddingX: 22,
    });
    expect(html).toContain("color:#123456");
    expect(html).toContain("color:#654321");
    expect(html).toContain("background:#0a0a0a");
    expect(html).toContain("text-align:left");
    expect(html).toContain("max-width:720px");
    expect(html).toContain("padding:33px 22px");
  });
});

// ───────────────────────── 纯函数裁决 ─────────────────────────

describe("stat-band：解析与夹取的纯函数裁决", () => {
  it("数组 | JSON 串双形态同解（ctaItems/items 先例）；label trim；垃圾 ⇒ 空", () => {
    const arr = [{ value: " 7 ", label: " 用户 " }];
    expect(parseStatBandItems(JSON.stringify(arr))).toEqual(parseStatBandItems(arr));
    expect(parseStatBandItems(arr)[0]).toEqual({ value: "7", label: "用户" });
    expect(parseStatBandItems(undefined)).toEqual([]);
    expect(parseStatBandItems("{\"a\":1}")).toEqual([]);
    expect(parseStatBandItems("[1,\"x\",null]")).toEqual([]);
  });

  it("越界数字诚实夹取：band 键照 resolveBandLook 同尺；标题/引导语字号照 12–96 / 10–40", () => {
    const look = resolveStatBandLook({
      contentMaxWidth: 99999,
      paddingY: -50,
      titleFontSize: 999,
      leadFontSize: 1,
    });
    expect(look.band.contentMaxWidth).toBe(3840);
    expect(look.band.paddingY).toBe(0);
    expect(look.titleFontSize).toBe(96);
    expect(look.leadFontSize).toBe(10);
    const fallback = resolveStatBandLook({ titleFontSize: "abc" });
    expect(fallback.titleFontSize).toBe(30);
    expect(fallback.leadFontSize).toBe(15);
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("stat-band：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import statBandShared（不许各自再算版式）", () => {
    for (const rel of ["../../editor/renderers/StatBandRenderer.tsx", "../components/statBand.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走共用裁决层`).toContain("statBandShared");
    }
  });

  it("shared 复用 band 族裁决（resolveBandLook/bandClamp/BAND_TOKEN_COLORS），禁第二把尺回潮", () => {
    const sharedSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/statBandShared.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain("resolveBandLook");
    expect(sharedSrc).toContain("bandClamp");
    expect(sharedSrc).toContain("BAND_TOKEN_COLORS");
    expect(sharedSrc, "版式计算只许在 sectionBandShared").toContain("from \"./sectionBandShared\"");
    // 禁在 shared 里再写一遍 band 的限宽夹取（第二把尺回潮锁，site-footer 同款）
    expect(sharedSrc).not.toMatch(/320\s*,\s*3840/);
  });

  it("codegen 直用 band 族外壳/内容层函数；两端源码都不许手写限宽夹取", () => {
    const codegenSrc = fs.readFileSync(path.resolve(__dirname, "../components/statBand.ts"), "utf8");
    expect(codegenSrc).toContain("bandShellCss");
    expect(codegenSrc).toContain("bandInnerCss");
    const rendererSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/StatBandRenderer.tsx"),
      "utf8",
    );
    for (const [name, src] of [["codegen", codegenSrc], ["renderer", rendererSrc]] as const) {
      expect(src, `${name} 不许自带第二把限宽尺`).not.toMatch(/320\s*,\s*3840/);
    }
  });

  it("列轨道单源：STAT_COL_TRACK_CSS 常量出码直用；本刀不立列宽/列数/格距键", () => {
    expect(STAT_COL_TRACK_CSS).toBe("repeat(auto-fit,minmax(160px,1fr))");
    const html = render({ ...defaultsOf() });
    expect(html).toContain(`grid-template-columns:${STAT_COL_TRACK_CSS}`);
    expect(html).toContain(`gap:${STAT_CELL_GAP}px`); // 格内距常量在码（单源值非散写）
    const offenders = schemaOf()
      .map((f) => f.key)
      .filter((k) => /column|columns|colMin|colGap|cellGap|^gap$/i.test(k));
    expect(offenders, "列宽/列数/格距键本刀不立").toEqual([]);
  });
});

// ───────────────────────── Mapper 并词 + 判读痕 ─────────────────────────

describe("stat-band：Mapper 词表并白（拆墙的桥枕）+ 判读痕", () => {
  it("section 提示表并词在位，且版式壳 section-band 保持首位（壳件地位不动）", () => {
    expect(ROLE_HINT_TYPES.section[0]).toBe("section-band");
    expect(ROLE_HINT_TYPES.section).toContain("stat-band");
  });

  it("并词零假型：section 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const t of ROLE_HINT_TYPES.section) {
      expect(componentRegistry.get(t), `section 提示表含未注册型 ${t}`).toBeTruthy();
    }
  });

  it("其它角色不并 stat-band（数据带不越界抢 hero/cta/footer/unknown 的地盘）", () => {
    for (const role of ["hero", "cta", "footer", "unknown", "feature-grid", "pricing"] as const) {
      expect(ROLE_HINT_TYPES[role], `${role} 不该出现 stat-band`).not.toContain("stat-band");
    }
  });

  it("判读痕通道在位：runPipeline 的 types_landed 行（stat-band 真机落地的读数口）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/pipeline/runPipeline.ts"), "utf8");
    expect(src).toContain("types_landed");
    expect(src).toMatch(/deps\.log\?\.\("INFO",\s*"types_landed"/);
  });
});
