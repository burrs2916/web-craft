/**
 * 组件级动作机制（P1-10 甲）契约锁。
 *
 * 背景：外部 Agent 只能看到词表，看不到源码。词表列了动作、闸门也放行了，
 * 但**编辑区引擎**和**发布产物脚本**只要有一端没接住，表现就是「配置成功、
 * 预览/发布都不动」—— 这正是本仓反复踩的「假控件」形态。
 *
 * 所以这里锁的不是某个函数返回值，而是**整条链路的四个端点**：
 *   词表 → 写侧闸门 → 编辑区执行器 → 发布端执行器（+ switcher 全局入口）。
 * 新增组件动作却漏接任一端，这里必须红。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  BUILTIN_ACTIONS,
  COMPONENT_ACTIONS,
  componentActionByName,
  componentActionsForType,
  getActionsForTarget,
  getAllActions,
} from "../../editor/utils/eventActionRegistry";
import { buildModalSwitcherScript } from "../../editor/utils/modalSwitcher";
import { buildDrawerSwitcherScript } from "../../editor/utils/drawerSwitcher";
import { buildTabSwitcherScript } from "../../editor/utils/tabSwitcher";
import { generateEventsScript } from "../../codegen/scaffold/events";
import { gateActionParams, gateEventBinding, type OpsCtx } from "../executor";
import { INVOKE_SAFE_ACTIONS, componentActionTypesOf, gateInvokeAction } from "../invoker";

const ENGINE_PATH = "src/editor/events/EventBindingEngine.ts";
const NAMES = COMPONENT_ACTIONS.map((a) => a.name);

function src(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

/** 闸门最小宿主：只需要两个读方法，其余字段与 gateEventBinding 无关 */
function gateCtx(comps: Array<{ id: string; type: string }>): OpsCtx {
  return {
    getComponent: (id: string) => {
      const c = comps.find((x) => x.id === id);
      return c ? ({ id: c.id, type: c.type } as never) : undefined;
    },
    eventBindings: () => [],
  } as unknown as OpsCtx;
}

function binding(targetAction: string, params?: Record<string, unknown>) {
  return {
    sourceComponentId: "btn1",
    sourceEvent: "onClick",
    targetComponentId: "target1",
    targetAction,
    ...(params ? { params } : {}),
  };
}

describe("组件动作 · 词表契约", () => {
  it("每个组件动作都带适用类型，且绝不与内置动作重名", () => {
    const builtins = new Set(BUILTIN_ACTIONS.map((a) => a.name));
    expect(NAMES.length).toBeGreaterThan(0);
    expect(new Set(NAMES).size).toBe(NAMES.length);
    for (const spec of COMPONENT_ACTIONS) {
      expect(spec.componentTypes.length, `${spec.name} 缺适用类型`).toBeGreaterThan(0);
      expect(builtins.has(spec.name)).toBe(false);
    }
  });

  it("组件动作的参数必须必填 + 标明取值来源（否则 Agent 只能瞎编 id）", () => {
    for (const spec of COMPONENT_ACTIONS) {
      const schema = spec.paramsSchema ?? [];
      expect(schema.length, `${spec.name} 没有参数定义`).toBeGreaterThan(0);
      for (const p of schema) {
        expect(p.required, `${spec.name}.${p.key} 必须必填`).toBe(true);
        expect(p.source, `${spec.name}.${p.key} 缺 source`).toBeTruthy();
      }
    }
  });

  it("按目标组件类型过滤：content-modal 只给弹窗动作，text 一个都不给", () => {
    expect(componentActionsForType("content-modal").map((a) => a.name)).toEqual([
      "openModal",
      "closeModal",
    ]);
    expect(componentActionsForType("content-drawer").map((a) => a.name)).toEqual([
      "openDrawer",
      "closeDrawer",
    ]);
    expect(componentActionsForType("tabs").map((a) => a.name)).toEqual(["switchTab"]);
    expect(componentActionsForType("text")).toEqual([]);
    expect(componentActionsForType()).toEqual([]);
  });

  it("getActionsForTarget 合并内置 + 该类型组件动作；getAllActions 是完整词表", () => {
    const modal = getActionsForTarget("content-modal");
    expect(modal.map((a) => a.name)).toContain("openModal");
    expect(modal.map((a) => a.name)).toContain("toggleVisible");
    expect(modal.filter((a) => a.scope === "component").map((a) => a.name)).toEqual([
      "openModal",
      "closeModal",
    ]);
    // 不传类型时面板下拉不该凭空冒出组件动作（没有目标类型就没法判断该给谁）
    expect(getActionsForTarget().some((a) => a.scope === "component")).toBe(false);
    expect(getAllActions().map((a) => a.name)).toEqual([
      ...BUILTIN_ACTIONS.map((a) => a.name),
      ...NAMES,
    ]);
  });

  it("componentActionByName 带类型时严格裁决，不带类型时只做名字查询", () => {
    expect(componentActionByName("openModal", "content-modal")?.name).toBe("openModal");
    expect(componentActionByName("openModal", "text")).toBeUndefined();
    expect(componentActionByName("openModal")?.componentTypes).toEqual(["content-modal"]);
    expect(componentActionByName("nope")).toBeUndefined();
  });
});

describe("组件动作 · 写侧闸门按目标组件类型放行", () => {
  const modalCtx = () => gateCtx([
    { id: "btn1", type: "button-primary" },
    { id: "target1", type: "content-modal" },
  ]);

  it("目标类型匹配 + 必填参数齐 ⇒ 放行", () => {
    const g = gateEventBinding(binding("openModal", { modalId: "modal-1" }), modalCtx(), false);
    expect(g.errors).toEqual([]);
    expect(g.accepted.targetAction).toBe("openModal");
    expect(g.accepted.params).toEqual({ modalId: "modal-1" });
  });

  it("目标类型不匹配 ⇒ 明确点名该动作只对谁成立，且零副作用", () => {
    const textCtx = gateCtx([
      { id: "btn1", type: "button-primary" },
      { id: "target1", type: "text" },
    ]);
    const g = gateEventBinding(binding("openModal", { modalId: "modal-1" }), textCtx, false);
    expect(g.errors.join("；")).toContain("只对 content-modal 成立");
    expect(g.errors.join("；")).toContain("目标组件是 text");
    expect(g.accepted.targetAction).toBeUndefined();
  });

  it("缺条目 id ⇒ 参数闸门报错（组件动作不是无参命令）", () => {
    const g = gateEventBinding(binding("openModal"), modalCtx(), false);
    expect(g.errors.join("；")).toContain("缺必填参数 modalId");
  });

  it("越界参数被丢弃并记名，不会静默塞进绑定", () => {
    const g = gateEventBinding(
      binding("switchTab", { tabId: "tab-1", bogus: 1 }),
      gateCtx([{ id: "btn1", type: "button-primary" }, { id: "target1", type: "tabs" }]),
      false,
    );
    expect(g.errors).toEqual([]);
    expect(g.droppedKeys.map((d) => d.key)).toContain("params.bogus");
    expect(g.accepted.params).toEqual({ tabId: "tab-1" });
  });

  it("动作序列每步按自己的目标类型裁决（不是按主目标）", () => {
    const ctx = gateCtx([
      { id: "btn1", type: "button-primary" },
      { id: "target1", type: "text" },
      { id: "modal1", type: "content-modal" },
      { id: "text2", type: "text" },
    ]);
    const good = gateEventBinding(
      {
        sourceComponentId: "btn1",
        sourceEvent: "onClick",
        targetComponentId: "target1",
        targetAction: "hide",
        actions: [{ targetComponentId: "modal1", targetAction: "openModal", params: { modalId: "m1" } }],
      },
      ctx,
      false,
    );
    expect(good.errors).toEqual([]);

    const bad = gateEventBinding(
      {
        sourceComponentId: "btn1",
        sourceEvent: "onClick",
        targetComponentId: "target1",
        targetAction: "hide",
        actions: [{ targetComponentId: "text2", targetAction: "openModal", params: { modalId: "m1" } }],
      },
      ctx,
      false,
    );
    expect(bad.errors.join("；")).toContain("序列第 1 步");
    expect(bad.errors.join("；")).toContain("只对 content-modal 成立");
    expect(bad.accepted.actions).toBeUndefined();
  });

  it("未知名仍被拒（不许落进引擎 default 被当成组件属性写进 config）", () => {
    const g = gateEventBinding(binding("teleport"), modalCtx(), false);
    expect(g.errors.join("；")).toContain("不是内置动作");
  });

  it("gateActionParams 也吃组件动作 schema，类型不符/类型缺失都给可诊断的报错", () => {
    expect(gateActionParams("switchTab", { tabId: "t1" }, "tabs").errors).toEqual([]);
    expect(gateActionParams("switchTab", {}, "tabs").errors.join("；")).toContain("缺必填参数 tabId");
    expect(gateActionParams("openModal", { modalId: "m1" }, "text").errors.join("；")).toContain(
      "只对 content-modal 成立",
    );
    expect(gateActionParams("openModal", { modalId: "m1" }).errors.join("；")).toContain(
      "必须带目标组件类型",
    );
  });

  it("序列步目标组件不存在 ⇒ 组件动作不许只按名字蒙混通过", () => {
    const ctx = gateCtx([
      { id: "btn1", type: "button-primary" },
      { id: "target1", type: "text" },
    ]);
    const bad = gateEventBinding(
      {
        sourceComponentId: "btn1",
        sourceEvent: "onClick",
        targetComponentId: "target1",
        targetAction: "hide",
        actions: [{ targetComponentId: "ghost", targetAction: "openModal", params: { modalId: "m1" } }],
      },
      ctx,
      false,
    );
    expect(bad.errors.join("；")).toContain("序列第 1 步");
    expect(bad.accepted.actions).toBeUndefined();
  });
});

describe("组件动作 · 两端执行器必须接住同一批动作名", () => {
  /** 从源码里抽 case 'name': —— 只取引号形式的 case，避免误抓别的 switch */
  function casesOf(text: string): string[] {
    return Array.from(text.matchAll(/case\s+'([A-Za-z][A-Za-z0-9_]*)'\s*:/g), (m) => m[1]);
  }

  it("编辑区引擎与发布端产物都实现了词表里的每一个动作", () => {
    const engine = casesOf(src(ENGINE_PATH));
    // 有绑定才有 execAction 函数体；用一条内置绑定把执行器生成出来
    const product = generateEventsScript([
      {
        id: "b1",
        sourceComponentId: "btn1",
        sourceEvent: "onClick",
        targetComponentId: "target1",
        targetAction: "hide",
      },
    ]).inlineScript;
    const published = casesOf(product);
    const missingEditor = NAMES.filter((n) => !engine.includes(n));
    const missingProduct = NAMES.filter((n) => !published.includes(n));
    expect(missingEditor, `编辑区引擎漏接：${missingEditor.join("/")}`).toEqual([]);
    expect(missingProduct, `发布端产物漏接：${missingProduct.join("/")}`).toEqual([]);
  });

  it("发布端每个组件动作都走 componentAction 派发器（而不是只 warn）", () => {
    const product = generateEventsScript([
      {
        id: "b1",
        sourceComponentId: "btn1",
        sourceEvent: "onClick",
        targetComponentId: "target1",
        targetAction: "hide",
      },
    ]).inlineScript;
    for (const name of NAMES) {
      expect(product, `${name} 未接派发器`).toMatch(
        new RegExp(`case '${name}':\\s*componentAction\\(`),
      );
    }
    expect(product).toContain("function componentAction(globalName, args)");
  });

  it("三个 switcher 脚本都把执行入口挂到 window（幂等守卫内）", () => {
    const modal = buildModalSwitcherScript();
    const drawer = buildDrawerSwitcherScript();
    const tabs = buildTabSwitcherScript();
    for (const [script, globals] of [
      [modal, ["__wcOpenModal", "__wcCloseModal"]],
      [drawer, ["__wcOpenDrawer", "__wcCloseDrawer"]],
      [tabs, ["__wcSwitchTab"]],
    ] as Array<[string, string[]]>) {
      for (const g of globals) {
        expect(script, `${g} 未暴露`).toContain(`window.${g}=`);
      }
      // 必须挂在守卫之后、函数定义之后（顺序错了会拿到 undefined 或重复注册）
      const guardAt = script.indexOf("Init=true;");
      expect(script.indexOf(`window.${globals[0]}=`), `${globals[0]} 必须挂在守卫之后`).toBeGreaterThan(guardAt);
    }
  });

  it("派发器在入口缺失或参数为空时诚实降级，不伪造成功", () => {
    const product = generateEventsScript([
      {
        id: "b1",
        sourceComponentId: "btn1",
        sourceEvent: "onClick",
        targetComponentId: "target1",
        targetAction: "hide",
      },
    ]).inlineScript;
    expect(product).toContain("typeof fn !== 'function'");
    expect(product).toContain("组件动作不可用");
    expect(product).toContain("组件动作缺参数");
  });

  it("自描述的两个读动作不能把组件动作漏掉（否则黑盒 Agent 只看到内置动作）", () => {
    const exec = src("src/canvasops/executor.ts");
    // editor_introspect 的 events 段与 counts 都要带组件动作
    expect(exec).toContain("data.componentActions = COMPONENT_ACTIONS.map");
    expect(exec).toContain("componentActions: COMPONENT_ACTIONS.length");
    // parity_audit 的合法动作集不能只取 facts.actions（内置），否则合法绑定被误报 gap
    const audit = exec.slice(exec.indexOf('case "parity_audit"'));
    expect(audit.slice(0, 9000)).toContain("...COMPONENT_ACTIONS.map((a) => a.name)");
    // doc 的 allActions 由完整词表派生
    expect(exec).toContain("allActions: getAllActions().map");
  });
});

describe("组件动作 · action_invoke 即时直调通道", () => {
  it("类型匹配放行；类型不符 / 不传类型都拒", () => {
    expect(gateInvokeAction("openModal", "content-modal").kind).toBe("allow");
    expect(gateInvokeAction("switchTab", "tabs").kind).toBe("allow");
    expect(gateInvokeAction("openModal", "text").kind).toBe("unknown");
    expect(gateInvokeAction("openModal").kind).toBe("unknown");
    expect(gateInvokeAction("navigate", "text").kind).toBe("denied");
  });

  it("安全名单含全部组件动作，且能反查适用类型", () => {
    for (const name of NAMES) expect(INVOKE_SAFE_ACTIONS).toContain(name);
    expect(componentActionTypesOf("switchTab")).toEqual(["tabs"]);
    expect(componentActionTypesOf("hide")).toBeNull();
  });
});
