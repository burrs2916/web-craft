import { describe, test, expect } from "vitest";
import { buildLineChartOption } from "../../editor/renderers/echarts/LineChartConfigBuilder";
import { convertPropsToConfig } from "../../editor/renderers/echarts/LineChartRenderer";
import { echartsCodegen, INDUSTRIAL_DARK_THEME_MIRROR } from "../components/echarts";
import { buildViewportFitScript } from "../viewport";
import { INDUSTRIAL_DARK_THEME } from "../../editor/renderers/echarts/echartsCore";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

/**
 * 图表组件两端视觉对齐契约（2026-10-26 用户定案「编辑区是什么样子的，预览就是什么样子的」）：
 *  1. industrial-dark 主题镜像 ≡ 编辑区 echartsCore 导出（源改这里必须跟）
 *  2. echart-bar：init 传 industrial-dark + 编辑区五色/渐变/45% 柱宽/响应式字号 + useEchartOptions 语义
 *  3. echart-line-stacked：init 不传主题（默认调色板）+ 标题/图例/tooltip 全配置门控（无恒显）
 *  4. 容器 = 编辑区 CHART_BOX_SX 同款（暗底 rgba(0,0,0,0.15) + 圆角 4px + overflow hidden）
 *  5. fit 脚本烙 __wcFitScale（zoom 后 clientWidth 除回还原设计尺寸算字体缩放）
 */

const mkCtx = (type: string, config: Record<string, unknown>): CodegenContext => {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config,
    children: [], parentId: null,
  };
  const scene: SceneDSL = {
    id: "s", name: "S", status: "draft", tags: [], metadata: {},
    createdAt: 0, updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    views: [{ id: "v1", name: "D", components: [comp], layers: [] }],
  };
  return {
    view: scene.views![0]!, canvasConfig: scene.canvasConfig!, scene, preview: true,
    componentMap: new Map(scene.views![0]!.components.map((c) => [c.id, c])),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  };
};

const runtimeOf = (type: string, config: Record<string, unknown>): string => {
  const ctx = mkCtx(type, config);
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  return ctx.pageScripts.join("\n");
};

/** runtime 是 27 个 chart 分支共用的一个大函数 —— 负向断言必须先切出目标分支（否则撞别的分支合法字面量） */
const branchOf = (runtime: string, from: string, to: string): string => {
  const a = runtime.indexOf(from);
  const b = runtime.indexOf(to, a);
  expect(a, `分支 ${from} 不在 runtime 中`).toBeGreaterThan(-1);
  expect(b, `分支终点 ${to} 不在 runtime 中`).toBeGreaterThan(a);
  return runtime.slice(a, b);
};

describe("图表两端对齐：industrial-dark 主题", () => {
  test("① 镜像 ≡ 编辑区 INDUSTRIAL_DARK_THEME（deep-equal，源改必须同步）", async () => {
    expect(INDUSTRIAL_DARK_THEME_MIRROR).toEqual(INDUSTRIAL_DARK_THEME);
  });

  test("② 柱状图 runtime：注册 industrial-dark + init 分流", () => {
    const rt = runtimeOf("echart-bar", {});
    expect(rt).toContain('echarts.registerTheme("industrial-dark"');
    expect(rt).toContain("window.__wcIndustrialTheme");
    // 编辑区 BarChartRenderer：theme!=="light" → industrial-dark
    expect(rt).toContain('initTheme = "industrial-dark"');
    expect(rt).toContain('type === "echart-line-stacked"');
    expect(rt).toContain("initTheme = \"\"");
  });
});

describe("图表两端对齐：echart-bar（BarChartRenderer 通用模式）", () => {
  test("③ 编辑区工业五色 + 渐变（color+33 渐隐端）+ 柱宽可配（缺省 45%）", () => {
    const rt = runtimeOf("echart-bar", {});
    expect(rt).toContain('["#1089E7", "#F57474", "#56D0E3", "#F8B448", "#8B78F6"]');
    expect(rt).toContain('colorB + "33"');
    // 2026-10-28 多系列自适应柱宽：单系列缺省 45%（老行为），多系列按系列数均分带宽 + 柱间/类目间隙
    expect(rt).toContain('barWidth: barWidthValB');
    expect(rt).toContain('var barSizingB = function (n)');
    // 柱体颜色覆盖：系列独立色 > 全局柱体色(barColor) > 工业五色循环（2026-10-27 多系列配色）
    expect(rt).toContain('var seriesColorsB = toArr(cfg.seriesColors).map(String);');
    expect(rt).toContain('(seriesColorsB[bi] && seriesColorsB[bi] !== "") ? seriesColorsB[bi] : (cfg.barColor ? String(cfg.barColor) : industrialColor(bi))');
    // 柱间/类目间隙：显式配置优先，否则自适应（修复多系列重叠/无间隙；单系列不注入=老行为）
    expect(rt).toContain('if (barGapCfgB) sB.barGap = barGapCfgB; else if (barGapValB) sB.barGap = barGapValB;');
    expect(rt).toContain('if (barCatGapCfgB) sB.barCategoryGap = barCatGapCfgB; else if (barCatGapValB) sB.barCategoryGap = barCatGapValB;');
    expect(rt).toContain("if (isStackedB) { sB.stack = \"total\"; }");
    expect(rt).toContain("if (cfg.showBackground === true) { sB.showBackground = true; sB.backgroundStyle = { color: cfg.barBgColor");
    // 编辑区圆角缺省 4（旧发布端是 2）
    expect(rt).toContain("toNum(cfg.borderRadius, 4)");
    // 编辑区强调态阴影
    expect(rt).toContain("shadowBlur: 12");
  });

  test("④ useEchartOptions 语义：标题门控/可配 + tooltip 开关门控 + 图例/缩放/动画门控 + 自定义 option 深合并", () => {
    const rt = runtimeOf("echart-bar", {});
    expect(rt).toContain("cfg2.showTitle !== false && cfg2.title");
    // 标题位置二维可配（垂直 × 水平），缺省顶部居中 = 原行为
    expect(rt).toContain('var tp2 = cfg2.titlePosition ? String(cfg2.titlePosition) : "";');
    expect(rt).toContain('if (titleV2 === "bottom") { tObj.bottom = 8; } else { tObj.top = 8; }');
    expect(rt).toContain("title: scaleFont(14, s2)");
    expect(rt).toContain("title: scaleFont(14, s2)");
    // tooltip 显式关闭才关（老配置 undefined → 恒显，行为不变）
    expect(rt).toContain("cfg2.showTooltip !== false && !opt.tooltip");
    expect(rt).toContain('trigger: "item"');
    expect(rt).toContain("rgba(20,30,50,0.9)");
    // 图例/数据缩放默认关（=== true 才渲染），位置可配
    expect(rt).toContain("cfg2.showLegend === true || (multiV && cfg2.showLegend !== false)");
    // 图例二维位置（垂直 × 水平）+ 同边冲突规避（推对侧）
    expect(rt).toContain('var lp2 = cfg2.legendPosition ? String(cfg2.legendPosition) : "";');
    expect(rt).toContain('if (legendV2 === "bottom") { legendC.bottom = 0; } else { legendC.top = 0; }');
    expect(rt).toContain('if (cfg2.showTitle !== false && cfg2.title && legendV2 === titleV2) {');
    expect(rt).toContain('legendC.right = 0;');
    expect(rt).toContain("cfg2.showDataZoom === true && !opt.dataZoom");
    // 动画：显式 false 才关
    expect(rt).toContain("if (cfg2.showAnimation === false) { opt.animation = false; }");
    expect(rt).toContain("function deepMerge(");
  });

  test("⑤ 响应式字体缩放：编辑区同源纯函数 + 设计尺寸还原（__wcFitScale）", () => {
    const rt = runtimeOf("echart-bar", {});
    expect(rt).toContain("Math.pow(linear, 0.75)");
    expect(rt).toContain("Math.max(8, Math.round(6 * s2))");
    expect(rt).toContain("window.__wcFitScale");
    expect(rt).toContain("getBoundingClientRect()");
    // grid 对齐编辑区（8%/5%/15%/12% + containLabel；旧发布端是 6%/5%/34/30）
    const branch = branchOf(rt, 'case "echart-bar"', 'case "echart-line-stacked"');
    expect(branch).toContain('grid: { left: "8%", right: "5%", top: showBorderB ? "12%" : "15%", bottom: "12%", containLabel: true }');
    expect(branch).not.toContain("top: 34");
  });

  test("⑥ 柱状图 init 带 devicePixelRatio（编辑区 calcDevicePixelRatio）", () => {
    const rt = runtimeOf("echart-bar", {});
    expect(rt).toContain("initOpts.devicePixelRatio");
  });
});

describe("图表两端对齐：echart-line-stacked（buildNormalModeConfig）", () => {
  test("⑦ 无恒显图例/tooltip/标题：全由 cfg 门控（编辑区默认不渲染）", () => {
    const rt = runtimeOf("echart-line-stacked", {});
    const branch = branchOf(rt, 'case "echart-line-stacked"', 'case "echart-line-polar"');
    // 门控形态锁死（旧发布端 legend: mkLegend(names.length>1) 恒显 → 用户报障根因）
    expect(branch).toContain("if (cfg.showTooltip) {");
    expect(branch).toContain("if (cfg.showLegend) {");
    expect(branch).not.toContain("mkLegend");
    expect(branch).not.toContain("mkTitle");
    // tooltip 样式对齐 builder（rgba(10,20,40,0.92) 非 mkTooltip 的 0.72 黑）
    expect(branch).toContain("rgba(10,20,40,0.92)");
  });

  test("⑧ series 语义对齐：布尔 areaStyle / stack 透传 / symbolSize 缺省 6 / connectNulls", () => {
    const rt = runtimeOf("echart-line-stacked", {});
    // 2026-10-29 逐系列配色重构：areaStyle 归一表达式移入 aBaseL（语义不变，断言跟形）
    expect(rt).toContain("var aBaseL = cfg.areaStyle === true ? { opacity:");
    expect(rt).toContain("cfg.symbolSize != null ? toNum(cfg.symbolSize, 6) : undefined");
    expect(rt).toContain("connectNulls: cfg.connectNulls === true");
    expect(rt).toContain("boundaryGap: false");
    // 编辑区轴配色（#4a5568 / #a0aec0 / #2d3748），非旧发布端 rgba(255,255,255,*) 系
    expect(rt).toContain('"#4a5568"');
    expect(rt).toContain('"#a0aec0"');
    expect(rt).toContain('"#2d3748"');
    // grid 对齐 builder（30/10/45/25 × scale，含缩放）
    expect(rt).toContain("left: Math.round(30 * scL)");
  });

  // 2026-10-29 诚实性修复锁测：两疑点核实为真缺陷（编辑区死代码/键名错配）→ 双端修复后以本组用例锁死
  test("⑪ 类目标签旋转两端同形：编辑区不再死代码，缺省无 rotate 键（老实例零变化）", () => {
    const branch = branchOf(runtimeOf("echart-line-stacked", {}), 'case "echart-line-stacked"', 'case "echart-line-polar"');
    expect(branch).toContain("cfg.xAxisLabelRotate"); // 发布端消费（原本就有）
    const mk = (rotate?: number) => buildLineChartOption(
      { data: { seriesData: [[1, 2]], xAxisData: ["a", "b"] }, seriesStyle: {}, coordinate: {}, axis: rotate != null ? { xAxisLabelRotate: rotate } : {} },
      true, 1,
    ) as unknown as { xAxis: Array<{ axisLabel: Record<string, unknown> }> };
    expect(mk(45).xAxis[0].axisLabel.rotate).toBe(45); // 修复前：undefined（被静态 axisLabel 覆盖）
    expect("rotate" in mk().xAxis[0].axisLabel).toBe(false); // 缺省零变化
  });

  test("⑫ 动画开关两端同形：showAnimation=false 双端关动画，缺省不写 animation 键", () => {
    const branch = branchOf(runtimeOf("echart-line-stacked", {}), 'case "echart-line-stacked"', 'case "echart-line-polar"');
    expect(branch).toContain("cfg.showAnimation === false"); // 发布端认面板键（修复前只认 cfg.animation）
    const withAux = (aux?: Record<string, unknown>) => buildLineChartOption(
      { data: { seriesData: [[1, 2]], xAxisData: ["a", "b"] }, seriesStyle: {}, coordinate: {}, auxiliary: aux as never },
      true, 1,
    ) as unknown as Record<string, unknown>;
    expect(withAux({ animation: false }).animation).toBe(false);
    expect("animation" in withAux()).toBe(false); // 缺省零变化
    // 编辑区映射层：showAnimation=false → auxiliary.animation=false（LineChartRenderer.convertPropsToConfig）
    expect(convertPropsToConfig({ showAnimation: false }).auxiliary?.animation).toBe(false);
    expect(convertPropsToConfig({ showAnimation: true }).auxiliary?.animation).toBeUndefined();
    expect(convertPropsToConfig({ animation: false }).auxiliary?.animation).toBe(false); // 逃生舱旧键兼容
  });

  test("⑬ 逐系列配色两端同形：seriesColors[i] 覆盖线/点/面积色，空项回退 lineColor/调色板，缺键零变化", () => {
    const branch = branchOf(runtimeOf("echart-line-stacked", {}), 'case "echart-line-stacked"', 'case "echart-line-polar"');
    expect(branch).toContain("toArr(cfg.seriesColors)"); // 发布端消费（与编辑区同回退链）
    // eslint-disable-next-line
    type Ser = Array<Record<string, any>>;
    const build = (seriesColors?: string[], lineColor?: string) => buildLineChartOption(
      {
        data: { seriesData: [[1, 2], [3, 4]], xAxisData: ["a", "b"] },
        seriesStyle: { seriesColors, lineStyle: lineColor != null ? { color: lineColor } : undefined, areaStyle: { opacity: 0.25 } },
        coordinate: {},
      },
      true, 1,
    ) as unknown as { series: Ser };
    const s = build(["#ff0000", ""], "#00ff00");
    expect(s.series[0].lineStyle.color).toBe("#ff0000");
    expect(s.series[0].itemStyle).toEqual({ color: "#ff0000" });
    expect(s.series[0].areaStyle.color).toBe("#ff0000");
    expect(s.series[0].areaStyle.opacity).toBe(0.25);
    // 空串项 = 回退全局 lineColor，不覆写点色/面积色
    expect(s.series[1].lineStyle.color).toBe("#00ff00");
    expect(s.series[1].itemStyle).toBeUndefined();
    expect(s.series[1].areaStyle).toEqual({ opacity: 0.25 });
    // 零回归：缺键 = 原行为（无 itemStyle/系列色覆写）
    const z = build(undefined, "#00ff00");
    expect(z.series[0].itemStyle).toBeUndefined();
    expect(z.series[0].lineStyle.color).toBe("#00ff00");
    expect(z.series[0].areaStyle).toEqual({ opacity: 0.25 });
    // 编辑区映射层：面板 seriesColors → seriesStyle.seriesColors（字符串化）
    const m = convertPropsToConfig({ seriesColors: ["#ff0000", 123] });
    expect(m.seriesStyle.seriesColors).toEqual(["#ff0000", "123"]);
    expect(convertPropsToConfig({}).seriesStyle.seriesColors).toBeUndefined();
  });

  test("⑭ 百分比堆叠两端同形：percent 渲染层归一 100 + stack 出 total；total/缺省 = 原值零变化", () => {
    const branch = branchOf(runtimeOf("echart-line-stacked", {}), 'case "echart-line-stacked"', 'case "echart-line-polar"');
    expect(branch).toContain("isPercentL");
    expect(branch).toContain('stackRawL === "percent"');
    const build = (stack?: string) => buildLineChartOption(
      {
        data: { seriesData: [[1, 3], [1, 1]], xAxisData: ["a", "b"] },
        seriesStyle: { stack },
        coordinate: {},
      },
      true, 1,
    ) as unknown as { series: Array<Record<string, any>> };
    // 类目和 [2,4] → 归一：系列一 [50,75]，系列二 [50,25]；stack 出图用 "total"
    const p = build("percent");
    expect(p.series[0].data).toEqual([50, 75]);
    expect(p.series[1].data).toEqual([50, 25]);
    expect(p.series[0].stack).toBe("total");
    expect(p.series[1].stack).toBe("total");
    // 零回归：total/缺省 数据原值透传
    const t = build("total");
    expect(t.series[0].data).toEqual([1, 3]);
    expect(t.series[0].stack).toBe("total");
    expect(build(undefined).series[0].stack).toBeUndefined();
    // 全零类目除零兜底 1（与柱状图同款 s || 1）
    const z = buildLineChartOption(
      { data: { seriesData: [[0, 1]], xAxisData: ["a", "b"] }, seriesStyle: { stack: "percent" }, coordinate: {} },
      true, 1,
    ) as unknown as { series: Array<Record<string, any>> };
    expect(z.series[0].data).toEqual([0, 100]);
  });

  test("⑮ 面板补齐六项两端同形：轴显隐/轴标签色/分隔线/动画时长，缺省 = 原行为零变化", () => {
    const branch = branchOf(runtimeOf("echart-line-stacked", {}), 'case "echart-line-stacked"', 'case "echart-line-polar"');
    // 发布端逐项消费（与编辑区同门控：仅显式 false/非空 生效）
    expect(branch).toContain("cfg.showXAxis === false");
    expect(branch).toContain("cfg.showYAxis === false");
    expect(branch).toContain("cfg.catLabelColor");
    expect(branch).toContain("cfg.valueLabelColor");
    expect(branch).toContain("cfg.showSplitLine !== false");
    expect(branch).toContain("cfg.animationDuration");

    type Opt = {
      xAxis: Array<Record<string, any>>;
      yAxis: Array<Record<string, any>>;
      animationDuration?: number;
    };
    const build = (axis?: Record<string, unknown>, aux?: Record<string, unknown>) => buildLineChartOption(
      {
        data: { seriesData: [[1, 2]], xAxisData: ["a", "b"] },
        seriesStyle: {},
        coordinate: {},
        axis: axis as never,
        auxiliary: aux as never,
      },
      true, 1,
    ) as unknown as Opt;

    const off = build({
      showXAxis: false, showYAxis: false, catLabelColor: "#111111", valueLabelColor: "#222222", showSplitLine: false,
    }, { animationDuration: 800 });
    expect(off.xAxis[0].show).toBe(false);
    expect(off.yAxis[0].show).toBe(false);
    expect(off.xAxis[0].axisLabel.color).toBe("#111111");
    expect(off.yAxis[0].axisLabel.color).toBe("#222222");
    expect(off.yAxis[0].splitLine.show).toBe(false);
    expect(off.animationDuration).toBe(800);

    // 缺省零回归：无 show 键、主题默认色、分隔线开、无 animationDuration 键
    const d = build();
    expect("show" in d.xAxis[0]).toBe(false);
    expect("show" in d.yAxis[0]).toBe(false);
    expect(d.xAxis[0].axisLabel.color).toBe("#a0aec0");
    expect(d.yAxis[0].axisLabel.color).toBe("#a0aec0");
    expect(d.yAxis[0].splitLine.show).toBe(true);
    expect("animationDuration" in d).toBe(false);

    // 标签色与旋转可叠加（阶段0 rotate + 阶段3 catLabelColor 组合不互相吞）
    const both = build({ xAxisLabelRotate: 45, catLabelColor: "#333333" });
    expect(both.xAxis[0].axisLabel.rotate).toBe(45);
    expect(both.xAxis[0].axisLabel.color).toBe("#333333");

    // 编辑区映射层：面板键 → 内部 config 形状
    const m = convertPropsToConfig({ showXAxis: false, catLabelColor: "#111", animationDuration: 800, showAnimation: false });
    expect(m.axis!.showXAxis).toBe(false);
    expect(m.axis!.catLabelColor).toBe("#111");
    expect(m.auxiliary!.animationDuration).toBe(800);
    expect(m.auxiliary!.animation).toBe(false);
  });
});

describe("图表两端对齐：容器与适配", () => {
  test("⑨ 容器 = CHART_BOX_SX 同款（暗底 + 圆角 4px + overflow hidden）", () => {
    const html = (() => {
      const ctx = mkCtx("echart-bar", {});
      return echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
    })();
    expect(html).toContain("background:rgba(0,0,0,0.15)");
    expect(html).toContain("border-radius:4px");
    expect(html).toContain("overflow:hidden");
  });

  test("⑩ fit 脚本烙 __wcFitScale（设计尺寸还原依据）", () => {
    const fit = buildViewportFitScript();
    expect(fit).toContain("window.__wcFitScale=s");
  });
});
