/**
 * 2026-11-15 第三轮 → 2026-11-16 修正：商城链接与 CTA 的「场景 → 出码」回归锁。
 *
 * 为什么改写：旧版直接读工作目录 `.webcraft/scene.json`，断言里面必须有两个带外链的
 * card 与 4 枚 CTA。但 scene.json 只是**单向磁盘投影**，应用每次重新发布都会合法覆盖它，
 * 于是这个断言在用户正常操作后必然变红 —— 这不是产品回归，是把快照当真相源的过期断言。
 *
 * 现在的口径：
 *   - 本文件只锁「场景（内存 DSL） → generateHTML → combinePreviewPages」这条可复现链路；
 *     场景自带两卡 + 4 枚嵌套 CTA，不依赖任何外部目录 / 运行中的应用。
 *   - 工作目录真实 preview.html 的效果验证属于黑盒流程：经 `POST /canvas-ops` 写入应用内
 *     真相源，再 `preview_open` 重新出码并截图，不靠手改磁盘产物假装达成。
 *   - CTA 是 card 的**子组件**（parentId），不是顶层兄弟件：这正是 2026-11-16 修好的那条链路。
 */
import { beforeAll, describe, expect, it } from "vitest";

import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import { combinePreviewPages } from "../../services/codegenService";
import { registerBuiltinComponents } from "../../editor/registry";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform, type SceneComponent } from "../../types/editor";
import type { SceneDSL, SceneView } from "../../types/scene";

initBuiltinCodegens();
beforeAll(() => {
  registerBuiltinComponents();
}, 30000);

const STORE_URLS = [
  "https://apps.microsoft.com/detail/9NN9316C8F8K",
  "https://apps.microsoft.com/detail/9NW4XBK1G0B5",
] as const;
const GITHUB_URL = "https://github.com/burrs2916/biosphere-terminal-app";

function comp(over: Partial<SceneComponent> & { id: string; type: string }): SceneComponent {
  return {
    name: over.id,
    transform: createDefaultTransform({ x: 0, y: 0, width: 320, height: 360 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: {},
    children: [],
    parentId: null,
    ...over,
  } as SceneComponent;
}

function cta(id: string, parentId: string, text: string, link: string, y: number): SceneComponent {
  return comp({
    id,
    type: "link-button",
    parentId,
    transform: createDefaultTransform({ x: 16, y, width: 168, height: 44 }),
    config: {
      text,
      link,
      linkType: "url",
      linkTarget: "_blank",
      gradientEnabled: true,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "135deg",
    },
  });
}

function buildScene(): SceneDSL {
  const cards: SceneComponent[] = STORE_URLS.map((url, i) => comp({
    id: `card_${i}`,
    type: "card",
    transform: createDefaultTransform({ x: 40 + i * 360, y: 120, width: 320, height: 360 }),
    config: {
      title: i === 0 ? "Biosphere Terminal" : "SnapCraft",
      subtitle: "现已提供 · Microsoft Store",
      content: "远程桌面与 AI 接管 / macOS 截屏工具",
      link: url,
      linkType: "url",
      linkTarget: "_blank",
    },
    children: [`cta_store_${i}`, `cta_github_${i}`],
  }));
  const ctas: SceneComponent[] = STORE_URLS.flatMap((url, i) => [
    cta(`cta_store_${i}`, `card_${i}`, "⬇️ 在商店下载", url, 280),
    cta(`cta_github_${i}`, `card_${i}`, "⭐ GitHub", GITHUB_URL, 330),
  ]);
  const home = comp({
    id: "home_title", type: "text", config: { content: "个人项目集合" },
    transform: createDefaultTransform({ x: 40, y: 40, width: 600, height: 60 }),
  });
  const layer = {
    id: "l1", name: "Layer", type: "layer" as const, parentId: null, isDefault: true,
    children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
  };
  const view = (id: string, name: string, components: SceneComponent[]): SceneView => ({
    id, name, layers: [layer], components,
  } as SceneView);
  return {
    id: "store-cards-fix",
    name: "Store Cards",
    status: "draft",
    tags: [],
    metadata: {},
    createdAt: 0,
    updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1200, height: 800 },
    views: [
      view("view_home", "首页", [home]),
      view("view_projects", "项目", [...cards, ...ctas]),
      view("view_live", "动态", []),
    ],
    activeViewId: "view_projects",
  } as SceneDSL;
}

describe("场景 → 预览产物 · 商城链接与嵌套 CTA", () => {
  const scene = buildScene();

  it("场景自带两张三键整卡外链与 4 枚嵌套 CTA", () => {
    const project = (scene.views ?? []).find((v) => v.id === "view_projects")!;
    const cards = (project.components ?? []).filter((c) => c.type === "card");
    const ctas = (project.components ?? []).filter((c) => c.id.startsWith("cta_"));
    expect(cards).toHaveLength(2);
    expect(ctas).toHaveLength(4);
    for (const [i, card] of cards.entries()) {
      expect(card.config.link).toBe(STORE_URLS[i]);
      expect(card.config.linkType).toBe("url");
      expect(card.config.linkTarget).toBe("_blank");
      expect(card.config.subtitle).toContain("Microsoft Store");
    }
    for (const c of ctas) {
      expect(c.parentId).toMatch(/^card_[01]$/);
      expect(c.type).toBe("link-button");
      expect(c.config.linkType).toBe("url");
      expect(c.config.linkTarget).toBe("_blank");
      expect(String(c.config.link)).toMatch(/^https:\/\//);
    }
  });

  it("重新出码的 preview.html：整卡外链 + 4 枚 CTA + 金色主题 + 零死链", () => {
    const pages = generateHTML(scene, { framework: "static-html", preview: true });
    const html = combinePreviewPages(pages).html;

    for (const url of STORE_URLS) expect(html, `缺整卡外链 ${url}`).toContain(`href="${url}"`);
    expect(html).toContain(`href="${GITHUB_URL}"`);
    expect(html).toContain("⬇️ 在商店下载");
    expect(html).toContain("⭐ GitHub");
    expect(html).toContain("现已提供 · Microsoft Store");
    expect(html).toContain("linear-gradient(135deg, #fbbf24, #ef9f27)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("<!DOCTYPE html>");
    // 三个视图都得在，首页内容不能被重出码弄丢
    for (const v of scene.views ?? []) expect(html).toContain(`data-view-id="${v.id}"`);
    expect(html).toContain("个人项目集合");
    // 4 枚 CTA 都必须真的进产物（此前 card 不消费 childrenByParent ⇒ 全丢）
    for (const c of (scene.views ?? []).find((v) => v.id === "view_projects")!.components ?? []) {
      if (c.id.startsWith("cta_")) expect(html).toContain(`data-component-id="${c.id}"`);
    }
    // 无 href="#" 死链
    expect(html).not.toContain('href="#"');
  });

  it("视图切换后派发 resize 触发内容自适应高度重算（编辑区/预览 footer 一致，2026-11-20）", () => {
    const html = combinePreviewPages(generateHTML(scene, { framework: "static-html", preview: true })).html;

    // switchTo 必须在改完 display 后派发 resize —— 隐藏视图初始 display:none 被 fit 守卫跳过，
    // 切页若只改 display（style 属性变更，不触发 childList/subtree 或 resize），fit 不重跑，
    // .page 高度塌陷 → 贴底 footer 不可见（编辑区有、预览无）。dispatch resize 复用 fit 已挂的
    // resize→schedule→rAF 链路，通用覆盖所有依赖内容自适应高度的组件。
    expect(html).toContain("window.dispatchEvent(new Event('resize'))");
    // 派发必须紧随 display 切换、且在 switchTo 函数体内（three 个切页入口 click/hashchange/initialHash 共用）
    expect(html).toMatch(
      /function switchTo\(targetId\)\{views\.forEach\(function\(v\)\{v\.style\.display=[^}]+\}\);try\{window\.dispatchEvent\(new Event\('resize'\)\)\}catch\(e\)\{\}\}/,
    );
  });
});
