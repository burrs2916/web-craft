/**
 * 图表族「柱状图规格」契约锁（2026-10-29）
 *
 * 背景：柱状图 2026-10-27 的属性栏全量化（见 echart-bar-full-props.test.ts）把图表组件的
 * 完整规格定稿为四件事 —— ① 通用组字段齐全；② 每个面板字段真实生效（不是假控件）；
 * ③ 缺省 = 原行为；④ 编辑区与发布端两端同构。本文件把这套规格从「只有柱状图有锁」
 * 推广到全部 27 个图表组件，防止后续新增/改动时再次出现"面板加了字段但两端没人读"。
 *
 * 三条锁：
 *  A. 发布端 buildOption 的 switch 不得出现重复 case
 *     —— 曾出现两份 echart-effectscatter，switch 只认第一个，后一份 parity 分支永远不可达，
 *        面板 14 项在发布端全部失效且单看代码完全正常（最难自查的一类缺陷）。
 *  B. 每个图表必须带齐柱状图同款通用组（辅助元素 / 主题与动效 / 高级），
 *     直角坐标系图表另需数据缩放两项。
 *  C. 面板声明的每个可视 key，必须同时出现在「编辑区消费方」（该组件渲染器 + 共享
 *     useEchartOptions）与「发布端 codegen」源码里 —— 两端同源源码锁。
 *     注：图表 codegen 的 option 构建代码是静态的、配置值只体现在烘入的 cfg 里，
 *     因此"换值比产物字节"对图表无效（对表格/表单类才有效），这里用源码消费判据。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import type { ConfigField } from "../../types/editor";
import { makeBranchOf } from "./codegenBranchSlice";

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8");
const RENDER_DIR = path.resolve(__dirname, "../../editor/renderers/echarts");
const CHART_DIR = path.resolve(__dirname, "../../editor/chart");
const PANEL_SRC = fs.readFileSync(path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/ComponentConfigPanel.tsx"), "utf8");
/**
 * 通用组消费方（编辑区侧）：所有图表共用的共享实现
 *  - useEchartOptions.ts —— 辅助元素 / 主题与动效 / 高级（applyCommonOptions 的孪生）
 *  - chartAxisConfig.ts —— 坐标系组（applyAxisCfg 的孪生，2026-10-29 规格基座化）
 *  - chartLabelConfig.ts —— 数值标签组（applySeriesLabel 的孪生，2026-10-30 规格基座化）
 *  - chartAnnotationConfig.ts —— 数值标注组（applySeriesAnnotation 的孪生，箱线 / K 线专用，2026-10-30）
 *  - chartLinkStyleConfig.ts —— 连线与节点配色组（applyLinkStyle / applyBorderStyle / applyAxisStyleColors
 *     的孪生，结构型图表专用，2026-10-30）
 *  - chartGaugeTextConfig.ts —— 仪表盘族「文字与刻度」组（applyGaugeText 的孪生，gauge 三兄弟专用，2026-10-30）
 * 共用 ≠ 免检：F 条与 echart-label-family 另锁「声明了这些键的图表必须真的调用对应函数」，两端各一道。
 */
const COMMON_EDITOR_SRC = ["useEchartOptions.ts", "chartAxisConfig.ts", "chartLabelConfig.ts", "chartAnnotationConfig.ts", "chartLinkStyleConfig.ts", "chartGaugeTextConfig.ts"]
  .map((f) => fs.readFileSync(path.resolve(RENDER_DIR, f), "utf8"))
  .join("\n");

beforeAll(() => registerChartComponents());

/** type → 渲染器文件名（从注册源码切片抽取，import 路径不带 .tsx 后缀） */
function typeRendererMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const f of fs.readdirSync(CHART_DIR)) {
    if (!f.endsWith(".ts") || f.startsWith("_")) continue;
    const src = fs.readFileSync(path.join(CHART_DIR, f), "utf8");
    const starts = [...src.matchAll(/type:\s*"(echart-[a-z0-9-]+)"/g)];
    for (let i = 0; i < starts.length; i++) {
      const from = starts[i].index!;
      const to = i + 1 < starts.length ? starts[i + 1].index! : src.length;
      const rm = src.slice(from, to).match(/renderers\/echarts\/(\w+)/);
      if (rm) map[starts[i][1]!] = rm[1]!;
    }
  }
  return map;
}

const chartTypes = () =>
  componentRegistry.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-")).sort();

/** 柱状图定稿的通用组键集 */
const COMMON_KEYS = [
  "title", "showTitle", "titlePosition", "titleColor", "titleFontSize",
  "showLegend", "legendPosition", "legendColor", "legendFontSize", "showTooltip", "tooltipTrigger",
  "theme", "backgroundColor", "showAnimation", "animationDuration", "option",
];
const CARTESIAN_ONLY_KEYS = ["showDataZoom", "dataZoomType"];

/**
 * 数据源/取数管道键：由共享层消费（编辑区 useChartData / useChartApiView，
 * 发布端 dataFetchParts + apiStateRuntime），不落在各组件渲染器与 option 分支里，
 * 因此不参与 C 条两端源码锁。
 */
const DATA_PIPELINE_KEYS = new Set([
  "dataSourceId", "dataMode", "staticData", "dataField", "dbTable", "dbColumn",
  "dbTimeColumn", "dbLimit", "windowSize", "apiUrl", "apiPath", "apiMethod",
  "apiDataPath", "apiHeaders", "apiBody", "apiInterval", "authEnabled", "chartApiMapper",
]);

/**
 * 面板字段 → 真正写回 config 的键（三类「数据编辑器」都走间接键）。
 *
 * series-values / category-values / matrix-values 的 field.key 只是**编辑器自身的挂载点**，
 * 用户改的数据从来不会落到它身上，而是落到声明的存储键（categories/values、cols/cells…）。
 * 因此本锁必须按声明展开成真实键：留着虚拟键只会得到一句永远为真的废话
 * （「heatGrid 在两端源码里都没出现」—— 它本来就不该出现），而展开后锁的是
 * 「网格写回的 xAxisData/yAxisData/data 两端必须真读」，强度不降反升。
 */
function effectiveKeys(schema: ConfigField[]): string[] {
  const out: string[] = [];
  for (const f of schema) {
    const type = String(f.type ?? "text");
    if (type === "chart-api-mapper") continue;
    if (type === "series-values" || type === "category-values") {
      const keys = { ...(f.seriesKeys as object), ...(f.pairKeys as object) } as Record<string, string>;
      for (const k of Object.values(keys)) out.push(k);
      continue;
    }
    if (type === "matrix-values") {
      const mk = (f.matrixKeys ?? {}) as Record<string, unknown>;
      // columnsFrom 指向的键（平行坐标的维度名）也是这份数据的列头来源 → 一并纳入两端消费锁
      const declared = [mk.labels, mk.values, mk.names, mk.cols, mk.rowLabels, mk.cells, mk.columnsFrom];
      for (const k of declared) if (typeof k === "string" && k !== "") out.push(k);
      continue;
    }
    out.push(String(f.key));
  }
  return out;
}

/**
 * 已知两端消费的例外键（type.key → 原因）。
 * 只允许「确实由别的层消费」这一类，不允许"还没来得及接线"。新增前必须先确认消费方存在。
 */
const KNOWN_EDITOR_SIDE_EXCEPTIONS = new Set<string>([]);
const KNOWN_CODEGEN_SIDE_EXCEPTIONS = new Set<string>([]);

const RENDERER_OF = typeRendererMap();

describe("A. 发布端 switch 禁止重复 case（后分支不可达）", () => {
  test("buildOption 内每个 echart-* case 恰好出现一次", () => {
    const bodyStart = CODEGEN_SRC.indexOf("function buildOption()");
    expect(bodyStart, "未找到 buildOption").toBeGreaterThan(-1);
    const body = CODEGEN_SRC.slice(bodyStart);
    const seen = new Map<string, number>();
    for (const m of body.matchAll(/^\s*case "(echart-[a-z0-9-]+)":/gm)) {
      seen.set(m[1]!, (seen.get(m[1]!) ?? 0) + 1);
    }
    const dup = [...seen.entries()].filter(([, n]) => n > 1).map(([t, n]) => `${t}×${n}`);
    expect(dup, `重复 case（后面的分支永远不可达）：${dup.join(", ")}`).toEqual([]);
  });

  test("每个已注册图表都有对应发布端分支（否则发布端画不出来）", () => {
    for (const t of chartTypes()) {
      expect(CODEGEN_SRC, `发布端缺少 ${t} 分支`).toContain(`case "${t}"`);
    }
  });
});

describe("B. 通用组齐全（柱状图规格）", () => {
  test("每个图表都带齐通用组键集；直角坐标系图表另需缩放两项", () => {
    const problems: string[] = [];
    for (const type of chartTypes()) {
      const def = componentRegistry.get(type)!;
      const keys = effectiveKeys(def.configSchema ?? []);
      for (const k of COMMON_KEYS) if (!keys.includes(k)) problems.push(`${type} 缺 ${k}`);
      // 有 grid + 类目轴的图表才谈得上 dataZoom(xAxisIndex)：面板产出了就必须能配
      const hasAxisSlot = keys.includes("showXAxis") || keys.includes("xAxisType");
      if (hasAxisSlot) for (const k of CARTESIAN_ONLY_KEYS) if (!keys.includes(k)) problems.push(`${type} 缺 ${k}`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("通用组三组名不得自创（面板 PRIORITY_GROUPS 之外的组会被默认折叠 = 等于没有）", () => {
    const ALLOWED = new Set(["辅助元素", "主题与动效", "高级"]);
    const problems: string[] = [];
    for (const type of chartTypes()) {
      const def = componentRegistry.get(type)!;
      for (const f of def.configSchema ?? []) {
        const key = String(f.key);
        if (!COMMON_KEYS.includes(key)) continue;
        const g = String(f.group ?? "");
        // 逃生舱型图表（custom）的 option 是主内容，允许落在「内容」组
        if (key === "option" && g === "内容") continue;
        if (!ALLOWED.has(g)) problems.push(`${type}.${key} 分组「${g}」不在规范通用组`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("C. 两端同源：面板每个可视键都要被两端消费", () => {
  test("编辑区侧：键出现在该组件渲染器或共享 useEchartOptions 中", () => {
    const problems: string[] = [];
    for (const type of chartTypes()) {
      const rendererName = RENDERER_OF[type];
      expect(rendererName, `${type} 未抽取到渲染器`).toBeTruthy();
      const src = fs.readFileSync(path.join(RENDER_DIR, `${rendererName}.tsx`), "utf8");
      for (const k of effectiveKeys(componentRegistry.get(type)!.configSchema ?? [])) {
        if (DATA_PIPELINE_KEYS.has(k)) continue;
        if (KNOWN_EDITOR_SIDE_EXCEPTIONS.has(`${type}.${k}`)) continue;
        if (!src.includes(k) && !COMMON_EDITOR_SRC.includes(k)) problems.push(`${type}.${k}`);
      }
    }
    expect(problems, `编辑区未消费（假控件）：\n${problems.join("\n")}`).toEqual([]);
  });

  test("发布端侧：键以 cfg.<key> / cfg2.<key> 形式被 option 构建代码读取", () => {
    const problems: string[] = [];
    for (const type of chartTypes()) {
      const def = componentRegistry.get(type)!;
      // 逃生舱型图表：option 里的任意键由用户自己决定，codegen 通过 toObj(cfg.option) 整体透传
      for (const k of effectiveKeys(def.configSchema ?? [])) {
        if (DATA_PIPELINE_KEYS.has(k)) continue;
        if (KNOWN_CODEGEN_SIDE_EXCEPTIONS.has(`${type}.${k}`)) continue;
        if (!CODEGEN_SRC.includes(`cfg.${k}`) && !CODEGEN_SRC.includes(`cfg2.${k}`)) problems.push(`${type}.${k}`);
      }
    }
    expect(problems, `发布端未消费（改值只改 cfg、画面不动）：\n${problems.join("\n")}`).toEqual([]);
  });
});

describe("E. 分组名必须在面板白名单内（柱状图规格 · 全 27 图）", () => {
  /** 面板真源：直接从 ComponentConfigPanel 的 PRIORITY_GROUPS 取，避免测试与面板各写一份漂移 */
  function priorityGroups(): Set<string> {
    const start = PANEL_SRC.indexOf("const PRIORITY_GROUPS = new Set([");
    expect(start, "面板 PRIORITY_GROUPS 找不到（面板结构变了？同步更新本锁）").toBeGreaterThan(-1);
    const body = PANEL_SRC.slice(start, PANEL_SRC.indexOf("]);", start));
    return new Set([...body.matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2] ?? ""));
  }
  test("每个图表的每个分组名都落在白名单（或「高级」），否则整组默认折叠 = 用户看不到", () => {
    const PRIORITY = priorityGroups();
    const problems: string[] = [];
    for (const type of chartTypes()) {
      for (const f of componentRegistry.get(type)!.configSchema ?? []) {
        const g = String(f.group ?? "");
        if (!g || f.group === "数据源" || g === "高级") continue;
        if (!PRIORITY.has(g)) problems.push(`${type}.${f.key} → 分组「${g}」`);
      }
    }
    expect(problems, `分组会被默认折叠（加进面板 PRIORITY_GROUPS 或改组名）：\n${problems.join("\n")}`).toEqual([]);
  });
});

describe("F. 坐标系组两端真调用（共用消费方 ≠ 自动生效）", () => {
  const AXIS_KEYS = [
    "showXAxis", "showYAxis", "xAxisName", "yAxisName",
  ];
  /**
   * 发布端分支源码切片 —— 认得 fall-through（2026-10-30）。
   * 基础折线图与堆叠折线图共用一个 case 块（仪表盘三型同款写法）， naive 切片会切到空壳，
   * 把「共享块里的键本类型没读」判成假错。判据与用法见 codegenBranchSlice.ts 的注释。
   */
  const branchOf = makeBranchOf(CODEGEN_SRC);
  test("声明了轴键的图表：两端要么真调用 applyAxisCfg，要么逐键手写消费（不允许挂空）", () => {
    // 柱状图/堆叠折线/散点是 2026-10-27 手写定稿的基准（轴门控与 orientation 换槽、多轴形态绑在一起，
    // 见 echart-bar-full-props ⑦ 的逐字源码锁）。它们不需要为了「用共用函数」被重写，
    // 但必须逐键真消费 —— 这一条由 C 条同源锁 + 本条「分支内出现 cfg.<轴键>」共同兜住。
    const problems: string[] = [];
    for (const type of chartTypes()) {
      const keys = effectiveKeys(componentRegistry.get(type)!.configSchema ?? []);
      if (!AXIS_KEYS.some((k) => keys.includes(k))) continue;
      const renderer = fs.readFileSync(path.join(RENDER_DIR, `${RENDERER_OF[type]}.tsx`), "utf8");
      const branch = branchOf(type);
      const usesShared = branch.includes("applyAxisCfg(") && renderer.includes("applyAxisCfg");
      for (const k of AXIS_KEYS.concat("xAxisMin", "yAxisMin", "catLabelColor", "valueLabelColor")) {
        if (!keys.includes(k)) continue;
        if (usesShared) continue;
        if (!renderer.includes(k)) problems.push(`${type}.${k} 编辑区两端都没读`);
        if (!branch.includes(`cfg.${k}`)) problems.push(`${type}.${k} 发布端分支未消费`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
  test("轴键集按形态齐全：类目-数值 / 双类目 / 双数值 三形态互不混用", () => {
    const problems: string[] = [];
    for (const type of chartTypes()) {
      const keys = effectiveKeys(componentRegistry.get(type)!.configSchema ?? []);
      if (!keys.includes("showXAxis")) continue;
      const dualValue = keys.includes("xAxisMin");
      const need = dualValue
        ? ["xAxisName", "xAxisMax", "xAxisLabelColor", "yAxisName", "yAxisMin", "yAxisMax", "yAxisLabelColor", "showYAxis", "showSplitLine", "axisLabelRotate"]
        : ["xAxisName", "yAxisName", "showYAxis", "showSplitLine", "axisLabelRotate", "catLabelColor"];
      const hasRotate = keys.includes("axisLabelRotate") || keys.includes("xAxisLabelRotate");
      for (const k of need) {
        if (k === "axisLabelRotate") { if (!hasRotate) problems.push(`${type} 缺类目标签旋转`); continue; }
        if (!keys.includes(k)) problems.push(`${type} 缺 ${k}`);
      }
      // 双数值轴不该有「数值轴标签颜色」，类目-数值不该有 X 轴量程（形态串门 = 假控件）
      if (dualValue && keys.includes("valueLabelColor")) problems.push(`${type} 双数值轴形态不应有 valueLabelColor`);
      if (!dualValue && !keys.includes("xAxisMin") && keys.includes("xAxisLabelColor")) problems.push(`${type} 不应有 xAxisLabelColor`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("D. 规格防漂移（柱状图基准不被悄悄改掉）", () => {
  test("柱状图仍是通用组基准：四个产出器都还在被使用", () => {
    const common = fs.readFileSync(path.resolve(CHART_DIR, "chartCommonFields.ts"), "utf8");
    for (const k of COMMON_KEYS) expect(common, `chartCommonFields 不再产出 ${k}`).toContain(`"${k}"`);
    const users = fs.readdirSync(CHART_DIR).filter((f) =>
      f.endsWith(".ts") && !f.startsWith("_") && f !== "chartCommonFields.ts"
      && fs.readFileSync(path.join(CHART_DIR, f), "utf8").includes("chartCommonFields("));
    // 至少半数图表走共享产出器（其余必须在自己的面板里等价手写，由 B/C 两条锁兜住）
    expect(users.length).toBeGreaterThanOrEqual(4);
  });
});
