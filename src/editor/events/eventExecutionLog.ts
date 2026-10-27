/**
 * 事件执行反馈日志（编辑态）—— EventBindingEngine 每触发一次事件 / 执行一个动作
 * 都往里记一条，画布「执行反馈」浮层（EventExecutionOverlay）订阅后瞬时展示。
 *
 * 用途：用户在「事件」tab 配好绑定后，编辑态 Alt+点击（或预览态点击）组件，
 * 「到底触没触发、动作成没成功、callApi 返回什么」不再只进 console.warn。
 *
 * 设计：
 * - 模块级单例（不挂 store）：引擎在 SceneEditorProvider 里创建，画布浮层直接订阅，
 *   避免为调试信息走 Zustand 持久化。
 * - 环形容量上限 MAX_ENTRIES：防止长时间编辑后内存无界增长。
 * - 纯数据模块（无 React/DOM 依赖），可在 node 环境直接单测。
 */

export type ExecutionKind = "event" | "action" | "api";
export type ExecutionStatus = "ok" | "error" | "info";

export interface ExecutionEntry {
  /** 单调递增序号（同时用作 React key） */
  seq: number;
  ts: number;
  kind: ExecutionKind;
  /** 组件 id（事件源或动作目标） */
  componentId: string;
  /** kind="event" 时的源事件名（如 node-click / onClick） */
  event?: string;
  /** kind="action"/"api" 时的动作名（如 callApi / setData） */
  action?: string;
  status: ExecutionStatus;
  /** 补充信息（HTTP 状态、错误消息等） */
  message?: string;
}

const MAX_ENTRIES = 50;

let seq = 0;
let entries: ExecutionEntry[] = [];
const subscribers = new Set<(list: ExecutionEntry[]) => void>();

/** 记一条执行反馈（引擎调用；UI 只读） */
export function recordExecution(entry: Omit<ExecutionEntry, "seq" | "ts">): void {
  seq += 1;
  const next: ExecutionEntry = { ...entry, seq, ts: Date.now() };
  entries =
    entries.length >= MAX_ENTRIES
      ? [...entries.slice(entries.length - MAX_ENTRIES + 1), next]
      : [...entries, next];
  for (const cb of subscribers) cb(entries);
}

/** 订阅执行反馈（返回退订函数；订阅时立即推一份当前快照） */
export function subscribeExecutions(cb: (list: ExecutionEntry[]) => void): () => void {
  subscribers.add(cb);
  cb(entries);
  return () => {
    subscribers.delete(cb);
  };
}

/** 清空（切场景/重开编辑器时调用） */
export function clearExecutions(): void {
  entries = [];
  for (const cb of subscribers) cb(entries);
}

/** 测试辅助：当前快照 */
export function getExecutions(): ExecutionEntry[] {
  return entries;
}
