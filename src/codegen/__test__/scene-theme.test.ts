import { describe, it, expect } from "vitest";
import { generateHTML } from "../engine";
import { generateProjectScaffold } from "../scaffold";
import { buildSceneThemeCSS } from "../shared/webstyles";
import { isSceneTheme, sanitizeThemeValue, sceneThemeVarStyle } from "../../shared/themeVars";
import { themeToCssVars, createStarterTheme } from "../../reverse/theme/deriveTheme";
import type { SceneDSL, SceneTheme } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";

/**
 * S2 站点主题接线锁测（账本第二十六轮·第十六轮）
 *
 * 三层事实各锁一条：
 * 1. 零注入锁：无主题/残破主题 → 产物不含 --wc-（老场景字节零变的地基）；
 * 2. 同块锁：scene.theme 存在时，引擎直出与四脚手架落的是同一份 :root 块
 *    （与 deriveTheme.themeToCssVars 共词表 —— 单一事实源在 shared/themeVars）；
 * 3. 消毒锁：脏值剪越界字符，残破结构宁缺勿破。
 */

function makeTheme(): SceneTheme {
  return {
    scheme: "light",
    brand: {
      primary: "#2f6bf6", primaryHover: "#4a80f8", primaryActive: "#2557c9",
      onPrimary: "#ffffff", secondary: "#f5f7fb", accent: "#f59e0b", link: "#2f6bf6",
    },
    surface: {
      background: "#ffffff", surface: "#ffffff", surfaceAlt: "#f6f8fb",
      border: "#e5e9f0", borderStrong: "#c9d2e0",
    },
    text: { heading: "#101828", body: "#344054", muted: "#667085", inverse: "#ffffff" },
    shape: {
      radiusSm: 4, radiusMd: 8, radiusLg: 12, radiusPill: 999,
      shadow1: "0 1px 2px rgba(16,24,40,0.06)", shadow2: "0 2px 8px rgba(16,24,40,0.08)",
      shadow3: "0 8px 24px rgba(16,24,40,0.12)",
      space: [4, 8, 12, 16, 24, 32, 48, 64],
    },
    type: {
      fontSans: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
      fontDisplay: "'Sora', 'Inter', sans-serif",
      fontSize: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36, "5xl": 48 },
      lineHeightTight: 1.2, lineHeightNormal: 1.5, lineHeightRelaxed: 1.7,
    },
  };
}

function makeScene(theme?: SceneTheme): SceneDSL {
  return {
    id: "s2-theme-scene",
    name: "S2 主题",
    status: "draft",
    tags: [],
    metadata: {},
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1200, height: 800 },
    views: [{ id: "v1", name: "Home", components: [], layers: [], canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1200, height: 800 } }],
    ...(theme ? { theme } : {}),
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("S2-零注入锁：无主题 = 产物零字节变化", () => {
  it("无 theme 的引擎直出 HTML 不含 --wc- 主题变量", () => {
    const html = generateHTML(makeScene(), { framework: "static-html", preview: true })[0].html;
    expect(html).not.toContain("--wc-primary");
    expect(html).not.toContain("--wc-text-body");
  });

  it("无 theme 的四脚手架全局样式不含 :root 主题块", () => {
    for (const fw of ["static-html", "vue", "react", "angular"] as const) {
      const files = generateProjectScaffold(makeScene(), fw, {});
      const global = files.find((f) =>
        f.path === "assets/css/style.css" || f.path === "src/styles/global.css" || f.path === "src/styles.css");
      expect(global, `${fw} 全局样式缺失`).toBeTruthy();
      expect(global!.content, `${fw} 不应注入主题`).not.toContain("--wc-primary");
    }
  });

  it("残破主题（缺 brand 族 / scheme 脏值）按无主题处理，宁缺勿破", () => {
    const broken = makeTheme() as unknown as Record<string, unknown>;
    delete broken.brand;
    expect(buildSceneThemeCSS(broken as SceneTheme)).toBe("");
    const badScheme = { ...makeTheme(), scheme: "neon" } as unknown as SceneTheme;
    expect(buildSceneThemeCSS(badScheme)).toBe("");
    expect(buildSceneThemeCSS(undefined)).toBe("");
    expect(buildSceneThemeCSS(null)).toBe("");
  });
});

describe("S2-同块锁：四产物链 + deriveTheme 共词表", () => {
  it("引擎直出含主题 :root 块，--wc-primary 落值", () => {
    const pages = generateHTML(makeScene(makeTheme()), { framework: "static-html", preview: true });
    const html = pages[0].html;
    expect(html).toContain(":root {");
    expect(html).toContain("--wc-primary: #2f6bf6");
    expect(html).toContain("--wc-text-body: #344054");
  });

  it("四脚手架全局样式注入与 deriveTheme.themeToCssVars 字节同块", () => {
    const theme = makeTheme();
    const expected = themeToCssVars(theme);
    expect(expected).toContain("--wc-scheme: light");
    for (const fw of ["static-html", "vue", "react", "angular"] as const) {
      const files = generateProjectScaffold(makeScene(theme), fw, {});
      const global = files.find((f) =>
        f.path === "assets/css/style.css" || f.path === "src/styles/global.css" || f.path === "src/styles.css");
      expect(global!.content, `${fw} 主题块与单一词表不同形`).toContain(expected);
    }
  });

  it("deriveTheme 产物（含审计字段）可直接走 buildSceneThemeCSS（SceneTheme 是其结构子集）", () => {
    const theme = makeTheme();
    // ThemeSpec 审计字段在场不影响注入（Omit 子集消费）
    const withAudit = { ...theme, raw: {}, provenance: {}, changes: [], stats: {} } as unknown as SceneTheme;
    expect(buildSceneThemeCSS(withAudit)).toBe(buildSceneThemeCSS(theme));
  });
});

describe("S2-消毒锁：脏值不出词表", () => {
  it("值内越界字符（</style>、{}、;、引号、换行）剪除后不可破块", () => {
    expect(sanitizeThemeValue("#fff}</style><script>alert(1)</script>")).toBe("#fff/stylescriptalert(1)/script");
    expect(sanitizeThemeValue("red;\n--wc-x: 1")).toBe("red--wc-x: 1");
    const evil = makeTheme();
    evil.brand.primary = "#2f6bf6}body{display:none";
    evil.type.fontSans = "'Inter'; } .secret { color: red";
    const css = buildSceneThemeCSS(evil);
    expect(css.startsWith(":root {")).toBe(true);
    // 消毒后不再构成第二条规则/闭合 style
    expect(css.match(/{/g)!.length).toBe(1);
    expect(css).not.toContain("</");
    // 合法字体引号语义保留：单引号仍完整
    expect(css).toContain("'");
  });

  it("createStarterTheme：合法主色 → 过 isSceneTheme 且可注入；非法色值 → null", () => {
    const starter = createStarterTheme("#2f6bf6");
    expect(starter).not.toBeNull();
    expect(isSceneTheme(starter)).toBe(true);
    expect(starter!.brand.primary).toBe("#2f6bf6");
    expect(starter!.brand.link).toBe("#2f6bf6");
    expect(buildSceneThemeCSS(starter!)).toContain("--wc-primary: #2f6bf6");
    expect(createStarterTheme("not-a-color")).toBeNull();
    expect(createStarterTheme("")).toBeNull();
  });
});

describe("S2-编辑区 style 对象（画布作用域注入）", () => {
  it("isSceneTheme 与 sceneThemeVarStyle：合法全量条目 → style 对象键值可注入", () => {
    const theme = makeTheme();
    expect(isSceneTheme(theme)).toBe(true);
    const style = sceneThemeVarStyle(theme);
    expect(style["--wc-primary"]).toBe("#2f6bf6");
    expect(style["--wc-radius-md"]).toBe("8px");
    expect(style["--wc-fs-base"]).toBe("16px");
    expect(style["--wc-space-1"]).toBe("4px");
    expect(sceneThemeVarStyle(undefined)).toEqual({});
  });
});
