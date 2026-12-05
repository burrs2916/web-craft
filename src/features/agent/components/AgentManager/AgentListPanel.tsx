import { Box, Typography, Paper, IconButton, Button, Tooltip } from '@mui/material';
import {
  RobotIcon, TrashIcon, PencilSimpleIcon, ArrowCounterClockwiseIcon,
} from '@phosphor-icons/react';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import type { AgentDto, EndpointDto, ModelDto } from '../../../../proto/agent';
import { ALL_AGENT_TOOLS, GRADIENT, BRAND, surfaceOf } from './constants';
import { chainFromAgentDto } from './types';

interface Props {
  agents: AgentDto[];
  models: ModelDto[];
  endpoints: EndpointDto[];
  filteredAgents: AgentDto[];
  editingId: string | null;
  onEdit: (agent: AgentDto) => void;
  onRequestDelete: (agent: AgentDto) => void;
  getToolLabel: (toolId: string) => string;
  getTriggerLabel: (value: string) => string;
  isDark: boolean;
  t: TFunction;
}

/** 两行裁切（不是换行撑高）—— 卡片高度一致的地基。 */
const clamp2 = {
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
} as const;

function fmtDate(ms: number): string {
  if (!ms) return '-';
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 智能体卡片区（刀 102 重排）。
 *
 * 旧版是「左栏 280px 列表 + 右栏一大块静态说明」——真机实测右栏 880×687 里
 * **可交互元素 = 0**，约 70% 屏宽在陪跑；同时 280px 的卡片里名称只够 13 个汉字，
 * 模型行还没有 ellipsis，长模型名一换行卡片就从 121px 撑到 145px（高矮不齐）。
 *
 * 新版：**全宽响应式网格**。① 右栏尸块拆掉，宽度还给内容；② 网格按行等高，
 * 卡高不再被内容牵着走；③ 模型行 nowrap+ellipsis、名称与描述统一两行裁切；
 * ④ 编辑/删除从"幽灵图标 + 盲点整卡"变成明示动作；⑤ 配色与编辑弹窗同一套
 * 两级面（卡面抬起 `surface.card`、徽标下沉 `surface.field`），不再自创第三色。
 */
export function AgentListPanel({
  models,
  endpoints,
  filteredAgents,
  editingId,
  onEdit,
  onRequestDelete,
  getToolLabel,
  getTriggerLabel,
  isDark,
  t,
}: Props) {
  const s = surfaceOf(isDark);
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(272px, 1fr))',
        gap: 2,
        alignContent: 'start',
        minWidth: 0,
        // 悬浮有 translateY(-1px) + 上溢 12px 的阴影，而本网格在 overflow:auto 的
        // 滚动容器里 —— 顶部不留出余量，首行卡的上边框就被容器上缘裁掉（r215 李先生报）。
        pt: 1.5,
        pb: 1,
      }}
    >
      {filteredAgents.map((agent) => {
        const model = models.find((m) => m.id === agent.modelId);
        const modelEndpoint = model ? endpoints.find((e) => e.id === model.endpointId) : undefined;
        const isSelected = editingId === agent.id;
        const chainLen = chainFromAgentDto(agent).length;
        const allTools = ALL_AGENT_TOOLS.every((tid) => agent.toolIds.includes(tid));
        return (
          <Paper
            key={agent.id}
            variant="outlined"
            onClick={() => onEdit(agent)}
            className="agent-item"
            sx={{
              display: 'flex',
              flexDirection: 'column',
              gap: 1.25,
              p: 1.75,
              // 跨行等高（实测第二行单卡 195.59 vs 首行 214.48，差一行文本）：
              // 名称/描述都已有两行裁切 ⇒ 内容上限就是 214，给个下限把余行补齐
              minHeight: 214,
              m: 0,
              cursor: 'pointer',
              borderRadius: 2.5,
              border: `1px solid ${isSelected ? BRAND : s.cardBorder}`,
              bgcolor: s.card,
              backgroundImage: 'none',
              boxShadow: isDark ? 'none' : '0 1px 2px rgba(15,23,42,0.05)',
              transition: 'border-color .16s ease, box-shadow .16s ease, transform .16s ease',
              '&:hover': {
                borderColor: BRAND,
                transform: 'translateY(-1px)',
                boxShadow: isDark ? '0 6px 18px rgba(2,6,23,0.55)' : '0 6px 18px rgba(15,23,42,0.09)',
                '& .agent-del': { opacity: 1 },
              },
              ...(isSelected ? { boxShadow: `0 0 0 1px ${BRAND}` } : {}),
            }}
          >
            {/* 身份行：图标块 + 名称（两行裁切）+ 删除 */}
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25 }}>
              <Box
                sx={{
                  width: 30,
                  height: 30,
                  borderRadius: 1.75,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  mt: 0.25,
                  background: GRADIENT,
                  color: '#fff',
                  boxShadow: isDark ? '0 3px 8px rgba(2,6,23,0.5)' : '0 3px 8px rgba(59,130,246,0.28)',
                }}
              >
                <RobotIcon size={16} weight="bold" />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 700, fontSize: 14, lineHeight: 1.35, ...clamp2 }} title={agent.name}>
                  {agent.name}
                </Typography>
                {/* 模型行：nowrap + ellipsis —— 旧版这里没有省略号，长名换行把卡片撑高 */}
                <Typography variant="caption" noWrap title={`${model?.name || t('agent.no_model')}${modelEndpoint ? ` · ${modelEndpoint.name}` : ''}`}
                  sx={{ display: 'block', mt: 0.35, fontSize: 12, color: 'text.secondary' }}
                >
                  {model?.name || t('agent.no_model')}
                  {modelEndpoint ? ` · ${modelEndpoint.name}` : ''}
                </Typography>
              </Box>
              <IconButton
                className="agent-del"
                size="small"
                aria-label={t('agent.delete')}
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestDelete(agent);
                }}
                sx={{
                  p: 0.5,
                  opacity: 0,
                  flexShrink: 0,
                  transition: 'opacity .15s',
                  color: 'text.secondary',
                  '&:hover': { color: 'error.main', bgcolor: isDark ? 'rgba(229,72,77,0.12)' : 'rgba(229,72,77,0.08)' },
                }}
              >
                <TrashIcon size={14} />
              </IconButton>
            </Box>

            {/* 用途行：两行裁切，没写就不占位（网格按行等高，不会再出现高矮不齐） */}
            {agent.description ? (
              <Typography variant="body2" sx={{ fontSize: 12.5, lineHeight: 1.5, color: 'text.secondary', minHeight: 38, ...clamp2 }} title={agent.description}>
                {agent.description}
              </Typography>
            ) : (
              <Typography variant="body2" sx={{ fontSize: 12.5, fontStyle: 'italic', color: 'text.disabled', minHeight: 38 }}>
                {t('agent.no_description')}
              </Typography>
            )}

            {/* 徽标行：全部取i18n.t("features:AgentListPanel.s_1")底色 —— 与弹窗里的输入凹槽同一层，读起来是卡内元素 */}
            {/* 单行徽标：实测 flexWrap:wrap 会让「共 N 项工具」单独掉第二行，
                同一行卡片因此 241 vs 222 不等高 —— 徽标行不许换行，溢出直接裁掉。 */}
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'nowrap', gap: 0.6, overflow: 'hidden', minHeight: 22 }}>
              <Badge isDark={isDark}>{getTriggerLabel(agent.triggerType || 'manual')}</Badge>
              {chainLen > 0 && (
                <Badge isDark={isDark} tone="fallback" title={t('agent.badge_fallback_hint')}>
                  <ArrowCounterClockwiseIcon size={11} weight="bold" style={{ marginRight: 3, verticalAlign: '-1px' }} />
                  {t('agent.badge_fallback', { n: chainLen })}
                </Badge>
              )}
              {allTools ? (
                <Badge isDark={isDark} tone="tool">{t('agent.all_tools')}</Badge>
              ) : (
                <>
                  {agent.toolIds.slice(0, 2).map((tid) => (
                    <Badge key={tid} isDark={isDark} tone="tool">{getToolLabel(tid)}</Badge>
                  ))}
                  {agent.toolIds.length > 2 && (
                    <Badge
                      isDark={isDark}
                      tone="tool"
                      title={t('agent.badge_tools', { n: agent.toolIds.length }) + ' · ' + agent.toolIds.map(getToolLabel).join('、')}
                    >
                      +{agent.toolIds.length - 2}
                    </Badge>
                  )}
                </>
              )}
            </Box>

            {/* 动作行：编辑从i18n.t("features:AgentListPanel.s_2")变成明示入口（整卡仍可点） */}
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, pt: 1, borderTop: `1px solid ${s.cardBorder}` }}>
              <Typography variant="caption" sx={{ fontSize: 11, color: 'text.disabled' }}>
                {t('agent.last_updated', { date: fmtDate(agent.updatedAt || agent.createdAt) })}
              </Typography>
              <Button
                size="small"
                startIcon={<PencilSimpleIcon size={13} />}
                onClick={(e) => { e.stopPropagation(); onEdit(agent); }}
                sx={{ fontSize: 12, fontWeight: 600, color: BRAND, minWidth: 0, py: 0.25, px: 1, '&:hover': { bgcolor: isDark ? 'rgba(96,165,250,0.12)' : 'rgba(37,99,235,0.07)' } }}
              >
                {t('agent.edit')}
              </Button>
            </Box>
          </Paper>
        );
      })}
    </Box>
  );
}

/** 卡内徽标：统一走"下沉凹槽"层，不再各处自定底色。 */
function Badge({ children, isDark, tone, title }: { children: ReactNode; isDark: boolean; tone?: 'tool' | 'fallback'; title?: string }) {
  const s = surfaceOf(isDark);
  const tint = tone === 'tool'
    // 实测旧值 rgba(148,163,184,0.55) 在凹槽底上只有 3.03:1（AA 小字要求 4.5）⇒ 提亮
    ? (isDark ? 'rgba(203,213,225,0.92)' : 'rgba(51,65,85,0.95)')
    : tone === 'fallback'
      ? (isDark ? 'rgba(251,191,36,0.75)' : 'rgba(180,83,9,0.85)')
      : 'text.secondary';
  return (
    <Tooltip title={title}>
      <Box
        component="span"
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          height: 22,
          px: 0.9,
          borderRadius: 1.25,
          border: `1px solid ${s.fieldBorder}`,
          bgcolor: s.field,
          color: tint,
          fontSize: 11,
          fontWeight: 600,
          lineHeight: '20px',
          whiteSpace: 'nowrap',
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {children}
      </Box>
    </Tooltip>
  );
}
