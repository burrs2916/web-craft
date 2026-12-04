import i18n from "../../../core/i18n";
/**
 * 数据集折线图「数据转换步骤」—— 编辑区唯一本体（2026-10-30 按柱状图规格去 JSON 化）。
 *
 * 为什么要改做法：datasetTransform 此前是面板「高级」组里的一个裸 JSON 框（数据区最后一个），
 * 而且两端异形 —— 编辑区把整个数组交给 ECharts 自己变换（系列仍按**原始表头**推断，多数场景
 * 画面正确），发布端却只认 `tr[0]` 且一配 transform 就把系列退化成**一条匿名线**：同一份配置
 * 画布多条线、发布一条线。上一轮把它挂账为「表单化只能覆盖一档 = 半套假控件」，本轮实测
 * ECharts 6.1 注册的 dataset transform 只有 filter / sort 两种（`component/transform/install.js`，
 * 源码里的 snapshot 档并不存在），两档都能被表单完整表达 → 补齐两档 = 整套能力，不是半套。
 *
 * 做法：面板写回**仍是 ECharts 原生形态** `[{ type: "filter" | "sort", config: {...} }]`，
 * 两端在构造 option 前用本文件（与其发布端 ES5 孪）把「表单可表达」的步骤**直接作用到
 * datasetSource 的二维表上**，再把变换后的表交给两边本来就已同构的系列推断路径 ——
 * 变换后的表自动拿到正确的多条线，两端异形随路径合一自然消失。
 * 遇到表单表达不了的步骤（and/or/not 组合条件、parser、lookup/join 等）：整包按**旧透传**
 * 行为原样交给 ECharts，画面与老实例零变化（面板诚实性：那一步会亮「原样透传」徽章）。
 *
 * 比较语义逐条镜像 ECharts 6.1 `lib/data/helper/dataValueHelper.js` 的
 * [FILTER_COMPARISON_RULE] / [SORT_COMPARISON_RULE]（eq 严格相等→跨数值型再 numericToNumber、
 * 序比较双方取数、非数值 incomparable 沉底、双非数值字符串按字符串序、稳定排序）。
 *
 * 三条硬约束（与柱状图定稿规格同源）：
 *  1. 缺省 = 原行为：没写 datasetTransform / 空数组 → 对源表一个键都不碰；
 *  2. 两端同构：本文件与 codegen 运行时孪生由 echart-dataset-transform 契约锁喂同批 fixture 真跑比对；
 *  3. 面板字段真实生效：写回的存储键仍只有 datasetTransform 一个。
 */

export type DatasetFilterOp = "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "reg";

export interface DatasetFilterStep {
  kind: "filter";
  /** 按表头名（首行全字符串时）或列下标（0 起）解析 */
  dimension: string | number;
  op: DatasetFilterOp;
  value: unknown;
}

export interface DatasetSortStep {
  kind: "sort";
  dimension: string | number;
  order: "asc" | "desc";
}

export type DatasetStep = DatasetFilterStep | DatasetSortStep;

export interface ClassifiedTransforms {
  /** 表单可表达的有序步骤；passthrough=true 时本数组无意义（整包走旧透传） */
  steps: DatasetStep[];
  /** 含表单表达不了的步骤 → 两端都按旧行为把原始数组透传给 ECharts */
  passthrough: boolean;
}

/** ECharts parseRelationalOption 的算子别名表（lib/util/conditionalExpression.js 同源） */
const OP_ALIAS: Record<string, DatasetFilterOp> = {
  value: "eq", "=": "eq", "!=": "ne", "<>": "ne",
  ">": "gt", ">=": "gte", "<": "lt", "<=": "lte", reg: "reg",
};

/** filter config 里「不是算子」的键；出现组合条件/parser 一律透传（表单不假装支持） */
const FILTER_NON_OP_KEYS = new Set(["dimension", "parser", "and", "or", "not"]);

/**
 * 算子在表单/存储里的书写符号（面板下拉与 config 键的唯一口径；
 * 「等于」沿用 ECharts 惯用的 value 键，其余用符号键 —— 与手写的常见 JSON 互通）。
 */
export const DATASET_FILTER_OP_KEYS: Record<DatasetFilterOp, string> = {
  eq: "value", ne: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", reg: "reg",
};

/** 面板下拉顺序与文案（契约锁锁「面板档位 = 本表键集」） */
export const DATASET_FILTER_OP_PRESETS: ReadonlyArray<{ label: string; value: DatasetFilterOp }> = [
  { label: i18n.t("editor:chartDatasetTransform.label_1"), value: "eq" },
  { label: i18n.t("editor:chartDatasetTransform.label_2"), value: "ne" },
  { label: i18n.t("editor:chartDatasetTransform.label_3"), value: "gt" },
  { label: i18n.t("editor:chartDatasetTransform.label_4"), value: "gte" },
  { label: i18n.t("editor:chartDatasetTransform.label_5"), value: "lt" },
  { label: i18n.t("editor:chartDatasetTransform.label_6"), value: "lte" },
  { label: i18n.t("editor:chartDatasetTransform.label_7"), value: "reg" },
];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

/** 原始值 → 步骤数组（兼容历史 JSON 字符串存值；解析失败 = 透传） */
export function normalizeTransformItems(raw: unknown): { items: unknown[] | null; parsed: boolean } {
  if (raw == null || raw === "") return { items: [], parsed: true };
  if (Array.isArray(raw)) return { items: raw, parsed: true };
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? { items: p, parsed: true } : { items: null, parsed: false };
    } catch {
      return { items: null, parsed: false };
    }
  }
  return { items: null, parsed: false };
}

/** 单个 filter config → 表单步骤（表达不了 → null） */
function parseFilterConfig(config: Record<string, unknown>): DatasetFilterStep | null {
  for (const k of Object.keys(config)) if (FILTER_NON_OP_KEYS.has(k) && k !== "dimension") return null;
  const dim = config.dimension;
  if (typeof dim !== "string" && typeof dim !== "number") return null;
  let op: DatasetFilterOp | null = null;
  let value: unknown;
  for (const k of Object.keys(config)) {
    if (k === "dimension" || k === "parser") continue;
    const mapped = OP_ALIAS[k];
    if (!mapped) return null; // 未知键（andEqual/regexp/…）：不猜语义，透传最诚实
    if (op !== null) return null; // 多算子 = ECharts 的 and 语义，表单一步只装一个条件
    op = mapped;
    value = config[k];
  }
  if (op === null) return null; // 没有算子的 filter 在 ECharts 里直接 throw，透传保持旧画面
  return { kind: "filter", dimension: dim, op, value };
}

/** 单个 sort config → 表单步骤（多列数组 config / parser / incomparable → 透传） */
function parseSortConfig(config: Record<string, unknown>): DatasetSortStep | null {
  for (const k of Object.keys(config)) {
    if (k !== "dimension" && k !== "order") return null;
  }
  const dim = config.dimension;
  if (typeof dim !== "string" && typeof dim !== "number") return null;
  const order = config.order;
  if (order !== "asc" && order !== "desc") return null;
  return { kind: "sort", dimension: dim, order };
}

/**
 * 把 datasetTransform 原始值分成「表单可表达」与「必须透传」。
 * 任一步骤表达不了 → 整包透传（不做「一半预应用一半交给 ECharts」的混合：
 * 两步之间隔着表变换，混用会让列序/行序语义对不上，宁可整体回到旧行为）。
 */
export function classifyDatasetTransforms(raw: unknown): ClassifiedTransforms {
  const { items, parsed } = normalizeTransformItems(raw);
  if (!parsed || items === null) return { steps: [], passthrough: true };
  const steps: DatasetStep[] = [];
  for (const it of items) {
    if (!isPlainObject(it) || typeof it.type !== "string") return { steps: [], passthrough: true };
    const type = String(it.type).replace(/^echarts:/, "");
    const config = it.config;
    if (!isPlainObject(config)) return { steps: [], passthrough: true };
    if (type === "filter") {
      const st = parseFilterConfig(config);
      if (!st) return { steps: [], passthrough: true };
      steps.push(st);
    } else if (type === "sort") {
      const st = parseSortConfig(config);
      if (!st) return { steps: [], passthrough: true };
      steps.push(st);
    } else {
      return { steps: [], passthrough: true }; // lookup / join / ecc / 未知
    }
  }
  return { steps, passthrough: false };
}

/* ═══════════════ 应用本体（比较语义镜像 ECharts 6.1 dataValueHelper）═══════════════ */

/** ECharts numericToNumber 同判据：数字原样；数字串 trim 后取数；其它 NaN */
function numericToNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const t = v.trim();
    if (t !== "" && !isNaN(Number(t))) return Number(t);
    return NaN;
  }
  return NaN;
}

/** 表头判定与系列推断同判据（首行是数组且全为字符串） */
function splitHeaderSafe(source: unknown[]): { header: string[] | null; rows: unknown[] } {
  const first = source[0];
  if (Array.isArray(first) && first.length > 0 && first.every((c) => typeof c === "string")) {
    return { header: first as string[], rows: source.slice(1) };
  }
  return { header: null, rows: source };
}

function dimIndexOf(dimension: string | number, header: string[] | null): number {
  if (typeof dimension === "number") {
    const i = Math.trunc(dimension);
    return i >= 0 ? i : -1;
  }
  const s = String(dimension);
  if (!s) return -1;
  if (header) {
    const at = header.indexOf(s);
    if (at >= 0) return at;
  }
  // 无表头时允许「"2"」这类数字串按下标写（ECharts 也按名找不到 → throw，我们取不匹配=不动）
  const n = numericToNumber(s);
  return !isNaN(n) && n >= 0 ? Math.trunc(n) : -1;
}

function cellOf(row: unknown, idx: number, header: string[] | null): unknown {
  if (Array.isArray(row)) return row[idx];
  if (isPlainObject(row)) {
    const name = header && header[idx];
    const rec = row as Record<string, unknown>;
    if (name != null && Object.prototype.hasOwnProperty.call(rec, name)) return rec[name];
    return rec[String(idx)];
  }
  return undefined;
}

/** 镜像 FilterEqualityComparator（eq/ne） */
function eqMatch(lval: unknown, rval: unknown): boolean {
  let r = lval === rval;
  if (!r) {
    const lt = typeof lval;
    const rt = typeof rval;
    if (lt !== rt && (lt === "number" || rt === "number")) {
      r = numericToNumber(lval) === numericToNumber(rval);
    }
  }
  return r;
}

/** 镜像 FilterOrderComparator（gt/gte/lt/lte；rval 非数值 → 一条都不匹配，旧版这里 ECharts 直接 throw） */
function orderMatch(lval: unknown, rval: unknown, op: DatasetFilterOp): boolean {
  const rv = numericToNumber(rval);
  if (isNaN(rv)) return false;
  const lv = numericToNumber(lval);
  if (op === "gt") return lv > rv;
  if (op === "gte") return lv >= rv;
  if (op === "lt") return lv < rv;
  return lv <= rv;
}

/** 镜像 RegExpEvaluator（reg；非法正则 → 一条都不匹配而不是抛穿整页） */
function regMatch(lval: unknown, rval: unknown): boolean {
  let re: RegExp | null = null;
  if (typeof rval === "string") { try { re = new RegExp(rval); } catch { re = null; } }
  else if (rval instanceof RegExp) re = rval;
  if (!re) return false;
  if (typeof lval === "string") return re.test(lval);
  if (typeof lval === "number") return re.test(String(lval));
  return false;
}

function passFilter(step: DatasetFilterStep, value: unknown): boolean {
  switch (step.op) {
    case "eq": return eqMatch(value, step.value);
    case "ne": return !eqMatch(value, step.value);
    case "gt": case "gte": case "lt": case "lte":
      return orderMatch(value, step.value, step.op);
    case "reg": return regMatch(value, step.value);
    default: return true;
  }
}

/** 镜像 SortOrderComparator（asc 时非数值沉底 = +∞，desc 时沉底 = -∞；双非数值字符串按字符串序） */
function sortCompare(v0: unknown, v1: unknown, isDesc: boolean): number {
  const resultLT = isDesc ? 1 : -1;
  const incomparable = isDesc ? -Infinity : Infinity;
  let f0 = numericToNumber(v0);
  let f1 = numericToNumber(v1);
  const n0 = isNaN(f0);
  const n1 = isNaN(f1);
  if (n0) f0 = incomparable;
  if (n1) f1 = incomparable;
  if (n0 && n1) {
    const s0 = typeof v0 === "string";
    const s1 = typeof v1 === "string";
    if (s0) f0 = s1 ? (v0 as unknown as number) : 0;
    if (s1) f1 = s0 ? (v1 as unknown as number) : 0;
  }
  if (f0 < f1) return resultLT;
  if (f0 > f1) return -resultLT;
  return 0;
}

/**
 * 按有序步骤对 datasetSource 二维表逐条应用，返回**新数组**（不改入参；零步骤原引用返回）。
 * 列下标解析不了（列名不存在等）→ 该步骤整步跳过：与其清空画面，不如保持原表（诚实空操作）。
 */
export function applyDatasetSteps(source: unknown, steps: DatasetStep[]): unknown {
  if (!Array.isArray(source)) return source;
  if (!steps.length) return source;
  let rows: unknown[] = source;
  for (const step of steps) {
    const { header, rows: body } = splitHeaderSafe(rows);
    if (step.kind === "filter") {
      const idx = dimIndexOf(step.dimension, header);
      if (idx < 0) continue;
      const kept = body.filter((r) => passFilter(step, cellOf(r, idx, header)));
      rows = header ? [header, ...kept] : kept;
    } else {
      const idx = dimIndexOf(step.dimension, header);
      if (idx < 0) continue;
      const decorated = body.map((r, i) => ({ r, i, v: cellOf(r, idx, header) }));
      decorated.sort((a, b) => {
        const c = sortCompare(a.v, b.v, step.order === "desc");
        return c !== 0 ? c : a.i - b.i; // 下标兜底 = 任何环境都稳定
      });
      const sorted = decorated.map((d) => d.r);
      rows = header ? [header, ...sorted] : sorted;
    }
  }
  return rows;
}

/** splitHeaderSafe 同时导出给面板预览与契约锁（同一判据，不另抄一份） */
export { splitHeaderSafe as splitDatasetSource };
