import { describe, it, expect } from "vitest";
import type { SceneView } from "../../../types/scene";
import type { SceneComponent } from "../../../types/editor";
import { promoteDetailCtaToCard } from "../materialize";

// 构造一个最小可编译的 SceneComponent（字段按 SceneComponent 必填项补全，children 为 ID 字符串数组）
function comp(c: Partial<SceneComponent> & { id: string; type: string; config?: Record<string, unknown> }): SceneComponent {
  return {
    id: c.id,
    type: c.type,
    name: c.name ?? c.id,
    transform: c.transform ?? ({ x: 0, y: 0, width: 10, height: 10, scale: { x: 1, y: 1 } } as never),
    layerId: c.layerId ?? "l1",
    zIndex: c.zIndex ?? 1,
    locked: c.locked ?? false,
    visible: c.visible ?? true,
    config: c.config ?? {},
    ...(c.children ? { children: c.children } : {}),
    ...(c.parentId !== undefined ? { parentId: c.parentId } : {}),
    ...(c.metadata ? { metadata: c.metadata } : {}),
  };
}

function view(id: string, components: SceneComponent[]): SceneView {
  return {
    id,
    name: id,
    path: "/",
    components,
    layers: [],
    canvasConfig: {} as never,
  };
}

describe("promoteDetailCtaToCard", () => {
  it("列表卡（container）指向已采详情视图时，承接其 store-host 外链", () => {
    const views: SceneView[] = [
      view("view_projects", [
        comp({ id: "card_terminal", type: "container", config: { link: "view_en-projects-terminal", linkType: "page", sourceUrl: "/en/projects/terminal" } }),
        comp({ id: "card_snap", type: "container", config: { link: "view_en-projects-snap-craft", linkType: "page", sourceUrl: "/en/projects/snap-craft" } }),
      ]),
      view("view_en-projects-terminal", [
        comp({ id: "cta_store", type: "link-button", config: { link: "https://apps.microsoft.com/detail/9NN9316C8F8K", linkType: "url", sourceUrl: "https://apps.microsoft.com/detail/9NN9316C8F8K" } }),
        comp({ id: "cta_github", type: "link-button", config: { link: "https://github.com/burrs2916/biosphere-terminal-app", linkType: "url", sourceUrl: "https://github.com/burrs2916/biosphere-terminal-app" } }),
      ]),
      view("view_en-projects-snap-craft", [
        comp({ id: "cta_store2", type: "link-button", config: { link: "https://apps.microsoft.com/detail/9NW4XBK1G0B5", linkType: "url", sourceUrl: "https://apps.microsoft.com/detail/9NW4XBK1G0B5" } }),
      ]),
    ];

    promoteDetailCtaToCard(views);

    const terminal = views[0].components.find((c) => c.id === "card_terminal")!;
    expect(terminal.config.link).toBe("https://apps.microsoft.com/detail/9NN9316C8F8K");
    expect(terminal.config.linkType).toBe("url");
    expect(terminal.config.sourceUrl).toBe("https://apps.microsoft.com/detail/9NN9316C8F8K");

    const snap = views[0].components.find((c) => c.id === "card_snap")!;
    expect(snap.config.link).toBe("https://apps.microsoft.com/detail/9NW4XBK1G0B5");
    expect(snap.config.linkType).toBe("url");
  });

  it("详情视图未采（不在 views 中）时不承接，列表卡保持指向详情视图", () => {
    const views: SceneView[] = [
      view("view_projects", [
        comp({ id: "card_terminal", type: "container", config: { link: "view_en-projects-terminal", linkType: "page", sourceUrl: "/en/projects/terminal" } }),
      ]),
      // 没有 view_en-projects-terminal —— 详情页 skipped 未采
    ];

    promoteDetailCtaToCard(views);

    const terminal = views[0].components.find((c) => c.id === "card_terminal")!;
    expect(terminal.config.link).toBe("view_en-projects-terminal");
    expect(terminal.config.linkType).toBe("page");
  });

  it("详情视图只有非 store 外链（仅 GitHub）时不承接，避免误猜", () => {
    const views: SceneView[] = [
      view("view_projects", [
        comp({ id: "card_x", type: "container", config: { link: "view_detail", linkType: "page", sourceUrl: "/detail" } }),
      ]),
      view("view_detail", [
        comp({ id: "cta_github", type: "link-button", config: { link: "https://github.com/burrs2916/x", linkType: "url", sourceUrl: "https://github.com/burrs2916/x" } }),
      ]),
    ];

    promoteDetailCtaToCard(views);

    const card = views[0].components.find((c) => c.id === "card_x")!;
    expect(card.config.link).toBe("view_detail");
    expect(card.config.linkType).toBe("page");
  });

  it("card 类型同样承接；link-button 自身不被当作卡壳处理", () => {
    const views: SceneView[] = [
      view("view_list", [
        comp({ id: "card_a", type: "card", config: { link: "view_detail", linkType: "page", sourceUrl: "/detail" } }),
        comp({ id: "not_a_card", type: "link-button", config: { link: "view_detail", linkType: "page", sourceUrl: "/detail" } }),
      ]),
      view("view_detail", [
        comp({ id: "cta_store", type: "link-button", config: { link: "https://apps.microsoft.com/detail/XXXX", linkType: "url", sourceUrl: "https://apps.microsoft.com/detail/XXXX" } }),
      ]),
    ];

    promoteDetailCtaToCard(views);

    const card = views[0].components.find((c) => c.id === "card_a")!;
    expect(card.config.link).toBe("https://apps.microsoft.com/detail/XXXX");
    const notCard = views[0].components.find((c) => c.id === "not_a_card")!;
    expect(notCard.config.link).toBe("view_detail"); // link-button 自身不应被承接改写
  });
});
