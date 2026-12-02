/**
 * 「通用显示类开关默认值所见即所得」契约锁（2026-10-30，柱状图定稿口径家族化收尾）
 *
 * 背景：柱状图 2026-10-27 定稿的 defaultConfig 规格要求「默认值 = 两端真实渲染兜底」——
 * 通用组的显示类开关（showTooltip / showAnimation / titlePosition，直角坐标图另有轴三项）
 * 在两端都是「显式 false 才关」（编辑区 useEchartOptions、发布端 applyCommonOptions 逐 key 同构）。
 * 面板暴露了这些开关、defaultConfig 却不写默认值时，新拖出的实例面板开关显示「关」、
 * 画面却是开的 —— 与 2026-10-30 数值标签轮钉死的「开关状态不许与画面相反」是同一类撒谎。
 * 本轮把 CHART_COMMON_DEFAULTS（+ 直角坐标图 CHART_CARTESIAN_DEFAULTS）补齐到全部缺省图，
 * 本锁把「面板暴露 ↔ 默认值预置」的对应关系钉住，防止后续新增图表再漏。
 *
 * 三条判据（纯注册表面比对，与 echart-family-spec B 条同一层级；渲染层的「缺省 = 原行为」
 * 早已由 echart-namevalue-charts / chart-legend-style / echart-label-family 的 runtime 锁兜住）：
 *  ① 面板暴露 showTooltip / showAnimation → defaultConfig 必须写 true；
 *  ② 面板暴露 titlePosition → defaultConfig 必须写 "top-center"（= 两端缺省落点）；
 *  ③ 面板暴露 showXAxis / showYAxis → defaultConfig 必须写 true；showSplitLine 同理，
 *     唯一白名单例外 = echart-heatmap（dual-cat 下 applyAxisCfg 认 `=== true` 会**新画**
 *     类目分隔线，写 true 反而改掉新实例画面 —— 该例外由源码注释与下方专项用例双重钉住）。
 * 另锁航线图节点名开关（showPointLabel，历史键名，出厂显示）必须预置为开。
 */
import { describe, test, expect, beforeAll } from "vitest";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { CHART_COMMON_DEFAULTS, CHART_CARTESIAN_DEFAULTS } from "../../editor/chart/chartCommonFields";

beforeAll(() => registerChartComponents());

const chartTypes = () =>
  componentRegistry.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-")).sort();

const schemaKeys = (type: string) =>
  new Set((componentRegistry.get(type)!.configSchema ?? []).map((f) => String(f.key)));

const defaultsOf = (type: string): Record<string, unknown> =>
  (componentRegistry.get(type)!.defaultConfig ?? {}) as Record<string, unknown>;

/** showSplitLine 的白名单例外：写 true 会主动改画面的形态（dual-cat 分支认 === true） */
const SPLIT_LINE_TRUE_IS_VISUAL_CHANGE = new Set(["echart-heatmap"]);

describe("通用显示类开关：面板暴露 ↔ defaultConfig 预置一致（新实例所见即所得）", () => {
  test("面板暴露 showTooltip / showAnimation 的图，默认值必须写 true（两端缺省恒显，开关不许显示关）", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      const keys = schemaKeys(t);
      const def = defaultsOf(t);
      if (keys.has("showTooltip") && def.showTooltip !== true) problems.push(`${t} 面板有 showTooltip，defaultConfig 没预置 true`);
      if (keys.has("showAnimation") && def.showAnimation !== true) problems.push(`${t} 面板有 showAnimation，defaultConfig 没预置 true`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("面板暴露 titlePosition 的图，默认值必须写 top-center（= 两端缺省落点）", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      if (!schemaKeys(t).has("titlePosition")) continue;
      const def = defaultsOf(t);
      if (def.titlePosition !== "top-center") problems.push(`${t} titlePosition 默认值应为 "top-center"（实际 ${JSON.stringify(def.titlePosition)}）`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("面板暴露轴显隐的直角坐标图，默认值必须写 true；分隔线按白名单口径", () => {
    const problems: string[] = [];
    for (const t of chartTypes()) {
      const keys = schemaKeys(t);
      const def = defaultsOf(t);
      if (keys.has("showXAxis") && def.showXAxis !== true) problems.push(`${t} 面板有 showXAxis，defaultConfig 没预置 true`);
      if (keys.has("showYAxis") && def.showYAxis !== true) problems.push(`${t} 面板有 showYAxis，defaultConfig 没预置 true`);
      if (!keys.has("showSplitLine")) continue;
      if (SPLIT_LINE_TRUE_IS_VISUAL_CHANGE.has(t)) {
        // 白名单图：写 true = 新画分隔线（画面改变），必须保持不写
        if ("showSplitLine" in def) problems.push(`${t} 属「写 true 会改画面」白名单，defaultConfig 不许出现 showSplitLine`);
      } else if (def.showSplitLine !== true) {
        problems.push(`${t} 面板有 showSplitLine（缺省显），defaultConfig 没预置 true`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("航线图节点名出厂显示，开关（历史键 showPointLabel）必须预置为开", () => {
    const def = defaultsOf("echart-lines");
    expect(def.showPointLabel, "showPointLabel 缺省 = 显示，面板开关不许显示「关」").toBe(true);
  });

  test("共享默认值常量与柱状图定稿口径一致（改常量 = 全家族画面漂移，必须显式改锁）", () => {
    expect(CHART_COMMON_DEFAULTS).toEqual({ showTooltip: true, showAnimation: true, titlePosition: "top-center" });
    expect(CHART_CARTESIAN_DEFAULTS).toEqual({ showXAxis: true, showYAxis: true, showSplitLine: true });
  });
});
