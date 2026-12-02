/**
 * Tier C（2026-11-14 · 双导航仲裁锁）：声明式 link 是跳转唯一真源。
 *
 * 源组件已带 link+linkType（发布端渲染 <a href>）时，其 onClick→navigate/switchView/
 * navigateToScene **单动作**事件绑定被引擎去重丢弃，避免 <a href> 与 addEventListener
 * 双触发。锁四条边界：
 *   1. 冲突的单动作 nav 绑定 → 不进事件脚本；
 *   2. 同源的非 nav 动作（show）→ 保留；
 *   3. 序列步（actions[]）= 显式复合行为 → 保留；
 *   4. 无声明式 link 的源 / 非 interaction 触发源 → 保留（过滤是恒等操作，老产物零漂移）。
 */
import { describe, expect, it } from "vitest";
import { generateHTML } from "../engine";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";

const NAV_CANVAS = { ...DEFAULT_CANVAS_CONFIG, width: 1200, height: 800 };

function makeScene(eventBindings: Array<Record<string, unknown>>): SceneDSL {
  return {
    id: "dual-nav-scene",
    name: "双导航仲裁",
    status: "draft",
    tags: [],
    metadata: {},
    canvasConfig: NAV_CANVAS,
    views: [
      {
        id: "v1",
        name: "Home",
        layers: [],
        canvasConfig: NAV_CANVAS,
        components: [
          {
            id: "nav1",
            type: "container",
            name: "链接容器",
            transform: { x: 0, y: 0, width: 200, height: 60, rotation: 0, scale: { x: 1, y: 1 } },
            zIndex: 1,
            visible: true,
            locked: false,
            parentId: null,
            children: [],
            config: { link: "view_home", linkType: "page", sourceUrl: "" },
          },
          {
            id: "plain1",
            type: "text",
            name: "普通文本",
            transform: { x: 0, y: 100, width: 200, height: 40, rotation: 0, scale: { x: 1, y: 1 } },
            zIndex: 2,
            visible: true,
            locked: false,
            parentId: null,
            children: [],
            config: { content: "hello" },
          },
        ],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        eventBindings,
      } as never,
    ],
    createdAt: 0,
    updatedAt: 0,
  };
}

function eventScriptOf(scene: SceneDSL): string {
  const html = generateHTML(scene, { framework: "static-html", preview: true })[0].html;
  const marker = "web-craft 自动生成的事件脚本";
  const start = html.indexOf(marker);
  if (start === -1) return "";
  return html.slice(start);
}

const base = {
  sourceEvent: "onClick",
  targetComponentId: "plain1",
  enabled: true,
};

describe("Tier C · 双导航仲裁（声明式 link 唯一真源）", () => {
  it("冲突绑定：link 容器上的 onClick→navigate 单动作绑定被去重丢弃", () => {
    const script = eventScriptOf(makeScene([
      { id: "eb1", sourceComponentId: "nav1", targetAction: "navigate", params: { url: "https://x" }, ...base },
    ]));
    expect(script).toBe("");
  });

  it("同源非 nav 动作（show）保留，不受仲裁影响", () => {
    const script = eventScriptOf(makeScene([
      { id: "eb2", sourceComponentId: "nav1", targetAction: "show", ...base },
    ]));
    expect(script).toContain("'show'");
  });

  it("序列步（actions[]）= 显式复合行为，保留", () => {
    const script = eventScriptOf(makeScene([
      {
        id: "eb3",
        sourceComponentId: "nav1",
        targetAction: "navigate",
        ...base,
        actions: [{ targetComponentId: "plain1", targetAction: "navigate", params: { url: "https://x" } }],
      },
    ]));
    expect(script).not.toBe("");
    expect(script).toContain("execSteps");
  });

  it("switchView 同样被仲裁（nav 词表覆盖）", () => {
    const script = eventScriptOf(makeScene([
      { id: "eb4", sourceComponentId: "nav1", targetAction: "switchView", params: { viewId: "v2" }, ...base },
    ]));
    expect(script).toBe("");
  });

  it("无声明式 link 的源组件 → navigate 保留（恒等过滤）", () => {
    const script = eventScriptOf(makeScene([
      { id: "eb5", sourceComponentId: "plain1", targetAction: "navigate", params: { url: "https://x" }, ...base },
    ]));
    expect(script).toContain("'navigate'");
  });

  it("link 只有一个键（缺 linkType）→ 不算声明式契约，navigate 保留", () => {
    const scene = makeScene([
      { id: "eb6", sourceComponentId: "nav1", targetAction: "navigate", params: { url: "https://x" }, ...base },
    ]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (scene.views![0] as any).components[0].config = { link: "view_home" };
    const script = eventScriptOf(scene);
    expect(script).toContain("'navigate'");
  });

  it("timer 触发源的 navigate 不受仲裁（非 interaction）", () => {
    const script = eventScriptOf(makeScene([
      {
        id: "eb7",
        sourceComponentId: "nav1",
        targetAction: "navigate",
        params: { url: "https://x" },
        triggerSource: "timer",
        timerTrigger: { interval: 5000, once: false, delay: 0 },
        enabled: true,
        targetComponentId: "plain1",
      },
    ]));
    expect(script).toContain("'navigate'");
  });
});
