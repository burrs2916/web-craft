import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { registerBuiltinComponents } from "../../editor/registry";
import { resolveComponentConfig } from "../../editor/data/resolveComponentConfig";
import { normalizeCardLink } from "../../editor/data/cardLink";
import { authGuardCodegen } from "../components/auth/authGuard";
import { navbarHorizontalCodegen } from "../components/layout/navbarHorizontal";

const src = (rel: string): string =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

function minimalComponent(type: string, config: Record<string, unknown>): never {
  return {
    id: `${type}-audit`,
    type,
    name: type,
    config,
    transform: { x: 0, y: 0, width: 400, height: 200 },
    layerId: "layer-audit",
    visible: true,
    locked: false,
    zIndex: 1,
    children: [],
  } as never;
}

function codegenCtx(): never {
  return {
    pageScripts: [],
    childrenByParent: new Map(),
    scene: { views: [] },
    preview: false,
  } as never;
}

beforeAll(() => {
  registerBuiltinComponents();
});

describe("resolved component config — single read-side truth", () => {
  it("fills sparse site-footer peek config with registered defaults", () => {
    const resolved = resolveComponentConfig("site-footer", { reveal: "hover" });
    expect(resolved.peekMode).toBe("copyright");
    expect(resolved.peekLinkIndex).toBe(0);
    expect(resolved.peekAlign).toBe("center");
    expect(resolved.brand).toBe("站点品牌");
  });

  it("returns registered default for missing auth-guard showLoginButton", () => {
    expect(resolveComponentConfig("auth-guard", {}).showLoginButton).toBe(true);
    expect(resolveComponentConfig("auth-guard", { showLoginButton: false }).showLoginButton).toBe(false);
  });

  it("resolves number defaults even when the panel input would display 0", () => {
    expect(resolveComponentConfig("progress", {}).value).toBe(60);
  });

  it("normalizes link four-key defaults for image/icon/icon-button", () => {
    for (const type of ["image", "icon", "icon-button"]) {
      const link = normalizeCardLink(resolveComponentConfig(type, {}));
      expect(link.linkType, type).toBe("url");
      expect(link.linkTarget, type).toBe(type === "image" ? "_self" : "_blank");
      expect(link.sourceUrl, type).toBe("");
    }
  });

  it("keeps explicit null only where a field declares null as a valid option/default", () => {
    const resolved = resolveComponentConfig("image", { authEnabled: null, source: null });
    expect(resolved.authEnabled).toBeNull();
    // source has an empty-string default, so null is an unset marker, not a value.
    expect(resolved.source).toBe("");
  });

  it("preserves unknown/plugin keys", () => {
    expect(resolveComponentConfig("image", { customPluginKey: 42 }).customPluginKey).toBe(42);
  });

  it("does not pin navbar highlight mode to static when the config omits it", () => {
    const resolved = resolveComponentConfig("navbar-horizontal", {
      menuItems: JSON.stringify([
        { label: "首页", href: "view_home", linkType: "page" },
        { label: "项目", href: "view_projects", linkType: "page" },
      ]),
    });
    expect(resolved.activeMode).toBeUndefined();
  });
});

describe("auth-guard published output uses the same default as canvas", () => {
  it("emits the login button when showLoginButton is missing", () => {
    const html = authGuardCodegen(minimalComponent("auth-guard", {}), codegenCtx());
    expect(html).toContain("去登录");
  });

  it("omits the login button only on explicit false", () => {
    const html = authGuardCodegen(
      minimalComponent("auth-guard", { showLoginButton: false }),
      codegenCtx(),
    );
    expect(html).not.toContain("去登录");
  });
});

describe("navbar route highlight follows the current view", () => {
  const menuItems = JSON.stringify([
    { label: "首页", href: "view_home", linkType: "page" },
    { label: "项目", href: "view_projects", linkType: "page" },
  ]);

  it("highlights the menu item matching ctx.view.id, not always the first item", () => {
    const html = navbarHorizontalCodegen(
      minimalComponent("navbar-horizontal", { menuItems }),
      {
        view: { id: "view_projects" },
        scene: { views: [{ id: "view_home" }, { id: "view_projects" }] },
        pageScripts: [],
        childrenByParent: new Map(),
        preview: true,
      } as never,
    );
    const activeIdx = html.indexOf("wc-nav-active");
    expect(activeIdx).toBeGreaterThan(-1);
    expect(html.slice(activeIdx, activeIdx + 1200)).toContain("项目");
  });
});

describe("all read paths are wired to the resolved config", () => {
  it("property panel, canvas, codegen and Agent API reference the resolver", () => {
    expect(src("../../editor/panels/EditorPropertyPanel/ComponentConfigPanel.tsx"))
      .toContain("resolveComponentConfigForDefinition");
    expect(src("../../editor/canvas/EditorCanvasComponent.tsx"))
      .toContain("resolveComponentConfig(component.type");
    expect(src("../../codegen/engine.ts")).toContain("resolveComponentConfig(component.type");
    expect(src("../../canvasops/realCtx.ts")).toContain("resolvedConfig: resolveComponentConfig");
    expect(src("../../canvasops/executor.ts")).toContain("out.resolvedConfig = resolveComponentConfig");
  });

  it("image/icon/icon-button editor renderers use the shared card-link props", () => {
    for (const file of ["ImageRenderer.tsx", "IconRenderer.tsx", "IconButtonRenderer.tsx"]) {
      expect(src(`../../editor/renderers/${file}`)).toContain("cardLinkEditorProps");
    }
  });
});
