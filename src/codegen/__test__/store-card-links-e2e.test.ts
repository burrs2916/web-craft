/**
 * 2026-11-15 实测：把参考项目里两个商城商品卡的外链真正「放上去」，看发布效果。
 *
 * 背景：`/Volumes/HPFX900固态盘/web_test/.webcraft/scene.json` 的「项目」视图里
 * 有两个 `card`（💻 Biosphere Terminal / 📸 SnapCraft），config 里连 `link` 键都没有，
 * 于是整卡不可点。参考项目 `src/lib/projects.ts` 里两条 Microsoft Store 链接是业务目标。
 *
 * 本文件锁的是「外部 Agent 的一次动作 → 发布端真实效果」全链路，不是纯函数单测：
 *   ① `component_field_set` 不传 path 必须被拒（顶层标量链接不能走逐项写动作）；
 *   ② `component_config_set {id, patch}` 经真实 config 键闸门把四键写进两个 card；
 *   ③ 真实 `generateHTML(..., framework:'static-html', preview:false)` 出两个外链 `<a>`，
 *      带 `_blank` + `rel=noopener noreferrer`，不发 `href="#"` 死链；
 *   ④ `GEN_STORE_HTML=1` 时把发布页写到 /tmp/webcraft-store-cards/index.html 供 headless 截图。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import {
  executeCanvasOps,
  type OpsComponent,
  type OpsCtx,
  type OpsRegistryDef,
} from "../../canvasops/executor";
import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import { registerBuiltinComponents, componentRegistry } from "../../editor/registry";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";

initBuiltinCodegens();
beforeAll(() => {
  registerBuiltinComponents();
}, 30000);

/** 参考项目 src/lib/projects.ts 里的两条真实商城链接（业务目标，不是编的示例）。 */
const STORE_CARDS = [
  {
    id: "comp_1794124059470_xgcr6s",
    title: "💻  Biosphere Terminal",
    subtitle: "在 Microsoft Store 获取",
    content: "集成 AI 助手的下一代终端，支持 SSH/SFTP、VNC 远程桌面与 AI 笔记本。",
    url: "https://apps.microsoft.com/detail/9NN9316C8F8K",
  },
  {
    id: "comp_1794124059580_mmouia",
    title: "📸  SnapCraft",
    subtitle: "在 Microsoft Store 获取",
    content: "精准截图工具，随手截取、标注与分享，本地处理不上传。",
    url: "https://apps.microsoft.com/detail/9NW4XBK1G0B5",
  },
] as const;

function cardComponent(card: (typeof STORE_CARDS)[number], x: number): OpsComponent {
  return {
    id: card.id,
    type: "card",
    name: card.title,
    transform: createDefaultTransform({ x, y: 180, width: 520, height: 260 }) as OpsComponent["transform"],
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: { title: card.title, subtitle: card.subtitle, content: card.content },
    children: [],
    parentId: null,
  };
}

function registryDef(): OpsRegistryDef {
  const def = componentRegistry.get("card");
  expect(def, "card 未注册").toBeTruthy();
  return {
    type: "card",
    name: def!.name,
    defaultConfig: def!.defaultConfig ?? {},
    configSchema: (def!.configSchema ?? []) as unknown as OpsRegistryDef["configSchema"],
  };
}

function makeCtx(components: OpsComponent[]): OpsCtx {
  const byId = new Map(components.map((c) => [c.id, c]));
  const def = registryDef();
  return {
    isReady: () => true,
    sceneMeta: () => ({ sceneId: "s1", activeViewId: "view_projects", activeBreakpoint: "desktop" }),
    listComponents: () => components,
    getComponent: (id: string) => byId.get(id),
    layers: () => [],
    registryGet: (type: string) => (type === "card" ? def : undefined),
    patchConfig: (id: string, patch: { set?: Record<string, unknown>; remove?: string[] }) => {
      const c = byId.get(id);
      if (!c) return;
      for (const [k, v] of Object.entries(patch.set ?? {})) c.config[k] = v;
      for (const k of patch.remove ?? []) delete c.config[k];
    },
    catalog: () => [],
  } as unknown as OpsCtx;
}

function call(ctx: OpsCtx, action: string, args: Record<string, unknown>): Record<string, unknown> {
  return executeCanvasOps({ requestId: "r1", action, args } as never, ctx) as unknown as Record<string, unknown>;
}

describe("商城商品卡外链 · 外部 Agent 动作 → 发布端效果", () => {
  it("顶层 link 用 component_field_set 不传 path 会被明确拒绝（不能混用动作）", () => {
    const comps = [cardComponent(STORE_CARDS[0], 80)];
    const ctx = makeCtx(comps);
    const reply = call(ctx, "component_field_set", {
      id: STORE_CARDS[0].id,
      field: "link",
      value: STORE_CARDS[0].url,
    });
    expect(reply.ok).toBe(false);
    expect(JSON.stringify(reply)).toContain("WC_CANVAS_BAD_ARGS");
    expect(comps[0].config.link).toBeUndefined();
  });

  it("component_config_set 把四键写进两个 card，闸门零丢弃", () => {
    const comps = STORE_CARDS.map((c, i) => cardComponent(c, 80 + i * 560));
    const ctx = makeCtx(comps);
    for (const card of STORE_CARDS) {
      const reply = call(ctx, "component_config_set", {
        id: card.id,
        patch: {
          link: card.url,
          linkType: "url",
          linkTarget: "_blank",
          sourceUrl: card.url,
        },
      });
      expect(reply.ok, `${card.title} 写入被拒`).toBe(true);
      const data = reply.data as { droppedKeys?: unknown[]; unvalidatedKeys?: unknown[] };
      expect(data.droppedKeys ?? [], `${card.title} 有键被丢弃`).toEqual([]);
      expect(data.unvalidatedKeys ?? [], `${card.title} 有键未经裁决`).toEqual([]);
    }
    for (const [i, c] of comps.entries()) {
      expect(c.config.link).toBe(STORE_CARDS[i].url);
      expect(c.config.linkType).toBe("url");
      expect(c.config.linkTarget).toBe("_blank");
    }
  });

  it("真实 generateHTML 发布态：两张卡都是可点外链 <a>，_blank 带 rel，零死链", () => {
    const comps = STORE_CARDS.map((c, i) => cardComponent(c, 80 + i * 560));
    const ctx = makeCtx(comps);
    for (const card of STORE_CARDS) {
      expect(call(ctx, "component_config_set", {
        id: card.id,
        patch: { link: card.url, linkType: "url", linkTarget: "_blank", sourceUrl: card.url },
      }).ok).toBe(true);
    }

    const layer = {
      id: "l1", name: "主图层", type: "layer" as const, parentId: null, isDefault: true,
      children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
    };
    const scene: SceneDSL = {
      id: "store-cards-e2e", name: "项目", status: "draft", tags: [],
      metadata: {}, createdAt: 0, updatedAt: 0,
      canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1440, height: 900 },
      views: [{
        id: "view_projects", name: "项目", path: "/zh/projects",
        layers: [layer],
        components: comps as unknown as SceneComponent[],
      }],
      activeViewId: "view_projects",
    };
    const html = generateHTML(scene, { framework: "static-html", preview: false })[0].html;

    for (const card of STORE_CARDS) {
      expect(html, `${card.title} 缺外链`).toContain(`href="${card.url}"`);
      expect(html).toContain(card.title);
    }
    expect(html.match(/href="https:\/\/apps\.microsoft\.com\/detail\//g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('href="#"');
    expect(html).not.toContain("data-view-link");

    if (process.env.GEN_STORE_HTML === "1") {
      const dir = "/tmp/webcraft-store-cards";
      mkdirSync(dir, { recursive: true });
      writeFileSync(resolve(dir, "index.html"), html, "utf8");
    }
  });
});
