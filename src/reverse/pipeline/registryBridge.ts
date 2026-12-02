/**
 * 注册表桥（M4-B）：把编辑器组件注册表适配成管线注入契约。
 *
 * 单独成文件的原因：管线本体（runPipeline）零注册表依赖；只有真正要落画布
 * 的执行方（导入向导 / ReversePipelineHost）import 这里，进而拖入
 * registerBuiltinComponents 的 157 组件定义 —— 其余消费者（纯函数、测试、
 * 直渲 harness）保持轻加载。动态 import 时只加载本文件即可拿齐 deps。
 */
import { componentRegistry, registerBuiltinComponents } from "../../editor/registry";
import { registrySpecSource } from "../mapper/validateProposal";
import { registryDefaultsSource } from "../mapper/materialize";
import type { EventGateSource } from "../mapper/eventRules";
import { appendAiExecLog } from "../../core/services/agent.service";
import type { PipelineRunDeps } from "./runPipeline";

let ensured = false;

/** 注册表可能尚未被编辑器页初始化（向导可在未开编辑器时直达）——幂等补注册 */
export function ensureComponentsRegistered(): void {
  if (!ensured) {
    if (componentRegistry.getAll().length === 0) registerBuiltinComponents();
    ensured = true;
  }
}

/**
 * 刀 D · 事件闸门的运行时实装。
 * 三个方法全部**转接既有单源**，本文件不写任何一条动作/事件词汇：
 * - 动作 ∈ 注册表 → eventActionRegistry.BUILTIN_ACTIONS（与编辑器事件面板、
 *   canvas_ops event_bind 同一张表）；
 * - 源事件 → getEventsForComponent(type, 'interaction')（同一函数）；
 * - 参数 → canvasops/executor 的 gateActionParams（event_bind 创建时用的
 *   就是它 —— Mapper 落的绑定必须过同一把尺，否则"提案能过、画布不认"）。
 */
export async function registryEventGateSource(): Promise<EventGateSource> {
  const [{ BUILTIN_ACTIONS, getEventsForComponent }, { gateActionParams }] = await Promise.all([
    import("../../editor/utils/eventActionRegistry"),
    import("../../canvasops/executor"),
  ]);
  return {
    hasAction: (name) => BUILTIN_ACTIONS.some((a) => a.name === name),
    eventsForComponent: (componentType) =>
      getEventsForComponent(componentType, "interaction").map((e) => e.name),
    gateActionParams,
  };
}

export async function createPipelineDeps(): Promise<PipelineRunDeps> {
  ensureComponentsRegistered();
  // 刀 D：事件闸门异步装配（动态 import，不让轻消费者拖进 executor/注册表）
  const events = await registryEventGateSource();
  return {
    spec: registrySpecSource(componentRegistry),
    defaults: registryDefaultsSource(componentRegistry),
    events,
    // 刀 D · 日志痕：每次管线跑完进 ai-exec 流（与工作台人手/引擎 be 同流同格式）
    log: (level, evt, detail) => void appendAiExecLog(level, "reverse-pipeline", "mapper", evt, detail),
  };
}
