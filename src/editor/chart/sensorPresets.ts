/**
 * 传感器仪表盘预设参数 —— 对标 sprayv2 工业配色。
 *
 * 单独成模块（不含 React 依赖）的原因：这份预设同时被两侧消费 ——
 *   - 编辑区 GaugeChartRenderer（经 useEchartOptions 转出，保持既有 import 不变）
 *   - 发布端 codegen（buildRuntime 注入运行时，JSON 烘入）
 * codegen 侧不得 import 带 React 的模块（SSR 直渲 harness 约束），故预设必须住在无 React 的文件里。
 *
 * sprayv2 统一三色分段: #228b22(绿) → #48b(钢蓝) → #ff4500(红)
 * 各传感器 min/max 精确取自 sprayv2 show.js / showzc.js
 */
export const SENSOR_PRESETS: Record<string, {
  min: number; max: number; unit: string; colorStops: [number, string][];
}> = {
  windSpeed: {
    min: 0.4, max: 15, unit: "m/s",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  windPressure: {
    min: 30, max: 110, unit: "Pa",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  co: {
    min: 0, max: 100, unit: "ppm",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  ch4: {
    min: 0, max: 100, unit: "ppm",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  temperature: {
    min: 0, max: 100, unit: "°C",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  dust: {
    min: 0, max: 10, unit: "mg/m³",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  flowRate: {
    min: 0, max: 100, unit: "m³/h",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
};
