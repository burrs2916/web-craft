import { Box } from '@mui/material';
import { AgentPanel } from '../features/agent';
import { useFeatureGate, LockedScreen, LicensePending } from '../features/licensing';

export function AgentPage() {
  // Pro 功能：三态判定。授权状态未确认时显示"确认中"，不要显示锁定页
  // （否则试用用户会看到假的"试用已结束"）。
  const featureGate = useFeatureGate('ai_copilot');
  if (featureGate.access === 'unknown') {
    return <LicensePending />;
  }
  if (featureGate.access === 'denied') {
    return <LockedScreen feature="ai_copilot" />;
  }

  return (
    <Box sx={{ height: '100%', width: '100%', display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
      <AgentPanel />
    </Box>
  );
}
