/**
 * 刀 59（李先生口径：「商业模型量不够，要在最上面给用户提示，然后告诉他怎么切」）：
 * 模型故障/切换的**窗口顶部常驻横幅**。聊天流里一闪而过的 toast 撑不起"额度没了要花钱"
 * 这种决策信息 —— 横幅把三件事说清：**哪坏了（分型人话）→ 系统做了什么（已自动切给谁）→
 * 用户要做什么（充值 / 换模型 / 稍等再试）**。
 *
 * 挂点 = AppLayout + StandaloneLayout（每窗口一次），窗口级监听不依赖聊天面板挂载；
 * 编辑器、反推工作台、AI 助手、各独立窗共用同一条 `modelNotice` 状态源。
 */
import { useEffect } from 'react';
import { Alert, Box, Button, IconButton } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { listen } from '@tauri-apps/api/event';
import { useNavigate } from 'react-router-dom';
import { useAgentStore } from '../store/agentStore';
import { describeModelFaultKind, effectiveConversationModel, isModelFaultError, pickFallbackModel } from '../utils/conversationModel';

const FAULT_LABEL: Record<string, string> = {
  quota: '额度/用量已耗尽（商业模型需充值或关闭“仅用免费额度”）',
  auth: 'API 密钥无效或已过期',
  rate: '服务商限流（繁忙），暂时排队不进',
  unreachable: '模型服务连不上（本地服务未开 / 网络不通）',
  other: '模型报错',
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
        const name = (id?: string) => st.models.find((m) => m.id === id)?.name ?? id ?? '未知模型';
        const fault = FAULT_LABEL[describeModelFaultKind(event.payload.reason)] ?? FAULT_LABEL.other;
        st.setModelNotice({
          tone: 'switched',
          text: `模型「${name(event.payload.fromModel)}」${fault}，已自动切换到「${name(event.payload.toModel)}」继续干活。`,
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
          action = { modelId: next, label: `切到「${st.models.find((m) => m.id === next)?.name ?? next}」` };
        }
      }
      const tail = action
        ? '点右侧「切到…」即刻改用可用模型（切完请您亲手点「重新生成」—— 已落地的改动不该被自动重做一遍）。'
        : ids.length < 2
          ? '当前只配置了 1 个模型 ⇒ 没有可接班的：到「设置 → AI 模型」加第二枚，之后故障时这里会给出可点的一键。'
          : '备用模型都没接上 —— 打开「设置 → AI 模型」充值、换密钥或换可用模型。';
      st.setModelNotice({
        tone: 'unavailable',
        text: `${fault}，任务已停。${tail}原始错误：${err.slice(0, 140)}`,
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
                      text: `已切到${notice.action!.label.replace(/^切到/, '')}。请点「重新生成」继续 —— 已落地的工具效果不自动重做。`,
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
                打开模型设置
              </Button>
            )}
            <IconButton size="small" color="inherit" onClick={() => setNotice(null)} aria-label="关闭提示">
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
