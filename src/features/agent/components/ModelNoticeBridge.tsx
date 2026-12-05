/**
 * 刀 59（李先生口径：「商业模型量不够，要在最上面给用户提示，然后告诉他怎么切」）：
 * 模型故障/切换的**窗口顶部常驻横幅**。聊天流里一闪而过的 toast 撑不起"额度没了要花钱"
 * 这种决策信息 —— 横幅把三件事说清：**哪坏了（分型人话）→ 系统做了什么（已自动切给谁）→
 * 用户要做什么（充值 / 换模型 / 稍等再试）**。
 *
 * 挂点 = AppLayout + StandaloneLayout（每窗口一次），窗口级监听不依赖聊天面板挂载；
 * 编辑器、反推工作台、AI 助手、各独立窗共用同一条 `modelNotice` 状态源。
 */
import i18n from "../../../core/i18n";
import { useEffect } from 'react';
import { Alert, Box, Button, IconButton } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { listen } from '@tauri-apps/api/event';
import { useNavigate } from 'react-router-dom';
import { useAgentStore } from '../store/agentStore';
import { describeModelFaultKind, effectiveConversationModel, isModelFaultError, pickFallbackModel } from '../utils/conversationModel';

const FAULT_LABEL: Record<string, string> = {
  quota: i18n.t("features:ModelNoticeBridge.quota_1"),
  auth: i18n.t("features:ModelNoticeBridge.auth_2"),
  rate: i18n.t("features:ModelNoticeBridge.rate_3"),
  unreachable: i18n.t("features:ModelNoticeBridge.unreachable_4"),
  other: i18n.t("features:ModelNoticeBridge.other_5"),
};

export function ModelNoticeBridge({ showSettingsButton = true }: { showSettingsButton?: boolean }) {
  const notice = useAgentStore((s) => s.modelNotice);
  const setNotice = useAgentStore((s) => s.setModelNotice);
  const navigate = useNavigate();

  useEffect(() => {
    // ① 换模成功（后端容灾链接班）→ 橙色告知条：说清原因（带 reason 分型）与去向
    const unSwitch = listen<{ fromModel?: string; toModel?: string; reason?: string }>(
      'agent-model-switch',
      (event) => {
        const st = useAgentStore.getState();
        const name = (id?: string) => st.models.find((m) => m.id === id)?.name ?? id ?? i18n.t("features:ModelNoticeBridge.s_6");
        const fault = FAULT_LABEL[describeModelFaultKind(event.payload.reason)] ?? FAULT_LABEL.other;
        st.setModelNotice({
          tone: 'switched',
          text: i18n.t(`features:ModelNoticeBridge.t_7`, { p0: name(event.payload.fromModel), p1: fault, p2: name(event.payload.toModel) }),
          at: Date.now(),
        });
      },
    );
    // ② 模型类错误且链没救回来（agent-error 到达 = 整链打穿）→ 红色行动条
    // 刀 109：这条横幅是**唯一**的模型故障出口 —— 旧的刀 57 曾在 useAgentChat 里
    // 「自动换模型 + 自动重发」，两桩都是系统替用户做不该做的事：
    //   · 自动换：override 写进用户数据 ⇒ 应急态永久化（见 agentStore 注释）；
    //   · 自动重发：走 handleRegenerate ⇒ deleteMessagesAfter 清历史，而那一轮已落地的
    //     画布/文件效果清不掉 ⇒ 同一个站再写一遍（反推工作台里是数据事故）。
    // 现在：说清哪坏了（分型）+ 给一键（用户点才写 override）+ 重发由用户自己按「重新生成」。
    const unError = listen<{ error?: string; conversationId?: string }>('agent-error', (event) => {
      const err = event.payload?.error ?? '';
      if (!isModelFaultError(err)) return;
      const st = useAgentStore.getState();
      const fault = FAULT_LABEL[describeModelFaultKind(err)] ?? FAULT_LABEL.other;
      const convId = event.payload?.conversationId;
      const ids = st.models.map((m) => m.id);
      // 只给"当前正在看的那条会话"提供一键：给后台会话切模型、横幅却摆在眼前 = 指错地方
      let action: { modelId: string; label: string } | undefined;
      if (convId && convId === st.activeConversationId) {
        const conv = st.conversations.find((c) => c.id === convId);
        const agent = st.agents.find((a) => a.id === st.activeAgentId);
        const cur = effectiveConversationModel(conv?.metadata, agent?.modelId, ids);
        const next = pickFallbackModel(ids, cur, new Set<string>());
        if (next) {
          action = { modelId: next, label: i18n.t(`features:ModelNoticeBridge.t_8`, { p0: st.models.find((m) => m.id === next)?.name ?? next }) };
        }
      }
      const tail = action
        ? i18n.t("features:ModelNoticeBridge.s_9")
        : ids.length < 2
          ? i18n.t("features:ModelNoticeBridge.s_10")
          : i18n.t("features:ModelNoticeBridge.s_11");
      st.setModelNotice({
        tone: 'unavailable',
        text: i18n.t(`features:ModelNoticeBridge.t_12`, { p0: fault, p1: tail, p2: err.slice(0, 140) }),
        at: Date.now(),
        ...(action ? { action } : {}),
      });
    });
    return () => {
      void unSwitch.then((fn) => fn());
      void unError.then((fn) => fn());
    };
  }, []);

  // 自动切给-type 12 秒后让位（新事件会覆盖）；行动-type 常驻到用户处理/手动关闭
  useEffect(() => {
    if (!notice || notice.tone !== 'switched') return;
    const t = setTimeout(() => {
      const cur = useAgentStore.getState().modelNotice;
      if (cur && cur.at === notice.at) setNotice(null);
    }, 12000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);

  if (!notice) return null;
  return (
    <Box sx={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 1600, px: 1, pt: 0.5 }}>
      <Alert
        severity={notice.tone === 'unavailable' ? 'error' : 'warning'}
        variant="filled"
        sx={{ borderRadius: 1, fontSize: 12.5, py: 0.25, alignItems: 'center' }}
        action={(
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            {notice.action && (
              <Button
                color="inherit"
                size="small"
                variant="outlined"
                sx={{ fontSize: 12, borderColor: 'rgba(255,255,255,0.55)' }}
                onClick={() => {
                  const st = useAgentStore.getState();
                  const cid = st.activeConversationId;
                  if (!cid) return;
                  // 唯一写 override 的两条路之一：另一条是用户在顶栏下拉里手选（含「跟随助手」撤销）。
                  void st.setConversationModel(cid, notice.action!.modelId).then(() => {
                    st.setModelNotice({
                      tone: 'switched',
                      text: i18n.t(`features:ModelNoticeBridge.t_13`, { p0: notice.action!.label.replace(/^切到/, '') }),
                      at: Date.now(),
                    });
                  });
                }}
              >
                {notice.action.label}
              </Button>
            )}
            {showSettingsButton && notice.tone === 'unavailable' && (
              <Button color="inherit" size="small" sx={{ fontSize: 12 }} onClick={() => navigate('/settings')}>
                {i18n.t(`features:ModelNoticeBridge.t_15`)}
              </Button>
            )}
            <IconButton size="small" color="inherit" onClick={() => setNotice(null)} aria-label={i18n.t("features:ModelNoticeBridge.s_14")}>
              <CloseIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Box>
        )}
      >
        {notice.text}
      </Alert>
    </Box>
  );
}
