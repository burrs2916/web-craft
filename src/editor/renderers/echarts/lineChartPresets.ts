import i18n from "../../../core/i18n";
/**
 * 折线图预设类型配置
 *
 * 5 个大类型，每个类型动态分配属性
 */

export type LineChartPresetType =
  | "basic"      // 基础折线图（笛卡尔坐标系，直接数据）
  | "stacked"    // 堆叠折线图
  | "polar"      // 极坐标折线图
  | "dataset"    // 数据集折线图（Dataset + Transform）
  | "sparkline"; // 迷你图矩阵

export interface LineChartPresetOption {
  label: string;
  value: LineChartPresetType;
  description?: string;
}

export const LINE_CHART_PRESET_OPTIONS: LineChartPresetOption[] = [
  { label: i18n.t("editor:lineChartPresets.label_1"), value: "basic", description: i18n.t("editor:lineChartPresets.description_2") },
  { label: i18n.t("editor:lineChartPresets.label_3"), value: "stacked", description: i18n.t("editor:lineChartPresets.description_4") },
  { label: i18n.t("editor:lineChartPresets.label_5"), value: "polar", description: i18n.t("editor:lineChartPresets.description_6") },
  { label: i18n.t("editor:lineChartPresets.label_7"), value: "dataset", description: i18n.t("editor:lineChartPresets.description_8") },
  { label: i18n.t("editor:lineChartPresets.label_9"), value: "sparkline", description: i18n.t("editor:lineChartPresets.description_10") },
];

/**
 * 判断属性是否适用于指定类型
 * 用于属性面板动态过滤
 */
export function isFieldApplicable(fieldTypes: string[] | undefined, currentType: string): boolean {
  if (!fieldTypes || fieldTypes.length === 0) return true; // 未指定则全部适用
  return fieldTypes.includes(currentType);
}

/**
 * 生成极坐标数据（角度-半径对）
 */
function generatePolarData(count: number): [number, number][] {
  const data: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const angle = Math.round((i / count) * 360 * 100) / 100;
    const radius = Math.round((50 + Math.sin(i / 5) * 30 + Math.random() * 10) * 100) / 100;
    data.push([angle, radius]);
  }
  return data;
}

/**
 * 预设类型对应的默认配置
 * 当用户选择某个类型时，自动应用这些配置
 */
export const LINE_CHART_PRESET_CONFIGS: Record<LineChartPresetType, Record<string, unknown>> = {
  // ─── 基础折线图 ───
  basic: {
    smooth: true,
    areaStyle: false,
    showSymbol: true,
    symbolSize: 6,
    lineWidth: 2,
    xAxisType: "category",
    yAxisType: "value",
    seriesNames: [i18n.t("editor:lineChartPresets.s_11"), i18n.t("editor:lineChartPresets.s_12"), i18n.t("editor:lineChartPresets.s_13")],
    seriesData: [
      [820, 932, 901, 934, 1290, 1330, 1320],
      [620, 732, 701, 734, 1090, 1130, 1120],
      [420, 532, 501, 534, 890, 930, 920],
    ],
    xAxisData: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  },

  // ─── 堆叠折线图 ───
  stacked: {
    smooth: true,
    areaStyle: true,
    areaOpacity: 0.25,
    stack: "total",
    showSymbol: false,
    lineWidth: 2,
    xAxisType: "category",
    yAxisType: "value",
    seriesNames: [i18n.t("editor:lineChartPresets.s_14"), i18n.t("editor:lineChartPresets.s_15"), i18n.t("editor:lineChartPresets.s_16"), i18n.t("editor:lineChartPresets.s_17"), i18n.t("editor:lineChartPresets.s_18")],
    seriesData: [
      [120, 132, 101, 134, 90, 230, 210],
      [220, 182, 191, 234, 290, 330, 310],
      [150, 232, 201, 154, 190, 330, 410],
      [320, 332, 301, 334, 390, 330, 320],
      [820, 932, 901, 934, 1290, 1330, 1320],
    ],
    xAxisData: [i18n.t("editor:lineChartPresets.s_19"), i18n.t("editor:lineChartPresets.s_20"), i18n.t("editor:lineChartPresets.s_21"), i18n.t("editor:lineChartPresets.s_22"), i18n.t("editor:lineChartPresets.s_23"), i18n.t("editor:lineChartPresets.s_24"), i18n.t("editor:lineChartPresets.s_25")],
  },

  // ─── 极坐标折线图 ───
  polar: {
    smooth: true,
    areaStyle: false,
    showSymbol: true,
    symbolSize: 4,
    lineWidth: 2,
    polarEnable: true,
    polarRadius: ["10%", "75%"],
    seriesNames: [i18n.t("editor:lineChartPresets.s_26")],
    seriesData: [generatePolarData(36)],
  },

  // ─── 数据集折线图 ───
  dataset: {
    smooth: true,
    areaStyle: false,
    datasetSource: [
      ["product", "2015", "2016", "2017"],
      ["Matcha Latte", 43.3, 85.8, 93.7],
      ["Milk Tea", 83.1, 73.4, 55.1],
      ["Cheese Cocoa", 86.4, 65.2, 82.5],
    ],
  },

  // ─── 迷你图矩阵 ───
  sparkline: {
    sparklineGrids: [
      { left: "5%", top: "10%", width: "40%", height: "30%" },
      { left: "55%", top: "10%", width: "40%", height: "30%" },
      { left: "5%", top: "55%", width: "40%", height: "30%" },
      { left: "55%", top: "55%", width: "40%", height: "30%" },
    ],
    seriesNames: [i18n.t("editor:lineChartPresets.s_27"), i18n.t("editor:lineChartPresets.s_28"), i18n.t("editor:lineChartPresets.s_29"), i18n.t("editor:lineChartPresets.s_30")],
    seriesData: [
      [22, 23, 24, 25, 26, 24, 23],
      [45, 50, 55, 60, 58, 52, 48],
      [101, 102, 103, 104, 105, 103, 102],
      [12, 15, 18, 20, 17, 14, 11],
    ],
    xAxisData: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    smooth: true,
    showSymbol: false,
    areaStyle: false,
    lineWidth: 1,
  },
};