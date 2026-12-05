import i18n from "../../../../core/i18n";
import { useState } from 'react';
import {
  Box, IconButton, Typography, Chip, Tooltip, Menu,
  Select, MenuItem, FormControl, CircularProgress,
} from '@mui/material';
import {
  Robot, Plus as PlusIcon, TrashIcon,
  ChatCircleDotsIcon, ClockCounterClockwise, WarningCircle as WarningCircleIcon,
} from '@phosphor-icons/react';
import { useAgentStore } from '../../store/agentStore';
import { effectiveConversationModel, parseModelOverride } from '../../utils/conversationModel';
import type { AgentDto, ModelDto, ConversationDto } from '../../../../proto/agent';
import type { TFunction } from 'i18next';

interface Props {
  agents: AgentDto[];
  models: ModelDto[];
  conversations: ConversationDto[];
  activeAgentId: string | null;
  activeConversationId: string | null;
  agentColor: string;
  isDark: boolean;
  cleaningUp: boolean;
  onNewChat: () => void;
  onCleanupConversations: () => void;
  hideConversationBar?: boolean;
  onRequestDeleteConversation: (convId: string) => void;
  t: TFunction;
}

export function AgentChatHeader({
  agents, models, conversations, activeAgentId, activeConversationId,
  agentColor, isDark, cleaningUp,
  onNewChat, onCleanupConversations, onRequestDeleteConversation, hideConversationBar, t,
}: Props) {
  const [historyAnchor, setHistoryAnchor] = useState<HTMLElement | null>(null);
  // 刀 58：容灾链实际换模的实时账本（useAgentChat 收 agent-model-switch 写入）
  const runtimeMap = useAgentStore((s) => s.runtimeModelByConv);
  return (
    <Box sx={{ px: 2, pt: 1.5, pb: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <FormControl size="small" sx={{ flex: 1 }}>
          <Select
            value={activeAgentId || ''}
            displayEmpty
            onChange={(e) => {
              if (e.target.value) {
                useAgentStore.getState().setActiveAgent(e.target.value);
              }
            }}
            renderValue={(value) => {
              if (!value) {
                return (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}>
                    <ChatCircleDotsIcon size={16} />
                    <Typography variant="body2" sx={{ fontSize: 13 }}>
                      {t('chat.select_agent_placeholder')}
                    </Typography>
                  </Box>
                );
              }
              const agent = agents.find((a) => a.id === value);
              const model = agent ? models.find((m) => m.id === agent.modelId) : null;
              return (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box sx={{
                    width: 22, height: 22, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: `linear-gradient(135deg, ${agentColor} 0%, ${isDark ? '#EA80FC' : '#9C27B0'} 100%)`, color: '#fff', flexShrink: 0,
                  }}>
                    <Robot size={11} weight="bold" />
                  </Box>
                  <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }}>
                    {agent?.name || ''}
                  </Typography>
                  {model && (
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 10, bgcolor: `${agentColor}10`, px: 0.75, py: 0.25, borderRadius: 1 }}>
                      {model.name}
                    </Typography>
                  )}
                </Box>
              );
            }}
            sx={{
              borderRadius: 2, bgcolor: `${agentColor}08`,
              '& .MuiSelect-select': { py: 0.75, pr: 3 },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: `${agentColor}20` },
              '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: `${agentColor}40` },
              '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: `${agentColor}60` },
            }}
          >
            {agents.length === 0 && (
              <MenuItem disabled value="">
                <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: 12 }}>
                  {t('agent.no_agents')}
                </Typography>
              </MenuItem>
            )}
            {agents.map((agent) => {
              const model = models.find((m) => m.id === agent.modelId);
              return (
                <MenuItem key={agent.id} value={agent.id}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
                    <Box sx={{
                      width: 24, height: 24, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: `linear-gradient(135deg, ${agentColor} 0%, ${isDark ? '#EA80FC' : '#9C27B0'} 100%)`, color: '#fff', flexShrink: 0,
                    }}>
                      <Robot size={12} weight="bold" />
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }}>{agent.name}</Typography>
                      {agent.description && (
                        <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 10, display: 'block' }} noWrap>{agent.description}</Typography>
                      )}
                    </Box>
                    {model && <Chip label={model.name} size="small" sx={{ height: 18, fontSize: 9, flexShrink: 0 }} />}
                  </Box>
                </MenuItem>
              );
            })}
          </Select>
        </FormControl>
        {(() => {
          // 刀 77a：会话级模型切换 —— 反推长时作业中途换模型是常态，换完必须带着整条对话记忆走。
          // 选择写进 conversation.metadata.modelOverride（持久，重启不丢）；清空 = 回退助手绑定模型。
          // 无会话时不给开关：override 是会话属性，没有会话就没有落点（禁用 + 提示，不静默）。
          const conv = conversations.find((c) => c.id === activeConversationId) || null;
          const agent = agents.find((a) => a.id === activeAgentId) || null;
          const override = conv ? parseModelOverride(conv.metadata) : null;
          const activeModelId = effectiveConversationModel(conv?.metadata, agent?.modelId, models.map((m) => m.id));
          return (
            <FormControl size="small" sx={{ width: 118, flexShrink: 0 }}>
              <Tooltip title={conv ? (override ? i18n.t("features:AgentChatHeader.s_1") : i18n.t("features:AgentChatHeader.s_2")) : i18n.t("features:AgentChatHeader.s_3")}>
                <Box>
                  <Select
                    value={activeModelId || ''}
                    displayEmpty
                    disabled={!conv || !activeAgentId}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (conv && v) void useAgentStore.getState().setConversationModel(conv.id, v === '__agent__' ? null : v);
                    }}
                    size="small"
                    renderValue={(value) => {
                      const m = models.find((x) => x.id === value);
                      // 刀 58：值来自容灾链自动切换时加 ⚡ 徽记（ Tooltip 说清从谁切来的，可撤销）
                      const rt = conv ? runtimeMap[conv.id] : undefined;
                      const autoSwitch = !!rt && !!value && rt.toModel === value && !!rt.fromModel;
                      return (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                          <Typography variant="caption" sx={{ fontSize: 10, color: 'text.secondary', flexShrink: 0 }}>AI</Typography>
                          {autoSwitch && (
                            <Tooltip title={i18n.t(`features:AgentChatHeader.t_4`, { p0: models.find((x) => x.id === rt!.fromModel)?.name ?? rt!.fromModel })}>
                              <Box component="span" sx={{ fontSize: 10, color: '#FF9800', fontWeight: 700 }}>⚡</Box>
                            </Tooltip>
                          )}
                          <Typography variant="caption" noWrap sx={{ fontSize: 11, fontWeight: override ? 700 : 500 }}>
                            {m?.name || t('chat.select_agent_placeholder')}
                          </Typography>
                          {override && <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#FF9800', flexShrink: 0 }} />}
                        </Box>
                      );
                    }}
                    sx={{
                      borderRadius: 2, bgcolor: `${agentColor}08`,
                      '& .MuiSelect-select': { py: 0.75, pr: 2.5, pl: 1 },
                      '& .MuiOutlinedInput-notchedOutline': { borderColor: `${agentColor}20` },
                      '&.Mui-disabled': { opacity: 0.45 },
                    }}
                  >
                    <MenuItem value="__agent__" sx={{ fontSize: 12 }}>
                      <Typography variant="caption" sx={{ fontStyle: 'italic' }}>
                        跟随助手{agent ? i18n.t(`features:AgentChatHeader.t_6`, { p0: models.find((m) => m.id === agent.modelId)?.name || i18n.t('features:AgentChatHeader.s_5') }) : ''}
                      </Typography>
                    </MenuItem>
                    {models.map((m) => {
                      // 刀 111（李先生口径）：已知不可达 / 连催 3 次零 tool_calls 的模型物理上
                      // 选不了（仍可见，尾部灰标说明原因）—— 不再让人手滑选到已死的模型。
                      const dead = m.healthStatus === 'unreachable' || m.healthStatus === 'no_tools';
                      return (
                        <MenuItem
                          key={m.id}
                          value={m.id}
                          disabled={dead}
                          sx={{ fontSize: 12, opacity: dead ? 0.55 : 1 }}
                        >
                          <Box sx={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.5, width: '100%' }}>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              <Typography variant="caption" noWrap sx={{ fontSize: 12, fontWeight: m.id === activeModelId ? 700 : 400 }}>{m.name}</Typography>
                              {m.contextWindow > 0 && (
                                <Typography variant="caption" sx={{ fontSize: 9, color: 'text.secondary', display: 'block' }} noWrap>
                                  上下文 {m.contextWindow >= 1000000 ? `${(m.contextWindow / 1000000).toFixed(1)}M` : `${Math.round(m.contextWindow / 1000)}K`}
                                </Typography>
                              )}
                            </Box>
                            {dead && (
                              <Chip
                                label={m.healthStatus === 'unreachable' ? t('model.unreachable') : t('model.no_tools')}
                                size="small"
                                color={m.healthStatus === 'unreachable' ? 'error' : 'warning'}
                                sx={{ fontSize: 7, height: 12, minWidth: 12, ml: 0.5, flexShrink: 0 }}
                              />
                            )}
                          </Box>
                        </MenuItem>
                      );
                    })}
                  </Select>
                </Box>
              </Tooltip>
            </FormControl>
          );
        })()}
        {hideConversationBar && (
          /* 刀 84：工作台把 chips 条收掉后，"记忆"从这扇门回来 —— 只列当前助手的最近会话，
             一条 = 一段工作现场，点开即续。 */
          <Tooltip title={i18n.t("features:AgentChatHeader.s_7")}>
            <IconButton size="small" onClick={(e) => setHistoryAnchor(e.currentTarget)}>
              <ClockCounterClockwise size={15} />
            </IconButton>
          </Tooltip>
        )}
        <Menu
          anchorEl={historyAnchor}
          open={Boolean(historyAnchor)}
          onClose={() => setHistoryAnchor(null)}
          slotProps={{ paper: { sx: { minWidth: 250, maxHeight: 380 } } }}
        >
          <Box sx={{ px: 1.5, py: 0.75 }}>
            <Typography variant="overline" color="text.secondary">{i18n.t("features:AgentChatHeader.s_8")}</Typography>
          </Box>
          {conversations.length === 0 && (
            <Box sx={{ px: 1.5, pb: 1 }}><Typography variant="caption" color="text.disabled">{i18n.t("features:AgentChatHeader.s_9")}</Typography></Box>
          )}
          {[...conversations]
            .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
            .slice(0, 12)
            .map((c) => {
              const active = c.id === activeConversationId;
              // 工作台唯一的会话管理入口就是这份菜单 —— chips 条（含删除）被
              // hideConversationBar 收掉后，删除必须从这里走（r216 李先生报）。
              // 判据与 chips 条同一条规则：最后一条会话不给删除（两处一个口径）。
              const canDelete = conversations.length > 1;
              return (
                <MenuItem
                  key={c.id}
                  selected={active}
                  onClick={() => { useAgentStore.getState().setActiveConversation(c.id); setHistoryAnchor(null); }}
                  sx={{ fontSize: 12.5, gap: 1, py: 0.6, pr: 0.5 }}
                >
                  <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, bgcolor: active ? 'primary.main' : 'transparent' }} />
                  <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.title || i18n.t("features:AgentChatHeader.s_10")}
                  </Box>
                  {canDelete && (
                    <IconButton
                      size="small"
                      aria-label={i18n.t(`features:AgentChatHeader.t_12`, { p0: c.title || i18n.t('features:AgentChatHeader.s_11') })}
                      title={i18n.t("features:AgentChatHeader.s_13")}
                      onClick={(e) => {
                        e.stopPropagation();
                        setHistoryAnchor(null);
                        onRequestDeleteConversation(c.id);
                      }}
                      sx={{ p: 0.4, color: 'text.disabled', '&:hover': { color: '#FF7B72' } }}
                    >
                      <TrashIcon size={13} />
                    </IconButton>
                  )}
                </MenuItem>
              );
            })}
        </Menu>
        <IconButton
          size="small" onClick={onNewChat} disabled={!activeAgentId}
          sx={{
            borderRadius: 2, border: `1px solid ${agentColor}30`, bgcolor: `${agentColor}08`,
            '&:hover': { bgcolor: `${agentColor}15`, borderColor: `${agentColor}40` },
            '&.Mui-disabled': { opacity: 0.3 },
          }}
        >
          <PlusIcon size={16} weight="bold" color={agentColor} />
        </IconButton>
      </Box>

      {!hideConversationBar && conversations.length > 0 && (
        <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
          <Box sx={{ flex: 1, minWidth: 0, overflow: 'auto', '&::-webkit-scrollbar': { height: 3 } }}>
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              {conversations.map((conv) => (
                <Chip
                  key={conv.id}
                  label={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      {conv.status === 'interrupted' && (
                        <WarningCircleIcon size={12} weight="fill" color="#FF9800" />
                      )}
                      {conv.status === 'running' && (
                        <CircularProgress size={10} sx={{ color: '#4CAF50' }} />
                      )}
                      <span>{conv.title}</span>
                    </Box>
                  }
                  size="small"
                  variant={activeConversationId === conv.id ? 'filled' : 'outlined'}
                  color={activeConversationId === conv.id ? 'secondary' : 'default'}
                  onClick={() => useAgentStore.getState().setActiveConversation(conv.id)}
                  onDelete={conversations.length > 1 ? () => onRequestDeleteConversation(conv.id) : undefined}
                  deleteIcon={<TrashIcon size={12} />}
                  sx={{
                    height: 24, fontSize: 11, borderRadius: 1.5, flexShrink: 0,
                    '& .MuiChip-deleteIcon': { color: 'rgba(255,123,114,0.5)', '&:hover': { color: '#FF7B72' } },
                  }}
                />
              ))}
            </Box>
          </Box>
          <Tooltip title={i18n.t("features:AgentChatHeader.s_14")}>
            <IconButton
              size="small"
              onClick={onCleanupConversations}
              disabled={cleaningUp || conversations.length <= 5}
              sx={{
                borderRadius: 1.5, p: 0.25,
                bgcolor: 'rgba(156, 39, 176, 0.08)',
                '&:hover': { bgcolor: 'rgba(156, 39, 176, 0.15)' },
                '&.Mui-disabled': { opacity: 0.3 },
              }}
            >
              <TrashIcon size={14} color="#9C27B0" />
            </IconButton>
          </Tooltip>
        </Box>
      )}
    </Box>
  );
}