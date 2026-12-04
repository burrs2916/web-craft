import i18n from "../../../core/i18n";
import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";
import { CHART_LABEL_CONTENTS } from "../../chart/chartCommonFields";

/** 地图已注册缓存（模块级，避免重复请求） */
const mapRegistry = new Map<string, Promise<boolean> | boolean>();

/**
 * 确保地图 GeoJSON 已注册（发布端与 codegen 使用同一数据源）
 */
function useRegisteredMap(mapName: string): boolean {
  const [ready, setReady] = useState(() => {
    const cached = mapRegistry.get(mapName);
    return cached === true || echarts.getMap(mapName) !== undefined;
  });

  useEffect(() => {
    if (mapRegistry.get(mapName) === true || echarts.getMap(mapName)) {
      setReady(true);
      return;
    }
    let promise = mapRegistry.get(mapName) as Promise<boolean> | undefined;
    if (!promise) {
      const code = mapName === "china" || mapName === i18n.t("editor:MapChartRenderer.s_1") ? "100000" : mapName;
      promise = fetch(`https://geo.datav.aliyun.com/areas_v3/bound/${code}_full.json`)
        .then((r) => {
          if (!r.ok) throw new Error("map fetch fail");
          return r.json();
        })
        .then((geo) => {
          try {
            echarts.registerMap(mapName, geo);
            mapRegistry.set(mapName, true);
            return true;
          } catch {
            mapRegistry.set(mapName, false);
            return false;
          }
        })
        .catch(() => {
          mapRegistry.set(mapName, false);
          return false;
        });
      mapRegistry.set(mapName, promise);
    }
    promise.then((ok) => setReady(ok));
    return () => {};
  }, [mapName]);

  return ready;
}

/** 地图 */
export function MapChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-map"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const mapName = (config.mapName as string) || "china";
  const mapReady = useRegisteredMap(mapName);
  // 数据优先级（与发布端 echart-map 分支逐行同构，饼图同门控）：
  // categories+values（区域名/数值成对编辑器 / 接口映射）> 历史 data [{name,value}] > 内置示例。
  // 空态时 useChartApiView 已按 CHART_API_DATA_KEYS 把三键清空 → 不再回落示例。
  const MAP_SAMPLE = [
    { name: i18n.t("editor:MapChartRenderer.name_2"), value: 200 }, { name: i18n.t("editor:MapChartRenderer.name_3"), value: 180 },
    { name: i18n.t("editor:MapChartRenderer.name_4"), value: 150 }, { name: i18n.t("editor:MapChartRenderer.name_5"), value: 120 },
    { name: i18n.t("editor:MapChartRenderer.name_6"), value: 100 },
  ];
  const cats = Array.isArray(config.categories) ? (config.categories as unknown[]) : [];
  const vals = Array.isArray(config.values) ? (config.values as unknown[]) : [];
  const legacyData = Array.isArray(config.data) ? (config.data as { name: string; value: number }[]) : null;
  let data: { name: string; value: number }[];
  if (cats.length > 0) {
    data = cats.map((n, i) => ({ name: String(n ?? ""), value: Number(vals[i]) || 0 }));
  } else if (legacyData && legacyData.length > 0) data = legacyData;
  else if (config.data != null || config.categories != null) data = []; // 显式清空/空态：不回落示例
  else data = MAP_SAMPLE;
  const roam = (config.roam as boolean) ?? true;
  const visualMapMin = (config.visualMapMin as number) ?? 0;
  const visualMapMax = (config.visualMapMax as number) ?? 200;
  // 2026-10-29 地图专属项（与发布端 echart-map 分支逐 key 同构，缺省 = 原行为）
  const showVisualMap = (config.visualMapShow as boolean) ?? true;
  const visualMapColors = String(config.visualMapColors || "").split(",").map((s) => s.trim()).filter((s) => s !== "");
  const areaColor = (config.areaColor as string) || (isDark ? "rgba(0,193,222,0.06)" : "#eee");
  const areaBorderColor = (config.areaBorderColor as string) || (isDark ? "rgba(0,193,222,0.3)" : "#999");
  const emphasisColor = (config.emphasisColor as string) || "rgba(0,193,222,0.2)";

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    visualMap: {
      min: visualMapMin, max: visualMapMax,
      left: 10, bottom: 20, text: [i18n.t("editor:MapChartRenderer.s_7"), i18n.t("editor:MapChartRenderer.s_8")],
      calculable: (config.visualMapCalculable as boolean) ?? true,
      inRange: { color: visualMapColors.length ? visualMapColors : ["#50a3ba", "#eac736", "#d94e5d"] },
      textStyle: { color: isDark ? "rgba(255,255,255,0.6)" : "#666", fontSize: fs.subtitle },
    },
    series: [{
      type: "map",
      map: mapName,
      roam,
      data,
      // 标签缺省不显示（原行为）；字号沿用本图响应式缺省，颜色缺省交给地图主题 ——
      // 这里不写死缺省色，凭空加一项会把老实例的区域名颜色改掉。显隐/颜色/字号由 applySeriesLabel 施加
      label: { show: false, fontSize: fs.label },
      itemStyle: {
        areaColor,
        borderColor: areaBorderColor,
        ...(isDark ? { shadowColor: "rgba(0,193,222,0.15)", shadowBlur: 6 } : {}),
      },
      emphasis: {
        itemStyle: { areaColor: emphasisColor },
        label: { show: true, color: "#fff", fontSize: fs.label },
      },
    }],
  };
  if (!showVisualMap) delete baseOption.visualMap;

  // 数值标签（2026-10-30）：区域名的显隐 / 颜色 / 字号；不给位置档位（区域标签由 ECharts 按几何中心落点）
  // 同日第二批补「标签内容」档：ECharts 地图缺省就写区域名（SSR 实测）→ 第一档 = 区域名 = 原画面
  applySeriesLabel(config as Record<string, unknown>, baseOption.series, {
    contents: CHART_LABEL_CONTENTS.mapRegion.map((c) => c.value),
  });

  const option = useEchartOptions(config, baseOption, scale);

  if (!mapReady) {
    return (
      <Box sx={{ ...CHART_BOX_SX, color: isDark ? "rgba(255,255,255,0.5)" : "#888", fontSize: 13 }}>
        {mapRegistry.get(mapName) === false ? i18n.t("editor:MapChartRenderer.s_9") : i18n.t("editor:MapChartRenderer.s_10")}
      </Box>
    );
  }

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}
