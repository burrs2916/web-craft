/**
 * AI 助手接通道（刀1 · M8-1a/1b/1d 的公共地基）。
 *
 * 解决的问题：从编辑器等非 Agent 页面一跳进入 AI 助手并把一条
 * **带作业上下文的指令**自动发出——让"交给 AI 继续"成为按钮而不是人肉复制粘贴。
 *
 * 设计约束：
 * - HashRouter（App.tsx），跨页跳转用 location.hash 即可，无需持有 navigate 引用；
 * - 消费端唯一：useAgentChat 挂载/更新时 consumeHandoff()（取走即清空，天然防双发）；
 * - 只存内存不落库：交接是一次性的会话动作，重启后 LEDGER/resumeQueue 仍是事实源
 *   （账本 §"磁盘优先"），这里不制造第二事实源。
 */
import { create } from 'zustand';

export interface AiHandoffRequest {
  id: string;
  /** 交给 AI 助手的完整指令文本（进对话即用户消息） */
  prompt: string;
  /**
   * 刀 78（2026-11-02 李先生裁决）：会话流里**显示并落库**的人话文本。
   * prompt 是给 AI 的完整作业指令书（后台提示词），不该作为用户气泡打进对话流 ——
   * 用户看到的是一句话（如「发起整站反推：/path → 站点 X」），AI 收到的是整本任务书。
   * 缺省 = prompt（短人话的旧调用方零改动兼容）。
   */
  display?: string;
  /** 新会话标题（仅 newConversation 为 true 时生效） */
  title?: string;
  /** true = 先开新会话再发送（默认）；false = 发到当前会话（看板卡"就地续跑"用） */
  newConversation: boolean;
  /**
   * true = **不跳路由**，就地投递（刀 53：编辑器里内嵌 AgentChat 时用）。
   * 为什么需要：AI 直控画布的前提是编辑器窗口里有 CanvasOpsHost 在监听请求；
   * 若为了发起对话而整页跳到 /agent，SceneEditor 卸载、host 消失，
   * AI 的每一次 canvas_ops 都会等到超时（WC_CANVAS_NO_EDITOR）。
   */
  stay?: boolean;
  /**
   * 刀 92 · ㉕①：指定执行这次交接的助手（工作台专属助手绑定用）。
   * 缺省 = 沿用消费端当前 activeAgentId —— 所有旧调用方语义零变化。
   */
  agentId?: string;
  createdAt: number;
}

interface AiHandoffState {
  pending: AiHandoffRequest | null;
  requestHandoff: (
    prompt: string,
    opts?: { title?: string; newConversation?: boolean; stay?: boolean; display?: string; agentId?: string },
  ) => void;
  consumeHandoff: () => AiHandoffRequest | null;
  clearHandoff: () => void;
}

export const useAiHandoffStore = create<AiHandoffState>()((set, get) => ({
  pending: null,

  requestHandoff: (prompt, opts) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    set({
      pending: {
        id: `handoff-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        prompt: trimmed,
        display: opts?.display?.trim() || undefined,
        title: opts?.title,
        newConversation: opts?.newConversation !== false,
        // 刀 92：专属助手 id 只有工作台会带；trim 后空不落字段（与 display 同纪律）。
        agentId: opts?.agentId?.trim() || undefined,
        createdAt: Date.now(),
      },
    });
    // stay=true：请求就摆在这里，当前页内挂载的 AgentChat 会自行取走并发送，
    // 此刻**绝不能**跳路由（跳走就把要干活的编辑器卸了）。
    if (opts?.stay !== true) gotoRoute('/agent');
  },

  consumeHandoff: () => {
    const req = get().pending;
    if (req) set({ pending: null });
    return req;
  },

  clearHandoff: () => set({ pending: null }),
}));

/** HashRouter 跳转（不依赖组件树里的 useNavigate，模块级可用） */
function gotoRoute(path: string): void {
  if (typeof window === 'undefined') return; // node 测试/SSR：只留投递记录，不跳路由
  const target = `#${path}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

/** 便捷入口：非组件代码（回调、卡片按钮）里直接调用 */
export function handoffToAi(
  prompt: string,
  opts?: { title?: string; newConversation?: boolean; stay?: boolean; display?: string; agentId?: string },
): void {
  useAiHandoffStore.getState().requestHandoff(prompt, opts);
}

/**
 * 刀 78 纯函数：消费端（useAgentChat）取两份文本的唯一判据 ——
 * 显示 = display（trim 后非空才算），否则回退 prompt；执行 = prompt 永远整本。
 */
export function resolveHandoffDisplay(req: { prompt: string; display?: string }): string {
  const d = req.display?.trim();
  return d && d.length > 0 ? d : req.prompt;
}
