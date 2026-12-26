import { Suspense, lazy, useEffect } from 'react';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { HashRouter, useLocation } from 'react-router-dom';
import { AppTheme } from './theme';
import { NotificationProvider } from './core/notification';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useSettingsStore } from './engine';
import i18n from './core/i18n';
import { LicenseProvider, UpgradeDialog } from './features/licensing';

// 布局级代码分割：主窗口与独立窗口各自按需加载。
// 独立窗口（site-ops / sftp / ai-copilot）不再加载
// 主窗口的编辑器、终端、站点管理等全部页面模块与 90 个组件注册。
const AppLayout = lazy(() => import('./components/layout/AppLayout').then((m) => ({ default: m.AppLayout })));
const StandaloneLayout = lazy(() => import('./components/layout/StandaloneLayout').then((m) => ({ default: m.StandaloneLayout })));
// 反推管线常驻执行端（M4-B）：顶层只有事件监听壳，注册表/管线在首个
// reverse-pipeline-request 到达时才动态加载——AI 通道与导入向导共用一条管线。
const ReversePipelineHost = lazy(() => import('./reverse/pipeline/host').then((m) => ({ default: m.ReversePipelineHost })));

function RootLoading() {
  return (
    <Box sx={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <CircularProgress size={32} />
    </Box>
  );
}

function RootRouter() {
  const location = useLocation();
  // HashRouter: path-only urls (e.g. "/category-notes") are loaded as pathname "/" with hash "#/..."
  // WebviewWindow urls (e.g. "/#/category-notes") are loaded as pathname "/<any>" with hash "#/category-notes"
  // So we need to inspect both pathname AND hash to determine if we are in a standalone window.
  const checkPath = (location.hash.replace(/^#/, '') || location.pathname);
  const isStandalone = checkPath.startsWith('/ai-copilot') || checkPath.startsWith('/sftp') || checkPath.startsWith('/site-ops') || checkPath.startsWith('/reverse-studio') || checkPath.startsWith('/global-config') || checkPath.startsWith('/help');

  return (
    <Suspense fallback={<RootLoading />}>
      {isStandalone ? <StandaloneLayout /> : <AppLayout />}
    </Suspense>
  );
}

// 整页重载标记：记录已为哪个语言执行过重载（sessionStorage 跨重载保留），
// 防止语言同步 effect 在启动时反复 reload 造成整屏闪烁死循环。
const LANGUAGE_RELOAD_KEY = 'webcraft-language-reload';

export default function App() {
  const initSettings = useSettingsStore((s) => s.init);
  const initialized = useSettingsStore((s) => s.initialized);
  const language = useSettingsStore((s) => s.settings.language);

  useEffect(() => {
    initSettings();
  }, [initSettings]);

  useEffect(() => {
    // 必须等设置初始化完成：首帧 language 是默认值 zh-CN，而 i18n 语言检测器已从
    // localStorage 读到持久化语言（如 en-US）。若此时失配就 reload，重载后首帧又是
    // 默认值 → 再次失配 → 无限重载（启动整屏闪烁）。init 落盘后两者一致，不再触发。
    if (!initialized || !language) return;
    if (i18n.language === language) return;
    // 同一目标语言最多整页重载一次：若重载后仍失配（语言码规范化差异等），
    // 只对齐 i18n、不再重载，结构性堵死任何残留循环路径。
    if (sessionStorage.getItem(LANGUAGE_RELOAD_KEY) === language) {
      void i18n.changeLanguage(language);
      return;
    }
    // 等 changeLanguage 落盘后再重载，避免重载打断在途语言切换。
    void i18n.changeLanguage(language).finally(() => {
      sessionStorage.setItem(LANGUAGE_RELOAD_KEY, language);
      // 组件 schema 文案在模块加载时求值（registerXxxComponents 等），切语言必须
      // 整页重载才能全量生效；画布有 1s 防抖自动保存兜底，重载后从库恢复。
      window.location.reload();
    });
  }, [initialized, language]);

  return (
    <HashRouter>
      <AppTheme>
        <LicenseProvider>
          <NotificationProvider>
            <ErrorBoundary>
              <RootRouter />
              <UpgradeDialog />
              <Suspense fallback={null}>
                <ReversePipelineHost />
              </Suspense>
            </ErrorBoundary>
          </NotificationProvider>
        </LicenseProvider>
      </AppTheme>
    </HashRouter>
  );
}
