import { describe, it, expect } from "vitest";
import { generateEventsScript } from "../scaffold/events";
import type { EventBinding } from "../../types/editor";

/** 生成最小 interaction 事件绑定 */
function interactionBinding(overrides?: Partial<EventBinding>): EventBinding {
  return {
    id: "evt-1",
    sourceComponentId: "comp_src",
    targetComponentId: "comp_tgt",
    triggerSource: "interaction",
    sourceEvent: "onClick",
    targetAction: "switchView",
    params: {},
    enabled: true,
    ...overrides,
  } as EventBinding;
}

/** 从产物脚本里抽出第一个业务绑定的 addEventListener 事件名（排除骨架 DOMContentLoaded） */
function firstDomEvent(script: string): string | null {
  const all = [...script.matchAll(/addEventListener\('([^']+)'/g)].map((m) => m[1]);
  return all.find((n) => n !== "DOMContentLoaded") ?? null;
}

describe("codegen 事件脚本 DOM 事件名映射", () => {
  // 回归背景：mapEventName 缺 onXxx → 'onClick' 原样进 addEventListener →
  // 产物点击事件/tabs 切换全部静默失效（2026-11-26 线上事故）。
  const cases: Array<[string, string]> = [
    ["onClick", "click"],
    ["onDblClick", "dblclick"],
    ["onMouseEnter", "mouseenter"],
    ["onMouseLeave", "mouseleave"],
    ["click", "click"],
    ["input", "input"],
    ["change", "change"],
  ];

  for (const [editorName, domName] of cases) {
    it(`${editorName} → '${domName}'（不得原样透传）`, () => {
      const script = generateEventsScript([interactionBinding({ sourceEvent: editorName })]);
      expect(firstDomEvent(script.script)).toBe(domName);
    });
  }

  it("sourceEvent 缺失时按 interaction 默认回退为 click（不得是 undefined / onClick）", () => {
    const b = interactionBinding();
    delete (b as Partial<EventBinding>).sourceEvent;
    const script = generateEventsScript([b]);
    const evt = firstDomEvent(script.script);
    expect(evt).toBe("click");
  });
});
