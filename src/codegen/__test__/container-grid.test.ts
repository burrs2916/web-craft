/**
 * container 流式栅格（layout:"grid"）— 发布端契约（2026-11-13，路线 C）。
 *
 * 锁的是「发布端=编辑区」同形 + 非 grid 容器逐字零漂移：
 * - layout:"grid" ⇒ 容器发 display:grid + auto-fit 列模板 + grid-auto-rows + gap，
 *   子件改走 generateFlowChildHTML（不再绝对定位包装）；
 * - 非 grid（含显式 layout:"absolute"）⇒ 逐字保持历史 <div style="…; position: relative"> 产物
 *   （既有 142 组件零漂移，锁与 container-link-parity.test.ts 同一基准字符串）。
 */
import { describe, expect, it } from "vitest";

import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

function layer(id: string) {
  return {
    id, name: id, type: "layer" as const, parentId: null, isDefault: true,
    children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
  };
}

function buildHtml(gridConfig: Record<string, unknown>): string {
  initBuiltinCodegens();
  const cards = [0, 1].map((i) => ({
    id: `card${i}`,
    type: "container",
    name: `卡片${i}`,
    parentId: "grid1",
    transform: createDefaultTransform({ x: i * 400, y: 0, width: 360, height: 300 }),
    layerId: "l1",
    zIndex: i,
    locked: false,
    visible: true,
    config: {
      backgroundEnabled: false,
      borderEnabled: false,
      paddingX: 0,
      paddingY: 0,
      borderRadius: 16,
      overflow: "hidden",
      scaleFit: true,
    },
  }));
  const grid = {
    id: "grid1",
    type: "container",
    name: "栅格",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 300 }),
    layerId: "l1",
    zIndex: 99,
    locked: false,
    visible: true,
    config: {
      backgroundEnabled: false,
      borderEnabled: false,
      paddingX: 0,
      paddingY: 0,
      borderRadius: 0,
      overflow: "hidden",
      scaleFit: true,
      layout: "grid",
      gridMinColWidth: 360,
      gridRowHeight: 300,
      gridGap: 40,
      ...gridConfig,
    },
    children: cards.map((c) => c.id),
  };
  const scene: SceneDSL = {
    id: "grid-test",
    name: "Grid Test",
    status: "draft",
    tags: [],
    metadata: {},
    createdAt: 0,
    updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1440, height: 900 },
    views: [{
      id: "view_projects",
      name: "Projects",
      path: "/en/projects/",
      layers: [layer("l1")],
      components: [grid, ...cards],
    }],
  };
  return generateHTML(scene, { framework: "static-html", preview: false })[0].html;
}

/** 截出 grid1 自身产的开标签（engine 先包一层绝对定位的 <div data-component-id="grid1">）。 */
function gridTag(html: string): string {
  const marker = 'data-component-id="grid1"';
  const i = html.indexOf(marker);
  if (i < 0) return "";
  const m = html.slice(i + marker.length).match(/<div\s[^>]*>/);
  return m?.[0] ?? "";
}

describe("container 流式栅格 — 发布端契约", () => {
  it("layout:grid ⇒ 发 display:grid + auto-fit 列模板 + grid-auto-rows + gap", () => {
    const html = buildHtml({});
    const tag = gridTag(html);
    expect(tag).toContain("display: grid");
    expect(tag).toContain("grid-template-columns: repeat(auto-fit, minmax(360px, 1fr))");
    expect(tag).toContain("grid-auto-rows: 300px");
    expect(tag).toContain("gap: 40px");
    // 栅格子件不再绝对定位：流式包装（width:100%;height:100%）
    expect(html).toContain('data-component-id="card0"');
    expect(html).toContain('width: 100%; height: 100%; box-sizing: border-box; pointer-events: auto');
  });

  it("栅格子件数量正确（2 个流式单元，无绝对定位包装）", () => {
    const html = buildHtml({});
    // 流式包装出现 2 次（每张卡片一次）
    const flowWrappers = html.match(/width: 100%; height: 100%; box-sizing: border-box; pointer-events: auto/g) ?? [];
    expect(flowWrappers.length).toBe(2);
  });

  it("非 grid（显式 layout:absolute）⇒ 逐字保持历史 <div style=…; position: relative> 产物", () => {
    const tag = gridTag(buildHtml({ layout: "absolute" }));
    expect(tag).toBe(
      '<div style="width: 100%; height: 100%; box-sizing: border-box; border-radius: 0px; padding: 0px 0px; overflow: hidden; position: relative">',
    );
    expect(tag).not.toContain("display: grid");
  });

  it("无 layout（默认）⇒ 与显式 absolute 同基准，零漂移", () => {
    const tag = gridTag(buildHtml({ layout: undefined }));
    expect(tag).toBe(
      '<div style="width: 100%; height: 100%; box-sizing: border-box; border-radius: 0px; padding: 0px 0px; overflow: hidden; position: relative">',
    );
  });

  it("grid + 整卡链接：走与普通容器同一个四键解析器（_blank / 协议白名单同源）", () => {
    const html = buildHtml({
      link: "https://apps.microsoft.com/detail/9NN9316C8F8K",
      linkType: "url",
      linkTarget: "_blank",
    });
    // 新的 resolveCardLink 路径给 _blank 补 rel=noopener noreferrer（旧手写路径漏了）
    expect(html).toContain('target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('href="https://apps.microsoft.com/detail/9NN9316C8F8K"');
    // 不安全协议不产 <a>（与普通分支同口径）
    const unsafe = buildHtml({ link: "javascript:alert(1)", linkType: "url" });
    expect(unsafe).not.toContain('href="javascript:');
  });
});
