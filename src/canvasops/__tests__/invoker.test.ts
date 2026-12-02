/**
 * 刀 50b · action_invoke 的接缝与闸门锁。
 *
 * 这一层锁的是"AI 即时直调组件动作"的安全边界，三条不许漂：
 * 1. **名单不手抄**：安全/拒执行名单从注册表 BUILTIN_ACTIONS + COMPONENT_ACTIONS 派生，
 *    任何一侧改名/加动作都会把这里打红 —— 逼着改动者显式表态新动作是否可即时直调；
 * 2. **有副作用的一律拒**（navigate/navigateToScene/openDialog/switchView/callApi/
 *    playSound/executeScript）：这些只能被 event_bind 配置，不能被"试一下"发射；
 * 3. **未知名必须判 unknown**：引擎 switch 的 default 会把动作名当组件属性写进 config
 *    （「事件配了没效果」的历史事故形态），AI 通道不接受；
 * 4. **组件动作还要带目标组件类型**（P1-10 甲）：只按名字放行会让 AI 对文本框调 openModal。
 */
import { afterEach, describe, expect, it } from "vitest";
import { BUILTIN_ACTIONS, COMPONENT_ACTIONS } from "../../editor/utils/eventActionRegistry";
import {
  INVOKE_DENIED_ACTIONS,
  INVOKE_SAFE_ACTIONS,
  __resetCanvasActionInvokerForTest,
  gateInvokeAction,
  getCanvasActionInvoker,
  setCanvasActionInvoker,
} from "../invoker";

const BUILT_IN_NAMES = BUILTIN_ACTIONS.map((a) => a.name);
const COMPONENT_NAMES = COMPONENT_ACTIONS.map((a) => a.name);

describe("action_invoke 名单：派生自注册表、二分、无第三态", () => {
  it("拒执行名单每一项都真实存在于内置动作表（引擎动作改名会在这里爆）", () => {
    for (const n of INVOKE_DENIED_ACTIONS) {
      expect(BUILT_IN_NAMES, `拒执行名单里的 ${n} 已不是内置动作`).toContain(n);
    }
  });

  it("账本定案的六项 + openDialog 全在拒执行名单", () => {
    for (const n of ["navigate", "navigateToScene", "switchView", "callApi", "playSound", "executeScript", "openDialog"]) {
      expect(INVOKE_DENIED_ACTIONS.has(n), `${n} 必须拒执行`).toBe(true);
    }
  });

  it("安全名单 =（内置 − 拒执行）∪ 全部组件动作；每个内置动作都有且只有一个裁决", () => {
    expect(INVOKE_SAFE_ACTIONS).toEqual([
      ...BUILT_IN_NAMES.filter((n) => !INVOKE_DENIED_ACTIONS.has(n)),
      ...COMPONENT_NAMES,
    ]);
    for (const n of BUILT_IN_NAMES) {
      const v = gateInvokeAction(n);
      expect(["allow", "denied"], `${n} 落进了第三态`).toContain(v.kind);
    }
    // 当前应可直调的画布安全件（少了要说明理由，多了要走一遍副作用审查）
    expect(INVOKE_SAFE_ACTIONS).toEqual(
      expect.arrayContaining(["highlight", "hide", "show", "toggleVisible", "setData", "toggleData", "setVariable", "closeDialog"]),
    );
  });

  it("组件动作：带对类型放行、带错类型/不传类型一律 unknown（不许只按名字命中）", () => {
    for (const spec of COMPONENT_ACTIONS) {
      const ownType = spec.componentTypes[0];
      expect(gateInvokeAction(spec.name, ownType).kind, `${spec.name} @ ${ownType}`).toBe("allow");
      expect(gateInvokeAction(spec.name, "text").kind, `${spec.name} @ text`).toBe("unknown");
      expect(gateInvokeAction(spec.name).kind, `${spec.name} 无类型`).toBe("unknown");
    }
  });

  it("未知名判 unknown；拒绝文案自带改道指引（event_bind）", () => {
    expect(gateInvokeAction("flyToMoon")).toEqual({ kind: "unknown", action: "flyToMoon" });
    expect(gateInvokeAction("executeScript").kind).toBe("denied");
    expect(gateInvokeAction("hide").kind).toBe("allow");
    const v = gateInvokeAction("executeScript");
    if (v.kind === "denied") expect(v.reason).toContain("event_bind");
  });
});

describe("action_invoke 接缝：后注册者胜出、dispose 不互踩", () => {
  afterEach(() => __resetCanvasActionInvokerForTest());

  it("注册后可取到执行者；自己的 dispose 会清空", () => {
    const fn = () => {};
    const dispose = setCanvasActionInvoker(fn);
    expect(getCanvasActionInvoker()).toBe(fn);
    dispose();
    expect(getCanvasActionInvoker()).toBeNull();
  });

  it("严格模式双挂载：先注册者的 dispose 不得清掉后注册者", () => {
    const first = () => {};
    const second = () => {};
    const disposeFirst = setCanvasActionInvoker(first);
    setCanvasActionInvoker(second);
    disposeFirst();
    expect(getCanvasActionInvoker()).toBe(second);
  });
});
