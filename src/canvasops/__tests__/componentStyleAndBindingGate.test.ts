/**
 * 刀 93（拍板项 ㉑ 第一段）· 件级样式与件级数据绑定的判据锁。
 *
 * 这里锁的全是"以后容易顺手改掉、但一改就产生画布与产物分叉"的判据：
 *  - 布局键/chrome 键拒收（位置尺寸归 transform，选择框归编辑器）；
 *  - **删得掉**（拍板项 ⑰ 的教训：只进不退的写口 = 给用户留删不掉的东西）；
 *  - 单位归一（画布 / 产物 / 预览 CSS / 脚手架 CSS 四处同一把尺）；
 *  - 交付物注入面（style 值与 targetProperty 的字符闸门、innerHTML 与 on* 拒收、transform 不收）。
 */
import { describe, expect, it } from "vitest";

import {
  applyStyleMerge,
  gateBindingWrite,
  gateStyleWrite,
  normalizeStyleKey,
  removeMatchingBindings,
  upsertBinding,
} from "../componentStyleGate";
import { componentCanvasStyle } from "../../editor/utils/componentCanvasStyle";
import { componentWrapperStyle, styleRecordToCSS } from "../../codegen/layout";
import { generateResponsiveCSS } from "../../editor/utils/responsiveCSS";
import { generateScaffoldResponsiveCSS } from "../../codegen/scaffold/responsive";
import type { SceneComponent } from "../../types/editor";
import { CANVAS_OPS_ACTION_LIST } from "../executor";

function comp(over: Partial<SceneComponent> = {}): SceneComponent {
  return {
    id: over.id ?? "c1",
    type: over.type ?? "text",
    name: over.name ?? "文本",
    transform: { x: 0, y: 0, width: 100, height: 40, rotation: 0, scale: { x: 1, y: 1 }, ...(over.transform ?? {}) },
    layerId: over.layerId ?? "L1",
    visible: true,
    config: over.config ?? {},
    ...(over.style !== undefined ? { style: over.style } : {}),
    ...(over.bindings !== undefined ? { bindings: over.bindings as SceneComponent["bindings"] } : {}),
    ...(over.responsiveOverrides !== undefined ? { responsiveOverrides: over.responsiveOverrides } : {}),
  } as SceneComponent;
}

describe("component_style_set 写侧闸门", () => {
  it("归一形状：kebab 键转 camel、数字补 px、unitless 名单不补", () => {
    expect(normalizeStyleKey("background-color")).toBe("backgroundColor");
    expect(normalizeStyleKey("backgroundColor")).toBe("backgroundColor");
    const g = gateStyleWrite({ "font-size": 14, opacity: 0.6, marginTop: 8, lineHeight: 1.5 });
    expect(g.errors).toEqual([]);
    expect(g.accepted).toEqual({ fontSize: "14px", opacity: "0.6", marginTop: "8px", lineHeight: "1.5" });
  });

  it("布局系统拥有的键逐条拒收并指路（不许写出画布一个样、产物另一个样）", () => {
    const g = gateStyleWrite({ position: "absolute", width: 300, transform: "translate(9px,9px)", zIndex: 9, display: "flex" });
    expect(Object.keys(g.accepted)).toEqual([]);
    const reasons = g.droppedKeys.map((d) => `${d.key}→${d.reason}`).join("|");
    expect(g.droppedKeys).toHaveLength(5);
    expect(reasons).toContain("component_update");
    expect(g.droppedKeys.find((d) => d.key === "display")?.reason).toContain("visible");
  });

  it("编辑器 chrome 拥有的键同样拒收（选择框与指针形态不许被件级样式抹掉）", () => {
    const g = gateStyleWrite({ outline: "none", cursor: "none", pointerEvents: "none", userSelect: "text" });
    expect(Object.keys(g.accepted)).toEqual([]);
    expect(g.droppedKeys).toHaveLength(4);
  });

  it("删得掉：值发 null 进 removals；空串不是删除令（⑰ 那本账不重演）", () => {
    const g = gateStyleWrite({ margin: null, padding: "", color: "#333" });
    expect(g.removals).toEqual(["margin"]);
    expect(g.accepted).toEqual({ color: "#333" });
    const empty = g.droppedKeys.find((d) => d.key === "padding");
    expect(empty?.reason).toContain("null");
  });

  it("交付物注入面：能拆掉 style 声明或构成脚本的值一律拒收，rgba/渐变放行", () => {
    const g = gateStyleWrite({
      color: 'red" onmouseover="alert(1)',
      background: "url(x)<img src=1>",
      width2: "expression(alert(1))",
      filter: "progid:javascript:x",
      boxShadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
      backgroundImage: "linear-gradient(90deg, #fff, #000)",
    });
    expect(g.accepted.boxShadow).toBe("0 1px 2px rgba(0, 0, 0, 0.35)");
    expect(g.droppedKeys.map((d) => d.key).sort()).toEqual(["background", "color", "filter", "width2"].sort());
  });

  it("boolean / 对象 / 非有限数 / 整包形状错 ⇒ 要么逐键丢、要么整条拒写", () => {
    const g = gateStyleWrite({ a: true, b: { c: 1 }, d: Number.NaN });
    expect(g.droppedKeys).toHaveLength(3);
    expect(gateStyleWrite("opacity=1").errors.length).toBe(1);
    expect(gateStyleWrite(undefined).errors[0]).toContain("null");
  });
});

describe("件级样式的合并语义", () => {
  it("写=覆盖同键、删=去掉那键；删空后返回 null（不留空对象）", () => {
    const merged = applyStyleMerge({ color: "#000", opacity: "1" }, gateStyleWrite({ color: "#f00", opacity: null }));
    expect(merged.next).toEqual({ color: "#f00" });
    const emptied = applyStyleMerge({ color: "#000" }, gateStyleWrite({ color: null }));
    expect(emptied.next).toBeNull();
    expect(emptied.removed).toBe(1);
  });
});

describe("件级样式落笔：画布 / 产物 / 两处响应式 CSS 四处同源", () => {
  it("同一份 style 在画布是同名 camel 键、在产物是同一串 CSS 文本", () => {
    const c = comp({ style: { backgroundColor: "#f0f0f0", opacity: 0.5, fontSize: 14 } });
    expect(componentCanvasStyle(c, "desktop")).toEqual({
      backgroundColor: "#f0f0f0",
      opacity: "0.5",
      fontSize: "14px",
    });
    const css = componentWrapperStyle(c);
    expect(css).toContain("background-color: #f0f0f0");
    expect(css).toContain("opacity: 0.5");
    expect(css).toContain("font-size: 14px");
  });

  it("空串/null 值两端一起不产出（与 styleRecordToCSS 的跳过规则同判据）", () => {
    const c = comp({ style: { color: "", margin: null, padding: 4 } });
    expect(componentCanvasStyle(c, "desktop")).toEqual({ padding: "4px" });
    expect(styleRecordToCSS(c.style)).toBe("padding: 4px");
  });

  it("断点覆盖：画布按当前断点取有效样式；编辑预览与脚手架都产出纯 style 覆盖", () => {
    const c = comp({
      style: { fontSize: "16px" },
      responsiveOverrides: { mobile: { style: { fontSize: "12px", opacity: 0.5 } } } as SceneComponent["responsiveOverrides"],
    });
    expect(componentCanvasStyle(c, "mobile")).toEqual({ fontSize: "12px", opacity: "0.5" });
    expect(componentCanvasStyle(c, "desktop")).toEqual({ fontSize: "16px" });
    // 这条锁的是刀 93 修掉的分叉：以前预览版只认 transform 覆盖，纯 style 覆盖被静默丢掉
    expect(generateResponsiveCSS([c])).toContain("font-size: 12px;");
    expect(generateResponsiveCSS([c])).toContain("opacity: 0.5;");
    const scaffold = generateScaffoldResponsiveCSS([c]);
    expect(scaffold).toContain("font-size: 12px !important;");
    // opacity 是 unitless：谁把它写成 0.5px 谁就是第二条判据
    expect(scaffold).not.toContain("0.5px");
    expect(generateResponsiveCSS([c])).not.toContain("0.5px");
  });
});

describe("component_bind / component_unbind 写侧闸门", () => {
  it("必填三件套缺一不写；type 只认四值", () => {
    expect(gateBindingWrite({}).errors.join()).toContain("sourceId");
    expect(gateBindingWrite({ sourceId: "ds1", field: "name" }).errors.join()).toContain("targetProperty");
    const bad = gateBindingWrite({ sourceId: "ds1", field: "name", targetProperty: "text", type: "html" });
    expect(bad.errors.join()).toContain("type 只认");
  });

  it("补齐并点名：type=style 自动补 style. 前缀（与刀 72 theme_set 同一口径）", () => {
    const g = gateBindingWrite({ sourceId: "ds1", field: "n", targetProperty: "color", type: "style" });
    expect(g.binding?.targetProperty).toBe("style.color");
    expect(g.normalized[0]).toContain("style.color");
  });

  it("交付物注入面：on* / innerHTML / transform 三段拒收", () => {
    expect(gateBindingWrite({ sourceId: "d", field: "", targetProperty: "onclick" }).errors.join()).toContain("event_bind");
    expect(gateBindingWrite({ sourceId: "d", field: "", targetProperty: "innerHTML" }).errors.join()).toContain("AI 门不开");
    const t = gateBindingWrite({ sourceId: "d", field: "", targetProperty: "text", transform: "value*2" });
    expect(t.errors.join()).toContain("new Function");
  });

  it("落数组语义：同形状替换、不同形状追加、id 由这里生成且稳定", () => {
    const first = upsertBinding("c1", undefined, { id: "", sourceId: "ds1", field: "a", targetProperty: "text", type: "value" });
    expect(first.mode).toBe("appended");
    expect(first.id).toBe("c1-bind-1");
    const second = upsertBinding("c1", first.next, { id: "", sourceId: "ds2", field: "b", targetProperty: "textContent", type: "value" });
    expect(second.mode).toBe("appended");
    expect(second.id).toBe("c1-bind-2");
    const replace = upsertBinding("c1", second.next, { id: "", sourceId: "ds9", field: "a", targetProperty: "text", type: "value" });
    expect(replace.mode).toBe("replaced");
    expect(replace.next).toHaveLength(2);
    expect((replace.next[0] as Record<string, unknown>).sourceId).toBe("ds9");
    // 同 targetProperty 换字段/换源 ⇒ 仍然是替换（一个属性一个来源；并存会让产物端按数组顺序静默覆盖）
    const swapField = upsertBinding("c1", second.next, { id: "", sourceId: "ds1", field: "完全不同的字段", targetProperty: "text", type: "value" });
    expect(swapField.mode).toBe("replaced");
    expect(swapField.next).toHaveLength(2);
    expect((swapField.next[0] as Record<string, unknown>).field).toBe("完全不同的字段");
    // 但 type 不同就算两件事（value 写内容 / style 写颜色），不许误伤
    const otherType = upsertBinding("c1", second.next, { id: "", sourceId: "ds1", field: "a", targetProperty: "text", type: "style" as never });
    expect(otherType.mode).toBe("appended");
  });

  it("解绑：按 id 精确删 / 按 targetProperty(+type) 批量删，都不许误伤别的键", () => {
    const list = [
      { id: "b1", sourceId: "ds1", field: "a", targetProperty: "text", type: "value" },
      { id: "b2", sourceId: "ds1", field: "a", targetProperty: "src", type: "value" },
      { id: "b3", sourceId: "ds1", field: "a", targetProperty: "text", type: "style" },
    ];
    expect(removeMatchingBindings(list, { bindingId: "b2" }).removedIds).toEqual(["b2"]);
    const byShape = removeMatchingBindings(list, { targetProperty: "text" });
    expect(byShape.removedIds).toEqual(["b1", "b3"]);
    expect(byShape.next).toHaveLength(1);
    const typed = removeMatchingBindings(list, { targetProperty: "text", type: "style" });
    expect(typed.removedIds).toEqual(["b3"]);
    expect(removeMatchingBindings(list, { targetProperty: "nope" }).removedIds).toEqual([]);
  });
});

describe("词表 46 → 49", () => {
  it("新动作进词表且追加在末尾（双端同序由 vocabParity 把）", () => {
    // 尾部冻结：刀93 → 49，G2 → 50，视觉回读 → 51（截图动作压轴），
    // 安全机制强化 → checkpoint_delete 接棒压轴（52）。
    // Architecture Phase 2-5 的能力一律追加在末尾，由 vocabParity 与 Rust 编译期表锁同序。
    const list = CANVAS_OPS_ACTION_LIST;
    expect(list[list.length - 1]).toBe("scene_undo");
    expect(list.slice(-2, -1)).toEqual(["checkpoint_delete"]);
    expect(list.slice(-3, -2)).toEqual(["event_definition_refs"]);
    // 老压轴四件套相对序冻结（绝对下标随追加平移，用 indexOf 锚定）
    const i4 = list.indexOf("component_bind");
    expect(list.slice(i4, i4 + 4)).toEqual(["component_bind", "component_unbind", "preview_snapshot", "preview_screenshot"]);
    expect(list.length).toBeGreaterThanOrEqual(52);
    expect(new Set(list).size, "词表不许出现重复动作").toBe(list.length);
  });
});
