/**
 * 「数值标注」共享消费器 —— 编辑区唯一本体（2026-10-30，按柱状图规格基座化）。
 *
 * 为什么箱线 / K 线走「标注」而不是「标签」：ECharts 6.1 的 boxplot 与 candlestick 系列
 * **没有原生 label 通路**（lib/chart/boxplot、lib/chart/candlestick 全文 0 处 label；SSR 真渲染
 * 写死 formatter 也画不出一个字 —— 常驻实测锁 echart-label-ssr.test.ts C 条钉死了这一事实，
 * 并禁止这两张图的面板出现 showLabel/label* 五键）。上一轮结案写明：想在这些图形上标出
 * 中位数 / 收盘价，唯一可行路径是 markPoint 标注体系。本模块就是那条路径的落地。
 *
 * 三条硬约束（与 chartLabelConfig / chartAxisConfig 同源）：
 *  1. **缺省 = 原行为**：showAnnotation 没写或不等于 true → 对 series 一个键都不加，
 *     老实例画面与发布产物字节零变化。
 *  2. **实测形态**：SSR 实测 symbol:"none" 会让整个 markPoint（含 label）不渲染，
 *     必须挂一个 0.5px 全透明 rect 把标签「钉」在数据位上；五档 position 都实测出字。
 *     标注点 silent（不进 tooltip、不挡点击），不污染图例（markPoint 不是系列）。
 *  3. **两端同构**：判据必须与发布端 codegen/components/echarts.ts 的运行时孪生
 *     applySeriesAnnotationC 逐 key 一致；数值判据 parseFloat 与 labNumS 同口径。
 *
 * 档位语义：annotationDim 的值是稳定标识（median/close/…），维度下标表 dims 由调用方
 * （各渲染器 / 各发布端分支）按本图数据形态传入；档位外的值回落 defaultDim（面板第一档），
 * 不许静默画出别的维度。
 */

export interface SeriesAnnotationOptions {
  /** 档位值 → 数据项维度下标（K 线 [开,收,低,高] → {open:0, close:1, low:2, high:3}） */
  dims: Record<string | number, number>;
  /** 缺省档 = 面板下拉第一档：只开开关时两端实际落的那一档 */
  defaultDim: string;
  /** 允许的位置值（面板档位；档位外回落 top） */
  positions?: string[];
  /** 未写 annotationColor / annotationFontSize 时的缺省（按主题由调用方供给） */
  defaultColor: string;
  defaultFontSize: number;
}

/** 空串 / null / undefined / 非数字 → undefined；与 chartLabelConfig.labNum、发布端 labNumS 同判据 */
function annNum(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  const n = parseFloat(String(v));
  return Number.isNaN(n) ? undefined : n;
}

/** 取数据项的数值数组：[n,...] 直取；{value:[n,...]} 取 value；其余不算（跳过该点） */
function itemValues(item: unknown): unknown[] | null {
  if (Array.isArray(item)) return item;
  if (item && typeof item === "object" && !Array.isArray(item)) {
    const v = (item as Record<string, unknown>).value;
    if (Array.isArray(v)) return v;
  }
  return null;
}

/**
 * 把面板「数值标注」五项施加到已构造好的 series 上（就地突变，与 applySeriesLabel 同款用法）。
 * 调用顺序固定在该图 series 构造之后；只写 s.markPoint 一个键，不碰 label/tooltip。
 */
export function applySeriesAnnotation(
  cfg: Record<string, unknown>,
  target: unknown,
  opts: SeriesAnnotationOptions,
): void {
  if (cfg.showAnnotation !== true) return;
  const list = Array.isArray(target) ? target : [target];
  for (const raw of list) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const s = raw as Record<string, unknown>;
    if (s.silent === true) continue;
    // 档位解析：没写 → 第一档；写了但不认识 → 回落第一档（两端同判据）
    let dim = cfg.annotationDim ? String(cfg.annotationDim) : opts.defaultDim;
    if (opts.dims[dim] == null) dim = opts.defaultDim;
    const idx = opts.dims[dim];
    // 逐数据项取标注值；非数组数据项 / 非有限数值 → 跳过（不画 NaN 假数）
    const src = Array.isArray(s.data) ? (s.data as unknown[]) : [];
    const mp: Record<string, unknown>[] = [];
    for (let i = 0; i < src.length; i++) {
      const arr = itemValues(src[i]);
      if (!arr) continue;
      const v = arr[idx];
      const n = typeof v === "number" ? v : annNum(v);
      if (n == null || !Number.isFinite(n)) continue;
      mp.push({ coord: [i, n], value: n });
    }
    const positions = opts.positions ?? ["top", "bottom", "left", "right", "inside"];
    let pos = cfg.annotationPosition ? String(cfg.annotationPosition) : "top";
    if (positions.indexOf(pos) < 0) pos = "top";
    s.markPoint = {
      silent: true,
      // 0.5px 全透明锚点：实测 symbol:"none" 会连 label 一起消失，只能「藏」不能「摘」
      symbol: "rect",
      symbolSize: 0.5,
      itemStyle: { color: "transparent", borderWidth: 0 },
      label: {
        show: true,
        formatter: "{c}",
        position: pos,
        color: cfg.annotationColor ? String(cfg.annotationColor) : opts.defaultColor,
        fontSize: annNum(cfg.annotationFontSize) ?? opts.defaultFontSize,
      },
      data: mp,
    };
  }
}

/**
 * 各图档位 → 维度下标（注册面板的选项值、发布端分支的字面量表与此三方对齐，
 * 由 echart-annotation.test.ts A 条逐键比对 —— 少一处 = 那一档标错数或没反应）。
 *  - box：ECharts 五数概括按 [最小, Q1, 中位, Q3, 最大] 存储；
 *  - candle：ECharts K 线按 [开, 收, 低, 高] 存储（写反一根就涨跌颠倒）。
 */
export const ANNOTATION_DIM_INDEX: Record<string, Record<string, number>> = {
  box: { median: 2, q1: 1, q3: 3, min: 0, max: 4 },
  candle: { close: 1, open: 0, low: 2, high: 3 },
};

/** 面板是否暴露了标注键（供契约锁与诚实性排查引用） */
export const ANNOTATION_PANEL_KEYS = [
  "showAnnotation",
  "annotationDim",
  "annotationPosition",
  "annotationColor",
  "annotationFontSize",
] as const;
