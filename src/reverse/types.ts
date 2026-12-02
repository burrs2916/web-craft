/**
 * 反推（reverse）—— 中间表示与主题令牌类型
 *
 * 设计原则：
 * 1. ThemeSpec 与布局模式无关（路线 B 绝对定位 / 路线 C 文档流都消费同一份）；
 * 2. 每个 token 可回溯（origin 记录它从哪些源样式聚合而来），便于"这块颜色反推不对"回流；
 * 3. 规整（polish）产生的每一处变化都留痕，使"比原站更好看"可验证而非自我感觉。
 */

/** 采集到的单条样式证据（由 capture 阶段从 computed style 产生） */
export interface StyleSample {
  /** 使用权重：建议用「元素可见面积 × 出现次数」，让主色自然浮到顶部 */
  weight: number;
  /** 采样语义角色，决定它进 brand / surface / text / border 哪一层 */
  role: SampleRole;
  /** 原始 computed 值（hex / rgb() / rgba() / hsl() / transparent） */
  color: string;
  /** 该元素所在背景色；rgba 半透明值合成实色时用 */
  contextBg?: string;
  fontSize?: number;
  lineHeightPx?: number;
  borderRadiusPx?: number;
  paddingPx?: number[];
  gapPx?: number[];
  boxShadow?: string;
  fontFamily?: string;
  /** 溯源：来自哪个页面的哪个选择器 */
  source?: { viewUrl?: string; selector?: string };
}

export type SampleRole =
  | "background"
  | "sectionBackground"
  | "cardBackground"
  | "text"
  | "heading"
  | "border"
  | "link"
  | "button"
  | "accent"
  | "shadow";

/** 品牌色三件套 */
export interface ThemeBrandTokens {
  primary: string;
  primaryHover: string;
  primaryActive: string;
  /** primary 之上的前景色（保证可读） */
  onPrimary: string;
  secondary: string;
  accent: string;
  link: string;
}

/** 表面与描边 */
export interface ThemeSurfaceTokens {
  /** 页面底 */
  background: string;
  /** 卡片/浮层 */
  surface: string;
  /** 交替区块底（视觉上分区，elevated 档才明显） */
  surfaceAlt: string;
  border: string;
  borderStrong: string;
}

/** 文字层级 */
export interface ThemeTextTokens {
  /** 主标题 */
  heading: string;
  /** 正文 */
  body: string;
  /** 次要说明 */
  muted: string;
  /** 深底之上 */
  inverse: string;
}

/** 形状与留白 */
export interface ThemeShapeTokens {
  radiusSm: number;
  radiusMd: number;
  radiusLg: number;
  radiusPill: number;
  shadow1: string;
  shadow2: string;
  shadow3: string;
  /** 8pt 栅格：索引 0 → space-1 */
  space: number[];
}

/** 字体与字阶 */
export interface ThemeTypeTokens {
  fontSans: string;
  fontDisplay: string;
  /** xs sm base lg xl 2xl 3xl 4xl 5xl */
  fontSize: Record<TypeScaleKey, number>;
  lineHeightTight: number;
  lineHeightNormal: number;
  lineHeightRelaxed: number;
}

export type TypeScaleKey =
  | "xs"
  | "sm"
  | "base"
  | "lg"
  | "xl"
  | "2xl"
  | "3xl"
  | "4xl"
  | "5xl";

/** 一次规整改动（可审计） */
export interface PolishChange {
  token: string;
  rule: string;
  before: string | number;
  after: string | number;
  /** 量化收益，例如对比度 3.12 → 4.61 */
  metricBefore?: number;
  metricAfter?: number;
}

/** 反推主题：从原站提取的事实 + 规整后的可运维令牌 */
export interface ThemeSpec {
  /** 由背景亮度自动判定 */
  scheme: "light" | "dark";
  brand: ThemeBrandTokens;
  surface: ThemeSurfaceTokens;
  text: ThemeTextTokens;
  shape: ThemeShapeTokens;
  type: ThemeTypeTokens;
  /** 原始提取值（未规整），用于"保真档"对照与 diff */
  raw: {
    brand: ThemeBrandTokens;
    surface: ThemeSurfaceTokens;
    text: ThemeTextTokens;
  };
  /** 每个 token 的证据来源摘要 */
  provenance: Record<string, { selector?: string; count?: number; weight?: number }>;
  /** 规整改动清单（polish 阶段写入） */
  changes: PolishChange[];
  /** 提取统计，供 report 用 */
  stats: {
    sampleCount: number;
    distinctColors: number;
    /** 0–1，非中性色覆盖到的权重占比 */
    brandCoverage: number;
  };
}

export type PolishLevel = "fidelity" | "balanced" | "elevated";

export interface ExtractThemeOptions {
  /** 主色判定的饱和度门槛，默认 0.15 */
  neutralSaturationThreshold?: number;
  /** 正文字号兜底（采样缺失时），默认 16 */
  baseFontSize?: number;
  /** 是否同时跑规整，默认 balanced */
  polish?: PolishLevel;
  /**
   * 采集端直采的 `:root` 自定义属性（`--primary: #ef9f27` 这类）。
   * 命中即以**原样事实**覆盖颜色数学的推导值 —— 有真值就别猜。
   */
  cssVars?: Record<string, string> | null;
}
