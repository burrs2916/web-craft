/**
 * invoker.ts —— 运行期动作直调的接缝与闸门（刀 50b）。
 *
 * 要解决的问题：`action_invoke`（AI 即时触发一次组件动作）的执行者住在
 * `SceneEditorContext` 里 new 出来的 `EventBindingEngine` 实例上，canvas_ops 的
 * host/执行器只有 store、拿不到它。刀 50 因此把这个动作整体摘除，并立了规矩：
 * **宁缺勿假** —— 不在执行器里另写一套动作语义（那就是引擎之外的第二事实源）。
 *
 * 本模块就是当时预留的那条接缝：
 * 1. `setCanvasActionInvoker(fn)` —— SceneEditorContext 在引擎就绪时注册、卸载时注销；
 *    注册返回 dispose，只清自己那份登记（防严格模式双挂载互踩）。
 * 2. 安全/拒执行名单**派生自编辑器注册表 `BUILTIN_ACTIONS`**（动作名的唯一事实源），
 *    这里只维护"哪些动作有副作用、不许 AI 即时直调"这一条裁决 —— 新增内置动作时
 *    默认落进安全名单，若它有副作用要显式加进 DENIED，测试会逼着写这条决定。
 *
 * 语义边界（重要）：action_invoke 是"现在就按事件触发的同一条链子跑一次"，
 * 不是交互配置。持久的交互行为仍必须走 event_bind（发布产物里才有）。
 */
import i18n from "../core/i18n";
import { BUILTIN_ACTIONS, COMPONENT_ACTIONS, componentActionByName } from "../editor/utils/eventActionRegistry";

/** 执行器形状：由 SceneEditorContext 注册；抛错 = 本次触发失败（host 如实回传） */
export type CanvasActionInvoker = (
  componentId: string,
  action: string,
  params?: Record<string, unknown>,
) => void;

let currentInvoker: CanvasActionInvoker | null = null;

/**
 * 注册接缝。返回的 dispose 只在"登记的还是我这个"时清空 ——
 * React 严格模式下 init 可能跑两次，后注册者胜出，先注册者的 dispose 不得误伤。
 */
export function setCanvasActionInvoker(fn: CanvasActionInvoker): () => void {
  currentInvoker = fn;
  return () => {
    if (currentInvoker === fn) currentInvoker = null;
  };
}

export function getCanvasActionInvoker(): CanvasActionInvoker | null {
  return currentInvoker;
}

/** 仅供测试：把接缝恢复到未注册态 */
export function __resetCanvasActionInvokerForTest(): void {
  currentInvoker = null;
}

/* ───────── 安全名单 / 拒执行名单（裁决在这里，名单派生自注册表） ───────── */

/**
 * 有副作用、拒绝 AI 即时直调的内置动作（账本 §六 刀 50b 定案）：
 * - navigate / navigateToScene / openDialog：会开新窗口或整页跳转（NavigationExecutor），
 *   编辑器语境里点它 = 把用户从工作现场带走；
 * - switchView：清空编辑器历史栈（views.ts），即时"试一下"的代价不成比例；
 * - callApi：对真实后端发请求（写操作不可知不可控），外发副作用不该由"看一眼效果"触发；
 * - playSound：向用户扬声器材里塞声音，人没在听就是惊吓；
 * - executeScript：new Function 直接跑任意代码，AI 通道不接受脚本注入。
 * 这些动作**配置**（event_bind）完全不受影响，只是不能"现在就执行一次"。
 * openDialog 是本轮在定案名单（navigate、navigateToScene、switchView、callApi、
 * playSound、executeScript）之外补充的一条：它经 NavigationExecutor 开运行期弹窗，
 * 属同一族"离开画布"的副作用。
 */
export const INVOKE_DENIED_ACTIONS: ReadonlySet<string> = new Set([
  "navigate",
  "navigateToScene",
  "openDialog",
  "switchView",
  "callApi",
  "playSound",
  "executeScript",
]);

/**
 * 可即时直调的安全名单 = 注册表内置动作 − 拒执行名单（单一事实源派生，绝不手抄两份）。
 * 当前应含：highlight / hide / show / toggleVisible / setData / toggleData /
 * setVariable / closeDialog —— 全部只作用于画布内存态或场景变量，Ctrl+Z 或再调一次即可回。
 */
/**
 * 可即时直调的安全名单 = 内置动作 − 拒执行名单 ∪ 全部组件动作（单一事实源派生，绝不手抄两份）。
 * 内置部分：highlight / hide / show / toggleVisible / setData / toggleData /
 * setVariable / closeDialog —— 全部只作用于画布内存态或场景变量，Ctrl+Z 或再调一次即可回。
 * 组件动作（P1-10 甲）：openModal / closeModal / openDrawer / closeDrawer / switchTab
 * 全是目标组件自身的显隐/切换，无外发、无导航、无出声、无脚本 ⇒ 一律可即时直调。
 * ⚠️ 组件动作还要按**目标组件类型**裁决（此处只列名字，类型判据在 gateInvokeAction）。
 */
export const INVOKE_SAFE_ACTIONS: readonly string[] = [
  ...BUILTIN_ACTIONS.map((a) => a.name).filter((n) => !INVOKE_DENIED_ACTIONS.has(n)),
  ...COMPONENT_ACTIONS.map((a) => a.name),
];

/** 组件动作的适用类型（查不到返回 null）—— host 报错文案用，不让 host 直接依赖编辑器注册表 */
export function componentActionTypesOf(name: string): string[] | null {
  const spec = COMPONENT_ACTIONS.find((a) => a.name === name);
  return spec ? spec.componentTypes : null;
}

/** 闸门裁决结果 */
export type InvokeGateVerdict =
  | { kind: "allow"; action: string }
  | { kind: "denied"; action: string; reason: string }
  | { kind: "unknown"; action: string };

/**
 * 纯闸门：动作名 → allow / denied / unknown。
 * unknown（不在 BUILTIN_ACTIONS 里）必须拒 —— 引擎 switch 落 default 会把动作名
 * 当组件属性写进 config（「事件配了没效果」的历史事故形态），AI 通道不接受这个。
 */
/**
 * 纯闸门：动作名（+目标组件类型）→ allow / denied / unknown。
 * unknown 必须拒 —— 引擎 switch 落 default 会把动作名当组件属性写进 config
 * （「事件配了没效果」的历史事故形态），AI 通道不接受这个。
 *
 * P1-10 甲：组件动作也走这道门，但**必须带目标组件类型**：给文本框调 openModal
 * 与给弹窗调 openModal 是两回事，类型对不上就是 unknown，绝不放行。
 */
export function gateInvokeAction(action: string, componentType?: string): InvokeGateVerdict {
  const knownBuiltin = BUILTIN_ACTIONS.some((a) => a.name === action);
  // 组件动作必须带目标组件类型才谈得上「成立」；没给类型一律 unknown（host 必传 comp.type，
  // 这里是防止将来有人绕开 host 直接调闸门时把组件动作当通用动作放行）。
  const comp = knownBuiltin || !componentType ? undefined : componentActionByName(action, componentType);
  if (!knownBuiltin && !comp) return { kind: "unknown", action };
  if (INVOKE_DENIED_ACTIONS.has(action)) {
    return {
      kind: "denied",
      action,
      reason: i18n.t("canvasops:invoker.reason_1"),
    };
  }
  return { kind: "allow", action };
}
