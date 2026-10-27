/**
 * 柱状图属性栏「全量化」契约锁（2026-10-27，用户拍板「ECharts 支持什么我们就支持什么」）
 *
 * 24 个新属性（标题增强/柱体间距堆叠单色背景条/标签三项/轴九项/图例 tooltip 缩放/动画）
 * + barWidth 复活（此前两端写死 45%，面板改了没反应的假控件）。
 *
 * 锁四件事：
 *  1. schema 完整性：新字段全部存在，类型/分组/hidden 正确（分组全用 PRIORITY_GROUPS 既有名）；
 *  2. 诚实性：每个新 key 真进产物 cfg（runtime 配置烘入 + 门控分支源码存在）——不是假控件；
 *  3. 缺省 = 原行为：所有门控 undefined 走原写死值（老实例渲染结果零变化）；
 *  4. 两端同源：编辑区 BarChartRenderer/useEchartOptions 与发布端 echarts.ts 消费同一组 key。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { echartsCodegen } from "../components/echarts";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";

const SRC = {
  codegen: fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8"),
  renderer: fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/echarts/BarChartRenderer.tsx"), "utf8"),
  useCommon: fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/echarts/useEchartOptions.ts"), "utf8"),
};

beforeAll(() => {
  registerChartComponents();
  // codegen uid 用 Math.random —— 播种才能做「同配置两次渲染逐字相同」比对（防 uid 差异假绿）
  Math.random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
});

let seed = 42;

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

const runtimeOf = (config: Record<string, unknown>): string => {
  const ctx = mkCtx("echart-bar", config);
  seed = 42; // 重置随机序列：同配置两次渲染必须逐字相同
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  return ctx.pageScripts.join("\n");
};

const barDef = () => {
  const d = componentRegistry.get("echart-bar");
  expect(d, "echart-bar 未注册").toBeTruthy();
  return d!;
};

const fieldOf = (key: string) => {
  const f = (barDef().configSchema ?? []).find((x) => x.key === key);
  expect(f, `面板缺少字段 ${key}`).toBeTruthy();
  return f!;
};

/** 新字段清单：key → [type, group, hidden 判据(可选)] */
const NEW_FIELDS: Array<[string, string, string, ((c: Record<string, unknown>) => boolean)?]> = [
  ["titlePosition", "select", "内容"],
  ["titleColor", "color", "内容"],
  ["titleFontSize", "number", "内容"],
  ["barGap", "text", "样式"],
  ["barCategoryGap", "text", "样式"],
  ["stack", "text", "样式"],
  ["barColor", "color", "样式"],
  ["showBackground", "toggle", "样式"],
  ["barBgColor", "color", "样式", (c) => c.showBackground !== true],
  ["labelPosition", "select", "排版", (c) => c.showLabel !== true],
  ["labelColor", "color", "排版", (c) => c.showLabel !== true],
  ["labelFontSize", "number", "排版", (c) => c.showLabel !== true],
  ["showXAxis", "toggle", "轴配置"],
  ["showYAxis", "toggle", "轴配置"],
  ["xAxisName", "text", "轴配置"],
  ["yAxisName", "text", "轴配置"],
  ["axisLabelRotate", "number", "轴配置"],
  ["axisLabelColor", "color", "轴配置"],
  ["showSplitLine", "toggle", "轴配置"],
  ["yAxisMin", "number", "轴配置"],
  ["yAxisMax", "number", "轴配置"],
  ["showLegend", "toggle", "交互"],
  ["legendPosition", "select", "交互", (c) => c.showLegend !== true],
  ["showTooltip", "toggle", "交互"],
  ["tooltipTrigger", "select", "交互", (c) => c.showTooltip !== true],
  ["showDataZoom", "toggle", "交互"],
  ["dataZoomType", "select", "交互", (c) => c.showDataZoom !== true],
  ["showAnimation", "toggle", "动画"],
  ["animationDuration", "number", "动画", (c) => c.showAnimation === false],
];

describe("柱状图属性栏全量化：schema 完整性", () => {
  test("① 29 个新字段全部存在，类型与分组正确", () => {
    for (const [key, type, group] of NEW_FIELDS) {
      const f = fieldOf(key);
      expect(f.type, `${key} 类型应为 ${type}`).toBe(type);
      expect(f.group, `${key} 分组应为 ${group}`).toBe(group);
    }
  });

  test("② 条件显隐判据正确（开关关 → 子项隐藏）", () => {
    for (const [key, , , hidden] of NEW_FIELDS) {
      if (!hidden) continue;
      const f = fieldOf(key);
      expect(f.hidden, `${key} 缺 hidden`).toBeTruthy();
      // animationDuration 例外：动画默认开 → 缺省态可见，仅显式关闭时隐藏
      const hiddenByDefault = key === "animationDuration" ? false : true;
      expect(f.hidden?.({}), `${key} 缺省态显隐应符合预期`).toBe(hiddenByDefault);
    }
    // 开启态抽样验证
    expect(fieldOf("barBgColor").hidden?.({ showBackground: true })).toBe(false);
    expect(fieldOf("labelPosition").hidden?.({ showLabel: true })).toBe(false);
    expect(fieldOf("legendPosition").hidden?.({ showLegend: true })).toBe(false);
    expect(fieldOf("tooltipTrigger").hidden?.({ showTooltip: true })).toBe(false);
    expect(fieldOf("dataZoomType").hidden?.({ showDataZoom: true })).toBe(false);
    expect(fieldOf("animationDuration").hidden?.({ showAnimation: true })).toBe(false);
    expect(fieldOf("animationDuration").hidden?.({ showAnimation: false })).toBe(true);
  });

  test("③ 分组全用 PRIORITY_GROUPS 既有名（否则面板可见分组 >3 时新组默认折叠）", () => {
    const PRIORITY = new Set(["内容", "排版", "颜色", "动画", "面板", "数据源", "面板样式", "类型选择",
      "基础", "线条样式", "数据点", "轴配置", "交互", "主题", "样式", "API 配置", "表单字段", "UI 样式", "注册后行为"]);
    const groups = new Set((barDef().configSchema ?? [])
      .filter((f) => f.group && f.group !== "数据源" && f.type !== "list-editor")
      .map((f) => f.group as string));
    for (const g of groups) {
      expect(PRIORITY.has(g) || g === "高级", `分组「${g}」不在 PRIORITY_GROUPS（高级除外）→ 会被默认折叠`).toBe(true);
    }
  });

  test("④ defaultConfig：显示类开关默认全开 = 既有渲染行为；barWidth 修正为真实默认 45%", () => {
    const dc = barDef().defaultConfig as Record<string, unknown>;
    expect(dc.barWidth).toBe("45%");
    expect(dc.showXAxis).toBe(true);
    expect(dc.showYAxis).toBe(true);
    expect(dc.showSplitLine).toBe(true);
    expect(dc.showTooltip).toBe(true);
    expect(dc.showAnimation).toBe(true);
    expect(dc.titlePosition).toBe("center");
  });
});

describe("柱状图属性栏全量化：诚实性（新 key 真进产物）", () => {
  test("⑤ 同配置两次渲染逐字相同（uid 已播种）", () => {
    const cfg = { showLegend: true, stack: "total", barColor: "#ff0000" };
    expect(runtimeOf(cfg)).toBe(runtimeOf(cfg));
  });

  test("⑥ 系列类 key 烘进 cfg + 门控分支源码存在", () => {
    const rt = runtimeOf({ barColor: "#123456", barGap: "30%", barCategoryGap: "20%", stack: "total", showBackground: true, barBgColor: "#abcdef" });
    expect(rt).toContain('"barColor":"#123456"');
    expect(rt).toContain('"barGap":"30%"');
    expect(rt).toContain('"barCategoryGap":"20%"');
    expect(rt).toContain('"stack":"total"');
    expect(rt).toContain('"showBackground":true');
    expect(rt).toContain('"barBgColor":"#abcdef"');
    // 门控分支（缺省时这些赋值不执行 → 老实例对象字面量与旧版一致）
    expect(rt).toContain("if (cfg.barGap) sB.barGap = String(cfg.barGap);");
    expect(rt).toContain("if (cfg.stack) sB.stack = String(cfg.stack);");
    expect(rt).toContain("if (cfg.showBackground === true) { sB.showBackground = true;");
  });

  test("⑦ 标签/轴/交互/动画 key 烘进 cfg + 对应门控存在", () => {
    const rt = runtimeOf({
      labelPosition: "inside", labelColor: "#ffffff", labelFontSize: 14,
      xAxisName: "月份", yAxisName: "销售额", axisLabelRotate: 30, axisLabelColor: "#888888",
      yAxisMin: 0, yAxisMax: 500, showLegend: true, legendPosition: "right",
      tooltipTrigger: "axis", showDataZoom: true, dataZoomType: "inside",
      titlePosition: "left", titleColor: "#ff0000", titleFontSize: 18, animationDuration: 800,
    });
    for (const [k, v] of Object.entries({
      labelPosition: "inside", labelColor: "#ffffff", labelFontSize: 14,
      xAxisName: "月份", yAxisName: "销售额", axisLabelRotate: 30, axisLabelColor: "#888888",
      yAxisMin: 0, yAxisMax: 500, showLegend: true, legendPosition: "right",
      tooltipTrigger: "axis", showDataZoom: true, dataZoomType: "inside",
      titlePosition: "left", titleColor: "#ff0000", titleFontSize: 18, animationDuration: 800,
    })) {
      expect(rt).toContain(`"${k}":${JSON.stringify(v)}`);
    }
    // 轴门控（按槽位施加）
    expect(rt).toContain("if (cfg.showXAxis === false) { xAxisB.show = false; }");
    expect(rt).toContain("if (cfg.yAxisName) { yAxisB.name = String(cfg.yAxisName); }");
    expect(rt).toContain("axisCatB.axisLabel.rotate = toNum(cfg.axisLabelRotate, 0)");
    expect(rt).toContain("if (cfg.showSplitLine === false) { axisValB.splitLine.show = false; }");
    // 交互/动画门控
    expect(rt).toContain("cfg2.showLegend === true && !opt.legend");
    expect(rt).toContain("cfg2.showDataZoom === true && !opt.dataZoom");
    expect(rt).toContain("if (cfg2.showAnimation === false) { opt.animation = false; }");
  });

  test("⑧ 改值 → 产物必变（抽样：柱色 / 堆叠 / 轴名 / 图例位置）", () => {
    expect(runtimeOf({ barColor: "#111111" })).not.toBe(runtimeOf({ barColor: "#222222" }));
    expect(runtimeOf({ stack: "a" })).not.toBe(runtimeOf({ stack: "b" }));
    expect(runtimeOf({ xAxisName: "甲" })).not.toBe(runtimeOf({ xAxisName: "乙" }));
    expect(runtimeOf({ showLegend: true, legendPosition: "top" })).not.toBe(runtimeOf({ showLegend: true, legendPosition: "right" }));
  });

  test("⑨ 两端同源：编辑区渲染器 / useEchartOptions / codegen 消费同一组 key（源码锁）", () => {
    // bar 专属（编辑区渲染器 ↔ codegen 分支）
    for (const key of ["barGap", "barCategoryGap", "stack", "barColor", "showBackground", "barBgColor",
      "labelPosition", "labelColor", "labelFontSize", "showXAxis", "showYAxis", "xAxisName", "yAxisName",
      "axisLabelRotate", "axisLabelColor", "showSplitLine", "yAxisMin", "yAxisMax"]) {
      expect(SRC.renderer).toContain(key);
      expect(SRC.codegen).toContain(`cfg.${key}`);
    }
    // 通用（useEchartOptions ↔ applyCommonOptions）
    for (const key of ["titleLeft", "titleColor", "titleFontSize", "showLegend", "legendPosition",
      "showTooltip", "showDataZoom", "dataZoomType", "showAnimation", "animationDuration"]) {
      expect(SRC.useCommon).toContain(key);
      expect(SRC.codegen).toContain(`cfg2.${key}`);
    }
  });
});
