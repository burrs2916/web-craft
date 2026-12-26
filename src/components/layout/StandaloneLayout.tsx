import { Suspense, lazy } from 'react';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { Routes, Route } from 'react-router-dom';
import { ModelNoticeBridge } from '../../features/agent/components/ModelNoticeBridge';

// 独立窗口（WebviewWindow）路由。每个窗口只加载自己页面的模块，
// 不再连带主窗口的编辑器/终端/站点管理等大模块。
const AiCopilotPage = lazy(() => import('../../pages/AiCopilotPage').then((m) => ({ default: m.AiCopilotPage })));
const SftpPage = lazy(() => import('../../pages/SftpPage').then((m) => ({ default: m.SftpPage })));
const SiteOpsWindowPage = lazy(() => import('../../pages/SiteOpsWindowPage').then((m) => ({ default: m.SiteOpsWindowPage })));
const ReverseStudioPage = lazy(() => import('../../pages/ReverseStudioPage').then((m) => ({ default: m.ReverseStudioPage })));
const GlobalConfigWindowPage = lazy(() => import('../../pages/GlobalConfigWindowPage').then((m) => ({ default: m.GlobalConfigWindowPage })));
const HelpWindowPage = lazy(() => import('../../pages/HelpWindowPage').then((m) => ({ default: m.HelpWindowPage })));
const NotFoundPage = lazy(() => import('../../pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));

function PageLoading() {
  return (
    <Box sx={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <CircularProgress size={28} />
    </Box>
  );
}

export function StandaloneLayout() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/ai-copilot" element={<AiCopilotPage />} />
        <Route path="/sftp" element={<SftpPage />} />
        <Route path="/site-ops" element={<SiteOpsWindowPage />} />
        <Route path="/reverse-studio" element={<ReverseStudioPage />} />
        <Route path="/global-config" element={<GlobalConfigWindowPage />} />
        <Route path="/help" element={<HelpWindowPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      {/* 刀 59(体验)：独立窗口同款顶部模型横幅；此壳无 /settings 路由，行动入口留在主窗口 */}
      <ModelNoticeBridge showSettingsButton={false} />
    </Suspense>
  );
}
