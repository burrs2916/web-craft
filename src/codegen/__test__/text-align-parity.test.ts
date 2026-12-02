/**
 * text 组件「对齐」两端一致性契约。
 *
 * 真缺陷现场（biosphere-static /en 反推产物）：参考站 `.hero-title` /
 * `.hero-subtitle` / `.section-title` 全是 text-align:center，Mapper 已如实承接，
 * 但发布产物里大标题仍靠左 —— 编辑区 TextRenderer 是 display:flex（默认 row，
 * justifyContent 管水平、alignItems 管垂直），发布端容器却是 flex-direction:column
 * （两根轴互换），旧口径把编辑区的映射原样搬过来，于是：
 *   textAlign=center → justify-content:center（column 下是**垂直**居中）
 *   verticalAlign=top → align-items:flex-start（column 下是**水平**靠左）
 * 结果文字既不水平居中、垂直也不贴顶。方向铁律：**发布端跟编辑区**（视觉一致）。
 *
 * 锁三件事：① column 下 align-items 由 textAlign 决定；② justify-content 由
 * verticalAlign 决定；③ 出厂默认（center/middle）产物逐字不变，零回归。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

initBuiltinCodegens();

function render(config: Record<string, unknown>): string {
  const fn = getCodegen("text");
  expect(fn, "缺少 text 的 codegen").toBeTruthy();
  const comp: SceneComponent = {
    id: "t1",
    type: "text",
    name: "文本",
    transform: createDefaultTransform({ x: 0, y: 0, width: 860, height: 105 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config,
    children: [],
    parentId: null,
  };
  return fn!(comp, { pageScripts: [], pageStyles: [] } as never) ?? "";
}

const base = () => ({ content: "Biosphere", fontSize: 88, verticalAlign: "top" });

describe("text：发布端 column 容器的两轴对齐（与编辑区 row 视觉一致）", () => {
  it("textAlign=center + verticalAlign=top → 水平居中(align-items:center) + 垂直贴顶(justify-content:flex-start)", () => {
    const html = render({ ...base(), textAlign: "center", verticalAlign: "top" });
    expect(html).toContain("align-items: center");
    expect(html).toContain("justify-content: flex-start");
    expect(html).toContain("text-align: center");
  });

  it("textAlign=left + verticalAlign=middle → 水平靠左 + 垂直居中", () => {
    const html = render({ ...base(), textAlign: "left", verticalAlign: "middle" });
    expect(html).toContain("align-items: flex-start");
    expect(html).toContain("justify-content: center");
  });

  it("textAlign=right + verticalAlign=bottom → 水平靠右 + 垂直贴底", () => {
    const html = render({ ...base(), textAlign: "right", verticalAlign: "bottom" });
    expect(html).toContain("align-items: flex-end");
    expect(html).toContain("justify-content: flex-end");
  });

  it("出厂默认（center / middle）两根轴都是 center → 修复前后产物逐字一致", () => {
    const html = render({ ...base(), textAlign: "center", verticalAlign: "middle" });
    expect(html).toContain("align-items: center");
    expect(html).toContain("justify-content: center");
  });
});

describe("text：分轴内边距（paddingX/paddingY）两端同形", () => {
  it("无分轴键：沿用 padding 单值，产物逐字不变（老组件零漂移）", () => {
    expect(render({ ...base(), padding: 8 })).toContain("padding: 8px");
    const html = render({ ...base(), padding: 0 });
    expect(html).toContain("padding: 0px");
    expect(html).not.toContain("padding: 0px 0px");
  });

  it("分轴键：X/Y 不等时产 CSS 双值 padding（上下 4 / 左右 12）", () => {
    const html = render({ ...base(), padding: 12, paddingX: 12, paddingY: 4 });
    expect(html).toContain("padding: 4px 12px");
    expect(html).not.toContain("padding: 12px;");
  });

  it("分轴键留空一个：未给的轴沿用 padding 单值", () => {
    const html = render({ ...base(), padding: 10, paddingX: 20 });
    expect(html).toContain("padding: 10px 20px");
  });

  it("编辑态同形：TextRenderer 用 pl/pr/pt/pb 分轴，useAutoFit 也按分轴算宽高", () => {
    const src = readFileSync(
      resolve(process.cwd(), "src/editor/renderers/TextRenderer/TextRenderer.tsx"),
      "utf8",
    );
    expect(src).toContain("pl: `${paddingX}px`");
    expect(src).toContain("pr: `${paddingX}px`");
    expect(src).toContain("pt: `${paddingY}px`");
    expect(src).toContain("pb: `${paddingY}px`");
    const autoFit = readFileSync(
      resolve(process.cwd(), "src/editor/renderers/TextRenderer/useAutoFit.ts"),
      "utf8",
    );
    expect(autoFit).toContain("contentW + paddingX * 2");
    expect(autoFit).toContain("contentH + paddingY * 2");
  });
});

describe("text：多色片段（segments）两端同形", () => {
  const segs = [
    { text: "A", color: "rgb(255,255,255)", backgroundColor: "rgba(0,0,0,0.4)", borderRadius: 12, paddingX: 10, paddingY: 4 },
    { text: "B", color: "rgb(74,222,128)", backgroundColor: "transparent", borderRadius: 12, paddingX: 10, paddingY: 4 },
  ];

  it("无 segments 键：不产逐段 span，content 老路径逐字不变", () => {
    const html = render({ ...base(), content: "A B" });
    expect(html).toContain("A B");
    expect(html).not.toContain("display:inline-block;color:");
  });

  it("有 segments：每段独立 pill，字色/背景/圆角/内边距都进产物，段间空格", () => {
    const html = render({ ...base(), content: "旧文案会被覆盖", segments: segs });
    expect(html).not.toContain("旧文案会被覆盖");
    expect(html).toContain("display:inline-block;color:rgb(255,255,255);background-color:rgba(0,0,0,0.4);border-radius:12px;padding:4px 10px;\">A</span>");
    expect(html).toContain("display:inline-block;color:rgb(74,222,128);background-color:transparent;border-radius:12px;padding:4px 10px;\">B</span>");
    expect(html).toContain("</span> <span");
  });

  it("有 segments 时跳过文字级动画（打字机不产 script），容器级动画保留", () => {
    const html = render({ ...base(), segments: segs, animation: "typewriter", loopAnimation: "none" });
    expect(html).not.toContain("-typewriter");
    expect(html).not.toContain("<script>");
    const withFade = render({ ...base(), segments: segs, animation: "fadeIn" });
    expect(withFade).toContain("textFadeIn");
  });

  it("段内颜色做属性转义，Agent 直写脏值不破 HTML", () => {
    const html = render({ ...base(), segments: [{ text: "X", color: 'red" onmouseover="bad' }] });
    expect(html).not.toContain('onmouseover="bad"');
    expect(html).toContain("&quot;");
  });

  it("编辑态同形：TextRenderer 有 segments 分支且逐段 pill 字段齐全", () => {
    const src = readFileSync(
      resolve(process.cwd(), "src/editor/renderers/TextRenderer/TextRenderer.tsx"),
      "utf8",
    );
    expect(src).toContain("if (hasSegments) {");
    expect(src).toContain('display: "inline-block"');
    expect(src).toContain("backgroundColor: segBg");
    expect(src).toContain("borderRadius: `${segRadius}px`");
    expect(src).toContain("pl: `${segPX}px`");
    expect(src).toContain("pb: `${segPY}px`");
    expect(src).toContain("// 多色片段自己带字色");
  });

  it("autoFit 不因 segments 引用抖动陷入无限更新（rev_en-about_n2 回归）", () => {
    const src = readFileSync(
      resolve(process.cwd(), "src/editor/renderers/TextRenderer/TextRenderer.tsx"),
      "utf8",
    );
    // segments 被塞进 useAutoFit 的 deps，必须 useMemo 稳定引用：
    // 每次渲染新建数组 → fittedRef 反复重置 → 反复写 _autoFitSize → Maximum update depth。
    expect(src).toMatch(/const segments = useMemo\(/);
    expect(src).toContain("[config.segments],");
    const autoFit = readFileSync(
      resolve(process.cwd(), "src/editor/renderers/TextRenderer/useAutoFit.ts"),
      "utf8",
    );
    // 写回必须只在未 fitted 时发生，这是防重入的第二道闸
    expect(autoFit).toContain("if (!autoFit || fittedRef.current || !contentRef.current || !containerRef.current) return;");
    expect(autoFit).toContain("fittedRef.current = true");
  });
});

describe("text：声明式跳转（四键契约，与 card / link-button / icon 同词汇）", () => {
  it("link 留空：不产 <a>，历史产物零漂移", () => {
    const html = render({ ...base() });
    expect(html).not.toContain("<a ");
    expect(html).toContain("<div id=");
  });

  it("url 链接：整块包 <a>，_blank 带 target+rel", () => {
    const html = render({ ...base(), link: "https://example.com", linkType: "url", linkTarget: "_blank" });
    expect(html).toMatch(/^<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer"/);
    expect(html).toContain("<div id=");
    expect(html.trim().endsWith("</a>")).toBe(true);
  });

  it("非白名单 scheme（javascript:）：诚实落 <div>，不造假 href", () => {
    const html = render({ ...base(), link: "javascript:alert(1)", linkType: "url" });
    expect(html).not.toContain("<a ");
  });

  it("page 链接：走 resolveMenuLink 单源（发布态 hash href；预览态委托 data-view-link，与 card 家族同契约）", () => {
    const published = render({ ...base(), link: "view_projects", linkType: "page" });
    expect(published).toMatch(/^<a href="#view_projects"/);
    expect(published).not.toContain("data-view-link");
    // 预览态：data-view-link 交给发布端运行时按 id 切视图
    const fn = getCodegen("text")!;
    const comp: SceneComponent = {
      id: "t1", type: "text", name: "文本",
      transform: createDefaultTransform({ x: 0, y: 0, width: 860, height: 105 }),
      layerId: "l1", zIndex: 0, locked: false, visible: true,
      config: { ...base(), link: "view_projects", linkType: "page" },
      children: [], parentId: null,
    };
    const previewHtml = fn(comp, { pageScripts: [], pageStyles: [], preview: true } as never) ?? "";
    expect(previewHtml).toMatch(/^<a href="#view_projects" data-view-link="view_projects"/);
  });

  it("脏 page id（带引号）：拒绝产 <a>，不破属性边界", () => {
    const html = render({ ...base(), link: 'view" onmouseover="bad', linkType: "page" });
    expect(html).not.toContain("<a ");
  });

  it("两端同源：编辑端走 cardLinkEditorProps，发布端走 resolveCardLink", () => {
    const rendererSrc = readFileSync(
      resolve(process.cwd(), "src/editor/renderers/TextRenderer/TextRenderer.tsx"),
      "utf8",
    );
    expect(rendererSrc).toContain("cardLinkEditorProps");
    expect(rendererSrc).toContain("normalizeCardLink(config)");
    const codegenSrc = readFileSync(resolve(process.cwd(), "src/codegen/components/text.ts"), "utf8");
    expect(codegenSrc).toContain("resolveCardLink(c, ctx.scene?.views ?? [], !!ctx.preview)");
  });

  it("注册表：四键进 configSchema（交互组），Agent 契约可见", () => {
    const src = readFileSync(resolve(process.cwd(), "src/editor/registerBasicComponents/text.ts"), "utf8");
    // i18n 后组名走 editor:text.group_交互_1 词表键（zh 值仍为「交互」）
    expect(src).toContain('cardLinkFieldsWithGroup(i18n.t("editor:text.group_交互_1"))');
    expect(src).toContain("...DEFAULT_CARD_LINK");
  });
});
