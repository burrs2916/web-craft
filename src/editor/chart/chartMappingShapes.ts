import i18n from "../../core/i18n";
/**
 * 图表接口映射的「形状层」—— 按各图表自身数据契约收敛后端返回（2026-10-30）
 *
 * 背景：`applyChartMapping` 原本只会收敛成 `{ categories, values, seriesName }`，这套形状只对
 * 「类目-数值」类图表（柱状/折线/饼/漏斗/地图/散点… 12 个）成立。其余 14 个结构型图表的数据
 * 契约完全不同形（节点-链接、层级树、二维网格、K 线四价、箱线五数、平行坐标多维、仪表盘单值、
 * 航线点+线）。按面板诚实性原则，此前**有意不给它们映射入口**，也不要「配了映射、画面不动」的假控件。
 *
 * 本模块把「不同形」变成「分形装配」：每种形状声明自己要哪几列（roles），装配成该图
 * **渲染器与发布端本来就在读的那组存储键** —— 因此接入映射不需要给任何一张图新增消费代码。
 * 逐图存储键已按 defaultConfig + 两端分支实测对齐（见每个形状的 outputs）。
 *
 * 两条硬约束（与柱状图定稿规格同源）：
 *  1. 缺省 = 原行为：不写 chartMapShape 的老实例仍走 name-value 老路径，产物与画面零变化；
 *  2. 两端同构：TS 装配（编辑区 / 面板预览）与下方 ES5 孪生（发布端内联）必须逐字段等价，
 *     由 `chart-shape-mapping.test.ts` 用同一批 fixture 真跑两端比对锁死（比行为，不比源码）。
 */

export type ChartMapShape =
  | "name-value"
  | "series-cats"
  | "series-only"
  | "dataset-table"
  | "hierarchy"
  | "node-link"
  | "node-graph"
  | "grid-matrix"
  | "ohlc"
  | "quantiles"
  | "triple"
  | "dim-rows"
  | "scalar"
  | "geo-flow";

/** 一个「角色」= 面板上要问用户的一列干什么用 */
export interface ChartMapRole {
  /** 角色名；落到 config 的键 = chartMap + 首字母大写的 key（如 source → chartMapSource） */
  key: string;
  /** 面板提问文案（对用户说人话，不出现路径 / 字段术语） */
  label: string;
  /** cat = 期望文本列（自动识别偏向文本列）；num = 期望数值列 */
  kind: "cat" | "num";
  required?: boolean;
  /** 多选角色（平行坐标的「维度」、折线族的「哪几根线」一次选多列） */
  multi?: boolean;
  /**
   * column（默认）= 用户选的是「数据里的某一列」，值是字段路径；
   * text = 用户直接打字（如系列名），不参与路径解析。
   * 两者在装配前的取数方式完全不同，混用会把「销量,访客」当路径去解析成空数组。
   */
  input?: "column" | "text";
  help?: string;
}

export interface ChartMapShapeDef {
  label: string;
  roles: ChartMapRole[];
  /** 装配写回的存储键 —— 契约锁逐图核对「该图渲染器与发布端分支确实读这些键」 */
  outputs: string[];
  /** 可被本形状服务的图表类型（契约锁逐图核对「面板声明的形状 = 本表认定的形状」） */
  types: string[];
  /** 面板预览用哪种 ECharts 图型（echartsCore 已全量注册） */
  preview: string;
  /** 一句话告诉用户后端该返回什么 */
  hint: string;
}

/** 角色键 → config 键（唯一命名口径：面板 / 装配 / 契约锁共用） */
export function roleConfigKey(roleKey: string): string {
  return "chartMap" + roleKey.charAt(0).toUpperCase() + roleKey.slice(1);
}

const R = (key: string, label: string, kind: "cat" | "num", extra: Partial<ChartMapRole> = {}): ChartMapRole => ({
  key, label, kind, ...extra,
});

export const CHART_MAP_SHAPES: Record<ChartMapShape, ChartMapShapeDef> = {
  "name-value": {
    label: i18n.t("editor:chartMappingShapes.label_1"),
    roles: [
      { key: "categories", label: i18n.t("editor:chartMappingShapes.label_2"), kind: "cat" },
      R("values", i18n.t("editor:chartMappingShapes.s_3"), "num", { required: true, multi: true }),
      { key: "seriesName", label: i18n.t("editor:chartMappingShapes.label_4"), kind: "cat" },
    ],
    outputs: ["categories", "values"],
    types: [
      "echart-bar", "echart-line-stacked", "echart-pie", "echart-scatter", "echart-radar",
      "echart-map", "echart-funnel", "echart-effectscatter", "echart-pictorialbar",
    ],
    preview: "bar",
    hint: i18n.t("editor:chartMappingShapes.hint_5"),
  },

  /**
   * 折线族三兄弟的数据契约**不是** categories/values（那是柱状图的存储键）：
   * 它们各自的渲染器与发布端分支读的是 seriesData / xAxisData / seriesNames / datasetSource。
   * 2026-10-30 之前它们挂的是柱状图同款映射入口 → 面板配了、两端谁都不认（假控件），
   * 这里按各图真实存储键分形，装配直接写回它们本来就在读的那几个键，因此两端零新增消费代码。
   */
  "series-cats": {
    label: i18n.t("editor:chartMappingShapes.label_6"),
    roles: [
      { key: "categories", label: i18n.t("editor:chartMappingShapes.label_7"), kind: "cat" },
      R("values", i18n.t("editor:chartMappingShapes.s_8"), "num", { required: true, multi: true }),
      { key: "seriesName", label: i18n.t("editor:chartMappingShapes.label_9"), kind: "cat", input: "text" },
    ],
    outputs: ["xAxisData", "seriesData", "seriesNames"],
    // 基础折线图（2026-10-30 新增）与迷你图矩阵读的是同一组键 → 同一形状，装配零新增消费代码
    types: ["echart-line", "echart-line-sparkline"],
    preview: "bar",
    hint: i18n.t("editor:chartMappingShapes.hint_10"),
  },

  "series-only": {
    label: i18n.t("editor:chartMappingShapes.label_11"),
    roles: [
      R("values", i18n.t("editor:chartMappingShapes.s_12"), "num", { required: true, multi: true }),
      { key: "seriesName", label: i18n.t("editor:chartMappingShapes.label_13"), kind: "cat", input: "text" },
    ],
    // 极坐标折线的角度轴是数值轴（不是类目轴）→ 不给「横轴用哪一列」这种假问题
    outputs: ["seriesData", "seriesNames"],
    types: ["echart-line-polar"],
    preview: "bar",
    hint: i18n.t("editor:chartMappingShapes.hint_14"),
  },

  "dataset-table": {
    label: i18n.t("editor:chartMappingShapes.label_15"),
    roles: [
      { key: "categories", label: i18n.t("editor:chartMappingShapes.label_16"), kind: "cat" },
      R("values", i18n.t("editor:chartMappingShapes.s_17"), "num", { required: true, multi: true }),
    ],
    outputs: ["datasetSource"],
    types: ["echart-line-dataset"],
    preview: "bar",
    hint: i18n.t("editor:chartMappingShapes.hint_18"),
  },

  hierarchy: {
    label: i18n.t("editor:chartMappingShapes.label_19"),
    roles: [
      R("name", i18n.t("editor:chartMappingShapes.s_20"), "cat", { required: true }),
      R("value", i18n.t("editor:chartMappingShapes.s_21"), "num"),
      R("parent", i18n.t("editor:chartMappingShapes.s_22"), "cat", {
        help: i18n.t("editor:chartMappingShapes.help_23"),
      }),
    ],
    outputs: ["data"],
    types: ["echart-tree", "echart-treemap", "echart-sunburst"],
    preview: "treemap",
    hint: i18n.t("editor:chartMappingShapes.hint_24"),
  },

  "node-link": {
    label: i18n.t("editor:chartMappingShapes.label_25"),
    roles: [
      R("source", i18n.t("editor:chartMappingShapes.s_26"), "cat", { required: true }),
      R("target", i18n.t("editor:chartMappingShapes.s_27"), "cat", { required: true }),
      R("value", i18n.t("editor:chartMappingShapes.s_28"), "num", { required: true }),
      R("nodeName", i18n.t("editor:chartMappingShapes.s_29"), "cat"),
      R("nodeValue", i18n.t("editor:chartMappingShapes.s_30"), "num"),
    ],
    outputs: ["nodes", "links"],
    types: ["echart-sankey"],
    preview: "sankey",
    hint: i18n.t("editor:chartMappingShapes.hint_31"),
  },

  "node-graph": {
    label: i18n.t("editor:chartMappingShapes.label_32"),
    roles: [
      R("source", i18n.t("editor:chartMappingShapes.s_33"), "cat", { required: true }),
      R("target", i18n.t("editor:chartMappingShapes.s_34"), "cat", { required: true }),
      R("weight", i18n.t("editor:chartMappingShapes.s_35"), "num"),
      R("nodeName", i18n.t("editor:chartMappingShapes.s_36"), "cat"),
      R("nodeSize", i18n.t("editor:chartMappingShapes.s_37"), "num"),
      R("nodeCategory", i18n.t("editor:chartMappingShapes.s_38"), "cat"),
    ],
    outputs: ["nodes", "links", "categories"],
    types: ["echart-graph"],
    preview: "graph",
    hint: i18n.t("editor:chartMappingShapes.hint_39"),
  },

  "grid-matrix": {
    label: i18n.t("editor:chartMappingShapes.label_40"),
    roles: [
      R("x", i18n.t("editor:chartMappingShapes.s_41"), "cat", { required: true }),
      R("y", i18n.t("editor:chartMappingShapes.s_42"), "cat", { required: true }),
      R("value", i18n.t("editor:chartMappingShapes.s_43"), "num", { required: true }),
    ],
    outputs: ["xAxisData", "yAxisData", "data"],
    types: ["echart-heatmap"],
    preview: "heatmap",
    hint: i18n.t("editor:chartMappingShapes.hint_44"),
  },

  ohlc: {
    label: i18n.t("editor:chartMappingShapes.label_45"),
    roles: [
      R("date", i18n.t("editor:chartMappingShapes.s_46"), "cat", { required: true }),
      R("open", i18n.t("editor:chartMappingShapes.s_47"), "num", { required: true }),
      R("close", i18n.t("editor:chartMappingShapes.s_48"), "num", { required: true }),
      R("low", i18n.t("editor:chartMappingShapes.s_49"), "num", { required: true }),
      R("high", i18n.t("editor:chartMappingShapes.s_50"), "num", { required: true }),
    ],
    outputs: ["xAxisData", "data"],
    types: ["echart-candlestick"],
    preview: "candlestick",
    hint: i18n.t("editor:chartMappingShapes.hint_51"),
  },

  quantiles: {
    label: i18n.t("editor:chartMappingShapes.label_52"),
    roles: [
      R("category", i18n.t("editor:chartMappingShapes.s_53"), "cat", { required: true }),
      R("min", i18n.t("editor:chartMappingShapes.s_54"), "num", { required: true }),
      R("q1", i18n.t("editor:chartMappingShapes.s_55"), "num", { required: true }),
      R("median", i18n.t("editor:chartMappingShapes.s_56"), "num", { required: true }),
      R("q3", i18n.t("editor:chartMappingShapes.s_57"), "num", { required: true }),
      R("max", i18n.t("editor:chartMappingShapes.s_58"), "num", { required: true }),
    ],
    outputs: ["categories", "data"],
    types: ["echart-boxplot"],
    preview: "boxplot",
    hint: i18n.t("editor:chartMappingShapes.hint_59"),
  },

  triple: {
    label: i18n.t("editor:chartMappingShapes.label_60"),
    roles: [
      R("date", i18n.t("editor:chartMappingShapes.s_61"), "cat", { required: true }),
      R("value", i18n.t("editor:chartMappingShapes.s_62"), "num", { required: true }),
      R("name", i18n.t("editor:chartMappingShapes.s_63"), "cat", { required: true }),
    ],
    outputs: ["data"],
    types: ["echart-themeriver"],
    preview: "themeriver",
    hint: i18n.t("editor:chartMappingShapes.hint_64"),
  },

  "dim-rows": {
    label: i18n.t("editor:chartMappingShapes.label_65"),
    roles: [
      R("dims", i18n.t("editor:chartMappingShapes.s_66"), "num", { required: true, multi: true }),
    ],
    outputs: ["parallelAxis", "data"],
    types: ["echart-parallel"],
    preview: "parallel",
    hint: i18n.t("editor:chartMappingShapes.hint_67"),
  },

  scalar: {
    label: i18n.t("editor:chartMappingShapes.label_68"),
    roles: [
      R("value", i18n.t("editor:chartMappingShapes.s_69"), "num", { required: true }),
      R("max", i18n.t("editor:chartMappingShapes.s_70"), "num"),
      R("min", i18n.t("editor:chartMappingShapes.s_71"), "num"),
    ],
    outputs: ["value"],
    types: ["echart-gauge-basic", "echart-gauge-progress", "echart-gauge-percent"],
    preview: "gauge",
    hint: i18n.t("editor:chartMappingShapes.hint_72"),
  },

  "geo-flow": {
    label: i18n.t("editor:chartMappingShapes.label_73"),
    roles: [
      R("pointName", i18n.t("editor:chartMappingShapes.s_74"), "cat", { required: true }),
      R("pointLng", i18n.t("editor:chartMappingShapes.s_75"), "num", { required: true }),
      R("pointLat", i18n.t("editor:chartMappingShapes.s_76"), "num", { required: true }),
      R("linkFrom", i18n.t("editor:chartMappingShapes.s_77"), "cat", { required: true }),
      R("linkTo", i18n.t("editor:chartMappingShapes.s_78"), "cat", { required: true }),
    ],
    outputs: ["pointsData", "linesData"],
    types: ["echart-lines"],
    preview: "graph",
    hint: i18n.t("editor:chartMappingShapes.hint_79"),
  },
};

/** 形状 → 图表类型（注册侧与契约锁共用的唯一映射表） */
export const CHART_SHAPE_OF_TYPE: Record<string, ChartMapShape> = (() => {
  const out: Record<string, ChartMapShape> = {};
  for (const [shape, def] of Object.entries(CHART_MAP_SHAPES)) {
    for (const t of def.types) out[t] = shape as ChartMapShape;
  }
  return out;
})();

export function shapeDef(shape: ChartMapShape | undefined | null): ChartMapShapeDef {
  return CHART_MAP_SHAPES[(shape ?? "name-value") as ChartMapShape] ?? CHART_MAP_SHAPES["name-value"];
}

/** 该形状的必填角色是否配齐（配齐才允许出预览 / 启用映射 —— 面板诚实性） */
export function shapeRolesReady(shape: ChartMapShape, cfg: Record<string, unknown>): boolean {
  for (const r of shapeDef(shape).roles) {
    if (!r.required) continue;
    const v = cfg[roleConfigKey(r.key)];
    if (v == null || String(v).trim() === "") return false;
  }
  return true;
}

/** 缺哪些必填角色（面板直说还差哪一列，不出半套图） */
export function shapeMissingRoles(shape: ChartMapShape, cfg: Record<string, unknown>): ChartMapRole[] {
  return shapeDef(shape).roles.filter((r) => {
    if (!r.required) return false;
    const v = cfg[roleConfigKey(r.key)];
    return v == null || String(v).trim() === "";
  });
}

// ═══════════════════════════════════════════════════════════════════
// 装配本体 —— TS 侧（编辑区 + 属性栏预览）
// ═══════════════════════════════════════════════════════════════════

function toNum(v: unknown): number {
  if (typeof v === "number") return isNaN(v) ? 0 : v;
  const n = parseFloat(String(v));
  return isNaN(n) ? 0 : n;
}

function cat(v: unknown): string {
  return v == null ? "" : String(v);
}

/**
 * `cols` 口径（调用方按路径解析后喂入，两端一致）：
 *  - 单选角色 → `cols[roleKey] = unknown[]`（该列全部原始值；未配置就不给键）
 *  - 多选角色 dims → `cols.dims = string[]`（列名，做轴标题）+ `cols.dimsLists = unknown[][]`（各列值）
 */
export function assembleShape(shape: ChartMapShape, cols: Record<string, unknown>): Record<string, unknown> {
  const col = (k: string): unknown[] => (Array.isArray(cols[k]) ? (cols[k] as unknown[]) : []);

  switch (shape) {
    case "hierarchy":
      return { data: assembleHierarchy(col("name"), col("value"), col("parent")) };

    case "node-link": {
      const src = col("source"), tgt = col("target"), val = col("value");
      const links: Record<string, unknown>[] = [];
      for (let i = 0; i < src.length; i++) {
        const s = cat(src[i]), t = cat(tgt[i]);
        if (!s || !t) continue;
        links.push({ source: s, target: t, value: toNum(val[i]) });
      }
      return { nodes: assembleNodes(col("nodeName"), col("nodeValue"), links, "value"), links };
    }

    case "node-graph": {
      const src = col("source"), tgt = col("target"), w = col("weight");
      const hasW = w.length > 0;
      const links: Record<string, unknown>[] = [];
      for (let i = 0; i < src.length; i++) {
        const s = cat(src[i]), t = cat(tgt[i]);
        if (!s || !t) continue;
        links.push(hasW ? { source: s, target: t, value: toNum(w[i]) } : { source: s, target: t });
      }
      const names = col("nodeName");
      const catsRaw = col("nodeCategory");
      const dedup = dedupeNames(names);
      const nodes = dedup.names.map((name, di) => {
        const row = dedup.firstIndexes[di]!;
        const nd: Record<string, unknown> = { name };
        nd.symbolSize = col("nodeSize").length ? toNum(col("nodeSize")[row]) : 30;
        return nd;
      });
      const fallback = nodes.length ? nodes : assembleNodes([], [], links, "symbolSize");
      const out: Record<string, unknown> = { nodes: fallback, links };
      // 分类只在「节点清单 + 分类列」都配了时才成立：它按行与节点一一对应，
      // 节点由连线推导时没有这层对应关系，硬套会把分类挂错人（宁可不出分类）。
      if (names.length > 0 && catsRaw.length > 0) {
        const catNames: string[] = [];
        const catIndex = new Map<string, number>();
        dedup.names.forEach((_, di) => {
          const cn = cat(catsRaw[dedup.firstIndexes[di]!]);
          if (!cn || catIndex.has(cn)) return;
          catIndex.set(cn, catNames.length);
          catNames.push(cn);
        });
        if (catNames.length > 0) {
          (out.nodes as Record<string, unknown>[]).forEach((nd, di) => {
            nd.category = catIndex.get(cat(catsRaw[dedup.firstIndexes[di]!])) ?? 0;
          });
          out.categories = catNames.map((name) => ({ name }));
        }
      }
      return out;
    }

    case "grid-matrix": {
      const cx = col("x"), cy = col("y"), cv = col("value");
      const xs: string[] = [], ys: string[] = [], rows: unknown[][] = [];
      const xi = new Map<string, number>(), yi = new Map<string, number>();
      for (let i = 0; i < cx.length; i++) {
        const x = cat(cx[i]), y = cat(cy[i]);
        if (!xi.has(x)) { xi.set(x, xs.length); xs.push(x); }
        if (!yi.has(y)) { yi.set(y, ys.length); ys.push(y); }
        rows.push([xi.get(x)!, yi.get(y)!, toNum(cv[i])]);
      }
      return { xAxisData: xs, yAxisData: ys, data: rows };
    }

    case "ohlc": {
      const d = col("date"), rows: number[][] = [];
      for (let i = 0; i < d.length; i++) {
        rows.push([toNum(col("open")[i]), toNum(col("close")[i]), toNum(col("low")[i]), toNum(col("high")[i])]);
      }
      return { xAxisData: d.map(cat), data: rows };
    }

    case "quantiles": {
      const ct = col("category"), rows: number[][] = [];
      for (let i = 0; i < ct.length; i++) {
        rows.push([
          toNum(col("min")[i]), toNum(col("q1")[i]), toNum(col("median")[i]),
          toNum(col("q3")[i]), toNum(col("max")[i]),
        ]);
      }
      return { categories: ct.map(cat), data: rows };
    }

    case "triple": {
      const d = col("date"), rows: unknown[][] = [];
      for (let i = 0; i < d.length; i++) rows.push([cat(d[i]), toNum(col("value")[i]), cat(col("name")[i])]);
      return { data: rows };
    }

    case "dim-rows": {
      const names = Array.isArray(cols.dims) ? (cols.dims as unknown[]).map(cat) : [];
      const lists = Array.isArray(cols.dimsLists) ? (cols.dimsLists as unknown[]) as unknown[][] : [];
      const axes = names.map((name, i) => ({ dim: i, name }));
      const rowLen = lists.reduce((m, l) => Math.max(m, l.length), 0);
      const rows: number[][] = [];
      for (let r = 0; r < rowLen; r++) rows.push(lists.map((l) => toNum(l[r])));
      return { parallelAxis: axes, data: rows };
    }

    case "scalar": {
      const v = col("value"), mx = col("max"), mn = col("min");
      const out: Record<string, unknown> = { value: v.length ? toNum(v[v.length - 1]) : 0 };
      if (mx.length) out.max = toNum(mx[mx.length - 1]);
      if (mn.length) out.min = toNum(mn[mn.length - 1]);
      return out;
    }

    case "geo-flow": {
      const names = col("pointName"), lngs = col("pointLng"), lats = col("pointLat");
      const points: Record<string, unknown>[] = [];
      const coord = new Map<string, number[]>();
      for (let i = 0; i < names.length; i++) {
        const nm = cat(names[i]);
        if (!nm || coord.has(nm)) continue;
        const c = [toNum(lngs[i]), toNum(lats[i])];
        coord.set(nm, c);
        points.push({ name: nm, value: c });
      }
      const froms = col("linkFrom"), tos = col("linkTo"), lines: Record<string, unknown>[] = [];
      for (let i = 0; i < froms.length; i++) {
        const a = coord.get(cat(froms[i])), b = coord.get(cat(tos[i]));
        if (!a || !b) continue;
        lines.push({ coords: [a, b] });
      }
      return { pointsData: points, linesData: lines };
    }

    default:
      return {};
  }
}

/** 按名去重（保留首次出现的行下标 —— 分类 / 大小都必须回到自己那一行取值） */
function dedupeNames(names: unknown[]): { names: string[]; firstIndexes: number[] } {
  const out: string[] = [];
  const firstIndexes: number[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < names.length; i++) {
    const n = cat(names[i]);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
    firstIndexes.push(i);
  }
  return { names: out, firstIndexes };
}

function assembleNodes(
  names: unknown[], values: unknown[],
  links: Record<string, unknown>[],
  /** 清单数值列落到节点的哪个键：桑基 = value（决定流量宽度），关系图 = symbolSize（决定点大小） */
  sizeKey: "value" | "symbolSize",
): Record<string, unknown>[] {
  const dedup = dedupeNames(names);
  if (dedup.names.length > 0) {
    return dedup.names.map((name, di) => {
      const row = dedup.firstIndexes[di]!;
      const nd: Record<string, unknown> = { name };
      if (values.length) nd[sizeKey] = toNum(values[row]);
      else if (sizeKey === "symbolSize") nd.symbolSize = 30;
      return nd;
    });
  }
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  for (const lk of links) {
    for (const end of [cat(lk.source), cat(lk.target)]) {
      if (!end || seen.has(end)) continue;
      seen.add(end);
      const nd: Record<string, unknown> = { name: end };
      if (sizeKey === "symbolSize") nd.symbolSize = 30;
      out.push(nd);
    }
  }
  return out;
}

function assembleHierarchy(names: unknown[], values: unknown[], parents: unknown[]): Record<string, unknown>[] {
  const byName = new Map<string, Record<string, unknown>>();
  const roots: Record<string, unknown>[] = [];
  for (let i = 0; i < names.length; i++) {
    const nm = cat(names[i]);
    if (!nm) continue;
    let node = byName.get(nm);
    if (!node) { node = { name: nm }; byName.set(nm, node); }
    if (values.length) node.value = toNum(values[i]);
    const pn = parents.length ? cat(parents[i]) : "";
    if (!pn) { roots.push(node); continue; }
    let p = byName.get(pn);
    if (!p) { p = { name: pn }; byName.set(pn, p); roots.push(p); }
    const ch = (p.children as Record<string, unknown>[]) ?? [];
    ch.push(node);
    p.children = ch;
  }
  return roots;
}

/**
 * 发布端内联 ES5 孪生（与上方 TS 装配逐字段等价，由 chart-shape-mapping.test.ts 真跑比对）。
 *
 * 约束：ES5 风格、无箭头函数、无反引号、无 ${（产物兼容 + codegen 内联不变量）。
 * 取列与转数两个基础件（resolveSeries / toNum）是 applyChartMapping 的**内部函数**，
 * 因此由调用点当参数传进来 —— 顶层函数看不见别人的作用域，写free 变量名会直接 ReferenceError。
 */
export const APPLY_CHART_SHAPE_JS = `
function assembleChartShape(shape, raw, map, resolveSeries, toNum) {
  function colOf(role) {
    var key = "chartMap" + role.charAt(0).toUpperCase() + role.slice(1);
    var path = map[key];
    if (!path) return [];
    return resolveSeries(raw, String(path));
  }
  function cstr(v) { return v == null ? "" : String(v); }
  // 注意反斜杠必须写成双份：这段文本在 TS 模板字符串里，单份 \\[ 与 \\. 会被模板字符串吃掉，
  // 落到产物里就成了 /[]/（空字符集，等于不替换）与 /.$/（匹配末尾任意字符，把 "price" 削成 "pric"）。
  function dimLabel(path) {
    var noIdx = String(path).replace(/\\[\\]/g, ".").replace(/\\.$/, "");
    var parts = noIdx.split("."), k = null;
    for (var q = 0; q < parts.length; q++) if (parts[q]) k = parts[q];
    return k || String(path);
  }
  function dedupe(list) {
    var names = [], rows = [], seen = {};
    for (var i = 0; i < list.length; i++) {
      var n = cstr(list[i]);
      if (!n || seen[n]) continue;
      seen[n] = 1; names.push(n); rows.push(i);
    }
    return { names: names, rows: rows };
  }
  function nodesFrom(namesCol, valCol, links, sizeKey) {
    var dd = dedupe(namesCol), out = [], i, nd;
    if (dd.names.length > 0) {
      for (i = 0; i < dd.names.length; i++) {
        nd = { name: dd.names[i] };
        if (valCol.length) nd[sizeKey] = toNum(valCol[dd.rows[i]]);
        else if (sizeKey === "symbolSize") nd.symbolSize = 30;
        out.push(nd);
      }
      return out;
    }
    var seen = {};
    for (i = 0; i < links.length; i++) {
      var ends = [cstr(links[i].source), cstr(links[i].target)];
      for (var k = 0; k < 2; k++) {
        var e = ends[k];
        if (!e || seen[e]) continue;
        seen[e] = 1;
        nd = { name: e };
        if (sizeKey === "symbolSize") nd.symbolSize = 30;
        out.push(nd);
      }
    }
    return out;
  }
  var i, s, t, rows, dd, out;

  if (shape === "hierarchy") {
    var hn = colOf("name"), hv = colOf("value"), hp = colOf("parent");
    var byName = {}, hroots = [];
    for (i = 0; i < hn.length; i++) {
      var hnm = cstr(hn[i]);
      if (!hnm) continue;
      var node = byName[hnm];
      if (!node) { node = { name: hnm }; byName[hnm] = node; }
      if (hv.length) node.value = toNum(hv[i]);
      var pn = hp.length ? cstr(hp[i]) : "";
      if (!pn) { hroots.push(node); continue; }
      var par = byName[pn];
      if (!par) { par = { name: pn }; byName[pn] = par; hroots.push(par); }
      if (!par.children) par.children = [];
      par.children.push(node);
    }
    return { data: hroots };
  }

  if (shape === "node-link") {
    var ls = colOf("source"), lt = colOf("target"), lv = colOf("value"), links = [];
    for (i = 0; i < ls.length; i++) {
      s = cstr(ls[i]); t = cstr(lt[i]);
      if (!s || !t) continue;
      links.push({ source: s, target: t, value: toNum(lv[i]) });
    }
    return { nodes: nodesFrom(colOf("nodeName"), colOf("nodeValue"), links, "value"), links: links };
  }

  if (shape === "node-graph") {
    var gs = colOf("source"), gt = colOf("target"), gw = colOf("weight"), glinks = [];
    var hasW = gw.length > 0;
    for (i = 0; i < gs.length; i++) {
      s = cstr(gs[i]); t = cstr(gt[i]);
      if (!s || !t) continue;
      glinks.push(hasW ? { source: s, target: t, value: toNum(gw[i]) } : { source: s, target: t });
    }
    var gnames = colOf("nodeName"), gsize = colOf("nodeSize"), gcat = colOf("nodeCategory");
    dd = dedupe(gnames);
    var gnodes = [];
    for (i = 0; i < dd.names.length; i++) {
      var gnd = { name: dd.names[i] };
      gnd.symbolSize = gsize.length ? toNum(gsize[dd.rows[i]]) : 30;
      gnodes.push(gnd);
    }
    if (!gnodes.length) gnodes = nodesFrom([], [], glinks, "symbolSize");
    out = { nodes: gnodes, links: glinks };
    if (gnames.length > 0 && gcat.length > 0) {
      var catNames = [], catIdx = {};
      for (i = 0; i < dd.names.length; i++) {
        var cn = cstr(gcat[dd.rows[i]]);
        if (!cn || catIdx[cn] !== undefined) continue;
        catIdx[cn] = catNames.length; catNames.push(cn);
      }
      if (catNames.length > 0) {
        for (i = 0; i < gnodes.length; i++) gnodes[i].category = catIdx[cstr(gcat[dd.rows[i]])] || 0;
        out.categories = [];
        for (i = 0; i < catNames.length; i++) out.categories.push({ name: catNames[i] });
      }
    }
    return out;
  }

  if (shape === "grid-matrix") {
    var mx = colOf("x"), my = colOf("y"), mv = colOf("value");
    var xs = [], ys = [], xi = {}, yIdx = {};
    rows = [];
    for (i = 0; i < mx.length; i++) {
      var gx = cstr(mx[i]), gy = cstr(my[i]);
      if (xi[gx] === undefined) { xi[gx] = xs.length; xs.push(gx); }
      if (yIdx[gy] === undefined) { yIdx[gy] = ys.length; ys.push(gy); }
      rows.push([xi[gx], yIdx[gy], toNum(mv[i])]);
    }
    return { xAxisData: xs, yAxisData: ys, data: rows };
  }

  if (shape === "ohlc") {
    var od = colOf("date"), oo = colOf("open"), oc = colOf("close"), ol = colOf("low"), oh = colOf("high");
    rows = [];
    var dates = [];
    for (i = 0; i < od.length; i++) {
      dates.push(cstr(od[i]));
      rows.push([toNum(oo[i]), toNum(oc[i]), toNum(ol[i]), toNum(oh[i])]);
    }
    return { xAxisData: dates, data: rows };
  }

  if (shape === "quantiles") {
    var qc = colOf("category"), qm = colOf("min"), q1 = colOf("q1"), qmd = colOf("median"), q3 = colOf("q3"), qmx = colOf("max");
    rows = [];
    var qcats = [];
    for (i = 0; i < qc.length; i++) {
      qcats.push(cstr(qc[i]));
      rows.push([toNum(qm[i]), toNum(q1[i]), toNum(qmd[i]), toNum(q3[i]), toNum(qmx[i])]);
    }
    return { categories: qcats, data: rows };
  }

  if (shape === "triple") {
    var td = colOf("date"), tv = colOf("value"), tn = colOf("name");
    rows = [];
    for (i = 0; i < td.length; i++) rows.push([cstr(td[i]), toNum(tv[i]), cstr(tn[i])]);
    return { data: rows };
  }

  if (shape === "dim-rows") {
    var dpath = map.chartMapDims;
    var parts = dpath ? String(dpath).split(",").map(function (x) { return x.trim(); }).filter(Boolean) : [];
    var axes = [], lists = [], dl = 0;
    for (i = 0; i < parts.length; i++) {
      axes.push({ dim: i, name: dimLabel(parts[i]) });
      lists.push(resolveSeries(raw, parts[i]));
      if (lists[i].length > dl) dl = lists[i].length;
    }
    rows = [];
    for (i = 0; i < dl; i++) {
      var rr = [];
      for (var j = 0; j < lists.length; j++) rr.push(toNum(lists[j][i]));
      rows.push(rr);
    }
    return { parallelAxis: axes, data: rows };
  }

  if (shape === "scalar") {
    var sv = colOf("value"), smax = colOf("max"), smin = colOf("min");
    var so = { value: sv.length ? toNum(sv[sv.length - 1]) : 0 };
    if (smax.length) so.max = toNum(smax[smax.length - 1]);
    if (smin.length) so.min = toNum(smin[smin.length - 1]);
    return so;
  }

  if (shape === "geo-flow") {
    var pn2 = colOf("pointName"), plng = colOf("pointLng"), plat = colOf("pointLat");
    var pts = [], cmap = {};
    for (i = 0; i < pn2.length; i++) {
      var pnm = cstr(pn2[i]);
      if (!pnm || cmap[pnm]) continue;
      var crd = [toNum(plng[i]), toNum(plat[i])];
      cmap[pnm] = crd;
      pts.push({ name: pnm, value: crd });
    }
    var lf = colOf("linkFrom"), lto = colOf("linkTo"), lns = [];
    for (i = 0; i < lf.length; i++) {
      var ca = cmap[cstr(lf[i])], cb = cmap[cstr(lto[i])];
      if (!ca || !cb) continue;
      lns.push({ coords: [ca, cb] });
    }
    return { pointsData: pts, linesData: lns };
  }

  return {};
}
`;
