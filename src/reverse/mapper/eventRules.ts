/**
 * 刀 D · Mapper 事件通道 —— 提案 eventBindings 的裁决唯一事实源
 *
 * ## 这一刀解锁什么
 * r221 核账的断点②：**Mapper 零事件能力**（materialize 只写 config，
 * 反推对事件系统一个都不发）。本文件把通道打开：LLM 提案可以携带
 * `eventBindings`（契约见 siteIr.ProposalEventBinding），闸门裁决后由
 * materialize 落成 `SceneView.eventBindings`（编辑器/发布端既有的视图资产）。
 *
 * ## 为什么必须有"落地面"这层（而不是动作 ∈ 注册表就全收）
 * 注册表 15 个动作里，navigateToScene/openDialog 的参数是 **sceneId**、
 * switchView 的参数是 **viewId**、callApi/navigate 的语义是运行时请求 ——
 * 提案阶段这些运行时资源 id 不存在或不可核对（canvas_ops 说明书原话：
 * "运行时键没有真值就留空，凭空写会造出坏组件"）。物化器若照落，得到的
 * 是一条**永远按不响的假绑定** —— 比不落更糟（needs-review 看不见它）。
 * 所以 v1 只收**组件状态系**动作（执行面 = 目标组件本身，两端都有实现：
 * 编辑区 EventBindingEngine default 桥 + 发布端 scaffold/events.ts case）；
 * 其余注册表内动作诚实丢弃并点名修复路径：走 repair 在已落库场景上用
 * canvas_ops `event_bind` 补（那时有真实组件/场景 id 可现读）。
 *
 * ## 单源纪律
 * - 动作词表/参数形状：不复制 —— 经 `EventGateSource` 注入，运行时实装
 *   canvas_ops 同款 `gateActionParams`（参数 schema 唯一事实源 = 注册表）；
 * - 事件名：同样注入 `getEventsForComponent`（interaction 触发源口径）；
 * - 本文件自身零编辑器依赖（与 validateProposal 同一注入思想，可进离线重放）。
 */

/**
 * Mapper v1 落地面：组件状态系六动作（与发布端 scaffold/events.ts 的
 * A1 对齐段逐一对应；锁测试核 BUILTIN_ACTIONS ⊇ 本表 + 发布端 case 在位）。
 * 新增内置动作默认**不在**此表 = 默认不落（安全方向：不落 → needs-review，
 * 绝不造按不响的假绑定）。
 */
export const MAPPER_EVENT_LANDABLE_ACTIONS = [
  "hide",
  "show",
  "toggleVisible",
  "highlight",
  "setData",
  "toggleData",
] as const;

export function isMapperLandableAction(action: string): boolean {
  return (MAPPER_EVENT_LANDABLE_ACTIONS as readonly string[]).includes(action);
}

/** 提案绑定的键白名单（EventBinding 同名键 + targetBlockId；越界键丢键留绑） */
export const PROPOSAL_EB_KEYS = [
  "sourceEvent",
  "targetAction",
  "targetBlockId",
  "params",
  "condition",
  "enabled",
] as const;

/** 闸门裁决通过的绑定（物化器只认这个形状；字段名与 EventBinding 逐字同名） */
export interface ValidatedEventBinding {
  sourceEvent: string;
  targetAction: string;
  targetBlockId?: string;
  params?: Record<string, unknown>;
  condition?: string;
  enabled?: boolean;
}

/**
 * 事件闸门注入点（运行时实装在 pipeline/registryBridge.ts，测试给 fake）。
 * 三个方法各自的唯一事实源：
 * - hasAction → eventActionRegistry.BUILTIN_ACTIONS（注册表）
 * - eventsForComponent → getEventsForComponent(type, 'interaction')
 * - gateActionParams → canvasops/executor 的 gateActionParams（与 event_bind 同一把尺）
 */
export interface EventGateSource {
  hasAction(name: string): boolean;
  /** 该组件类型可用的源事件名（interaction 触发源口径） */
  eventsForComponent(componentType: string): string[];
  gateActionParams(
    action: string,
    params: unknown,
  ): { value?: Record<string, unknown>; droppedKeys: Array<{ key: string; reason: string }>; errors: string[] };
}

export interface ProposalEventBindingsResult {
  accepted: ValidatedEventBinding[];
  /** needs-review 文案（与 validateProposal 的 unresolved 同一通道消费） */
  unresolved: string[];
}

function describeBinding(raw: Record<string, unknown>): string {
  const src = typeof raw.sourceEvent === "string" ? raw.sourceEvent : "?";
  const act = typeof raw.targetAction === "string" ? raw.targetAction : "?";
  return `${src}→${act}`;
}

/**
 * 裁决一条提案携带的 eventBindings 数组。
 *
 * 纪律（缺一不过）：
 * - 闸门未注入（null/undefined）⇒ 全部丢弃并点名"事件闸门未注入"——
 *   与 schema-unknown 同思想：不可校验的东西绝不静默放行；
 * - 动作不在注册表 ⇒ 丢条目（闸门校验动作∈注册表 = 本刀的题眼）；
 * - 动作在注册表但不在落地面 ⇒ 丢条目 + unresolved 点名走 repair 的
 *   canvas_ops `event_bind`（跳转不通/交互不通的官方修复路径）；
 * - sourceEvent ∉ 源组件类型事件表 ⇒ 丢条目；
 * - 组件目标型动作缺 targetBlockId ⇒ 丢条目（不造无目标的孤儿绑定）；
 * - params 交同款闸门：必填缺失 ⇒ 丢条目；越界参数键 ⇒ 丢键留绑 + 点名。
 */
export function validateProposalEventBindings(
  raw: unknown,
  componentType: string,
  gate: EventGateSource | null | undefined,
): ProposalEventBindingsResult {
  const accepted: ValidatedEventBinding[] = [];
  const unresolved: string[] = [];
  if (raw === undefined || raw === null) return { accepted, unresolved };
  if (!Array.isArray(raw)) {
    unresolved.push("event-bindings-not-array:提案的 eventBindings 不是数组，本次交互全部忽略");
    return { accepted, unresolved };
  }
  if (raw.length === 0) return { accepted, unresolved };
  if (!gate) {
    unresolved.push(
      `event-gate-unavailable:${raw.length} 条交互提案未校验（事件闸门未注入），全部不落画布`,
    );
    return { accepted, unresolved };
  }

  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      unresolved.push("event-binding-malformed:交互条目不是对象，已丢弃");
      continue;
    }
    const b = item as Record<string, unknown>;
    const sourceEvent = typeof b.sourceEvent === "string" ? b.sourceEvent.trim() : "";
    const targetAction = typeof b.targetAction === "string" ? b.targetAction.trim() : "";
    if (!sourceEvent || !targetAction) {
      unresolved.push(`event-binding-malformed:交互条目缺 ${!sourceEvent ? "sourceEvent" : "targetAction"}，已丢弃`);
      continue;
    }
    const label = describeBinding(b);

    // 越界键：丢键留绑（与 canvas_ops 的 droppedKeys 语义同向）
    const droppedKeys: string[] = [];
    for (const key of Object.keys(b)) {
      if (!(PROPOSAL_EB_KEYS as readonly string[]).includes(key)) {
        droppedKeys.push(key);
      }
    }

    if (!gate.hasAction(targetAction)) {
      unresolved.push(`event-unknown-action:${label} —— targetAction 不是内置动作，交互未落画布`);
      continue;
    }
    if (!isMapperLandableAction(targetAction)) {
      unresolved.push(
        `event-action-deferred:${label} —— 该动作参数指向运行时资源或有副作用，Mapper 不落假绑定；落库后走 repair 用 canvas_ops event_bind 补（先 event_actions_doc 查词表）`,
      );
      continue;
    }
    const events = gate.eventsForComponent(componentType);
    if (!events.includes(sourceEvent)) {
      unresolved.push(
        `event-source-unknown:${label} —— ${componentType} 的事件表里没有 ${sourceEvent}（可用：${events.join("/")}），交互未落画布`,
      );
      continue;
    }
    const targetBlockId = typeof b.targetBlockId === "string" ? b.targetBlockId.trim() : "";
    if (!targetBlockId) {
      unresolved.push(
        `event-target-missing:${label} 是组件目标型动作，提案必须带页内 targetBlockId，交互未落画布`,
      );
      continue;
    }
    const pg = gate.gateActionParams(targetAction, b.params);
    if (pg.errors.length > 0) {
      unresolved.push(`event-params-invalid:${label} —— ${pg.errors.join("；")}，交互未落画布`);
      continue;
    }

    const binding: ValidatedEventBinding = { sourceEvent, targetAction, targetBlockId };
    if (pg.value && Object.keys(pg.value).length > 0) binding.params = pg.value;
    if (typeof b.condition === "string" && b.condition.trim()) binding.condition = b.condition.trim();
    if (typeof b.enabled === "boolean") binding.enabled = b.enabled;
    accepted.push(binding);
    for (const d of pg.droppedKeys) {
      unresolved.push(`event-param-dropped:${label} 的 ${d.key} 未被采纳（${d.reason}）`);
    }
    for (const k of droppedKeys) {
      unresolved.push(`event-key-dropped:交互条目携带了词表外的键 ${k}（只认 ${PROPOSAL_EB_KEYS.join("/")}），该键已丢弃、绑定保留`);
    }
  }
  return { accepted, unresolved };
}
