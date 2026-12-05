import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@mui/material/styles';
import { listen } from '@tauri-apps/api/event';
import { useAgentStore } from '../../store/agentStore';
import { useAiHandoffStore, resolveHandoffDisplay } from '../../../../store/aiHandoffStore';
import type { MessageDto } from '../../../../proto/agent';
import { useNotify } from '../../../../core/notification';
import i18n from '../../../../core/i18n';
import { runAgent, saveMessage, stopAgent, respondPermission, cleanupOldConversations } from '../../../../core/services/agent.service';
import { localizeBackendError } from '../../../../core/backendError';
import { effectiveConversationModel } from '../../utils/conversationModel';
import type { ToolCallDisplay } from '../../../../components/chat/ChatComponents';
import type { FileAttachment } from '../../../../components/chat/ChatComponents';
import type { RepairPlanData } from '../RepairProgressPanel';
import type {
  StreamChunk, StreamDone, StreamError, ToolCallPayload,
  StreamingToolCallDelta, StreamingToolCall,
  PermissionRequestPayload, AgentStatus, AgentStatusPayload,
} from './types';

export function useAgentChat(options?: { boundAgentId?: string }) {
  const {
    messages, activeConversationId, activeAgentId: storeActiveAgentId,
    agents, conversations, models,
    loadMessages, addMessage, updateMessage, createConversation, deleteConversation,
    updateConversationTitle, loadConversations, loadAgents, loadModels, deleteMessagesAfter,
  } = useAgentStore();
  /**
   * 刀 92 · ㉕①：专属助手绑定（AI 反推工作台用；其余宿主全部不传 = undefined）。
   * 传了 ⇒ 本面板的会话列表/自动建会话/发送/清理全部认它，且**不读不写**全局
   * activeAgentId —— 主编辑器“头部换助手”的既有的语义一字不动（红线）。
   * 不传 ⇒ activeAgentId === storeActiveAgentId，所有行为与既往逐帧相同。
   * （下文所有对 activeAgentId 的引用因此自动认绑定值，无需逐处改 = 最小改动面。）
   */
  const activeAgentId = options?.boundAgentId ?? storeActiveAgentId;
  const notify = useNotify().notify;
  /** 刀 77a：本会话的模型覆盖 → run_agent 的 model_id 参数。
   *  只传"override 且模型仍在册"的 id；其余传 null 让 Rust 回退链（助手绑定模型）裁决 —— 单一判据，两处发送点共用。 */
  const conversationModelArg = (convId: string): string | null => {
    const conv = useAgentStore.getState().conversations.find((c) => c.id === convId);
    return effectiveConversationModel(conv?.metadata, null, useAgentStore.getState().models.map((m) => m.id));
  };

  const { t } = useTranslation('agent');
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';
  const agentColor = isDark ? '#CE93D8' : '#7B1FA2';
  const userColor = isDark ? '#60A5FA' : '#1D4ED8';
  const mutedBorder = isDark ? 'rgba(48,54,61,0.6)' : 'rgba(0,0,0,0.08)';

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingReasoning, setStreamingReasoning] = useState('');
  const [toolCalls, setToolCalls] = useState<ToolCallDisplay[]>([]);
  const [streamingToolCalls, setStreamingToolCalls] = useState<StreamingToolCall[]>([]);
  const [permissionRequest, setPermissionRequest] = useState<PermissionRequestPayload | null>(null);
  const [deleteConvConfirm, setDeleteConvConfirm] = useState<string | null>(null);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [repairPlan, setRepairPlan] = useState<RepairPlanData | null>(null);
  const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const streamingMsgIdRef = useRef<string | null>(null);
  /* 刀 57 的"重试账本"随该层一起退役（刀 109）：系统不再自动换模，也就无需记"试到第几枚"。 */
  // 错误监听要调"重新生成"，但后者定义在后面 → 用 ref 常鲜，避免闭包拿到旧函数/声明顺序死结
  const handleRegenerateRef = useRef<(id: string) => Promise<void>>(async () => undefined);
  const toolCallCounterRef = useRef(0);

  // 合并流式工具调用和正式工具调用，流式的在前（正在生成中），正式的在后（正在执行/已完成）
  const combinedToolCalls = useMemo<ToolCallDisplay[]>(() => {
    const streaming: ToolCallDisplay[] = streamingToolCalls.map((stc, idx) => ({
      id: `streaming-${stc.index}-${idx}`,
      toolName: stc.name || '...',
      arguments: (() => {
        try {
          return stc.arguments ? JSON.parse(stc.arguments) : {};
        } catch {
          return { _raw: stc.arguments };
        }
      })(),
      result: null,
      success: null,
      status: 'streaming',
    }));
    return [...streaming, ...toolCalls];
  }, [streamingToolCalls, toolCalls]);

  useEffect(() => {
    loadAgents();
    loadModels();
  }, [loadAgents, loadModels]);

  /**
   * 刀 111（李先生口径「不要每次开窗都新建会话，要续上次工作」）：
   * 反推工作台是独立 Tauri 窗，每次开窗 store 全新、conversations=[] —— 旧逻辑在
   * loadConversations 异步回来之前就因 length===0 建了一条空白会话并落库，于是每次开窗
   * 口袋里多一条空会话、还回不到上次真干活的那条（history 菜单自己按 updatedAt 排序，
   * 恰恰证明 store 数组本身无序，旧代码取 conversations[0] 不保证最近）。
   * 修法：先异步 load，load 回来后再裁决 —— 零会话才新建（首次使用），否则按 updatedAt
   * 降序取**最近一条**续用；activeAgentId 切换时作废上一轮的待选，避免串台。
   */
  useEffect(() => {
    if (!activeAgentId) {
      useAgentStore.getState().setActiveConversation(null);
      return;
    }
    let cancelled = false;
    void loadConversations(activeAgentId).then(() => {
      if (cancelled) return;
      const st = useAgentStore.getState();
      if (st.activeConversationId) return; // 用户已选 / 上一轮已建，不动
      if (st.conversations.length === 0) {
        void createConversation(activeAgentId, t('chat.new_conversation_title'));
      } else {
        const recent = [...st.conversations].sort((a, b) =>
          String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')),
        )[0];
        st.setActiveConversation(recent.id);
      }
    });
    return () => { cancelled = true; };
  }, [activeAgentId, loadConversations, createConversation, t]);

  useEffect(() => {
    if (activeConversationId) {
      loadMessages(activeConversationId);
    }
    // 切换会话时清理所有运行时状态，确保会话间完全隔离
    setStreamingContent('');
    setStreamingReasoning('');
    setToolCalls([]);
    setStreamingToolCalls([]);
    setAgentStatus(null);
    setLoading(false);
    setRepairPlan(null);
    setPermissionRequest(null);
    streamingMsgIdRef.current = null;
    toolCallCounterRef.current = 0;
  }, [activeConversationId, loadMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent, toolCalls]);

  useEffect(() => {
    const unlistenChunk = listen<StreamChunk>('agent-chunk', (event) => {
      if (event.payload.conversationId === activeConversationId) {
        const chunk = event.payload.chunk;
        // 工具调用流式增量（\x02 前缀 + JSON）
        if (chunk.startsWith('\x02')) {
          try {
            const deltas: StreamingToolCallDelta[] = JSON.parse(chunk.slice(1));
            setStreamingToolCalls((prev) => {
              const next = [...prev];
              for (const delta of deltas) {
                const idx = next.findIndex((tc) => tc.index === delta.index);
                if (idx === -1) {
                  next.push({
                    index: delta.index,
                    id: delta.id,
                    name: delta.function?.name ?? '',
                    arguments: delta.function?.arguments ?? '',
                    isStreaming: true,
                  });
                } else {
                  const tc = next[idx];
                  next[idx] = {
                    ...tc,
                    id: delta.id ?? tc.id,
                    name: (tc.name + (delta.function?.name ?? '')).trim(),
                    arguments: tc.arguments + (delta.function?.arguments ?? ''),
                    isStreaming: true,
                  };
                }
              }
              return next;
            });
          } catch (e) {
            // 静默忽略解析错误
          }
        }
        // 完成原因（\x03 前缀）
        else if (chunk.startsWith('\x03')) {
          // 流式工具调用生成完成，标记为非 streaming 状态
          const reason = chunk.slice(1);
          if (reason === 'tool_calls' || reason === 'tool_use') {
            setStreamingToolCalls((prev) => prev.map((tc) => ({ ...tc, isStreaming: false })));
          }
        }
        // 思考过程（\x04 前缀）
        else if (chunk.startsWith('\x04')) {
          const reasoningText = chunk.slice(1);
          if (reasoningText) {
            setStreamingReasoning((prev) => prev + reasoningText);
          }
        }
        // 普通文本内容
        else {
          setStreamingContent((prev) => prev + chunk);
        }
      }
    });

    const unlistenDone = listen<StreamDone>('agent-done', async (event) => {
      if (event.payload.conversationId === activeConversationId) {
        const msgId = streamingMsgIdRef.current;
        if (msgId) {
          updateMessage(msgId, event.payload.response);
        }
        if (activeConversationId) {
          try {
            await loadMessages(activeConversationId);
          } catch (err) { console.error('AgentChat: failed to load messages after agent-done', err); }
          const conv = useAgentStore.getState().conversations.find((c) => c.id === activeConversationId);
          if (conv) {
            const isDefaultTitle = conv.title === t('chat.new_conversation_title') || conv.title === 'New Conversation' || conv.title === 'AI Copilot';
            if (isDefaultTitle) {
              const msgs = useAgentStore.getState().messages;
              const firstUserMsg = msgs.find((m) => m.role === 'user');
              if (firstUserMsg) {
                const autoTitle = firstUserMsg.content.replace(/\[(?:附件|Attachment):.*?\]\s*/g, '').trim().slice(0, 40);
                if (autoTitle) {
                  updateConversationTitle(activeConversationId, autoTitle).catch((e) => { console.error('AgentChat: conversation title update', e); });
                }
              }
            }
          }
        }
        setStreamingContent('');
        setStreamingReasoning('');
        setStreamingToolCalls([]);
        setLoading(false);
        streamingMsgIdRef.current = null;
      }
    });

    const unlistenError = listen<StreamError>('agent-error', (event) => {
      if (event.payload.conversationId === activeConversationId) {
        const msgId = streamingMsgIdRef.current;
        if (msgId) {
          updateMessage(msgId, `❌ ${event.payload.error}`);
        }
        setStreamingContent('');
        setStreamingReasoning('');
        setStreamingToolCalls([]);
        setLoading(false);
        streamingMsgIdRef.current = null;

        // 刀 57 → 刀 109 撤销：这里原本"自动挑一枚备用 → 写进会话 override → 自动重新生成"。
        // 两件都不该由系统替用户做：
        //   · override 是**用户数据**，自动写 ⇒ 应急态永久化（运行前健康轮转在 override 存在时
        //     刻意跳过 ⇒ 主模型额度恢复了这条会话也不回头，只能手动点「跟随助手」）；
        //   · 「重新生成」第一步是 deleteMessagesAfter —— 历史删得掉，那一轮**已落地的画布/文件
        //     /命令效果删不掉** ⇒ 同一个站再写一遍，在 AI 直控画布的工作台里是数据事故。
        // 现在：模型故障的唯一出口是顶部横幅（ModelNoticeBridge）—— 分型说清哪坏了 +
        // 给可点的「切到 X」（用户点才写 override）+ 重发由用户自己按「重新生成」。
        // 引擎侧容灾（无上限有序链 + 健康账 TTL + 容量降级）不受影响，它本来就是每轮临时裁决。
      }
    });

    const unlistenToolCall = listen<ToolCallPayload>('agent-tool-call', (event) => {
      if (event.payload.conversationId === activeConversationId) {
        const tc = event.payload.toolCall;
        if (tc.status === 'running') {
          toolCallCounterRef.current += 1;
          const id = `tc-${toolCallCounterRef.current}`;
          // 工具开始执行时，移除第一个流式工具调用（按顺序对应）
          setStreamingToolCalls((prev) => prev.slice(1));
          setToolCalls((prev) => [...prev, {
            id, toolName: tc.tool_name, arguments: tc.arguments,
            result: null, success: null, status: 'running',
            durationMs: null,
          }]);
        } else if (tc.status === 'denied') {
          setToolCalls((prev) => {
            const last = prev.length - 1;
            if (last >= 0 && prev[last].status === 'running') {
              const updated = [...prev];
              updated[last] = { ...updated[last], result: tc.result, success: false, status: 'denied', durationMs: tc.duration_ms ?? null };
              return updated;
            }
            return prev;
          });
        } else {
          setToolCalls((prev) => {
            const last = prev.length - 1;
            if (last >= 0 && prev[last].status === 'running') {
              const updated = [...prev];
              updated[last] = { ...updated[last], result: tc.result, success: tc.success, status: 'done', durationMs: tc.duration_ms ?? null };
              return updated;
            }
            return prev;
          });
        }
      }
    });

    const unlistenPermission = listen<PermissionRequestPayload>('agent-permission-request', (event) => {
      if (event.payload.conversationId === activeConversationId) {
        setPermissionRequest(event.payload);
      }
    });

    const unlistenRepairProgress = listen<RepairPlanData & { conversationId: string }>('agent-repair-progress', (event) => {
      if (event.payload.conversationId === activeConversationId) {
        setRepairPlan(event.payload);
      }
    });

    const unlistenStatus = listen<AgentStatusPayload>('agent-status', (event) => {
      if (event.payload.conversationId === activeConversationId) {
        setAgentStatus({
          status: event.payload.status,
          iteration: event.payload.iteration,
          maxIterations: event.payload.maxIterations,
          detail: event.payload.detail,
          streamStats: event.payload.streamStats || null,
          contextUsage: event.payload.contextUsage || null,
        });
        // 完成时清除状态
        if (event.payload.status === 'done') {
          setTimeout(() => setAgentStatus(null), 1500);
        }
      }
    });

    // 刀 58（李先生口径：「切了哪个模型要立刻联动，别让我还看到旧模型」）：
    // 后端容灾链换模的事件 → 记入 runtimeModelByConv（头部/工作台/徽标**五处同源显示**）。
    // 刀 109 收口：这里**不再把换模结果持久化成会话 override**。原注释的理由是
    // "不再每次先撞死模型再空耗一轮容灾"——而那件事服务端已经做了（运行前健康轮转 刀 98 +
    // 30min TTL 刀 108）：每轮临时裁决、有保质期、会自愈、且不写用户数据。
    // 用永久写库去重复一个本来有界的机制，代价就是应急态棘轮 —— 已拆。
    const unlistenModelSwitch = listen<{ conversationId?: string; fromModel?: string; toModel?: string }>(
      'agent-model-switch',
      (event) => {
        const { conversationId: scConvId, fromModel, toModel } = event.payload;
        if (!scConvId || !toModel) return;
        useAgentStore.getState().setRuntimeModel(scConvId, {
          toModel, fromModel: fromModel ?? '', at: Date.now(),
        });
        if (scConvId === activeConversationId) {
          const st = useAgentStore.getState();
          const name = st.models.find((m) => m.id === toModel)?.name ?? toModel;
          // 刀 59 → 刀 108 收口：横幅**只由 ModelNoticeBridge 写**（那里有故障分型文案）。
          // 此前两处都写同一个单值 modelNotice，谁后到谁赢 ⇒ 精细文案会被这句笼统的覆盖掉。
          notify(i18n.t(`features:useAgentChat.t_1`, { p0: name }), 'info');
        }
      },
    );

    return () => {
      unlistenChunk.then((fn) => fn());
      unlistenDone.then((fn) => fn());
      unlistenError.then((fn) => fn());
      unlistenToolCall.then((fn) => fn());
      unlistenPermission.then((fn) => fn());
      unlistenRepairProgress.then((fn) => fn());
      unlistenStatus.then((fn) => fn());
      unlistenModelSwitch.then((fn) => fn());
    };
  }, [activeConversationId, updateMessage]);

  const handlePermissionResponse = useCallback(async (approved: boolean, alwaysAllow: boolean) => {
    if (permissionRequest) {
      try {
        await respondPermission(permissionRequest.conversationId, approved, alwaysAllow);
      } catch (err) { console.error('AgentChat: failed to respond to permission', err); }
      setPermissionRequest(null);
    }
  }, [permissionRequest]);

  /**
   * 发送一轮对话（刀1 起参数化）：displayContent 进消息流/落库，runContent 交给
   * agent（历史行为：附件前缀只展示不转发）；convId 由调用方显式传入，
   * 让程序化接手（aiHandoffStore）可以指定"刚新建的会话"而不受闭包状态时序影响。
   */
  const dispatchRun = useCallback(async (displayContent: string, runContent: string, convId: string, agentIdOverride?: string) => {
    const runAgentId = agentIdOverride ?? activeAgentId;
    if (!runAgentId) return;

    // 未绑模型闸门（2026-12 李先生口径：模型由用户自己绑，没绑提示，绝不静默替挑）：
    // 会话 override 与助手绑定都解析不出在册模型 ⇒ 不发送、不落消息，窗口横幅指路。
    // 后端此时也会拒绝（resolve_run_model_id），但那是一句英文报错 —— 闸门给出的是行动指引。
    {
      const st = useAgentStore.getState();
      const agent = st.agents.find((a) => a.id === runAgentId);
      const conv = st.conversations.find((c) => c.id === convId);
      const effective = effectiveConversationModel(conv?.metadata, agent?.modelId, st.models.map((m) => m.id));
      if (!effective) {
        st.setModelNotice({
          tone: 'unavailable',
          text: i18n.t(`features:useAgentChat.t_2`, { p0: agent?.name ?? runAgentId }),
          at: Date.now(),
        });
        return;
      }
    }

    const userMsg: MessageDto = {
      id: crypto.randomUUID(),
      conversationId: convId,
      role: 'user',
      content: displayContent,
      toolCalls: '',
      isError: 0,
      createdAt: Date.now(),
    };

    addMessage(userMsg);
    setInput('');
    setAttachments([]);
    setLoading(true);
    setToolCalls([]);
    setStreamingToolCalls([]);
    setRepairPlan(null);
    toolCallCounterRef.current = 0;

    try { await saveMessage(userMsg); } catch (err) { console.error('AgentChat: failed to save message', err); notify(t('chat.message_save_failed'), 'error'); }

    const assistantMsgId = crypto.randomUUID();
    streamingMsgIdRef.current = assistantMsgId;

    const assistantMsg: MessageDto = {
      id: assistantMsgId,
      conversationId: convId,
      role: 'assistant',
      content: '',
      toolCalls: '',
      isError: 0,
      createdAt: Date.now(),
    };
    addMessage(assistantMsg);
    setStreamingContent('');
    setStreamingReasoning('');

    try {
      await runAgent(runAgentId, runContent, convId, undefined, conversationModelArg(convId));
    } catch (e) {
      updateMessage(assistantMsgId, `❌ ${localizeBackendError(e)}`);
      setStreamingContent('');
      setStreamingReasoning('');
      setLoading(false);
      streamingMsgIdRef.current = null;
    }
  }, [activeAgentId, addMessage, updateMessage, notify, t]);

  const handleSend = useCallback(async () => {
    if (!input.trim() || !activeConversationId || !activeAgentId) return;

    let messageContent = input.trim();
    if (attachments.length > 0) {
      const attachmentText = attachments.map((f) => `[${t('agent.attachment')}: ${f.path}]`).join('\n');
      messageContent = `${attachmentText}\n\n${messageContent}`;
    }

    await dispatchRun(messageContent, input.trim(), activeConversationId);
  }, [input, attachments, activeConversationId, activeAgentId, dispatchRun, t]);

  /**
   * AI 接通道消费端（刀1 地基）：向导 / 作业看板卡 / 编辑器属性栏经
   * handoffToAi() 投递的指令在这里自动发送。守卫：agent 未就绪或正在回答时
   * 不取件（pending 保留，loading 落回后本 effect 重跑），避免打断进行中的会话。
   */
  const pendingHandoff = useAiHandoffStore((s) => s.pending);
  useEffect(() => {
    // 刀 92：交接点名了助手就用点名的（工作台专属助手）；没点名 ⇒ 旧口径不变。
    const handoffAgentId = pendingHandoff?.agentId ?? activeAgentId;
    if (!pendingHandoff || !handoffAgentId || loading) return;
    const req = useAiHandoffStore.getState().consumeHandoff();
    if (!req) return;
    void (async () => {
      try {
        let convId = useAgentStore.getState().activeConversationId;
        if (!convId || req.newConversation) {
          const conv = await createConversation(handoffAgentId, req.title || i18n.t("features:useAgentChat.s_3"));
          if (!conv) return;
          convId = conv.id;
          // 等切会话的副作用（清流式态/载入消息）就位，再向新会话投递
          for (let i = 0; i < 40 && useAgentStore.getState().activeConversationId !== convId; i++) {
            await new Promise((r) => setTimeout(r, 25));
          }
        }
        if (!convId) return;
        // 刀 78：display 进消息流/落库（人话一句），run 交整本任务书（后台提示词不再打印给用户）。
        // 刀 92：run 侧同认 handoffAgentId —— 会话建在谁名下，就在谁身上跑（不允许 A 名下会话 B 来跑）。
        await dispatchRun(resolveHandoffDisplay(req), req.prompt, convId, handoffAgentId);
      } catch (err) {
        notify(i18n.t(`features:useAgentChat.t_4`, { p0: localizeBackendError(err) }));
      }
    })();
  }, [pendingHandoff, activeAgentId, loading, createConversation, dispatchRun, notify]);

  const handleStop = async () => {
    if (activeConversationId) {
      try {
        await stopAgent(activeConversationId);
      } catch (err) { console.error('AgentChat: failed to stop agent', err); }
    }
    setLoading(false);
    setStreamingContent('');
    setStreamingReasoning('');
    streamingMsgIdRef.current = null;
  };

  const handleNewChat = async () => {
    if (activeAgentId) {
      await createConversation(activeAgentId, t('chat.new_conversation_title'));
    }
  };

  const handleDeleteConversation = useCallback(async (convId: string) => {
    await deleteConversation(convId);
    setDeleteConvConfirm(null);
  }, [deleteConversation]);

  const handleCleanupConversations = useCallback(async () => {
    if (!activeAgentId) return;
    if (!confirm(i18n.t("common.dialog.confirm_cleanup_conversations"))) return;
    setCleaningUp(true);
    try {
      const deleted = await cleanupOldConversations(activeAgentId, 20, 30);
      notify(i18n.t(`features:useAgentChat.t_5`, { p0: deleted }));
      // 刷新列表
      if (activeAgentId) {
        loadConversations(activeAgentId);
      }
    } catch (err) {
      notify(i18n.t(`features:useAgentChat.t_6`, { p0: localizeBackendError(err) }));
    } finally {
      setCleaningUp(false);
    }
  }, [activeAgentId, notify]);

  const handleEditMessage = useCallback((_messageId: string, content: string) => {
    const cleaned = content.replace(/\[(?:附件|Attachment):.*?\]\s*/g, '').trim();
    setInput(cleaned);
  }, []);

  const handleRegenerate = useCallback(async (assistantMsgId: string) => {
    if (!activeConversationId || !activeAgentId || loading) return;
    // 未绑模型闸门（口径同 dispatchRun）：重发同样不该无声撞后端英文报错。
    {
      const st = useAgentStore.getState();
      const agent = st.agents.find((a) => a.id === activeAgentId);
      const conv = st.conversations.find((c) => c.id === activeConversationId);
      if (!effectiveConversationModel(conv?.metadata, agent?.modelId, st.models.map((m) => m.id))) {
        st.setModelNotice({
          tone: 'unavailable',
          text: i18n.t(`features:useAgentChat.t_7`, { p0: agent?.name ?? activeAgentId }),
          at: Date.now(),
        });
        return;
      }
    }
    const msgIdx = messages.findIndex((m) => m.id === assistantMsgId);
    if (msgIdx < 0) return;
    const prevUserMsg = [...messages].slice(0, msgIdx).reverse().find((m) => m.role === 'user');
    if (!prevUserMsg) return;
    await deleteMessagesAfter(activeConversationId, prevUserMsg.id);
    await loadMessages(activeConversationId);
    setLoading(true);
    setToolCalls([]);
    toolCallCounterRef.current = 0;
    const newAssistantMsgId = crypto.randomUUID();
    streamingMsgIdRef.current = newAssistantMsgId;
    const assistantMsg: MessageDto = {
      id: newAssistantMsgId,
      conversationId: activeConversationId,
      role: 'assistant',
      content: '',
      toolCalls: '',
      isError: 0,
      createdAt: Date.now(),
    };
    addMessage(assistantMsg);
    setStreamingContent('');
    setStreamingReasoning('');
    try {
      await runAgent(activeAgentId, prevUserMsg.content.replace(/\[(?:附件|Attachment):.*?\]\s*/g, '').trim(), activeConversationId, undefined, conversationModelArg(activeConversationId));
    } catch (e) {
      updateMessage(newAssistantMsgId, `❌ ${localizeBackendError(e)}`);
      setStreamingContent('');
      setStreamingReasoning('');
      setLoading(false);
      streamingMsgIdRef.current = null;
    }
  }, [activeConversationId, activeAgentId, loading, messages, deleteMessagesAfter, loadMessages, addMessage, updateMessage]);
  // 刀 57：让错误监听永远调到最新的重新生成实现（内部走 conversationModelArg，切换后的模型即刻生效）
  handleRegenerateRef.current = handleRegenerate;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const activeAgent = agents.find((a) => a.id === activeAgentId);
  const activeConversation = conversations.find((c) => c.id === activeConversationId);

  return {
    // 主题与文案
    t, isDark, agentColor, userColor, mutedBorder,
    // 数据
    messages, activeConversationId, activeAgentId, agents, conversations, models,
    activeAgent, activeConversation,
    // 输入与加载
    input, setInput, attachments, setAttachments, loading,
    // 流式渲染状态
    streamingContent, streamingReasoning, combinedToolCalls, agentStatus, streamingMsgIdRef,
    repairPlan, messagesEndRef,
    // 权限
    permissionRequest, handlePermissionResponse,
    // 会话管理
    deleteConvConfirm, setDeleteConvConfirm, handleDeleteConversation,
    cleaningUp, handleCleanupConversations, handleNewChat,
    // 发送
    handleSend, handleStop, handleKeyDown,
    // 消息操作
    handleEditMessage, handleRegenerate,
  };
}