import i18n from "../../core/i18n";
import type { SceneEventDispatcher } from "../events/SceneEventDispatcher";
import type { EventBinding } from "../../types/editor";
import type { DataOrchestrator } from "../../datasource/orchestration/DataOrchestrator";
import { logger } from "../../utils/logger";
import type { ComponentTree } from "../utils/componentTree";
import { getParentChain } from "../utils/componentTree";
import { recordExecution } from "./eventExecutionLog";
import { endpointOfDataSource } from "../data/endpointRef";
import { resolveEffectiveSiteMode } from "../data/siteModeEffective";
/**
 * P1-10 甲 · 组件级动作：编辑区侧的执行原语。
 * 这些函数与发布端各 `build*SwitcherScript()` 里的实现是同一套 DOM 操作
 * （data-modal-id / data-drawer-id / data-tabs-id 寻址口径两端一致），
 * 引擎这里只做派发，绝不另写第二份动作语义。
 */
import { openModal, closeModal } from "../utils/modalSwitcher";
import { openDrawer, closeDrawer } from "../utils/drawerSwitcher";
import { switchTab } from "../utils/tabSwitcher";
import { parseTabs } from "../utils/tabsConfig";

type EventBindingActionHandler = (targetComponentId: string, action: string, params?: Record<string, unknown>, payload?: unknown) => void;

/** 按点路径抽取嵌套字段（支持 a.b.c） */
function resolveField(obj: unknown, path: string): unknown {
  if (!path) return obj;
  return path.split('.').reduce((acc: unknown, key: string) => {
    if (acc == null || typeof acc !== 'object') return undefined;
    return (acc as Record<string, unknown>)[key];
  }, obj);
}

/** 节流/防抖状态 */
interface ThrottleState {
  lastFired: number;
  timer: ReturnType<typeof setTimeout> | null;
}

export class EventBindingEngine {
  private bindings: Map<string, EventBinding> = new Map();
  private eventDispatcher: SceneEventDispatcher | null = null;
  private dataOrchestrator: DataOrchestrator | null = null;
  private actionHandler: EventBindingActionHandler | null = null;
  private unsubs: (() => void)[] = [];
  private handledEvents: Set<string> = new Set();

  /** 组件树映射（用于事件冒泡） */
  private componentTree: ComponentTree | null = null;

  /** 数据监听取消函数 */
  private dataUnsubs: Map<string, () => void> = new Map();
  /** 定时器 ID 映射 */
  private timerIds: Map<string, ReturnType<typeof setInterval>> = new Map();
  /** 节流/防抖状态 */
  private throttleStates: Map<string, ThrottleState> = new Map();
  /** 上次阈值状态（用于边沿检测） */
  private thresholdStates: Map<string, boolean> = new Map();

  /** 设置组件树（事件冒泡时需要遍历父链） */
  setComponentTree(tree: ComponentTree): void {
    this.componentTree = tree;
  }

  setEventDispatcher(dispatcher: SceneEventDispatcher): void {
    this.eventDispatcher = dispatcher;
    this.rebindAll();
  }

  setDataOrchestrator(orchestrator: DataOrchestrator): void {
    this.dataOrchestrator = orchestrator;
  }

  setActionHandler(handler: EventBindingActionHandler): void {
    this.actionHandler = handler;
  }

  registerBinding(binding: EventBinding): void {
    this.bindings.set(binding.id, binding);
    this.subscribeIfNeeded(binding);
  }

  unregisterBinding(bindingId: string): void {
    this.bindings.delete(bindingId);
    // 清理该绑定的数据监听和定时器
    for (const [key, unsub] of this.dataUnsubs) {
      if (key.startsWith(bindingId + ':')) {
        unsub();
        this.dataUnsubs.delete(key);
      }
    }
    const timerId = this.timerIds.get(bindingId);
    if (timerId) {
      clearInterval(timerId);
      this.timerIds.delete(bindingId);
    }
    const throttleState = this.throttleStates.get(bindingId);
    if (throttleState?.timer) clearTimeout(throttleState.timer);
    this.throttleStates.delete(bindingId);
    this.thresholdStates.delete(bindingId);
  }

  setupFromBindings(bindings: EventBinding[]): void {
    this.clear();
    for (const binding of bindings) {
      this.registerBinding(binding);
    }
  }

  clear(): void {
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs = [];
    this.handledEvents.clear();
    this.bindings.clear();

    // 清理数据监听
    for (const [, unsub] of this.dataUnsubs) {
      unsub();
    }
    this.dataUnsubs.clear();

    // 清理定时器
    for (const [, timerId] of this.timerIds) {
      clearInterval(timerId);
    }
    this.timerIds.clear();

    // 清理防抖定时器（避免内存泄漏和孤立回调）
    for (const [, state] of this.throttleStates) {
      if (state.timer) clearTimeout(state.timer);
    }
    this.throttleStates.clear();
    this.thresholdStates.clear();
  }

  private subscribeIfNeeded(binding: EventBinding): void {
    const triggerSource = binding.triggerSource ?? 'interaction';

    if (triggerSource === 'interaction') {
      this.subscribeInteraction(binding);
    } else if (triggerSource === 'data' || triggerSource === 'threshold') {
      this.subscribeDataDriven(binding);
    } else if (triggerSource === 'timer') {
      this.subscribeTimer(binding);
    }
  }

  /** 交互事件订阅 */
  private subscribeInteraction(binding: EventBinding): void {
    if (!this.eventDispatcher) return;

    const eventKey = `${binding.sourceComponentId}:${binding.sourceEvent}`;
    if (this.handledEvents.has(eventKey)) return;
    this.handledEvents.add(eventKey);

    const unsub = this.eventDispatcher.on(eventKey, (payload: unknown) => {
      this.handleEvent(binding.sourceComponentId, binding.sourceEvent, payload);
    });
    this.unsubs.push(unsub);

    if (binding.sourceComponentId === '*' || !binding.sourceComponentId) {
      const wildcardKey = `*:${binding.sourceEvent}`;
      if (this.handledEvents.has(wildcardKey)) return;
      this.handledEvents.add(wildcardKey);

      const wildcardUnsub = this.eventDispatcher.on(binding.sourceEvent, (payload: unknown) => {
        this.handleEvent('*', binding.sourceEvent, payload);
      });
      this.unsubs.push(wildcardUnsub);
    }
  }

  /** 数据驱动订阅（onDataChange / onThreshold） */
  private subscribeDataDriven(binding: EventBinding): void {
    const config = binding.triggerSource === 'threshold' ? binding.thresholdTrigger : binding.dataTrigger;
    if (!config) return;

    const sourceId = config.dataSourceId ?? config.componentId;
    if (!sourceId) return;

    const field = config.field ?? 'value';
    const unsubKey = `${binding.id}:${sourceId}:${field}`;

    // 通过 dataOrchestrator 或 editorStore 订阅数据变化
    const checkValue = (newValue: unknown) => {
      if (binding.enabled === false) return;

      if (binding.triggerSource === 'threshold') {
        this.handleThreshold(binding, newValue);
      } else {
        // onDataChange: 条件满足则触发（仅 DataTriggerConfig 有 condition 字段）
        const dataConfig = binding.dataTrigger;
        if (dataConfig?.condition) {
          try {
            const fn = new Function('payload', `"use strict"; return (${dataConfig.condition});`);
            if (!fn(newValue)) return;
          } catch {
            return;
          }
        }
        this.handleEvent(binding.sourceComponentId, binding.sourceEvent, { value: newValue });
      }
    };

    // 场景变量订阅：sourceId 以 "sceneVar:" 前缀标识
    if (sourceId.startsWith('sceneVar:')) {
      const varName = sourceId.slice('sceneVar:'.length);
      import("../../store/sceneVariableStore").then(({ subscribeSceneVariable }) => {
        const unsub = subscribeSceneVariable(varName, checkValue);
        this.dataUnsubs.set(unsubKey, unsub);
      }).catch(() => {
        logger.warn("EventBindingEngine", "Failed to subscribe to scene variable", { varName });
      });
      return;
    }

    // 订阅 componentStore / dataSource 变化
    // 通过 editorStore 的 component update 回调
    const unsub = this.subscribeToData(sourceId, field, checkValue);
    if (unsub) {
      this.dataUnsubs.set(unsubKey, unsub);
    }
  }

  /** 订阅数据变化（通过 editorStore 监听组件配置变化） */
  private subscribeToData(sourceId: string, field: string, callback: (value: unknown) => void): (() => void) | null {
    // 使用 cancelled 标志位处理竞态：清理函数可能在 import 完成前调用
    let cancelled = false;
    let storeUnsub: (() => void) | null = null;

    import("../../store/editorStore").then(({ useEditorStore }) => {
      // 如果在 import 期间已取消，立即退出
      if (cancelled) return;

      let lastValue: unknown = undefined;
      const check = () => {
        const state = useEditorStore.getState();
        const comp = state.components.find((c) => c.id === sourceId);
        if (!comp) return;
        const fieldValue = (comp.config as Record<string, unknown>)?.[field];
        if (fieldValue !== lastValue) {
          lastValue = fieldValue;
          callback(fieldValue);
        }
      };
      // 初始检查
      check();
      // 订阅变化
      storeUnsub = useEditorStore.subscribe(check);
      // 再次检查：如果在 subscribe 期间已取消，立即取消订阅
      if (cancelled) {
        storeUnsub();
        storeUnsub = null;
      }
    }).catch(() => {
      logger.warn("EventBindingEngine", "Failed to subscribe to data", { sourceId, field });
    });

    return () => {
      cancelled = true;
      storeUnsub?.();
    };
  }

  /** 定时触发订阅 */
  private subscribeTimer(binding: EventBinding): void {
    const config = binding.timerTrigger;
    if (!config) return;

    const startTimer = () => {
      const id = setInterval(() => {
        if (binding.enabled === false) return;
        this.handleEvent(binding.sourceComponentId, binding.sourceEvent, { timestamp: Date.now() });
        if (config.once) {
          clearInterval(id);
        }
      }, config.interval);
      this.timerIds.set(binding.id, id);
    };

    if (config.delay) {
      setTimeout(startTimer, config.delay);
    } else {
      startTimer();
    }
  }

  /** 阈值触发（带边沿检测） */
  private handleThreshold(binding: EventBinding, newValue: unknown): void {
    const config = binding.thresholdTrigger;
    if (!config) return;

    const numValue = typeof newValue === 'number' ? newValue : parseFloat(String(newValue));
    if (isNaN(numValue)) return;

    const threshold = typeof config.threshold === 'number' ? config.threshold : parseFloat(String(config.threshold));
    if (isNaN(threshold)) return;

    let exceeded = false;
    switch (config.operator) {
      case '>': exceeded = numValue > threshold; break;
      case '>=': exceeded = numValue >= threshold; break;
      case '<': exceeded = numValue < threshold; break;
      case '<=': exceeded = numValue <= threshold; break;
      case '==': exceeded = numValue === threshold; break;
      case '!=': exceeded = numValue !== threshold; break;
    }

    const prevState = this.thresholdStates.get(binding.id) ?? false;
    const edge = config.edge ?? 'both';

    let shouldFire = false;
    if (edge === 'rising' && exceeded && !prevState) shouldFire = true;
    else if (edge === 'falling' && !exceeded && prevState) shouldFire = true;
    else if (edge === 'both' && exceeded !== prevState) shouldFire = true;

    this.thresholdStates.set(binding.id, exceeded);

    if (shouldFire) {
      this.handleEvent(binding.sourceComponentId, binding.sourceEvent, {
        value: numValue,
        threshold,
        exceeded,
        operator: config.operator,
      });
    }
  }

  private handleEvent(sourceComponentId: string, sourceEvent: string, payload: unknown): void {
    // 执行反馈（P1-3）：事件确实到达了引擎 —— 哪怕一个绑定都没匹配上，
    // 用户也能在画布浮层看到「事件已触发」，回答「我点了到底有没有反应」。
    // data/timer 驱动的合成事件同样过这里，componentId 为 '*' 或目标组件。
    recordExecution({ kind: "event", componentId: sourceComponentId, event: sourceEvent, status: "info" });

    // 事件冒泡：从目标组件开始，沿父链向上传播
    // 1. target 阶段：匹配 sourceComponentId === 目标组件
    // 2. bubble 阶段：匹配 sourceComponentId === 父组件（逐级向上）
    // 任意 binding 可通过 condition 返回 false 阻止继续冒泡（在 payload 中设置 _stopPropagation）

    // 构建冒泡链：[目标自身, 父1, 父2, ...根]
    const bubbleChain: string[] = [sourceComponentId];
    if (this.componentTree) {
      bubbleChain.push(...getParentChain(this.componentTree, sourceComponentId));
    }

    let propagationStopped = false;

    for (const currentComponentId of bubbleChain) {
      if (propagationStopped) break;

      for (const [, binding] of this.bindings) {
        const componentMatch = binding.sourceComponentId === currentComponentId
          || binding.sourceComponentId === '*'
          || !binding.sourceComponentId;
        const eventMatch = binding.sourceEvent === sourceEvent;

        if (!componentMatch || !eventMatch) {
          continue;
        }

        // 启用/禁用检查
        if (binding.enabled === false) continue;

        // 节流/防抖
        if (binding.throttle || binding.debounce) {
          if (!this.shouldFire(
            binding.id,
            binding.throttle,
            binding.debounce,
            // 防抖到期后执行动作
            () => this.executeAction(binding, payload),
          )) continue;
        }

        // 条件表达式（支持 _stopPropagation：condition 中可通过 payload._stopPropagation === true 停止冒泡）
        if (binding.condition) {
          try {
            const fn = new Function('payload', `"use strict"; return (${binding.condition});`);
            const result = fn(payload);
            if (!result) continue;
          } catch {
            continue;
          }
        }

        // 检查 payload 是否标记停止冒泡
        if (payload && typeof payload === 'object' && (payload as Record<string, unknown>)._stopPropagation === true) {
          propagationStopped = true;
        }

        this.executeAction(binding, payload);
      }
    }
  }

  /** 节流/防抖判断。防抖到期后通过 onDebounceFire 回调执行动作 */
  private shouldFire(
    bindingId: string,
    throttle?: number,
    debounce?: number,
    onDebounceFire?: () => void,
  ): boolean {
    const now = Date.now();
    let state = this.throttleStates.get(bindingId);

    if (!state) {
      state = { lastFired: 0, timer: null };
      this.throttleStates.set(bindingId, state);
    }

    // 防抖：清除已有定时器，重新计时，到期后触发动作
    if (debounce && debounce > 0) {
      if (state.timer) clearTimeout(state.timer);
      state.timer = setTimeout(() => {
        state!.lastFired = Date.now();
        onDebounceFire?.();
      }, debounce);
      return false; // 本次不触发，等防抖结束
    }

    // 节流：间隔内不触发
    if (throttle && throttle > 0) {
      if (now - state.lastFired < throttle) return false;
      state.lastFired = now;
      return true;
    }

    return true;
  }

  private executeAction(binding: EventBinding, payload: unknown): void {
    // A3：动作序列优先（actions 非空时按序执行）；单动作（targetAction/params）路径保留兼容
    if (binding.actions && binding.actions.length > 0) {
      for (const step of binding.actions) {
        this.runActionStep(step.targetComponentId, step.targetAction, step.params, payload);
      }
      return;
    }
    this.runActionStep(binding.targetComponentId, binding.targetAction, binding.params, payload);
  }

  /** 执行单个动作步骤（A3 IR）：{{value}} 注入 + actionHandler 钩子 + 动作分发 */
  private runActionStep(targetComponentId: string, targetAction: string, rawParams: Record<string, unknown> | undefined, payload: unknown): void {

    // {{value}} 事件值通道（与发布端 scaffold/events.ts 同口径，两侧必须同步）：
    // 数据驱动 payload.value / 自定义事件 detail.value / 原生事件 target.value
    // 替换 params 里所有 "{{value}}" 占位符 —— 拖滑块/按开关下发命令时命令体携带当前值。
    let evVal: unknown;
    if (payload && typeof payload === 'object') {
      const p = payload as Record<string, unknown>;
      const detail = p.detail as { value?: unknown } | undefined;
      if (detail && detail.value !== undefined) evVal = detail.value;
      else if (p.value !== undefined) evVal = p.value;
      else {
        const target = p.target as { value?: unknown } | undefined;
        if (target && target.value !== undefined) evVal = target.value;
      }
    }
    let params = rawParams;
    if (evVal !== undefined && params && JSON.stringify(params).includes('{{value}}')) {
      params = injectEventValue(params, evVal) as Record<string, unknown>;
    }

    // P3（2026-10-21）：树节点 node-click detail 携带 label/key → {{label}}/{{key}} 占位符
    //（record 也在 detail 上，条件表达式/callApi body 可取 record.<列>；与发布端 execAction 同口径）
    if (params && payload && typeof payload === 'object') {
      const pNode = payload as Record<string, unknown>;
      const nodeDetail = ((pNode.detail && typeof pNode.detail === 'object' ? pNode.detail : pNode) ?? {}) as Record<string, unknown>;
      const raw = JSON.stringify(params);
      if (nodeDetail.label !== undefined && nodeDetail.label !== '' && raw.includes('{{label}}')) {
        params = injectToken(params, '{{label}}', nodeDetail.label) as Record<string, unknown>;
      }
      if (nodeDetail.key !== undefined && nodeDetail.key !== '' && raw.includes('{{key}}')) {
        params = injectToken(params, '{{key}}', nodeDetail.key) as Record<string, unknown>;
      }
    }

    if (this.actionHandler) {
      // 编辑态注入的 handler（SceneEditorContext）：视觉类动作直接落 editorStore。
      // 注意：这里**只记录失败** —— 成功不抢记，因为 handler 的 default 分支会把其余
      // 动作委托给 runBuiltinAction，由那里按动作类型记同步/异步结果；handler 自己处理的
      // 5 个视觉类动作效果直接体现在画布上（高亮/隐藏/显示/改数据/跳转），无需第二条「✓」。
      // ⚠️ 历史事故：曾经这里直接 return，而 handler 的 default 把 callApi 等未知动作
      // 当成组件属性写进 config ——「事件配了没效果」的根因之一，勿再退回那个形态。
      try {
        this.actionHandler(targetComponentId, targetAction, params, payload);
      } catch (err) {
        recordExecution({
          kind: "action",
          componentId: targetComponentId,
          action: targetAction,
          status: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    this.runBuiltinAction(targetComponentId, targetAction, params, payload);
  }

  /**
   * 刀 50b：AI/host 直调运行期动作的**显式接缝入口** —— 委托给事件触发用的同一条
   * `runActionStep`（占位符注入 → 编辑态 handler → 引擎内置 switch），
   * 不在接缝外另写第二套动作语义。动作名的安全/拒执行裁决在 `canvasops/invoker.ts`，
   * 到这里的 action 已被闸门放行；本方法不重复裁决，只保证"与用户点了绑定一样"。
   */
  invokeAction(targetComponentId: string, targetAction: string, params?: Record<string, unknown>): void {
    this.runActionStep(targetComponentId, targetAction, params, undefined);
  }

  /**
   * 引擎内置动作执行器 —— 发布端 codegen/scaffold/events.ts 动作集的编辑态同实现。
   *
   * 公开（public）是为了让 SceneEditorContext 注入的 actionHandler 在 default 分支
   * **委托**到这里：编辑态 handler 只覆盖 highlight/hide/show/setData/navigateToScene
   * 五个视觉类动作，其余动作（callApi/setVariable/playSound/switchView/executeScript/
   * navigate/openDialog/closeDialog/toggleVisible/toggleData…）必须走这套 switch，
   * 否则会被当成组件属性写进 config、真正的动作从不执行。
   *
   * 执行反馈（P1-3）：同步动作末尾统一记 ok；callApi/executeScript 自行记录
   * 异步/异常结果（selfRecorded 标记避免重复记）。
   */
  runBuiltinAction(targetComponentId: string, targetAction: string, params: Record<string, unknown> | undefined, payload?: unknown): void {
    if (!this.dataOrchestrator) return;
    // callApi（异步结果由 fetch 链自记）/ executeScript（异常自记）之外的同步动作，末尾统一记 ok
    let selfRecorded = false;

    switch (targetAction) {
      case 'highlight':
        this.dataOrchestrator.getBridge().updateComponent(targetComponentId, '__highlight', params?.value ?? true);
        break;
      case 'hide':
        this.dataOrchestrator.getBridge().updateComponent(targetComponentId, 'visible', false);
        break;
      case 'show':
        this.dataOrchestrator.getBridge().updateComponent(targetComponentId, 'visible', true);
        break;
      case 'toggleVisible': {
        // 需要读取当前组件状态来切换——通过 editorStore
        import("../../store/editorStore").then(({ useEditorStore }) => {
          const state = useEditorStore.getState();
          const comp = state.components.find((c) => c.id === targetComponentId);
          const currentVisible = comp?.visible !== false;
          this.dataOrchestrator!.getBridge().updateComponent(targetComponentId, 'visible', !currentVisible);
        });
        break;
      }
      case 'setData':
        if (params?.property && params?.value !== undefined) {
          this.dataOrchestrator.getBridge().updateComponent(targetComponentId, String(params.property), params.value);
        }
        break;
      case 'toggleData': {
        if (params?.property && params?.valueA !== undefined && params?.valueB !== undefined) {
          import("../../store/editorStore").then(({ useEditorStore }) => {
            const state = useEditorStore.getState();
            const comp = state.components.find((c) => c.id === targetComponentId);
            const currentVal = (comp?.config as Record<string, unknown>)?.[String(params.property)];
            const newVal = currentVal === params.valueA ? params.valueB : params.valueA;
            this.dataOrchestrator!.getBridge().updateComponent(targetComponentId, String(params.property), newVal);
          });
        }
        break;
      }
      case 'setVariable': {
         if (params?.variableName && params?.value !== undefined) {
           // 场景变量写入 Zustand store（持久化 + 跨窗口同步）
           import("../../store/sceneVariableStore").then(({ setSceneVariable }) => {
             setSceneVariable(String(params.variableName), params.value);
           }).catch(() => {});
         }
         break;
       }
      case 'switchView': {
        if (params?.viewId && typeof params.viewId === 'string') {
          import("../../store/editorStore").then(({ useEditorStore }) => {
            useEditorStore.getState().switchView(params.viewId as string);
          }).catch(() => {});
        }
        break;
      }
      case 'playSound': {
        const soundType = (params?.sound as string) ?? 'alarm';
        try {
          const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          if (soundType === 'alarm') {
            osc.frequency.value = 880;
            gain.gain.value = 0.3;
            osc.start();
            setTimeout(() => { osc.frequency.value = 660; }, 200);
            setTimeout(() => { osc.stop(); audioCtx.close(); }, 600);
          } else if (soundType === 'beep') {
            osc.frequency.value = 1000;
            gain.gain.value = 0.2;
            osc.start();
            setTimeout(() => { osc.stop(); audioCtx.close(); }, 150);
          } else if (soundType === 'success') {
            osc.frequency.value = 523;
            gain.gain.value = 0.2;
            osc.start();
            setTimeout(() => { osc.frequency.value = 659; }, 100);
            setTimeout(() => { osc.frequency.value = 784; }, 200);
            setTimeout(() => { osc.stop(); audioCtx.close(); }, 400);
          } else if (soundType === 'error') {
            osc.frequency.value = 200;
            gain.gain.value = 0.3;
            osc.start();
            setTimeout(() => { osc.stop(); audioCtx.close(); }, 300);
          }
        } catch { /* AudioContext 不支持 */ }
        break;
      }
      case 'openDialog': {
        if (params?.sceneId && typeof params.sceneId === 'string') {
          import("../runtime/NavigationExecutor").then(({ NavigationExecutor }) => {
            NavigationExecutor.execute({
              sceneId: params.sceneId as string,
              openMode: 'dialog',
              dialogOptions: {
                width: (params.width as number) ?? 800,
                height: (params.height as number) ?? 600,
                title: (params.title as string) ?? '',
              },
            });
          });
        }
        break;
      }
      case 'closeDialog': {
        // 通过自定义事件通知对话框关闭
        window.dispatchEvent(new CustomEvent('webcraft:closeDialog'));
        break;
      }
      case 'callApi': {
        const url = params?.url as string;
        const method = (params?.method as string) ?? 'GET';
        // 接口定义引用（dataSourceId 优先级高于手填 url）：编辑器预览与发布产物同一解析优先级
        const refDsId = typeof params?.dataSourceId === 'string' ? (params.dataSourceId as string) : '';
        const body = params?.body;
        const headers = (params?.headers as Record<string, string> | undefined) ?? {};
        const responsePath = (params?.responsePath as string | undefined) ?? '';
        const writeVar = (params?.onSuccessWriteVar as string | undefined) ?? '';
        const refreshSources = Array.isArray(params?.refreshSourceIds)
          ? (params.refreshSourceIds as string[]).filter(Boolean)
          : [];
        if (!url && !refDsId) {
          recordExecution({ kind: "api", componentId: targetComponentId, action: "callApi", status: "error", message: i18n.t("editor:EventBindingEngine.message_1") });
          break;
        }
        // callApi 的结果（HTTP 状态/网络错误）由下方 fetch 链自行记录，跳过末尾统一记录
        selfRecorded = true;

        // 动态拉取依赖，避免循环 import
        Promise.all([
          import("../../store/websiteAuthStore"),
          import("../../store/editorStore"),
        ]).then(([authStore, editorStore]) => {
          const authState = authStore.getWebsiteAuthState();
          const authHeaders = authState.isAuthenticated ? authState.buildAuthHeaders() : {};

          // ─── 站点性质闸门（三端同步）：静态站不发请求，与发布产物 events.ts 的
          // "callApi skipped: siteMode=static" 降级告警同口径 —— 否则编辑器里点按钮
          // 真发请求、发布出去却静默跳过，用户看到的行为不一致。判据用生效值
          //（显式声明直接采纳，auto 推断；活动视图旧副本排除，与画布/顶栏同函数）。
          const es = editorStore.useEditorStore.getState();
          const { effective: effectiveSiteMode } = resolveEffectiveSiteMode({
            siteMode: es.apiConfig?.siteMode,
            dataSources: es.dataSources,
            activeComponents: es.components,
            views: es.views,
            activeViewId: es.activeViewId,
            globalComponents: es.globalComponents,
          });
          if (effectiveSiteMode === "static") {
            recordExecution({ kind: "api", componentId: targetComponentId, action: "callApi", status: "info", message: i18n.t("editor:EventBindingEngine.message_2") });
            return;
          }

          // 解析接口定义引用：引用失效（定义被删/未填地址）如实报错，不静默发空请求
          let reqUrl = url;
          let reqMethod = method;
          if (refDsId) {
            const ds = editorStore.useEditorStore.getState().dataSources?.find((d) => d.id === refDsId);
            const resolved = endpointOfDataSource(ds);
            if (!resolved) {
              recordExecution({ kind: "api", componentId: targetComponentId, action: "callApi", status: "error", message: i18n.t("editor:EventBindingEngine.message_3") });
              return;
            }
            reqUrl = resolved.path;
            reqMethod = resolved.method;
          }

          let fullUrl = reqUrl;
          if (!/^https?:\/\//i.test(reqUrl)) {
            const baseUrl = editorStore.useEditorStore.getState().apiConfig?.baseUrl ?? '';
            const baseNoSlash = baseUrl.replace(/\/+$/, '');
            if (baseNoSlash) {
              fullUrl = baseNoSlash + (reqUrl.startsWith('/') ? reqUrl : '/' + reqUrl);
            }
          }

          const requestHeaders: Record<string, string> = {
            ...authHeaders,
            ...headers,
          };

          fetch(fullUrl, {
            method: reqMethod,
            headers: requestHeaders,
            body: body && method !== 'GET' ? JSON.stringify(body) : undefined,
          })
            .then(async (res) => {
              if (!res.ok) {
                logger.warn('EventBindingEngine', 'callApi failed', { url, status: res.status });
                recordExecution({ kind: "api", componentId: targetComponentId, action: "callApi", status: "error", message: `HTTP ${res.status}` });
                return;
              }
              let data: unknown;
              const ctype = res.headers.get('content-type') || '';
              if (ctype.includes('application/json')) data = await res.json();
              else data = await res.text();

              // 响应落地：写场景变量 + 刷新组件接口
              const extracted = responsePath ? resolveField(data, responsePath) : data;
              if (writeVar) {
                // 变量持久化（与发布端 setSceneVar 同语义）：显式声明存储区时写穿透，
                // 键名 wc_var_<name>，发布端启动按同名回种
                const persistArea = params?.onSuccessVarPersist as string | undefined;
                import("../../store/sceneVariableStore").then(({ setSceneVariable }) => {
                  setSceneVariable(writeVar, extracted);
                  if (persistArea === "localStorage" || persistArea === "sessionStorage") {
                    try {
                      const store = persistArea === "sessionStorage" ? window.sessionStorage : window.localStorage;
                      store.setItem(`wc_var_${writeVar}`, typeof extracted === "string" ? extracted : JSON.stringify(extracted));
                    } catch (err) {
                      logger.warn('EventBindingEngine', 'persist scene variable failed', { writeVar, error: err });
                    }
                  }
                });
              }
              if (refreshSources.length > 0 && this.dataOrchestrator) {
                refreshSources.forEach((sid) => {
                  this.dataOrchestrator!.refreshBindingsForSource(sid)
                    .catch((e) => logger.warn('EventBindingEngine', 'refresh source failed', { sid, error: e }));
                });
              }
              recordExecution({ kind: "api", componentId: targetComponentId, action: "callApi", status: "ok", message: `HTTP ${res.status}` });
            })
            .catch((e) => {
              logger.warn('EventBindingEngine', 'callApi error', { url, error: e });
              recordExecution({ kind: "api", componentId: targetComponentId, action: "callApi", status: "error", message: e instanceof Error ? e.message : String(e) });
            });
        }).catch((e) => logger.warn('EventBindingEngine', 'callApi auth load failed', { error: e }));
        break;
      }
      case 'executeScript': {
        const script = params?.script as string;
        if (script) {
          try {
            const fn = new Function('payload', `"use strict"; ${script}`);
            fn(payload);
          } catch (e) {
            logger.warn('EventBindingEngine', 'executeScript failed', { error: e });
            recordExecution({ kind: "action", componentId: targetComponentId, action: "executeScript", status: "error", message: e instanceof Error ? e.message : String(e) });
            selfRecorded = true;
          }
        }
        break;
      }
      case 'showToast': {
        const message = params?.message as string;
        if (!message) break;
        const type = (params?.type as 'info' | 'success' | 'warning' | 'error') ?? 'info';
        const duration = Number(params?.duration ?? 3000);
        // 复用发布端同名 DOM 实现（两端一致：编辑端预览时也弹 Toast）
        const COLORS: Record<string, { bg: string; icon: string }> = {
          info: { bg: '#1890ff', icon: 'ℹ️' },
          success: { bg: '#52c41a', icon: '✅' },
          warning: { bg: '#faad14', icon: '⚠️' },
          error: { bg: '#ff4d4f', icon: '❌' },
        };
        const t = COLORS[type] ?? COLORS.info;
        let container = document.getElementById('__wc_toast_container');
        if (!container) {
          container = document.createElement('div');
          container.id = '__wc_toast_container';
          container.style.cssText = 'position:fixed;top:16px;right:16px;z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none;';
          document.body.appendChild(container);
        }
        const el = document.createElement('div');
        el.style.cssText = `pointer-events:auto;min-width:200px;max-width:360px;padding:10px 14px;border-radius:6px;background:${t.bg};color:#fff;font-size:13px;font-family:-apple-system,BlinkMacSystemFont,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.15);opacity:0;transform:translateY(-8px);transition:opacity .2s,transform .2s;display:flex;align-items:center;gap:8px;`;
        const safeMsg = String(message).replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
        el.innerHTML = `<span style="font-size:14px;">${t.icon}</span><span>${safeMsg}</span>`;
        container.appendChild(el);
        requestAnimationFrame(() => {
          el.style.opacity = '1';
          el.style.transform = 'translateY(0)';
        });
        setTimeout(() => {
          el.style.opacity = '0';
          el.style.transform = 'translateY(-8px)';
          setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 200);
        }, duration || 3000);
        break;
      }
      case 'navigate':
        if (params?.url && typeof params.url === 'string') {
          window.open(params.url, '_blank', 'noopener,noreferrer');
        }
        break;
      case 'navigateToScene':
        if (params?.sceneId && typeof params.sceneId === 'string') {
          import("../runtime/NavigationExecutor").then(({ NavigationExecutor }) => {
            NavigationExecutor.execute({
              sceneId: params.sceneId as string,
              viewId: params.viewId as string | undefined,
              openMode: (params.openMode as 'replace' | 'newWindow' | 'dialog') ?? 'replace',
              variables: params.variables as Record<string, unknown> | undefined,
              dialogOptions: params.dialogOptions as { width?: number; height?: number; title?: string } | undefined,
            });
          });
        }
        break;
      // ── 组件级动作（P1-10 甲）──
      // ⚠️ 参数是「条目 id」不是「组件 id」：一个 content-modal 组件含多个弹窗
      // （config.modals 数组），data-modal-id 标的是弹窗条目；tabs 的 tabId 同理。
      // 闸门已保证这些参数必填且类型对得上；这里只做最后一道空值守卫。
      case 'openModal':
        if (params?.modalId) openModal(String(params.modalId));
        break;
      case 'closeModal':
        if (params?.modalId) closeModal(String(params.modalId));
        break;
      case 'openDrawer':
        if (params?.drawerId) openDrawer(String(params.drawerId));
        break;
      case 'closeDrawer':
        if (params?.drawerId) closeDrawer(String(params.drawerId));
        break;
      case 'switchTab': {
        if (!params?.tabId) break;
        // 编辑区版 switchTab 要带 tabs 列表（按 __tabId 判每个子组件属于哪一页）；
        // 发布端版只需 tabsRoot + tabId —— 两端实现不同，但语义与寻址口径一致。
        import("../../store/editorStore").then(({ useEditorStore }) => {
          const comp = useEditorStore.getState().components.find((c) => c.id === targetComponentId);
          switchTab(targetComponentId, String(params.tabId), parseTabs((comp?.config ?? {}) as Record<string, unknown>));
        }).catch(() => {});
        break;
      }
      default:
        this.dataOrchestrator.getBridge().updateComponent(targetComponentId, targetAction, params ?? true);
        break;
    }

    if (!selfRecorded) {
      recordExecution({ kind: "action", componentId: targetComponentId, action: targetAction, status: "ok" });
    }
  }

  private rebindAll(): void {
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs = [];
    this.handledEvents.clear();

    for (const [, binding] of this.bindings) {
      this.subscribeIfNeeded(binding);
    }
  }

  destroy(): void {
    this.clear();
    this.eventDispatcher = null;
    this.dataOrchestrator = null;
    this.actionHandler = null;
  }
}

/**
 * 事件占位符注入（与发布端 scaffold/events.ts#injectToken 同口径，两侧必须同步）：
 * 字符串里的 token 占位符替换为事件上下文值；对象/数组递归。其余类型原样返回。
 * {{value}} ← 事件值（滑块/开关等）；{{label}}/{{key}} ← 树节点 node-click detail（P3）。
 */
function injectToken(x: unknown, token: string, val: unknown): unknown {
  if (x === token) return val;
  if (typeof x === 'string') return x.split(token).join(String(val));
  if (Array.isArray(x)) return x.map((v) => injectToken(v, token, val));
  if (x && typeof x === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(x as Record<string, unknown>)) {
      o[k] = injectToken((x as Record<string, unknown>)[k], token, val);
    }
    return o;
  }
  return x;
}

/** {{value}} 通道（历史入口保持不变，委托通用注入） */
function injectEventValue(x: unknown, val: unknown): unknown {
  return injectToken(x, '{{value}}', val);
}
