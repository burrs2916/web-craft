import type { CSSProperties } from 'react';

export const ALL_AGENT_TOOLS = ['terminal', 'file', 'command_history', 'terminal_session', 'plugin_manager', 'memory', 'repair_kb', 'site_reverse', 'canvas_ops'];
export const BRAND = '#60A5FA';
export const GRADIENT = 'linear-gradient(135deg, #60A5FA 0%, #38BDF8 100%)';

/**
 * 刀 101 · 编辑弹窗的两级面（层次感的地基）。
 * 病根：旧实现输入框底色 = 卡片底色 = background.paper，只靠一条青色边框撑，
 * 输入框在卡片里"隐身"；且青 `rgba(45,212,191)` 与模块主色蓝 `BRAND` 打架。
 * 解法 = 一套蓝系、明暗各两级面：**卡片抬起**（surface）、**输入框下沉**（field，
 * 比卡片更深一档的凹槽），label 浮在框上方而非压边框。所有重叠处（label、字数角标）
 * 都能取到确定色，不再靠半透明叠色去凑。
 */
export type Surface = {
  /** 分区卡片：抬起的面 */
  card: string;
  cardBorder: string;
  /** 输入框：下沉的凹槽（与卡片拉开一档，肉眼能分辨前后） */
  field: string;
  fieldBorder: string;
  fieldBorderHover: string;
  /** 焦点环（蓝，唯一强调色） */
  ring: string;
  /** 内嵌元素（字数角标等）取此色与凹槽同底 */
  inset: string;
};

export const SURFACE: Record<'dark' | 'light', Surface> = {
  dark: {
    card: '#16223A',
    cardBorder: 'rgba(148,163,184,0.16)',
    field: '#070E1B',
    fieldBorder: 'rgba(148,163,184,0.22)',
    fieldBorderHover: 'rgba(148,163,184,0.38)',
    ring: 'rgba(96,165,250,0.22)',
    inset: '#070E1B',
  },
  light: {
    card: '#FFFFFF',
    cardBorder: 'rgba(100,116,139,0.16)',
    field: '#F1F5F9',
    fieldBorder: 'rgba(100,116,139,0.28)',
    fieldBorderHover: 'rgba(100,116,139,0.46)',
    ring: 'rgba(37,99,235,0.18)',
    inset: '#F1F5F9',
  },
};

/** 按明暗取两级面调色板（模块级纯函数，引用稳定）。 */
export const surfaceOf = (isDark: boolean): Surface => (isDark ? SURFACE.dark : SURFACE.light);

// 自造可靠 outlined 字段：彻底弃用 MUI 的 <fieldset><legend> notch。
// Tauri WKWebView 下，MUI 用 legend 渲染缺口时：① 不可靠渲染（缺口不出现）② legend 占满宽度拦截点击（无法输入）。
// 刀 101 起：label 移到框上方（不再压边框做缺口），容器改「下沉凹槽」实色（见 surfaceOf）。
// 注意：fieldControlStyle / selectSx 必须定义在模块作用域（组件外），否则每次父组件 render 都会生成新的
// 引用，React 会把它当作新组件类型 → 反复卸载重挂 input 子树 → 焦点丢失无法输入。
export const fieldControlStyle: CSSProperties = {
  width: '100%',
  border: 'none',
  outline: 'none',
  background: 'transparent',
  padding: '11px 12px',
  fontSize: 14,
  fontFamily: 'inherit',
  color: 'inherit',
  boxSizing: 'border-box',
  display: 'block',
};

export const selectSx = {
  width: '100%',
  '& .MuiSelect-select': { py: 1.4, px: 1.5, fontSize: 14 },
  '&:before': { display: 'none' },
  '&:after': { display: 'none' },
};