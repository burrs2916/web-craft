import i18n from "../../../core/i18n";
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { MonitorIcon, RocketIcon, ListChecksIcon } from '@phosphor-icons/react';
import { OPS_TABS, type OpsTab } from './constants';

const FLOW_STEPS: { key: string; label: string; tab: OpsTab; icon: typeof MonitorIcon }[] = [
  { key: 'env', label: i18n.t("components:FlowSteps.label_1"), tab: 'env', icon: MonitorIcon },
  { key: 'deploy', label: i18n.t("components:FlowSteps.label_2"), tab: 'deploy', icon: RocketIcon },
  { key: 'scripts', label: i18n.t("components:FlowSteps.label_3"), tab: 'scripts', icon: ListChecksIcon },
];

/** 全 Tab 流程顺序（与 OPS_TABS 同源）。流程条只展示前 3 步，但完成态要覆盖全部：
 *  停在 tasks/history 时前三步应显示「已完成」—— 旧判定
 *  `slice(0,i).some(s => s.tab === tab)` 语义反了（在 env 时后两步反而变绿、
 *  在 scripts 时前两步全灰），视觉上「掉线」。 */
const TAB_ORDER: readonly OpsTab[] = OPS_TABS;

/** 流程步骤指示器：环境检测 → 部署服务 → 运维脚本。 */
export function FlowSteps({ tab, onSelect }: { tab: OpsTab; onSelect: (tab: OpsTab) => void }) {
  return (
    <Box
      sx={{
        px: 2.5,
        pt: 1.5,
        pb: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 0,
        borderBottom: '1px solid',
        borderColor: 'divider',
        bgcolor: 'action.hover',
      }}
    >
      {FLOW_STEPS.map((step, i) => {
        const isActive = tab === step.tab;
        // 完成态 = 当前 tab 在该步骤之后（tasks/history 在 scripts 之后 → 三步全绿）
        const isDone = TAB_ORDER.indexOf(step.tab) < TAB_ORDER.indexOf(tab);
        return (
          <Box key={step.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Box
              onClick={() => onSelect(step.tab)}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                cursor: 'pointer',
                px: 1,
                py: 0.25,
                borderRadius: 0.5,
                '&:hover': { bgcolor: 'action.selected' },
              }}
            >
              <Box
                sx={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  bgcolor: isDone
                    ? '#66BB6A'
                    : isActive
                      ? 'primary.main'
                      : 'divider',
                  color: 'white',
                  fontSize: 11,
                  fontWeight: 700,
                  transition: 'all 0.2s',
                }}
              >
                {isDone ? <step.icon size={12} weight="fill" /> : i + 1}
              </Box>
              <Typography
                variant="caption"
                sx={{
                  fontWeight: isActive ? 700 : isDone ? 600 : 400,
                  fontSize: 11,
                  color: isActive ? 'text.primary' : isDone ? 'success.main' : 'text.secondary',
                }}
              >
                {step.label}
              </Typography>
            </Box>
            {i < FLOW_STEPS.length - 1 && (
              <Box
                sx={{
                  width: 32,
                  height: 2,
                  borderRadius: 1,
                  bgcolor: isDone ? '#66BB6A' : 'divider',
                  mx: 0.25,
                }}
              />
            )}
          </Box>
        );
      })}
    </Box>
  );
}