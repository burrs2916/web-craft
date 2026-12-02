import { Box, Typography, Paper, Button } from '@mui/material';
import {
  PlusIcon, RobotIcon, IdentificationCardIcon, WrenchIcon, TextAlignLeftIcon,
} from '@phosphor-icons/react';
import type { TFunction } from 'i18next';
import { BRAND, GRADIENT, surfaceOf } from './constants';

interface Props {
  onNew: () => void;
  isDark: boolean;
  t: TFunction;
}

/**
 * 零智能体时的三步引导（刀 102 重排）。
 *
 * 旧版这里还有**第二个分支**：「已有智能体但未选中」时在右栏正中摆一张
 * 「选择一个智能体 / 从左侧列表选择…」的静态卡 —— 真机实测那一栏可交互元素 **0 个**，
 * 点卡片打开的是弹窗、它永远不变，是一整块**指向不存在的交互**的占位尸块
 * （还吃掉约 70% 屏宽）。该分支连同那两句文案一并撤掉（键留在语言包不再被引用）；
 * 本组件从此只负责一件事：一个智能体都没有时的引导。
 *
 * 配色不再自创第三色：卡面走 `surface.card`、步骤块走 `surface.field`
 * —— 与编辑弹窗同一套两级面（刀 101 立的判据）。
 */
export function AgentEmptyState({ onNew, isDark, t }: Props) {
  const s = surfaceOf(isDark);
  const steps = [
    { icon: <IdentificationCardIcon size={17} color={BRAND} weight="bold" />, title: t('agent.guide_step1_title'), desc: t('agent.guide_step1_desc') },
    { icon: <WrenchIcon size={17} color={BRAND} weight="bold" />, title: t('agent.guide_step2_title'), desc: t('agent.guide_step2_desc') },
    { icon: <TextAlignLeftIcon size={17} color={BRAND} weight="bold" />, title: t('agent.guide_step3_title'), desc: t('agent.guide_step3_desc') },
  ];
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100%', py: 3 }}>
      <Paper
        variant="outlined"
        sx={{
          maxWidth: 680,
          width: '100%',
          borderRadius: 3,
          overflow: 'hidden',
          border: `1px solid ${s.cardBorder}`,
          bgcolor: s.card,
          backgroundImage: 'none',
          boxShadow: isDark ? 'none' : '0 1px 3px rgba(15,23,42,0.06)',
        }}
      >
        <Box sx={{ height: 2, background: GRADIENT, opacity: 0.9 }} />
        <Box sx={{ p: { xs: 3, sm: 4 }, textAlign: 'center' }}>
          <Box
            sx={{
              width: 60, height: 60, borderRadius: '50%', background: GRADIENT,
              display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 1.75,
              boxShadow: isDark ? '0 6px 18px rgba(2,6,23,0.55)' : '0 6px 18px rgba(59,130,246,0.32)',
            }}
          >
            <RobotIcon size={28} weight="bold" color="#fff" />
          </Box>
          <Typography variant="h6" sx={{ fontWeight: 700, fontSize: 18 }}>
            {t('agent.guide_title')}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.75, maxWidth: 480, mx: 'auto', lineHeight: 1.7, fontSize: 13 }}>
            {t('agent.guide_subtitle')}
          </Typography>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 1.5, mt: 2.75, textAlign: 'left' }}>
            {steps.map((step, i) => (
              <Box key={i} sx={{ p: 1.5, borderRadius: 2, border: `1px solid ${s.fieldBorder}`, bgcolor: s.field }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
                  <Box
                    sx={{
                      width: 26, height: 26, borderRadius: 1.5, flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: isDark ? 'rgba(96,165,250,0.16)' : 'rgba(37,99,235,0.09)',
                      border: `1px solid ${isDark ? 'rgba(96,165,250,0.32)' : 'rgba(37,99,235,0.18)'}`,
                    }}
                  >
                    {step.icon}
                  </Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, fontSize: 13 }}>
                    {step.title}
                  </Typography>
                </Box>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11.5, lineHeight: 1.55, display: 'block' }}>
                  {step.desc}
                </Typography>
              </Box>
            ))}
          </Box>

          <Button
            variant="contained"
            startIcon={<PlusIcon size={17} weight="bold" />}
            onClick={onNew}
            sx={{
              mt: 2.75, textTransform: 'none', background: GRADIENT, fontSize: 13.5, fontWeight: 600,
              px: 2.75, py: 1, borderRadius: 2,
              boxShadow: isDark ? '0 4px 12px rgba(2,6,23,0.5)' : '0 4px 12px rgba(59,130,246,0.32)',
              '&:hover': { background: GRADIENT },
            }}
          >
            {t('agent.new_agent')}
          </Button>
        </Box>
      </Paper>
    </Box>
  );
}
