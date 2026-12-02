/**
 * CanvasConfig 类型与工具函数
 *
 * 从 editorStore.ts 提取，避免 codegen 模块间接依赖 zustand / logger。
 * editorStore.ts 重新导出这些类型以保持兼容。
 */

import type { CanvasBackground } from "../types/editor";

export interface CanvasPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CanvasMetadata {
  title: string;
  description: string;
  keywords: string[];
  favicon: string;
  /**
   * 反推占位视图标记（materialize 为 skipped 页生成占位时置 true）。
   * 预览/发布链路据此提示「链接可达但内容为空」的断头路视图；非反推场景不设置。
   */
  placeholder?: boolean;
}

export interface CanvasConfig {
  width: number;
  height: number;
  /** 内容不足时画布保持的最小高度（px），模拟真实网页的首屏高度 */
  minHeight: number;
  background: CanvasBackground;
  /** 画布内边距 */
  padding: CanvasPadding;
  /** 全局默认字体 */
  fontFamily: string;
  /** 内容区最大宽度约束（null = 跟随画布宽度） */
  maxWidth: number | null;
  /** 页面 SEO 元数据 */
  metadata: CanvasMetadata;
  /**
   * 站点呈现模式（S1，2026-10-30 决策 1A）：
   * - undefined / 'contain' —— 缺省：等比塞进视口、居中、禁滚动（2026-10-26 定案，老场景零变化）
   * - 'width-fill'         —— 按宽铺满 + 纵向滚动 + 内容高画布（文档流长页，反推导入站点）
   */
  fitMode?: "contain" | "width-fill";
}

export const DEFAULT_CANVAS_CONFIG: CanvasConfig = {
  width: 1920,
  height: 1080,
  minHeight: 768,
  background: {
    type: "solid",
    color: "#ffffff",
    gradient: {
      direction: "to-bottom",
      colors: ["#1a1a2e", "#16213e"],
    },
    imageUrl: "",
    imageFit: "cover",
    videoUrl: "",
    videoAutoplay: true,
    videoMuted: true,
    videoLoop: true,
  },
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  maxWidth: null,
  metadata: {
    title: "",
    description: "",
    keywords: [],
    favicon: "",
  },
};

export function normalizeCanvasConfig(raw: Partial<CanvasConfig> | undefined): CanvasConfig {
  if (!raw) return { ...DEFAULT_CANVAS_CONFIG };
  const cfg: CanvasConfig = {
    ...DEFAULT_CANVAS_CONFIG,
    ...raw,
    minHeight: clampNumber(raw.minHeight, 200, 8640, DEFAULT_CANVAS_CONFIG.minHeight),
    background: { ...DEFAULT_CANVAS_CONFIG.background, ...raw.background,
      gradient: { ...DEFAULT_CANVAS_CONFIG.background.gradient, ...raw.background?.gradient } },
    padding: { ...DEFAULT_CANVAS_CONFIG.padding, ...raw.padding },
    metadata: { ...DEFAULT_CANVAS_CONFIG.metadata, ...raw.metadata },
  };
  // fitMode 只认白名单值；脏值/缺省不落键 → 老场景对象形状与序列化字节零变化
  if (raw.fitMode === "contain" || raw.fitMode === "width-fill") {
    cfg.fitMode = raw.fitMode;
  } else {
    delete cfg.fitMode;
  }
  return cfg;
}

function clampNumber(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}
