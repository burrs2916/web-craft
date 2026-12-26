/**
 * HelpWindowPage — 「使用手册」独立窗口（Tauri v2 WebviewWindow）
 *
 * 由主窗口右上角「使用手册」按钮打开（window.service.ts → openHelpWindow）。
 * 手册内容按真实产品流程组织：我的网站 → 新建网站 → 设置工作目录 →
 * 可视化编辑 → AI 辅助 → 发布与部署 → 常用工具。
 *
 * 配图全部来自 src/assets/help/<lang>/*.png —— 拍摄时使用**合成数据**
 * （隔离空库 + 生成的演示站点），不含任何真实项目名、真实路径或真实站点。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Divider from '@mui/material/Divider';
import { BookOpenTextIcon, XIcon, ArrowRightIcon, LightbulbIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** 配图按语言分目录，用 glob 一次性登记，运行时按当前语言挑一套 */
const HELP_IMAGES = import.meta.glob('../assets/help/**/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

interface HelpSection {
  /** i18n key 后缀：pages:HelpWindowPage.<id>.* */
  id: string;
  /** 要点条数（p1..pN） */
  points: number;
  /** 配图文件名（不含目录与扩展名） */
  image?: string;
  /** 配图说明（i18n key：.<id>.caption） */
  hasTip?: boolean;
}

const SECTIONS: HelpSection[] = [
  { id: 's1', points: 4, image: '01-websites' },
  { id: 's2', points: 5, image: '02-create-site' },
  { id: 's3', points: 4, image: '03-reverse-studio', hasTip: true },
  { id: 's4', points: 5, image: '04-editor', hasTip: true },
  { id: 's5', points: 4, image: '05-agent' },
  { id: 's6', points: 5, image: '06-published' },
  { id: 's7', points: 5, image: '07-ops' },
  { id: 's8', points: 3 },
];

export function HelpWindowPage() {
  const { t, i18n } = useTranslation('pages');
  const [active, setActive] = useState('s1');

  /** 正文滚动容器 / 各章节节点 / 目录项节点 —— 目录与正文双向联动用 */
  const contentRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const navRefs = useRef<Record<string, HTMLDivElement | null>>({});
  /** 点击目录后的锁：平滑滚动期间不跑滚动监听，避免高亮在中途乱跳 */
  const spyLockRef = useRef(0);

  const lang = i18n.language?.startsWith('zh') ? 'zh-CN' : 'en-US';

  const imageUrl = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [path, url] of Object.entries(HELP_IMAGES)) {
      const m = path.match(/\/help\/([^/]+)\/(.+)\.png$/);
      if (m) map[`${m[1]}/${m[2]}`] = url;
    }
    return (name: string) => map[`${lang}/${name}`] ?? map[`zh-CN/${name}`] ?? '';
  }, [lang]);

  /** 点目录 → 跳到对应章节 */
  const scrollToSection = useCallback((id: string) => {
    setActive(id);
    const root = contentRef.current;
    const el = sectionRefs.current[id];
    if (!root || !el) return;
    spyLockRef.current = Date.now() + 900; // 锁住滚动监听，直到平滑滚动结束（长距离滚动约 500ms）
    // 只滚正文容器本身：scrollIntoView 会连带滚祖先容器，这里用 rect 差值算目标，
    // 目标是「章节标题落在正文容器顶部下方 8px」，实测误差为 0。
    const top = Math.max(
      0,
      el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 8,
    );
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' });
  }, []);

  /** 正文滚动 → 高亮当前章节（滚动监听跟随） */
  const handleContentScroll = useCallback(() => {
    if (Date.now() < spyLockRef.current) return;
    const root = contentRef.current;
    if (!root) return;
    const rootTop = root.getBoundingClientRect().top;
    let current = SECTIONS[0]?.id ?? 's1';
    for (const s of SECTIONS) {
      const el = sectionRefs.current[s.id];
      if (!el) continue;
      const top = el.getBoundingClientRect().top - rootTop;
      if (top <= 96) current = s.id;
      else break;
    }
    setActive((prev) => (prev === current ? prev : current));
  }, []);

  /** 当前章节变化时，把目录里的选中项也带进可视区 */
  useEffect(() => {
    navRefs.current[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const closeWindow = async () => {
    try {
      await getCurrentWindow().close();
    } catch (e) {
      console.warn('[help] close failed:', e);
    }
  };

  return (
    <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      {/* 顶栏 */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          px: 2.5,
          py: 1.25,
          borderBottom: '1px solid',
          borderColor: 'divider',
          background: 'linear-gradient(90deg, rgba(56,189,248,0.10) 0%, rgba(99,102,241,0.10) 100%)',
          flexShrink: 0,
        }}
      >
        <Box
          sx={{
            width: 32,
            height: 32,
            borderRadius: 1.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            background: 'linear-gradient(135deg, #38BDF8 0%, #6366F1 100%)',
          }}
        >
          <BookOpenTextIcon size={18} weight="fill" />
        </Box>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 15, fontWeight: 700, lineHeight: 1.2 }}>
            {t('HelpWindowPage.title')}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap>
            {t('HelpWindowPage.subtitle')}
          </Typography>
        </Box>
        <Tooltip title={t('HelpWindowPage.close')}>
          <IconButton size="small" onClick={() => void closeWindow()}>
            <XIcon size={16} />
          </IconButton>
        </Tooltip>
      </Box>

      <Box sx={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* 目录 */}
        <Box
          sx={{
            width: 232,
            flexShrink: 0,
            borderRight: '1px solid',
            borderColor: 'divider',
            overflowY: 'auto',
            py: 1.5,
          }}
        >
          {SECTIONS.map((s, i) => {
            const on = active === s.id;
            return (
              <Box
                key={s.id}
                ref={(el) => {
                  navRefs.current[s.id] = el as HTMLDivElement | null;
                }}
                role="button"
                tabIndex={0}
                aria-current={on ? 'true' : undefined}
                onClick={() => scrollToSection(s.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    scrollToSection(s.id);
                  }
                }}
                sx={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  mx: 1,
                  mb: 0.25,
                  px: 1,
                  py: 0.75,
                  borderRadius: 1.5,
                  cursor: 'pointer',
                  color: on ? 'primary.main' : 'text.secondary',
                  background: on ? 'action.selected' : 'transparent',
                  transition: 'all .15s ease',
                  outline: 'none',
                  '&:hover': { background: on ? 'action.selected' : 'action.hover' },
                  '&:focus-visible': { boxShadow: '0 0 0 2px rgba(99,102,241,0.45)' },
                }}
              >
                {/* 选中指示条 */}
                <Box
                  sx={{
                    position: 'absolute',
                    left: 0,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: 3,
                    height: on ? 18 : 0,
                    borderRadius: 2,
                    background: 'primary.main',
                    opacity: on ? 1 : 0,
                    transition: 'all .15s ease',
                  }}
                />
                <Box
                  sx={{
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 11,
                    fontWeight: 700,
                    color: on ? '#fff' : 'text.secondary',
                    background: on ? 'primary.main' : 'action.hover',
                  }}
                >
                  {i + 1}
                </Box>
                <Typography sx={{ fontSize: 12.5, fontWeight: on ? 700 : 500, lineHeight: 1.25 }}>
                  {t(`HelpWindowPage.${s.id}.title`)}
                </Typography>
              </Box>
            );
          })}
        </Box>

        {/* 正文 */}
        <Box ref={contentRef} onScroll={handleContentScroll} sx={{ flex: 1, overflowY: 'auto', px: 4, py: 3, minWidth: 0 }}>
          {SECTIONS.map((s, i) => {
            const url = s.image ? imageUrl(s.image) : '';
            return (
              <Box
                key={s.id}
                id={`help-section-${s.id}`}
                ref={(el) => {
                  sectionRefs.current[s.id] = el as HTMLDivElement | null;
                }}
                sx={{ mb: 5, maxWidth: 860, scrollMarginTop: 8 }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                  <Box
                    sx={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 12,
                      fontWeight: 800,
                      color: '#fff',
                      background: 'linear-gradient(135deg, #38BDF8 0%, #6366F1 100%)',
                    }}
                  >
                    {i + 1}
                  </Box>
                  <Typography sx={{ fontSize: 17, fontWeight: 700 }}>{t(`HelpWindowPage.${s.id}.title`)}</Typography>
                </Box>

                <Typography sx={{ fontSize: 13, lineHeight: 1.75, color: 'text.secondary', mb: 1.5 }}>
                  {t(`HelpWindowPage.${s.id}.lead`)}
                </Typography>

                <Box component="ol" sx={{ m: 0, pl: 2.2, mb: 1.5 }}>
                  {Array.from({ length: s.points }).map((_, idx) => (
                    <Box component="li" key={idx} sx={{ mb: 0.9, pl: 0.4 }}>
                      <Typography sx={{ fontSize: 13, lineHeight: 1.7 }}>
                        {t(`HelpWindowPage.${s.id}.p${idx + 1}`)}
                      </Typography>
                    </Box>
                  ))}
                </Box>

                {url && (
                  <Box
                    component="figure"
                    sx={{ m: 0, mb: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 2, overflow: 'hidden' }}
                  >
                    <Box component="img" src={url} alt={t(`HelpWindowPage.${s.id}.caption`)} sx={{ display: 'block', width: '100%' }} />
                    <Box component="figcaption" sx={{ px: 1.5, py: 0.9, bgcolor: 'action.hover', fontSize: 11.5, color: 'text.secondary' }}>
                      {t(`HelpWindowPage.${s.id}.caption`)}
                    </Box>
                  </Box>
                )}

                {s.hasTip && (
                  <Box
                    sx={{
                      display: 'flex',
                      gap: 1,
                      p: 1.25,
                      borderRadius: 1.5,
                      border: '1px solid',
                      borderColor: 'divider',
                      bgcolor: 'rgba(251,191,36,0.08)',
                    }}
                  >
                    <LightbulbIcon size={16} weight="fill" style={{ color: '#FBBF24', flexShrink: 0, marginTop: 2 }} />
                    <Typography sx={{ fontSize: 12.5, lineHeight: 1.65 }}>
                      {t(`HelpWindowPage.${s.id}.tip`)}
                    </Typography>
                  </Box>
                )}
              </Box>
            );
          })}

          <Divider sx={{ my: 2 }} />
          <Typography sx={{ fontSize: 11.5, color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 }}>
            {t('HelpWindowPage.footer')}
            <ArrowRightIcon size={12} />
            {t('HelpWindowPage.app_name')}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
