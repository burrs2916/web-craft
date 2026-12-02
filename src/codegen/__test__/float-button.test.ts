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
  resolveFloatButtonLook,
  floatButtonFaceCss,
  floatButtonShellCss,
  floatButtonScale,
  FLOAT_SHADOW,
} from "../../editor/renderers/floatButtonShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 L（r236）· float-button 契约锁（原子层 A1 首例）。
 * 病根回顾（对账表 §3 A1 行）：营销站悬浮咨询/客服/回顶变体高频（官方四库
 * FloatButton/Fab 有），我方只有 backtop（回顶行为件）⇒ 悬浮形态被 link-button
 * 拉成宽矩形钮。本件对七层：注册在位 / **schema 键集封闭 17 键 + 键名先例旁证**
 * （每个键名都必须在 link-button 或 backtop 的 schema 里逐字存在 = 零新键名字典据）/
 * 枚举与 min-max 照先例（shape/size/borderRadius=backtop、variant/gradientDirection/
 * linkTarget/hoverEffect/fontSize/borderWidth=link-button）/ defaultConfig⊆schema +
 * 缺省零假链 / backtop 行为词域 + sticky/fixed + 动画 + badge 零携带回潮锁（键名 +
 * 三处源码 codeOnly 双扫）/ 出码诚实（有链 a、无链 span、_blank rel、空 text 不出内文、
 * 转义、hover=none 零 style、恒零 script、零 fixed 串）/ 三处同构单源（钮面=
 * resolveLinkButtonLook、缩放=backtopScale、悬停=linkButtonHoverCss 三复用点 + 阴影
 * 常量单源）+ 携链件导航禁用分支必须在位 + Mapper 并词（cta 四席追加、规则通道不焊
 * case "cta"）+ 判读痕在位。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // container 在 cta 提示表里（并词零假型判据要真注册表）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>, box?: { width: number; height: number }): SceneComponent {
  return {
    id: "fb1",
    type: "float-button",
    name: "float-button",
    transform: createDefaultTransform({ x: 0, y: 0, width: box?.width ?? 44, height: box?.height ?? 44 }),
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
  const fn = getCodegen("float-button");
  expect(fn, "缺少 float-button 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("float-button")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `float-button 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = () => ({ ...(def().defaultConfig ?? {}) } as Record<string, unknown>);
/** 判据先剥注释（r231 立的全局口径）：头注裁决文案点名的拒收表述不算正文引用 */
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const optionsOf = (f: Record<string, any>) => (f.options ?? []).map((o: any) => o.value).sort();
const keysOf = (type: string) =>
  ((componentRegistry.get(type)?.configSchema ?? []) as unknown as Array<Record<string, any>>)
    .map((f) => f.key);
const refFields = (type: string) =>
  ((componentRegistry.get(type)?.configSchema ?? []) as unknown as Array<Record<string, any>>);

const THREE_SOURCE_FILES = [
  "../../editor/renderers/floatButtonShared.ts",
  "../../editor/renderers/FloatButtonRenderer.tsx",
  "../components/floatButton.ts",
];

// ───────────────────────── 注册与契约 ─────────────────────────

describe("float-button：注册与契约（键名零新词 = 先例旁证锁）", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("float-button"), "float-button 未注册").toBeTruthy();
  });

  it("schema 键集封闭 = 19 键精确枚举（谁偷加/偷删键当场红，撞了先改对账表再连本锁裁）", () => {
    expect(keysOf("float-button").sort()).toEqual(
      [
        "text", "link", "linkTarget",
        // 视图收口（2026-11-19）：站内页面=切视图，四键契约补 linkType/sourceUrl
        "linkType", "sourceUrl",
        "shape", "size", "borderRadius",
        "variant", "customBg", "customColor",
        "gradientEnabled", "gradientFrom", "gradientTo", "gradientDirection",
        "borderColor", "borderWidth", "fontSize",
        "hoverEffect",
      ].sort(),
    );
  });

  it("键名先例旁证：每个键名都逐字存在于 link-button 或 backtop 的 schema（零新键名字典据）", () => {
    const precedented = new Set([...keysOf("link-button"), ...keysOf("backtop")]);
    for (const k of keysOf("float-button")) {
      expect(precedented.has(k), `键 ${k} 无 link-button/backtop 先例 = 偷立新键名`).toBe(true);
    }
  });

  it("枚举闭合照先例：shape=backtop 值集；variant/gradientDirection/linkTarget/hoverEffect=link-button 值集", () => {
    const bt = refFields("backtop");
    const lb = refFields("link-button");
    expect(optionsOf(fieldOf("shape"))).toEqual(optionsOf(bt.find((f) => f.key === "shape")!));
    for (const key of ["variant", "gradientDirection", "linkTarget", "hoverEffect"]) {
      expect(optionsOf(fieldOf(key)), `${key} 值域漂移`).toEqual(optionsOf(lb.find((f) => f.key === key)!));
    }
    expect(optionsOf(fieldOf("shape"))).toEqual(["circle", "rounded", "square"]);
  });

  it("夹取尺照先例：size/borderRadius=backtop 同 min-max；fontSize/borderWidth=link-button 同 min-max", () => {
    const bt = refFields("backtop");
    const lb = refFields("link-button");
    for (const key of ["size", "borderRadius"]) {
      const ref = bt.find((f) => f.key === key)!;
      expect(fieldOf(key).min, `${key}.min 漂移`).toBe(ref.min);
      expect(fieldOf(key).max, `${key}.max 漂移`).toBe(ref.max);
    }
    for (const key of ["fontSize", "borderWidth"]) {
      const ref = lb.find((f) => f.key === key)!;
      expect(fieldOf(key).min, `${key}.min 漂移`).toBe(ref.min);
      expect(fieldOf(key).max, `${key}.max 漂移`).toBe(ref.max);
    }
  });

  it("defaultConfig ⊆ schema、零 undefined 值键；text 非空（所见即所得）、link 空 = 缺省零假链", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    const d = defaultsOf();
    for (const k of Object.keys(d)) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    expect(Object.values(d).some((v) => v === undefined), "defaultConfig 不得混入 undefined 值键").toBe(false);
    expect(String(d.text ?? "").trim(), "缺省应带可见内容").not.toBe("");
    expect(String(d.link ?? "").trim(), "缺省不许造假链").toBe("");
  });

  it("零携带：backtop 行为词域/sticky·fixed/动画/badge/SpeedDial 组/marquee 键不进 schema，也不进三处源码正文（回潮锁）", () => {
    const bannedKeys = /scrollTarget|progressRing|ring|iconColor|iconSize|icon|hoverScale|bgColor|showText|textSize|textColor|sticky|fixed|position|animat|marquee|badge|actions|speedDial|duration|gap|columns/i;
    const offenders = schemaOf().map((f) => f.key).filter((k) => bannedKeys.test(k) && k !== "gradientDirection");
    expect(offenders, "顶层不该出现 backtop 行为词/sticky/动画/badge 系键").toEqual([]);
    for (const rel of THREE_SOURCE_FILES) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许携 backtop 行为词表（scrollTarget/progressRing/ring 系/hoverScale）`).not.toMatch(
        /scrollTarget|progressRing|ringColor|ringWidth|ringTrackColor|hoverScale/,
      );
      expect(src, `${rel} 不许出 fixed/sticky（Affix 判据：位置语义=画布框坐标）`).not.toMatch(/position\s*:\s*(fixed|sticky)|\bsticky\b/i);
      expect(src, `${rel} 不许携动画词表（本件非 logo-marquee）`).not.toMatch(/@keyframes|animation-play|animation:/i);
      expect(src, `${rel} 不许携 badge/多钮组假壳（pill-badge 地盘 + SpeedDial=运行时形态）`).not.toMatch(/badge|speedDial/i);
    }
    // 阴影面值只许在 shared 的 FLOAT_SHADOW 落点（渲染器/codegen 二端零手写 = import 常量）
    for (const rel of THREE_SOURCE_FILES.slice(1)) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许自手写阴影面值（尺只在 shared 的 FLOAT_SHADOW）`).not.toMatch(/0 4px 14px/);
    }
    // FLOAT_SHADOW 唯一落点 = shared（渲染器/codegen 只许 import 常量）
    const sharedSrc = fs.readFileSync(path.resolve(__dirname, THREE_SOURCE_FILES[0]), "utf8");
    expect(sharedSrc.match(/0 4px 14px/g), "阴影尺只许在 shared 一处").toHaveLength(1);
    expect(sharedSrc, "shared 里阴影尺必须是 FLOAT_SHADOW 常量").toContain(`FLOAT_SHADOW = "0 4px 14px rgba(0,0,0,0.28)"`);
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("float-button：发布出码诚实性", () => {
  it("有链 ⇒ <a href>；_blank 必带 rel=noopener；_self 不带 target=_blank", () => {
    const blank = render({ ...defaultsOf(), link: "https://example.com/chat", linkTarget: "_blank" });
    expect(blank).toContain('href="https://example.com/chat"');
    expect(blank).toContain('target="_blank"');
    expect(blank).toContain('rel="noopener noreferrer"');
    const same = render({ ...defaultsOf(), link: "/contact", linkTarget: "_self" });
    expect(same).toContain('href="/contact"');
    expect(same).not.toContain('target="_blank"');
  });

  it("无链 ⇒ <span> 不造假 href（缺省态即此）", () => {
    const html = render({ ...defaultsOf() });
    expect(html).toContain("<span");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
  });

  it("text 空 ⇒ 不出内文（钮壳随 size 仍在，不造假字）", () => {
    const html = render({ ...defaultsOf(), text: "   " });
    expect(html).toContain("border-radius:50%");
    expect(html).not.toContain("咨询");
    expect(html.match(/<span[^>]*><\/span>|<a[^>]*><\/a>/), "空内容应出空壳").toBeTruthy();
  });

  it("面形三态圆角：circle⇒50% / square⇒0px / rounded⇒borderRadius 键值；越界落回 circle", () => {
    expect(render({ ...defaultsOf(), shape: "circle" })).toContain("border-radius:50%");
    expect(render({ ...defaultsOf(), shape: "square" })).toContain("border-radius:0px");
    expect(render({ ...defaultsOf(), shape: "rounded", borderRadius: 8 })).toContain("border-radius:8px");
    expect(render({ ...defaultsOf(), shape: "hexagon" })).toContain("border-radius:50%");
  });

  it("尺寸夹取走 backtop 尺（200⇒80 / 10⇒32 / 非数⇒44），圆角夹取 0–40", () => {
    expect(render({ ...defaultsOf(), size: 200 })).toContain("width:80px");
    expect(render({ ...defaultsOf(), size: 10 })).toContain("width:32px");
    expect(render({ ...defaultsOf(), size: "x" })).toContain("width:44px");
    expect(render({ ...defaultsOf(), shape: "rounded", borderRadius: 99 })).toContain("border-radius:40px");
  });

  it("渐变与钮面走 link-button 同一把尺（gradientEnabled ⇒ linear-gradient；customBg/customColor 优先）", () => {
    const grad = render({ ...defaultsOf(), gradientEnabled: true, gradientFrom: "#111111", gradientTo: "#222222", gradientDirection: "90deg" });
    expect(grad).toContain("background:linear-gradient(90deg, #111111, #222222)");
    const custom = render({ ...defaultsOf(), customBg: "rgb(1,2,3)", customColor: "rgb(4,5,6)" });
    expect(custom).toContain("background:rgb(1,2,3)");
    expect(custom).toContain("color:rgb(4,5,6)");
  });

  it("hover=none ⇒ 零 <style>；默认 liftGlow ⇒ 类规则只出自 linkButtonHoverCss（第二套悬停词表回潮锁）", () => {
    const none = render({ ...defaultsOf(), hoverEffect: "none" });
    expect(none).not.toContain("<style>");
    const lift = render({ ...defaultsOf(), hoverEffect: "lift" });
    expect(lift).toContain("<style>");
    expect(lift).toContain("translateY(-2px)");
    expect(lift, "lift 档不该带辉光（linkButtonHoverCss 分档语义在码）").not.toContain("0 8px 24px");
    const glow = render({ ...defaultsOf(), hoverEffect: "liftGlow" });
    expect(glow, "悬停串只许出自 linkButtonHoverCss（复用旁证非新尺）").toContain("0 8px 24px rgba(0,0,0,0.35)");
  });

  it("恒零 <script>（backtop 行为 JS 的对照面：本件纯 CSS）；恒零 fixed/sticky 串；零 pageScripts 注入", () => {
    const scripts: string[] = [];
    const liveCtx = { pageScripts: scripts, pageStyles: [] as string[] } as never;
    const html = getCodegen("float-button")!(
      comp({ ...defaultsOf(), link: "https://a.example", linkTarget: "_blank", shape: "rounded" }),
      liveCtx,
    );
    expect(html).not.toContain("<script");
    expect(html).not.toMatch(/position:fixed|position:sticky|position: fixed|position: sticky/i);
    expect(scripts, "本件零 JS 件，不许注脚本").toHaveLength(0);
  });

  it("文字转义：text/link 尖括号不炸结构", () => {
    const html = render({ ...defaultsOf(), text: '<b>"咨询"</b>', link: 'https://x.example/?a=1&b="<script>' });
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("外壳与钮面串走 shared 单源直出（值单源、载体随端的码面自证）", () => {
    const html = render({ ...defaultsOf() });
    expect(html).toContain(`style="${floatButtonShellCss()}"`);
    expect(html).toContain(floatButtonFaceCss(resolveFloatButtonLook(defaultsOf()), 1));
    expect(html, "阴影恒画且串 = shared 常量直出").toContain(`box-shadow:${FLOAT_SHADOW}`);
  });
});

// ───────────────────────── 纯函数裁决 ─────────────────────────

describe("float-button：裁决纯函数判据", () => {
  it("resolveFloatButtonLook：text trim（内部空格保留）；linkTarget 越界落回 _self（link-button resolver 同判据）", () => {
    const look = resolveFloatButtonLook({ text: "  客服  ", link: "https://x", linkTarget: "_Top" });
    expect(look.text).toBe("客服");
    expect(look.linkTarget).toBe("_self");
  });

  it("floatButtonScale = backtopScale 复用（无框尺寸⇒1；小框收进 ⇒ ≤1 且 ≥0.5；大框不超 3）", () => {
    expect(floatButtonScale(undefined, undefined, 44)).toBe(1);
    const small = floatButtonScale(22, 22, 44);
    expect(small).toBeLessThanOrEqual(1);
    expect(small).toBeGreaterThanOrEqual(0.5);
    expect(floatButtonScale(4000, 4000, 44)).toBeLessThanOrEqual(3);
  });

  it("越界 shape 与非数 size 的裁决在纯函数面同样成立（双端同源；null 是数 0 会被夹到下限，NaN 才落回退 = clamp 在码语义）", () => {
    const look = resolveFloatButtonLook({ shape: "pill", size: undefined });
    expect(look.shape).toBe("circle");
    expect(look.size).toBe(44);
    expect(look.radiusCss).toBe("50%");
    expect(resolveFloatButtonLook({ size: null }).size).toBe(32); // Number(null)=0 ⇒ 夹下限（如实钉 clamp 语义）
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("float-button：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import floatButtonShared（不许各自再算外观）", () => {
    for (const rel of ["../../editor/renderers/FloatButtonRenderer.tsx", "../components/floatButton.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走外观单源`).toContain("floatButtonShared");
    }
  });

  it("三个复用点在码：钮面 resolveLinkButtonLook / 缩放 backtopScale / 悬停 linkButtonHoverCss（各自零第二套）", () => {
    const shared = codeOnly(fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/floatButtonShared.ts"), "utf8"));
    expect(shared).toContain("resolveLinkButtonLook");
    expect(shared).toContain("backtopScale");
    const codegenSrc = codeOnly(fs.readFileSync(path.resolve(__dirname, "../components/floatButton.ts"), "utf8"));
    expect(codegenSrc).toContain("linkButtonHoverCss");
    // 复用面不许自拼第二套：三处源码零自拼悬停/缩放公式
    for (const rel of THREE_SOURCE_FILES) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许自带第二套悬停公式`).not.toMatch(/translateY\(-2px\)|0 8px 24px/);
      expect(src, `${rel} 不许自带第二套缩放公式（clamp 尺只在 backtopShared）`).not.toMatch(/Math\.min\(Math\.max\(s,/);
    }
  });

  it("渲染器/codegen 零手写面形尺面值（圆角/尺寸只许经 look 字段；sx 属性槽合法、面值非法）", () => {
    for (const rel of ["../../editor/renderers/FloatButtonRenderer.tsx", "../components/floatButton.ts"]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 圆角不许出自拼面值（只许 look.radiusCss）`).not.toMatch(/borderRadius:\s*["'`]|border-radius:\s*["'`5\d]|50%/);
      expect(src, `${rel} 不许自带第二把尺寸尺`).not.toMatch(/32\s*,\s*80|\b44px\b/);
    }
  });

  it("携链件 ⇒ 画布导航禁用分支必须在位（与零链件 check-list「必须不在位」相反相）", () => {
    const src = codeOnly(fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/FloatButtonRenderer.tsx"), "utf8"));
    expect(src).toMatch(/isEdit/);
    expect(src).toMatch(/pointerEvents/);
  });
});

// ───────────────────────── Mapper 并词 + 判读痕 ─────────────────────────

describe("float-button：Mapper 词表并白（拆墙的桥枕）+ 判读痕", () => {
  it("cta 提示表并词在位：双件并存判据（container/text/link-button 现序位不动，float-button 四席追加）", () => {
    expect(Array.from(ROLE_HINT_TYPES.cta)).toEqual(["container", "text", "link-button", "float-button"]);
  });

  it("并词零假型：cta 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const t of ROLE_HINT_TYPES.cta) {
      expect(componentRegistry.get(t), `提示表含未注册型 ${t}`).toBeTruthy();
    }
  });

  it("其它角色不并 float-button（悬浮钮不越界抢 hero/footer/section/list/cta 之外地盘）", () => {
    for (const role of ["header", "nav", "hero", "feature-grid", "steps", "pricing", "gallery", "faq", "form", "list", "table", "media", "text", "footer", "section", "unknown"] as const) {
      expect(ROLE_HINT_TYPES[role], `${role} 不该出现 float-button`).not.toContain("float-button");
    }
  });

  it("规则提案通道不动：cta 照旧落 default 退化档（不焊 case \"cta\"，等真机证据，同刀 B–K 口径）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/mapper/roleRules.ts"), "utf8");
    expect(src, "规则通道本轮不焊 cta 专案").not.toMatch(/case "cta":/);
    // feature-grid 已独立成案（刀 C 真机证据）；pricing/list 共享 default 退化档是 cta 所在通道的现状锚
    expect(src).toMatch(/case "pricing":\s*case "list":\s*default:/);
  });

  it("判读痕通道在位：runPipeline 的 types_landed 行（float-button 真机落地的读数口）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/pipeline/runPipeline.ts"), "utf8");
    expect(src).toContain("types_landed");
    expect(src).toMatch(/deps\.log\?\.\("INFO",\s*"types_landed"/);
  });
});
