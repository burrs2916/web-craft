import { describe, it, expect, beforeAll } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { componentRegistry } from "../../editor/registryCore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import { resolveLinkButtonLook, linkButtonHoverCss } from "../../editor/renderers/linkButtonShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 107 · link-button 契约锁（内容站桥接第一词）。
 * 病根回顾：参考站每页 2~7 个 `<a class="btn">`，Mapper 的 cta/hero 白名单没有可点的件，
 * 链接被拍平成灰字（旧 roleRules："link-target-unmapped …需人工绑定"）。
 * 本锁四层：注册在位 / 链接契约（照 image 先例逐字同名）/ 三处同构（共用裁决）/ Mapper 并词。
 */

initBuiltinCodegens();
beforeAll(() => registerBasicComponents());

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "lb1",
    type: "link-button",
    name: "链接按钮",
    transform: createDefaultTransform({ x: 0, y: 0, width: 168, height: 48 }),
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
  const fn = getCodegen("link-button");
  expect(fn, "缺少 link-button 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

/** 带场景上下文的渲染（page 链接需要 views 表解析发布文件名） */
function renderInScene(config: Record<string, unknown>, extraCtx: Record<string, unknown>): string {
  const fn = getCodegen("link-button");
  expect(fn, "缺少 link-button 的 codegen").toBeTruthy();
  return fn!(comp(config), { pageScripts: [], pageStyles: [], ...extraCtx } as never) ?? "";
}

const base = () => ({ ...((componentRegistry.get("link-button")!.defaultConfig ?? {}) as Record<string, unknown>) });

describe("link-button：注册与链接契约", () => {
  it("注册在位；链接字段与 image 逐字同契约（link/linkTarget），AI 学一次全站通用", () => {
    const def = componentRegistry.get("link-button");
    expect(def, "link-button 未注册").toBeTruthy();
    const keys = (def!.configSchema ?? []).map((f) => f.key);
    expect(keys).toContain("link");
    expect(keys).toContain("linkTarget");
    // image 先例同键名
    const imgKeys = (componentRegistry.get("image")!.configSchema ?? []).map((f) => f.key);
    expect(imgKeys).toContain("link");
    expect(imgKeys).toContain("linkTarget");
  });

  it("defaultConfig 的键都在 schema 内（闸门 config∈schema 的前提）", () => {
    const def = componentRegistry.get("link-button")!;
    const keys = new Set((def.configSchema ?? []).map((f) => f.key));
    for (const k of Object.keys(def.defaultConfig ?? {})) {
      expect(keys.has(k), `defaultConfig 键 ${k} 不在 configSchema`).toBe(true);
    }
  });
});

describe("link-button：发布出码", () => {
  it("有链接 ⇒ <a href>；新窗口带 target+rel=noopener（安全词不许省）", () => {
    const html = render({ ...base(), link: "/projects", linkTarget: "_blank" });
    expect(html).toContain('href="/projects"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("noopener noreferrer");
  });

  it("无链接 ⇒ 诚实渲染 span，绝不造假 href", () => {
    const html = render({ ...base(), link: "" });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
  });

  it("渐变底 = 参考站 CTA 形态（linear-gradient 带方向与双色）", () => {
    const html = render({ ...base(), gradientEnabled: true, gradientFrom: "#fbbf24", gradientTo: "#ef9f27" });
    expect(html).toContain("linear-gradient(135deg, #fbbf24, #ef9f27)");
  });

  it("hover=none 不出 <style>；liftGlow 出类规则（transform+box-shadow，不写 inline）", () => {
    expect(render({ ...base(), hoverEffect: "none" })).not.toContain("<style>");
    const html = render({ ...base(), hoverEffect: "liftGlow" });
    expect(html).toContain("<style>");
    expect(html).toContain(":hover");
    expect(html).toContain("translateY(-2px)");
    expect(html).toContain("box-shadow");
  });

  it("文字转义：按钮文本带尖括号不炸结构", () => {
    const html = render({ ...base(), text: "<script>x</script>" });
    expect(html).not.toContain("<script>x");
  });

  it("page 链接（站内视图）：发布态解析为视图文件链接（与导航栏 resolveMenuLink 同口径）", () => {
    const html = renderInScene(
      { ...base(), link: "view_pricing", linkType: "page" },
      { preview: false, scene: { views: [{ id: "view_home", name: "首页", path: "/" }, { id: "view_pricing", name: "定价", path: "/pricing" }] } },
    );
    expect(html).toContain('href="pricing.html"');
    expect(html).not.toContain("data-view-link");
  });

  it("page 链接：预览态烘 data-view-link + #href（运行时代为切视图，导航栏同款）", () => {
    const html = renderInScene(
      { ...base(), link: "view_pricing", linkType: "page" },
      { preview: true, scene: { views: [{ id: "view_pricing", name: "定价", path: "/pricing" }] } },
    );
    expect(html).toContain('data-view-link="view_pricing"');
    expect(html).toContain('href="#view_pricing"');
  });

  it("page 链接但 views 表无此视图 → href=\"#\"（viewPageHref 安全兜底，与导航栏逐字同口径）", () => {
    const html = renderInScene(
      { ...base(), link: "view_ghost", linkType: "page" },
      { preview: false, scene: { views: [{ id: "view_home", name: "首页", path: "/" }] } },
    );
    expect(html).toContain('href="#"');
    expect(html).not.toContain("view_ghost.html");
  });

  it("反推 page 链接带 sourceUrl 且目标视图缺失 → 回退源站 URL + data-wc-missing-view（不再死链）", () => {
    const html = renderInScene(
      { ...base(), link: "view_en-projects", linkType: "page", sourceUrl: "/en/projects" },
      { preview: false, scene: { views: [{ id: "view_en", name: "首页", path: "/en/" }] } },
    );
    expect(html).toContain('href="/en/projects"');
    expect(html).toContain('data-wc-missing-view="view_en-projects"');
    expect(html).not.toContain('href="#"');
  });

  it("目标视图已生成 → sourceUrl 不生效，仍按视图文件名出码（多页采集后零漂移）", () => {
    const html = renderInScene(
      { ...base(), link: "view_pricing", linkType: "page", sourceUrl: "/pricing" },
      { preview: false, scene: { views: [{ id: "view_home", name: "首页", path: "/" }, { id: "view_pricing", name: "定价", path: "/pricing" }] } },
    );
    expect(html).toContain('href="pricing.html"');
    expect(html).not.toContain("data-wc-missing-view");
  });

  it("无 sourceUrl 的手工件且视图缺失 → 维持历史 href=\"#\" 兜底（零漂移）", () => {
    const html = renderInScene(
      { ...base(), link: "view_ghost", linkType: "page", sourceUrl: "" },
      { preview: false, scene: { views: [{ id: "view_home", name: "首页", path: "/" }] } },
    );
    expect(html).toContain('href="#"');
    expect(html).not.toContain("data-wc-missing-view");
  });

  it("anchor 链接 → #href + data-anchor（锚点滚动，导航栏同款）", () => {
    const html = render({ ...base(), link: "section-2", linkType: "anchor" });
    expect(html).toContain('href="#section-2"');
    expect(html).toContain('data-anchor="section-2"');
    expect(html).not.toContain('target="_blank"');
  });

  it("缺省 linkType = url：老产物零漂移（同配置渲染与扩展前同形）", () => {
    const html = render({ ...base(), link: "/projects", linkTarget: "_blank" });
    expect(html).toContain('href="/projects"');
    expect(html).not.toContain("data-view-link");
    expect(html).not.toContain("data-anchor");
  });
});

describe("link-button：三处同构单一事实源", () => {
  it("裁决函数就是渲染器/codegen 共用的那个（secondary 预设色三处一致）", () => {
    const look = resolveLinkButtonLook({ variant: "secondary" });
    expect(look.background).toBe("rgba(59,130,255,0.14)");
    const html = render({ ...base(), variant: "secondary" });
    expect(html).toContain(look.background);
    expect(html).toContain(look.color);
  });

  it("hoverCss 纯函数：none 为空串，glow 不含 transform", () => {
    expect(linkButtonHoverCss("u1", "none")).toBe("");
    const glow = linkButtonHoverCss("u1", "glow");
    expect(glow).toContain(".u1:hover");
    expect(glow).not.toContain("translateY");
  });

  it("hover 换色：none+色 = 纯换色无位移无辉光；与 effect 正交；三色独立；老调用零漂移", () => {
    // 老调用（只传 effect）逐字不变
    expect(linkButtonHoverCss("u1", "liftGlow")).toBe(
      ".u1{transition:transform .25s ease, box-shadow .25s ease}.u1:hover{transform:translateY(-2px);box-shadow:0 8px 24px rgba(0,0,0,0.35);}",
    );
    // 纯换色：none + 只有背景色 → 无 transform / 无 glow
    const bgOnly = linkButtonHoverCss("u1", "none", { hoverBg: "#fbbf24" });
    expect(bgOnly).toContain(".u1:hover{");
    expect(bgOnly).toContain("background:#fbbf24;");
    expect(bgOnly).not.toContain("translateY");
    expect(bgOnly).not.toContain("box-shadow:0 8px");
    // 三色齐发：描边/文字各有独立声明
    const all = linkButtonHoverCss("u1", "none", {
      hoverBg: "#111", hoverBorderColor: "#ef9f27", hoverColor: "#fff",
    });
    expect(all).toContain("background:#111;");
    expect(all).toContain("border-color:#ef9f27;");
    expect(all).toContain("color:#fff;");
    // 正交：liftGlow + 换色 = 位移/辉光/换色同时在，且过渡含色彩
    const both = linkButtonHoverCss("u1", "liftGlow", { hoverBg: "#222" });
    expect(both).toContain("translateY");
    expect(both).toContain("background:#222;");
    expect(both).toContain("background .25s ease");
    // none 且无色 = 空串，不产空规则
    expect(linkButtonHoverCss("u1", "none")).toBe("");
  });

  it("codegen 端到端：hover 换色写进 <style> 类规则，不写 inline", () => {
    const html = render({
      ...base(), hoverEffect: "none", hoverBgColor: "#fbbf24", hoverTextColor: "#1a1a2e",
    });
    expect(html).toContain("<style>");
    expect(html).toContain("background:#fbbf24;");
    expect(html).toContain("color:#1a1a2e;");
    expect(html).not.toContain("translateY");
    // 换色只在类规则里，不污染 inline style
    expect(html).not.toMatch(/style="[^"]*background:#fbbf24/);
  });
});

describe("link-button：Mapper 词表并白（拆墙的桥枕）", () => {
  it("hero/cta/footer 角色白名单已含 link-button", () => {
    expect(ROLE_HINT_TYPES.hero).toContain("link-button");
    expect(ROLE_HINT_TYPES.cta).toContain("link-button");
    expect(ROLE_HINT_TYPES.footer).toContain("link-button");
  });
});
