import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import Paper from '@mui/material/Paper';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Accordion from '@mui/material/Accordion';
import AccordionSummary from '@mui/material/AccordionSummary';
import AccordionDetails from '@mui/material/AccordionDetails';
import Autocomplete from '@mui/material/Autocomplete';
import {
  PaletteIcon,
  TerminalWindowIcon,
  PaintBucketIcon,
  DatabaseIcon,
  ArrowCounterClockwiseIcon,
  ExportIcon,
  MagnifyingGlassIcon,
  CaretDownIcon,
  CheckCircleIcon,
  XIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '../engine';
import { DEFAULT_SETTINGS, DARK_APPEARANCE } from '../engine/settingsStore';
import { listAvailableShells } from '../core/services/terminal.service';
import type { ThemeMode, CursorStyle, AppSettings } from '../engine/settingsStore';

type SectionKey = 'appearance' | 'terminal' | 'behavior' | 'colors' | 'data';

/** Shell 下拉选项（freeSolo Autocomplete 泛型需要显式类型） */
interface ShellOption {
  label: string;
  value: string;
}

const SECTION_KEYS: SectionKey[] = ['appearance', 'terminal', 'behavior', 'colors', 'data'];

interface SectionDef {
  key: SectionKey;
  label: string;
  description: string;
  icon: React.ReactNode;
  keywords: string[];
}

interface ChoiceOption {
  value: string;
  label: string;
}

/** rgba() 颜色转为原生取色器可用的 hex；非颜色值退化为黑色，不影响手输任意 CSS 颜色 */
function toHexColor(value: string): string {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return `#${hex[1]}`;
  const rgba = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgba) {
    return `#${[rgba[1], rgba[2], rgba[3]]
      .map((n) => Number(n).toString(16).padStart(2, '0'))
      .join('')}`;
  }
  return '#000000';
}

function ColorSwatch({
  value,
  onChange,
  size = 28,
  title,
}: {
  value: string;
  onChange: (v: string) => void;
  size?: number;
  title?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Box
        component="button"
        type="button"
        title={title}
        onClick={() => inputRef.current?.click()}
        sx={{
          width: size,
          height: size,
          borderRadius: 1.5,
          bgcolor: value,
          border: '2px solid',
          borderColor: 'divider',
          cursor: 'pointer',
          flexShrink: 0,
          p: 0,
          '&:hover': { borderColor: 'primary.main' },
        }}
      />
      <input
        ref={inputRef}
        type="color"
        value={toHexColor(value)}
        onChange={(e) => onChange(e.target.value)}
        style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
      />
    </>
  );
}

function SettingRow({
  label,
  description,
  children,
  wrap = false,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
  wrap?: boolean;
}) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: wrap ? 'flex-start' : 'center',
        justifyContent: 'space-between',
        py: 1.75,
        px: 2,
        gap: 3,
        transition: 'background-color 0.15s',
        '&:hover': { backgroundColor: 'action.hover' },
      }}
    >
      <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
        {description && (
          <Typography variant="caption" color="text.secondary" sx={{ mt: 0.35, display: 'block', lineHeight: 1.5 }}>
            {description}
          </Typography>
        )}
      </Box>
      <Box
        sx={{
          flex: '1 1 220px',
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          minHeight: 36,
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

function ChoiceRow({
  label,
  description,
  value,
  options,
  onChange,
}: {
  label: string;
  description?: string;
  value: string;
  options: ChoiceOption[];
  onChange: (v: string) => void;
}) {
  return (
    <SettingRow label={label} description={description}>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={value}
        onChange={(_, next: string | null) => {
          if (next !== null) onChange(next);
        }}
        sx={{
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          '& .MuiToggleButton-root': { textTransform: 'none', px: 1.5, fontSize: 12, minWidth: 52 },
        }}
      >
        {options.map((option) => (
          <ToggleButton key={option.value} value={option.value}>
            {option.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </SettingRow>
  );
}

function ColorPickerRow({
  value,
  onChange,
  pickTitle,
}: {
  value: string;
  onChange: (v: string) => void;
  pickTitle?: string;
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, width: '100%', minWidth: 0 }}>
      <ColorSwatch value={value} onChange={onChange} title={pickTitle} />
      <TextField
        value={value}
        onChange={(e) => onChange(e.target.value)}
        size="small"
        sx={{ flex: 1, minWidth: 0, maxWidth: 180 }}
        slotProps={{ htmlInput: { style: { fontFamily: 'monospace', fontSize: 12 } } }}
      />
    </Box>
  );
}

function SectionCard({
  icon,
  title,
  description,
  expanded,
  tuned,
  tunedLabel,
  onToggle,
  sectionRef,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  expanded: boolean;
  tuned: boolean;
  tunedLabel: string;
  onToggle: (_: React.SyntheticEvent, next: boolean) => void;
  sectionRef: (el: HTMLDivElement | null) => void;
  children: React.ReactNode;
}) {
  return (
    <Box ref={sectionRef} sx={{ scrollMarginTop: 16 }}>
      <Accordion
        expanded={expanded}
        onChange={onToggle}
        disableGutters
        elevation={0}
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 2,
          overflow: 'hidden',
          '&:before': { display: 'none' },
          '&.Mui-expanded': { margin: 0 },
        }}
      >
        <AccordionSummary
          expandIcon={<CaretDownIcon size={16} />}
          sx={{ px: 2, py: 0.75, minHeight: 64, '& .MuiAccordionSummary-content': { my: 1 } }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ color: 'primary.main', display: 'flex', flexShrink: 0 }}>{icon}</Box>
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                  {title}
                </Typography>
                {tuned && (
                  <Chip
                    size="small"
                    label={tunedLabel}
                    color="warning"
                    variant="outlined"
                    sx={{ height: 18, fontSize: 10 }}
                  />
                )}
              </Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                {description}
              </Typography>
            </Box>
          </Box>
        </AccordionSummary>
        <AccordionDetails sx={{ px: 2, pb: 2, pt: 0 }}>
          <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
            {children}
          </Paper>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
}

export function SettingsPage() {
  const { t } = useTranslation('common');
  const { settings, init, update, updateAppearance, reset } = useSettingsStore();
  const [snackbar, setSnackbar] = useState(false);
  const [snackbarMsg, setSnackbarMsg] = useState('');
  const [search, setSearch] = useState('');
  const [activeSection, setActiveSection] = useState<SectionKey>('appearance');
  const [expanded, setExpanded] = useState<Record<SectionKey, boolean>>({
    appearance: true,
    terminal: false,
    behavior: false,
    colors: false,
    data: false,
  });
  const [resetOpen, setResetOpen] = useState(false);
  const [columnCount, setColumnCount] = useState(1);
  // 系统可用 Shell 列表（后端探测）：为空时下拉只剩「自动」项，仍可手动输入
  const [shellList, setShellList] = useState<string[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<SectionKey, HTMLDivElement | null>>({
    appearance: null,
    terminal: null,
    behavior: null,
    colors: null,
    data: null,
  });

  useEffect(() => {
    init();
  }, [init]);

  // 探测本机已安装的 Shell（失败静默：下拉只剩自动项，不影响手动输入）
  useEffect(() => {
    let alive = true;
    listAvailableShells()
      .then((r) => { if (alive) setShellList(r.shells); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  /** 按内容区实际可用宽度动态算列数：每列至少 420px，最多 3 列；宽度变化即时重排 */
  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const compute = () => {
      const inner = Math.max(0, el.clientWidth - 64); // 减去内容区左右 px:4 内边距
      setColumnCount(Math.min(3, Math.max(1, Math.floor(inner / 420))));
    };
    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const showSnackbar = useCallback((msg: string) => {
    setSnackbarMsg(msg);
    setSnackbar(true);
  }, []);

  const sections = useMemo<SectionDef[]>(
    () => [
      {
        key: 'appearance',
        label: t('settings.appearance'),
        description: t('settings.appearance_desc'),
        icon: <PaletteIcon size={22} weight="fill" />,
        keywords: [
          t('settings.theme'),
          t('settings.language'),
          t('theme.dark'),
          t('theme.light'),
          t('theme.system'),
          t('settings.show_status_bar'),
        ],
      },
      {
        key: 'terminal',
        label: t('settings.terminal'),
        description: t('settings.terminal_desc'),
        icon: <TerminalWindowIcon size={22} weight="fill" />,
        keywords: [
          t('settings.shell'),
          t('settings.font_family'),
          t('settings.font_size'),
          t('settings.line_height'),
          t('settings.cursor_style'),
          t('settings.cursor_color'),
          t('settings.scrollback'),
        ],
      },
      {
        key: 'behavior',
        label: t('settings.behavior'),
        description: t('settings.behavior_desc'),
        icon: <SlidersHorizontalIcon size={22} weight="fill" />,
        keywords: [
          t('settings.copy_on_select'),
          t('settings.paste_on_middle_click'),
          t('settings.bell_style'),
          t('settings.webgl_renderer'),
          t('settings.confirm_before_close'),
          t('settings.restore_tabs_on_startup'),
        ],
      },
      {
        key: 'colors',
        label: t('settings.colors'),
        description: t('settings.colors_desc'),
        icon: <PaintBucketIcon size={22} weight="fill" />,
        keywords: [
          t('settings.core_colors'),
          t('settings.ansi_colors'),
          t('settings.foreground'),
          t('settings.background'),
          t('settings.selection_bg'),
        ],
      },
      {
        key: 'data',
        label: t('settings.data_management'),
        description: t('settings.data_management_desc'),
        icon: <DatabaseIcon size={22} weight="fill" />,
        keywords: [
          t('settings.global_data_sources'),
          t('settings.export'),
          t('settings.reset'),
        ],
      },
    ],
    [t],
  );

  /** 每个分组是否存在非默认值；判据复用 settingsStore 的 DEFAULT_SETTINGS / DARK_APPEARANCE 单一真源 */
  const tunedMap = useMemo<Record<SectionKey, boolean>>(() => {
    const d = DEFAULT_SETTINGS;
    const a = settings.appearance;
    const da = DARK_APPEARANCE;
    return {
      appearance: settings.theme !== d.theme || settings.language !== d.language || settings.showStatusBar !== d.showStatusBar,
      terminal:
        settings.shell !== d.shell ||
        a.fontFamily !== da.fontFamily ||
        a.fontSize !== da.fontSize ||
        a.lineHeight !== da.lineHeight ||
        a.cursorStyle !== da.cursorStyle ||
        a.cursorBlink !== da.cursorBlink ||
        a.cursorColor !== da.cursorColor ||
        settings.scrollback !== d.scrollback,
      behavior:
        settings.copyOnSelect !== d.copyOnSelect ||
        settings.pasteOnMiddleClick !== d.pasteOnMiddleClick ||
        settings.bellStyle !== d.bellStyle ||
        settings.webglRenderer !== d.webglRenderer ||
        settings.confirmBeforeClose !== d.confirmBeforeClose ||
        settings.restoreTabsOnStartup !== d.restoreTabsOnStartup,
      colors:
        a.foreground !== da.foreground ||
        a.background !== da.background ||
        a.selectionBackground !== da.selectionBackground ||
        a.selectionForeground !== da.selectionForeground ||
        JSON.stringify(a.colors) !== JSON.stringify(da.colors),
      data: false,
    };
  }, [settings]);

  const query = search.trim().toLowerCase();
  const visibleSections = useMemo(
    () =>
      query
        ? sections.filter((section) =>
            [section.label, section.description, ...section.keywords].some((item) =>
              item.toLowerCase().includes(query),
            ),
          )
        : sections,
    [sections, query],
  );

  /**
   * 按列数把分组轮流分配到各列，每列独立竖向堆叠——
   * 不用 CSS Grid 的行对齐，避免某个展开卡片把整行撑高后同排其他列留大片空白。
   * deps 用稳定的 visibleSections / columnCount，不在依赖里裸建数组。
   */
  const columns = useMemo(() => {
    const buckets: SectionDef[][] = Array.from({ length: columnCount }, () => []);
    visibleSections.forEach((section, index) => {
      buckets[index % columnCount].push(section);
    });
    return buckets;
  }, [visibleSections, columnCount]);

  const themeOptions = useMemo<ChoiceOption[]>(
    () => [
      { value: 'dark', label: t('theme.dark') },
      { value: 'light', label: t('theme.light') },
      { value: 'system', label: t('theme.system') },
    ],
    [t],
  );
  const languageOptions = useMemo<ChoiceOption[]>(
    () => [
      { value: 'zh-CN', label: t('language.zh') },
      { value: 'en-US', label: t('language.en') },
    ],
    [t],
  );
  const cursorOptions = useMemo<ChoiceOption[]>(
    () => [
      { value: 'block', label: t('settings.cursor_block') },
      { value: 'underline', label: t('settings.cursor_underline') },
      { value: 'bar', label: t('settings.cursor_bar') },
    ],
    [t],
  );
  const bellOptions = useMemo<ChoiceOption[]>(
    () => [
      { value: 'none', label: t('settings.bell_none') },
      { value: 'visual', label: t('settings.bell_visual') },
      { value: 'sound', label: t('settings.bell_sound') },
    ],
    [t],
  );

  const scrollToSection = useCallback((key: SectionKey) => {
    setExpanded((prev) => ({ ...prev, [key]: true }));
    setActiveSection(key);
    window.requestAnimationFrame(() => {
      sectionRefs.current[key]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const handleScroll = useCallback(() => {
    const container = contentRef.current;
    if (!container) return;
    const threshold = container.scrollTop + 96;
    // 分列布局下各卡片的 offsetTop 不再按 SECTION_KEYS 单调（左右列交错），
    // 所以取「已越过阈值且 offsetTop 最大」的那张卡，高亮才是单调跟随滚动的。
    let bestTop = -1;
    let bestKey: SectionKey | null = null;
    for (const key of SECTION_KEYS) {
      const el = sectionRefs.current[key];
      if (el && el.offsetTop <= threshold && el.offsetTop > bestTop) {
        bestTop = el.offsetTop;
        bestKey = key;
      }
    }
    if (bestKey) setActiveSection(bestKey);
  }, []);

  const handleColorChange = (index: number, value: string) => {
    const nextColors = [...settings.appearance.colors];
    nextColors[index] = value;
    updateAppearance('colors', nextColors);
  };

  const handleExportSettings = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'webcraft-settings.json';
    link.click();
    URL.revokeObjectURL(url);
    showSnackbar(t('settings.export_success'));
  };

  const handleReset = () => {
    reset();
    setResetOpen(false);
    showSnackbar(t('settings.reset_success'));
  };

  const isExpanded = (key: SectionKey) => (query ? true : expanded[key]);
  const toggleSection = (key: SectionKey) => (_: React.SyntheticEvent, next: boolean) => {
    setExpanded((prev) => ({ ...prev, [key]: next }));
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <Box
        sx={{
          px: 4,
          pt: 3,
          pb: 2,
          borderBottom: 1,
          borderColor: 'divider',
          flexShrink: 0,
        }}
      >
        <Typography variant="h5" sx={{ fontWeight: 700, letterSpacing: '-0.01em' }}>
          {t('settings.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {t('settings.page_desc')}
        </Typography>
        <TextField
          size="small"
          fullWidth
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('settings.search_placeholder')}
          sx={{ mt: 2, maxWidth: 560 }}
          slotProps={{
            htmlInput: { 'aria-label': t('settings.search_placeholder') },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <MagnifyingGlassIcon size={16} />
                </InputAdornment>
              ),
              endAdornment: search ? (
                <InputAdornment position="end">
                  <IconButton size="small" onClick={() => setSearch('')} aria-label={t('action.cancel')}>
                    <XIcon size={14} />
                  </IconButton>
                </InputAdornment>
              ) : null,
            },
          }}
        />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 2 }}>
          {visibleSections.map((section) => (
            <Button
              key={section.key}
              size="small"
              variant={activeSection === section.key ? 'contained' : 'outlined'}
              startIcon={section.icon}
              onClick={() => scrollToSection(section.key)}
              sx={{ textTransform: 'none', fontSize: 12, minWidth: 0 }}
            >
              {section.label}
            </Button>
          ))}
        </Box>
      </Box>

      <Box
        ref={contentRef}
        onScroll={handleScroll}
        sx={{ flex: 1, minHeight: 0, overflow: 'auto', px: 4, py: 3 }}
      >
        <Box
          sx={{
            width: '100%',
            minWidth: 0,
            display: 'grid',
            gap: 2,
            gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
            alignItems: 'start',
          }}
        >
          {visibleSections.length === 0 && (
            <Paper variant="outlined" sx={{ p: 4, textAlign: 'center', gridColumn: '1 / -1' }}>
              <Typography variant="body2" color="text.secondary">
                {t('settings.search_empty')}
              </Typography>
            </Paper>
          )}

          {columns.map((column, columnIndex) => (
            <Box
              key={columnIndex}
              sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}
            >
              {column.map((section) => {
                const common = {
              icon: section.icon,
              title: section.label,
              description: section.description,
              expanded: isExpanded(section.key),
              tuned: tunedMap[section.key],
              tunedLabel: t('settings.modified'),
              onToggle: toggleSection(section.key),
              sectionRef: (el: HTMLDivElement | null) => {
                sectionRefs.current[section.key] = el;
              },
            };

            if (section.key === 'appearance') {
              return (
                <SectionCard key={section.key} {...common}>
                  <ChoiceRow
                    label={t('settings.theme')}
                    description={t('settings.theme_desc')}
                    value={settings.theme}
                    options={themeOptions}
                    onChange={(v) => update('theme', v as ThemeMode)}
                  />
                  <Divider />
                  <ChoiceRow
                    label={t('settings.language')}
                    description={t('settings.language_desc')}
                    value={settings.language}
                    options={languageOptions}
                    onChange={(v) => update('language', v as 'zh-CN' | 'en-US')}
                  />
                  <Divider />
                  <SettingRow label={t('settings.show_status_bar')} description={t('settings.show_status_bar_desc')}>
                    <Switch
                      checked={settings.showStatusBar}
                      onChange={(e) => update('showStatusBar', e.target.checked)}
                    />
                  </SettingRow>
                </SectionCard>
              );
            }

            if (section.key === 'terminal') {
              return (
                <SectionCard key={section.key} {...common}>
                  <SettingRow label={t('settings.shell')} description={t('settings.shell_desc')}>
                    <Autocomplete<ShellOption, false, false, true, 'div'>
                      freeSolo
                      size="small"
                      sx={{ width: '100%', maxWidth: 300 }}
                      options={[
                        { label: t('settings.shell_auto'), value: '' },
                        ...shellList.map((s) => ({ label: s, value: s })),
                      ]}
                      getOptionLabel={(o) => (typeof o === 'string' ? o : o.label)}
                      isOptionEqualToValue={(o, v) => (typeof o === 'string' ? o : o.value) === (typeof v === 'string' ? v : v.value)}
                      value={settings.shell || ''}
                      onChange={(_, nv) => update('shell', typeof nv === 'string' ? nv : (nv?.value ?? ''))}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          size="small"
                          placeholder={t('settings.shell_auto')}
                          slotProps={{ htmlInput: { style: { fontFamily: 'monospace', fontSize: 12 } } }}
                        />
                      )}
                    />
                  </SettingRow>
                  <Divider />
                  <SettingRow label={t('settings.font_family')} description={t('settings.font_family_desc')}>
                    <TextField
                      value={settings.appearance.fontFamily}
                      onChange={(e) => updateAppearance('fontFamily', e.target.value)}
                      size="small"
                      sx={{ width: '100%', maxWidth: 340 }}
                      slotProps={{ htmlInput: { style: { fontFamily: 'monospace', fontSize: 12 } } }}
                    />
                  </SettingRow>
                  <Divider />
                  <SettingRow label={t('settings.font_size')} description={t('settings.font_size_desc')}>
                    <TextField
                      type="number"
                      value={settings.appearance.fontSize}
                      onChange={(e) => updateAppearance('fontSize', Number(e.target.value))}
                      size="small"
                      sx={{ width: 100, maxWidth: '100%' }}
                      slotProps={{ htmlInput: { min: 8, max: 32 } }}
                    />
                  </SettingRow>
                  <Divider />
                  <SettingRow label={t('settings.line_height')} description={t('settings.line_height_desc')}>
                    <TextField
                      type="number"
                      value={settings.appearance.lineHeight}
                      onChange={(e) => updateAppearance('lineHeight', Number(e.target.value))}
                      size="small"
                      sx={{ width: 100, maxWidth: '100%' }}
                      slotProps={{ htmlInput: { min: 0.8, max: 2, step: 0.1 } }}
                    />
                  </SettingRow>
                  <Divider />
                  <ChoiceRow
                    label={t('settings.cursor_style')}
                    description={t('settings.cursor_style_desc')}
                    value={settings.appearance.cursorStyle}
                    options={cursorOptions}
                    onChange={(v) => updateAppearance('cursorStyle', v as CursorStyle)}
                  />
                  <Divider />
                  <SettingRow label={t('settings.cursor_blink')} description={t('settings.cursor_blink_desc')}>
                    <Switch
                      checked={settings.appearance.cursorBlink}
                      onChange={(e) => updateAppearance('cursorBlink', e.target.checked)}
                    />
                  </SettingRow>
                  <Divider />
                  <SettingRow label={t('settings.cursor_color')} description={t('settings.cursor_color_desc')}>
                    <ColorPickerRow
                      value={settings.appearance.cursorColor}
                      onChange={(v) => updateAppearance('cursorColor', v)}
                      pickTitle={t('settings.pick_color')}
                    />
                  </SettingRow>
                  <Divider />
                  <SettingRow label={t('settings.scrollback')} description={t('settings.scrollback_desc')}>
                    <TextField
                      type="number"
                      value={settings.scrollback}
                      onChange={(e) => update('scrollback', Number(e.target.value))}
                      size="small"
                      sx={{ width: 120, maxWidth: '100%' }}
                      slotProps={{ htmlInput: { min: 100, max: 100000, step: 1000 } }}
                    />
                  </SettingRow>
                </SectionCard>
              );
            }

            if (section.key === 'behavior') {
              return (
                <SectionCard key={section.key} {...common}>
                  <SettingRow label={t('settings.copy_on_select')} description={t('settings.copy_on_select_desc')}>
                    <Switch
                      checked={settings.copyOnSelect}
                      onChange={(e) => update('copyOnSelect', e.target.checked)}
                    />
                  </SettingRow>
                  <Divider />
                  <SettingRow
                    label={t('settings.paste_on_middle_click')}
                    description={t('settings.paste_on_middle_click_desc')}
                  >
                    <Switch
                      checked={settings.pasteOnMiddleClick}
                      onChange={(e) => update('pasteOnMiddleClick', e.target.checked)}
                    />
                  </SettingRow>
                  <Divider />
                  <ChoiceRow
                    label={t('settings.bell_style')}
                    description={t('settings.bell_style_desc')}
                    value={settings.bellStyle}
                    options={bellOptions}
                    onChange={(v) => update('bellStyle', v as AppSettings['bellStyle'])}
                  />
                  <Divider />
                  <SettingRow label={t('settings.webgl_renderer')} description={t('settings.webgl_renderer_desc')}>
                    <Switch
                      checked={settings.webglRenderer}
                      onChange={(e) => update('webglRenderer', e.target.checked)}
                    />
                  </SettingRow>
                  <Divider />
                  <SettingRow
                    label={t('settings.confirm_before_close')}
                    description={t('settings.confirm_before_close_desc')}
                  >
                    <Switch
                      checked={settings.confirmBeforeClose}
                      onChange={(e) => update('confirmBeforeClose', e.target.checked)}
                    />
                  </SettingRow>
                  <Divider />
                  <SettingRow
                    label={t('settings.restore_tabs_on_startup')}
                    description={t('settings.restore_tabs_on_startup_desc')}
                    wrap
                  >
                    <Switch
                      checked={settings.restoreTabsOnStartup}
                      onChange={(e) => update('restoreTabsOnStartup', e.target.checked)}
                    />
                  </SettingRow>
                </SectionCard>
              );
            }

            if (section.key === 'colors') {
              return (
                <SectionCard key={section.key} {...common}>
                  <Box sx={{ p: 2 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.5 }}>
                      {t('settings.core_colors')}
                    </Typography>
                    <Box
                      sx={{
                        display: 'grid',
                        gap: 1.5,
                        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
                      }}
                    >
                      {(
                        [
                          ['foreground', t('settings.foreground')],
                          ['background', t('settings.background')],
                          ['selectionBackground', t('settings.selection_bg')],
                          ['selectionForeground', t('settings.selection_foreground')],
                        ] as const
                      ).map(([key, label]) => (
                        <Box key={key} sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                          <Typography variant="caption" color="text.secondary" sx={{ width: 96, flexShrink: 0 }}>
                            {label}
                          </Typography>
                          <TextField
                            value={settings.appearance[key]}
                            onChange={(e) => updateAppearance(key, e.target.value)}
                            size="small"
                            sx={{ flex: 1, minWidth: 0 }}
                            slotProps={{ htmlInput: { style: { fontFamily: 'monospace', fontSize: 11 } } }}
                          />
                          <ColorSwatch
                            size={26}
                            value={settings.appearance[key]}
                            onChange={(v) => updateAppearance(key, v)}
                            title={t('settings.pick_color')}
                          />
                        </Box>
                      ))}
                    </Box>
                  </Box>
                  <Divider />
                  <Box sx={{ p: 2 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.5 }}>
                      {t('settings.ansi_colors')}
                    </Typography>
                    <Box
                      sx={{
                        display: 'grid',
                        gap: 1.25,
                        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))',
                      }}
                    >
                      {settings.appearance.colors.map((color, index) => (
                        <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                          <ColorSwatch
                            size={22}
                            value={color}
                            onChange={(v) => handleColorChange(index, v)}
                            title={t('settings.pick_color')}
                          />
                          <TextField
                            value={color}
                            onChange={(e) => handleColorChange(index, e.target.value)}
                            size="small"
                            variant="standard"
                            sx={{ flex: 1, minWidth: 0 }}
                            slotProps={{
                              input: {
                                disableUnderline: true,
                                style: { fontFamily: 'monospace', fontSize: 11 },
                              },
                            }}
                          />
                        </Box>
                      ))}
                    </Box>
                  </Box>
                </SectionCard>
              );
            }

            return (
              <SectionCard key={section.key} {...common}>
                <SettingRow label={t('settings.export')} description={t('settings.export_desc')}>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<ExportIcon size={14} />}
                    onClick={handleExportSettings}
                    sx={{ textTransform: 'none', fontSize: 12 }}
                  >
                    {t('action.export')}
                  </Button>
                </SettingRow>
              </SectionCard>
                );
              })}
            </Box>
          ))}
        </Box>
      </Box>

      <Box
        sx={{
          px: 4,
          py: 1.25,
          borderTop: 1,
          borderColor: 'divider',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ display: 'flex', color: 'success.main' }}>
            <CheckCircleIcon size={15} weight="fill" />
          </Box>
          <Typography variant="caption" color="text.secondary">
            {t('settings.auto_save')}
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          color="warning"
          startIcon={<ArrowCounterClockwiseIcon size={14} />}
          onClick={() => setResetOpen(true)}
          sx={{ textTransform: 'none', fontSize: 12 }}
        >
          {t('settings.reset')}
        </Button>
      </Box>

      <Dialog open={resetOpen} onClose={() => setResetOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>{t('settings.reset_confirm_title')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {t('settings.reset_confirm_desc')}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2 }}>
          <Button size="small" onClick={() => setResetOpen(false)} sx={{ textTransform: 'none' }}>
            {t('action.cancel')}
          </Button>
          <Button size="small" variant="contained" color="warning" onClick={handleReset} sx={{ textTransform: 'none' }}>
            {t('action.confirm')}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snackbar}
        autoHideDuration={2000}
        onClose={() => setSnackbar(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="success" variant="filled" onClose={() => setSnackbar(false)}>
          {snackbarMsg}
        </Alert>
      </Snackbar>
    </Box>
  );
}
