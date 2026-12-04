/**
 * MatrixValuesEditor — 矩阵 / 表格型图表数据编辑器（ConfigField.type === "matrix-values"）
 *
 * 为什么需要它（2026-10-29 图表族去 JSON 化）：
 *   `category-values` 管「一维成对」（类目/数值），`series-values` 管「共享类目 × 多系列一维数值」。
 *   但图表族里有一批组件的数据天生是**二维**的，套不进前两者：
 *     · 热力图     = X类目 × Y类目 的数值网格（默认 7×4 = 28 个三元组要用户手写）
 *     · 箱线图     = 分类 × 五数概括（每行 5 个数）
 *     · K 线图     = 日期 × 开收低高（每行 4 个数）
 *     · 平行坐标图 = 记录 × 维度（列数由「维度定义」决定，不能写死）
 *     · 极坐标折线 = 多系列，每系列是一串 [角度, 数值] 点
 *     · 数据集折线 = dataset.source（首行 = 表头，首列 = 名字，其余 = 数值）
 *   没有专用编辑器时面板只能给一个 json 文本框 —— 等于把功能藏起来。
 *
 * 三条铁律（对齐 SeriesValuesEditor 与面板诚实性锁）：
 *   1. **存储结构一字不变**：写回的仍是各图表既有键与既有形态，所以渲染层与发布端零改动、
 *      历史实例零迁移；
 *   2. **老写法读得出来**：JSON 串 / 数组 / 行长度不齐 / 越界下标都要归一出来，
 *      否则「面板读成空列表 → 用户一存把老数据覆盖没了」；
 *   3. **纯函数化**：normalize / edit / serialize 全部模块级导出，契约测试直测函数行为，
 *      不靠读源码猜。
 */
import i18n from "../../../../core/i18n";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import IconButton from "@mui/material/IconButton";
import Button from "@mui/material/Button";
/* ⚠ 深路径 import 刻意为之：barrel 具名 import 会执行整个 icons barrel（7000+ 模块，
   node 测试环境 beforeAll 直接超时）。新增图标一律走深路径。 */
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import type { ConfigField } from "../../../../types/editor";
import { fieldSx } from "../../property/sharedStyles";

/* ───────────────────────── 公共归一 ───────────────────────── */

/** 老配置可能是 JSON 字符串（json 文本框写坏时也是串）→ 解析成数组，解不出给空数组 */
export function matrixToArr(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    try {
      const p = JSON.parse(v);
      if (Array.isArray(p)) return p as unknown[];
    } catch { /* 用户正在手打的中间态：不崩面板 */ }
  }
  return [];
}

/**
 * 数值落库（与 SeriesValuesEditor 同口径）：中间态（空串 / "-" / "."）归 0，
 * 保证渲染层拿到的是干净 number[][]，不在两端各自踩 NaN。
 */
export function matrixNum(n: unknown): number {
  if (typeof n === "number" && !Number.isNaN(n)) return n;
  const t = String(n ?? "").trim();
  if (t === "" || t === "-" || t === ".") return 0;
  const v = Number(t);
  return Number.isNaN(v) ? 0 : v;
}

/* ─────────────── 形态 A：rows（箱线 / K 线 / 平行坐标）───────────────
 * 一行 = values 键里的一个子数组；labels 键是这一行的名字（分类 / 日期）。
 * labels 未声明时（平行坐标：一行只是「第 N 条记录」，没有名字）只写 values。
 * ─────────────────────────────────────────────────────────────── */

export interface RowsTable {
  labels: string[];
  rows: number[][];
}

/** 列头来源二选一：面板写死（matrixColumns）或从另一个键现取（columnsFrom → 维度名） */
export function matrixColumnLabels(
  rawSource: unknown,
  count: number,
  prefix: string,
  nameKey = "name",
): string[] {
  const arr = matrixToArr(rawSource);
  const out: string[] = [];
  if (arr.length) {
    for (const r of arr) {
      const o = (r ?? {}) as Record<string, unknown>;
      const nm = o[nameKey];
      out.push(nm != null && String(nm) !== "" ? String(nm) : `${prefix}${out.length + 1}`);
    }
    return out;
  }
  for (let i = 0; i < count; i++) out.push(`${prefix}${i + 1}`);
  return out;
}

/**
 * 归一为「标签 + 每行 colCount 个数值」。
 * 兼容：values 是 JSON 串 / 行是单值（老单列写法）/ 行长度不齐（短补 0 长截断）/
 * labels 缺失或短于行数（补「第N行」，不让用户对着空框猜自己改的是哪一行）。
 */
export function normalizeRowsTable(rawLabels: unknown, rawValues: unknown, colCount: number): RowsTable {
  const rows: number[][] = matrixToArr(rawValues).map((r) => {
    const cells = Array.isArray(r) ? (r as unknown[]) : [r];
    const line: number[] = [];
    for (let i = 0; i < colCount; i++) line.push(matrixNum(cells[i]));
    return line;
  });
  const lab = matrixToArr(rawLabels).map((c) => String(c));
  const labels: string[] = [];
  for (let i = 0; i < rows.length; i++) labels.push(lab[i] != null ? lab[i] : i18n.t(`editor:MatrixValuesEditor.t_1`, { p0: i + 1 }));
  return { labels, rows };
}

export function rowsEditLabel(t: RowsTable, ri: number, text: string): RowsTable {
  const labels = t.labels.slice();
  labels[ri] = text;
  return { ...t, labels };
}
export function rowsEditCell(t: RowsTable, ri: number, ci: number, text: string): RowsTable {
  const rows = t.rows.map((r) => r.slice());
  if (!rows[ri]) rows[ri] = [];
  rows[ri]![ci] = matrixNum(text);
  return { ...t, rows };
}
/**
 * 追加一行：预填首行的值（没有首行填 100）。
 * 曾经填全 0 —— 0 高的箱线 / K 线在画布上看不见，用户加完以为没生效
 * （SeriesValuesEditor 2026-10-28 同款教训，这里沿用同一结论）。
 */
export function rowsAppend(t: RowsTable, colCount: number, labelPrefix = i18n.t("editor:MatrixValuesEditor.s_2")): RowsTable {
  const seed = t.rows[0] && t.rows[0].length ? t.rows[0].slice() : [];
  const row: number[] = [];
  for (let i = 0; i < colCount; i++) row.push(seed[i] != null ? seed[i] : 100);
  return { labels: [...t.labels, i18n.t(`editor:MatrixValuesEditor.t_3`, { p0: labelPrefix, p1: t.labels.length + 1 })], rows: [...t.rows, row] };
}
export function rowsRemoveAt(t: RowsTable, ri: number): RowsTable {
  return { labels: t.labels.filter((_, i) => i !== ri), rows: t.rows.filter((_, i) => i !== ri) };
}

/* ───────────────── 形态 B：grid（热力图 · 双类目轴网格）─────────────────
 * cols = X 类目、rowLabels = Y 类目、cells = ECharts 原生 [[xIndex,yIndex,值],…]。
 * ─────────────────────────────────────────────────────────────── */

export interface GridTable {
  cols: string[];
  rowLabels: string[];
  /** 稠密网格 cells[yi][xi]；null = 该格未填 */
  cells: (number | null)[][];
}

/**
 * 稀疏三元组 → 稠密网格（编辑态）。
 * 兼容：cells 是 JSON 串 / 三元组第 3 位缺失（当 0）/ 下标越界（先扩网格再落值 —— 直接丢掉
 * 等于把用户手写的数据吞掉）。
 */
export function normalizeGridTable(rawCols: unknown, rawRowLabels: unknown, rawCells: unknown): GridTable {
  const cols = matrixToArr(rawCols).map((c) => String(c));
  const rowLabels = matrixToArr(rawRowLabels).map((c) => String(c));
  const cells: (number | null)[][] = rowLabels.map(() => cols.map(() => null));
  for (const r of matrixToArr(rawCells)) {
    if (!Array.isArray(r) || r.length < 2) continue;
    const xi = Math.trunc(matrixNum(r[0]));
    const yi = Math.trunc(matrixNum(r[1]));
    if (xi < 0 || yi < 0) continue;
    while (cells.length <= yi) cells.push([]);
    while (cells[yi]!.length <= xi) cells[yi]!.push(null);
    cells[yi]![xi] = matrixNum(r[2]);
  }
  // 越界数据撑出来的多余列要留（否则下次写回就把它们删了），行宽统一成最大宽度
  const width = cells.reduce((w, r) => Math.max(w, r.length), cols.length);
  for (const row of cells) {
    while (row.length < width) row.push(null);
  }
  const outCols = cols.slice();
  while (outCols.length < width) outCols.push(`X${outCols.length + 1}`);
  return { cols: outCols, rowLabels, cells };
}

export function gridEditCol(t: GridTable, ci: number, text: string): GridTable {
  const cols = t.cols.slice();
  cols[ci] = text;
  return { ...t, cols };
}
export function gridEditRowLabel(t: GridTable, ri: number, text: string): GridTable {
  const rowLabels = t.rowLabels.slice();
  rowLabels[ri] = text;
  return { ...t, rowLabels };
}
/** 清空一个格子 → null（序列化时不写这条），填了才出数 */
export function gridEditCell(t: GridTable, ri: number, ci: number, text: string): GridTable {
  const cells = t.cells.map((r) => r.slice());
  if (!cells[ri]) cells[ri] = [];
  while (cells[ri]!.length <= ci) cells[ri]!.push(null);
  cells[ri]![ci] = text.trim() === "" ? null : matrixNum(text);
  return { ...t, cells };
}
/** 加一列：新列各格留空。填 0 会被色标尺着成最低色 → 用户加完列却凭空多出几块深色格子 */
export function gridAppendCol(t: GridTable): GridTable {
  const width = Math.max(t.cols.length, 1);
  return {
    cols: [...t.cols, `X${t.cols.length + 1}`],
    rowLabels: t.rowLabels,
    cells: t.cells.map((r) => {
      const row = r.slice();
      while (row.length < width) row.push(null);
      return [...row, null];
    }),
  };
}
export function gridAppendRow(t: GridTable): GridTable {
  const width = Math.max(t.cols.length, 1);
  return {
    ...t,
    rowLabels: [...t.rowLabels, `Y${t.rowLabels.length + 1}`],
    cells: [...t.cells, Array.from({ length: width }, () => null)],
  };
}
export function gridRemoveCol(t: GridTable, ci: number): GridTable {
  return { ...t, cols: t.cols.filter((_, i) => i !== ci), cells: t.cells.map((r) => r.filter((_, i) => i !== ci)) };
}
export function gridRemoveRow(t: GridTable, ri: number): GridTable {
  return { ...t, rowLabels: t.rowLabels.filter((_, i) => i !== ri), cells: t.cells.filter((_, i) => i !== ri) };
}
/**
 * 稠密网格 → 稀疏三元组（落库形态）。
 * skipEmpty=true（默认）时未填的格子**不写入**：ECharts 里「没有这一格」和「这一格 = 0」
 * 是两种画面（后者会被着色成最低值），面板上留空却落一个 0 = 说了假话。
 */
export function serializeGridCells(t: GridTable, skipEmpty = true): number[][] {
  const out: number[][] = [];
  for (let yi = 0; yi < t.cells.length; yi++) {
    const row = t.cells[yi]!;
    for (let xi = 0; xi < row.length; xi++) {
      const v = row[xi];
      if (v == null) {
        if (skipEmpty) continue;
        out.push([xi, yi, 0]);
      } else out.push([xi, yi, v]);
    }
  }
  return out;
}

/* ───────────────── 形态 C：points（极坐标折线 · 多系列点集）──────────────────
 * values = [ [ [x,y], … ], … ]（每个系列一串点）、names = string[]。
 * ─────────────────────────────────────────────────────────────── */

export interface PointsTable {
  series: Array<{ name: string; pts: number[][] }>;
}

/** 归一：JSON 串 / 一维点集（单系列老写法 [[0,50],[30,80]]）/ 点内元素缺失 */
export function normalizePointsTable(rawValues: unknown, rawNames: unknown): PointsTable {
  const raw = matrixToArr(rawValues);
  const first = raw[0] as unknown;
  // 首元素是 [数,数] → 判定为「单系列点集」，包一层成 [[…]] 再走多系列口径
  const looksFlat = raw.length > 0 && Array.isArray(first) && (first as unknown[]).length === 2
    && !Array.isArray((first as unknown[])[0]);
  const groups: unknown[] = looksFlat ? [raw] : raw;
  const names = matrixToArr(rawNames).map((n) => String(n));
  return {
    series: groups.map((g, si) => ({
      name: names[si] != null && names[si] !== "" ? names[si] : i18n.t(`editor:MatrixValuesEditor.t_4`, { p0: si + 1 }),
      pts: matrixToArr(g).map((p) => {
        const arr = Array.isArray(p) ? (p as unknown[]) : [p];
        return [matrixNum(arr[0]), matrixNum(arr[1])];
      }),
    })),
  };
}

export function pointsEditName(t: PointsTable, si: number, text: string): PointsTable {
  return { series: t.series.map((s, i) => (i === si ? { ...s, name: text } : s)) };
}
export function pointsEditCell(t: PointsTable, si: number, pi: number, axis: 0 | 1, text: string): PointsTable {
  return {
    series: t.series.map((s, i) => {
      if (i !== si) return s;
      const pts = s.pts.map((p) => p.slice());
      if (!pts[pi]) pts[pi] = [0, 0];
      pts[pi]![axis] = matrixNum(text);
      return { ...s, pts };
    }),
  };
}
/** 新增点：角度在末点后 30°、数值沿用末点 —— 0° 处再加一个点会和原点重叠，看不出加了什么 */
export function pointsAppendPoint(t: PointsTable, si: number): PointsTable {
  return {
    series: t.series.map((s, i) => {
      if (i !== si) return s;
      const last = s.pts[s.pts.length - 1];
      return { ...s, pts: [...s.pts, last ? [last[0]! + 30, last[1]!] : [0, 50]] };
    }),
  };
}
export function pointsRemovePoint(t: PointsTable, si: number, pi: number): PointsTable {
  return { series: t.series.map((s, i) => (i === si ? { ...s, pts: s.pts.filter((_, j) => j !== pi) } : s)) };
}
export function pointsAppendSeries(t: PointsTable): PointsTable {
  const seed = t.series[0]?.pts ?? [];
  return { series: [...t.series, { name: i18n.t(`editor:MatrixValuesEditor.t_5`, { p0: t.series.length + 1 }), pts: seed.map((p) => p.slice()) }] };
}
export function pointsRemoveSeries(t: PointsTable, si: number): PointsTable {
  return { series: t.series.filter((_, i) => i !== si) };
}
export function serializePoints(t: PointsTable): { values: number[][][]; names: string[] } {
  return { values: t.series.map((s) => s.pts.map((p) => [p[0]!, p[1]!])), names: t.series.map((s) => s.name) };
}

/* ───────────────── 形态 D：dataset（数据集折线图）─────────────────
 * ECharts dataset.source 原生形态：首行 = 表头，其余 = 数据行（首列文本 + 其余数值）。
 * 与 rows 形态的区别：表头本身是数据的一部分（要写回同一个键），不是另一个 config 键。
 * ─────────────────────────────────────────────────────────────── */

export interface DatasetTable {
  headers: string[];
  rows: Array<(string | number)[]>;
}

export function normalizeDatasetTable(raw: unknown): DatasetTable {
  const rawRows = matrixToArr(raw).map((r) => (Array.isArray(r) ? (r as unknown[]) : [r]));
  if (rawRows.length === 0) return { headers: [], rows: [] };
  const width = rawRows.reduce((w, r) => Math.max(w, r.length), 1);
  const headers: string[] = [];
  for (let i = 0; i < width; i++) {
    const h = rawRows[0]![i];
    headers.push(h == null || String(h) === "" ? i18n.t(`editor:MatrixValuesEditor.t_6`, { p0: i + 1 }) : String(h));
  }
  return {
    headers,
    rows: rawRows.slice(1).map((r) => {
      const line: Array<string | number> = [];
      for (let i = 0; i < width; i++) line.push(i === 0 ? String(r[i] ?? "") : matrixNum(r[i]));
      return line;
    }),
  };
}

export function datasetEditHeader(t: DatasetTable, ci: number, text: string): DatasetTable {
  const headers = t.headers.slice();
  headers[ci] = text;
  return { ...t, headers };
}
/** 首列是维度名（文本），其余列是数值 */
export function datasetEditCell(t: DatasetTable, ri: number, ci: number, text: string): DatasetTable {
  const rows = t.rows.map((r) => r.slice());
  if (!rows[ri]) rows[ri] = [];
  rows[ri]![ci] = ci === 0 ? text : matrixNum(text);
  return { ...t, rows };
}
export function datasetAppendRow(t: DatasetTable): DatasetTable {
  return { ...t, rows: [...t.rows, t.headers.map((_, i) => (i === 0 ? "" : 100))] };
}
export function datasetAppendCol(t: DatasetTable): DatasetTable {
  return { headers: [...t.headers, i18n.t(`editor:MatrixValuesEditor.t_7`, { p0: t.headers.length + 1 })], rows: t.rows.map((r) => [...r, 0]) };
}
export function datasetRemoveRow(t: DatasetTable, ri: number): DatasetTable {
  return { ...t, rows: t.rows.filter((_, i) => i !== ri) };
}
/** 首列是「这一行叫什么」，删掉整张表就没法定位；只剩 2 列时也不给删（否则表就空了） */
export function datasetRemoveCol(t: DatasetTable, ci: number): DatasetTable {
  if (ci === 0 || t.headers.length <= 2) return t;
  return { headers: t.headers.filter((_, i) => i !== ci), rows: t.rows.map((r) => r.filter((_, i) => i !== ci)) };
}
export function serializeDatasetTable(t: DatasetTable): Array<(string | number)[]> {
  return [t.headers.slice(), ...t.rows.map((r) => r.slice())];
}

/* ────────────────────────── 组件 ────────────────────────── */

interface MatrixValuesEditorProps {
  field: ConfigField;
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}

/** 面板窄（≈300px）：格子输入统一小字号 + 固定最小宽，超宽靠容器横向滚动，不压变形 */
const cellSx = { ...fieldSx, "& .MuiInputBase-input": { fontSize: 10, px: 0.5 } };
const MIN_CELL = 52;
const MIN_LABEL = 72;

function DelButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <IconButton
      size="small" onClick={onClick} aria-label={label}
      sx={{ width: 22, height: 22, flex: "none", color: "text.disabled", "&:hover": { color: "error.main" } }}
    >
      <DeleteOutlineOutlinedIcon sx={{ fontSize: 13 }} />
    </IconButton>
  );
}

function AddButton({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <Button
      size="small" fullWidth startIcon={<AddIcon sx={{ fontSize: 14 }} />} onClick={onClick}
      sx={{ py: 0.3, fontSize: 10, color: "text.secondary", border: "1px dashed", borderColor: "divider", borderRadius: 1, "&:hover": { borderColor: "primary.main", color: "primary.main" } }}
    >
      {text}
    </Button>
  );
}

const Head = ({ text, sx }: { text: string; sx?: Record<string, unknown> }) => (
  <Typography title={text} sx={{ fontSize: 9.5, color: "text.secondary", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...sx }}>
    {text}
  </Typography>
);

export function MatrixValuesEditor({ field, config, onChange }: MatrixValuesEditorProps) {
  const keys = field.matrixKeys ?? { shape: "rows" as const };

  /* ─ 形态 A：rows ─ */
  if (keys.shape === "rows") {
    // 列头两个来源：静态声明（箱线五数概括 / K 线四价）或从同级键现取（平行坐标的维度名 ——
    // 改维度不用回来改列头，杜绝「维度 5 个、列头 4 个」的假对应）。
    const colDefs = (keys.columnsFrom
      ? matrixColumnLabels(config[keys.columnsFrom], 0, i18n.t("editor:MatrixValuesEditor.s_8"), keys.columnsNameKey ?? "name").map((label) => ({ label }))
      : (field.matrixColumns ?? []).map((c) => ({ label: c.label })));
    // 维度还没定义 / 一列都没声明 → 按已有数据最宽的一行兜底，否则「打开面板就把 4 列截成 1 列」= 毁数据
    const widest = matrixToArr(keys.values ? config[keys.values] : undefined)
      .reduce<number>((w, r) => Math.max(w, Array.isArray(r) ? r.length : 1), 0);
    const cols = colDefs.length ? colDefs : matrixColumnLabels(null, Math.max(1, widest), i18n.t("editor:MatrixValuesEditor.s_9")).map((label) => ({ label }));
    const colCount = cols.length;
    const t = normalizeRowsTable(keys.labels ? config[keys.labels] : undefined, keys.values ? config[keys.values] : undefined, colCount);
    const write = (next: RowsTable) => {
      if (keys.labels) onChange(keys.labels, next.labels);
      if (keys.values) onChange(keys.values, next.rows);
    };
    return (
      <Box sx={{ overflowX: "auto" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, mb: 0.25 }}>
          {keys.labels && <Head text={field.matrixLabelHeader ?? i18n.t("editor:MatrixValuesEditor.s_10")} sx={{ width: MIN_LABEL, flex: "none" }} />}
          {cols.map((c, ci) => <Head key={`h${ci}`} text={c.label} sx={{ flex: 1, minWidth: MIN_CELL }} />)}
          <Box sx={{ width: 22, flex: "none" }} />
        </Box>
        {t.rows.map((row, ri) => (
          <Box key={`r${ri}`} sx={{ display: "flex", alignItems: "center", gap: 0.25, mb: 0.25 }}>
            {keys.labels && (
              <TextField
                value={t.labels[ri] ?? ""} size="small" slotProps={{ inputLabel: { shrink: true } }}
                sx={{ ...cellSx, width: MIN_LABEL, flex: "none" }}
                onChange={(e) => write(rowsEditLabel(t, ri, e.target.value))}
              />
            )}
            {row.map((v, ci) => (
              <TextField
                key={`c${ci}`} value={String(v)} size="small" slotProps={{ inputLabel: { shrink: true } }}
                sx={{ ...cellSx, flex: 1, minWidth: MIN_CELL }}
                onChange={(e) => write(rowsEditCell(t, ri, ci, e.target.value))}
              />
            ))}
            <DelButton label={i18n.t(`editor:MatrixValuesEditor.t_11`, { p0: ri + 1 })} onClick={() => write(rowsRemoveAt(t, ri))} />
          </Box>
        ))}
        <AddButton text={i18n.t("editor:MatrixValuesEditor.s_12")} onClick={() => write(rowsAppend(t, colCount))} />
      </Box>
    );
  }

  /* ─ 形态 C：points ─ */
  if (keys.shape === "points") {
    const t = normalizePointsTable(keys.values ? config[keys.values] : undefined, keys.names ? config[keys.names] : undefined);
    const xHead = field.matrixColumns?.[0]?.label ?? "X";
    const yHead = field.matrixColumns?.[1]?.label ?? "Y";
    const write = (next: PointsTable) => {
      const s = serializePoints(next);
      if (keys.values) onChange(keys.values, s.values);
      if (keys.names) onChange(keys.names, s.names);
    };
    return (
      <Box>
        {t.series.map((s, si) => (
          <Box key={`ps${si}`} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, p: 0.75, mb: 0.75, bgcolor: "action.hover" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
              <TextField
                value={s.name} size="small" fullWidth placeholder={i18n.t("editor:MatrixValuesEditor.s_13")}
                slotProps={{ inputLabel: { shrink: true } }}
                sx={{ ...cellSx, flex: 1 }}
                onChange={(e) => write(pointsEditName(t, si, e.target.value))}
              />
              <DelButton label={i18n.t(`editor:MatrixValuesEditor.t_14`, { p0: si + 1 })} onClick={() => write(pointsRemoveSeries(t, si))} />
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, mb: 0.25 }}>
              <Head text={xHead} sx={{ flex: 1, minWidth: MIN_CELL }} />
              <Head text={yHead} sx={{ flex: 1, minWidth: MIN_CELL }} />
              <Box sx={{ width: 22, flex: "none" }} />
            </Box>
            {s.pts.map((p, pi) => (
              <Box key={`p${pi}`} sx={{ display: "flex", alignItems: "center", gap: 0.25, mb: 0.25 }}>
                {([0, 1] as const).map((ax) => (
                  <TextField
                    key={ax} value={String(p[ax] ?? 0)} size="small" slotProps={{ inputLabel: { shrink: true } }}
                    sx={{ ...cellSx, flex: 1, minWidth: MIN_CELL }}
                    onChange={(e) => write(pointsEditCell(t, si, pi, ax, e.target.value))}
                  />
                ))}
                <DelButton label={i18n.t(`editor:MatrixValuesEditor.t_15`, { p0: pi + 1 })} onClick={() => write(pointsRemovePoint(t, si, pi))} />
              </Box>
            ))}
            <AddButton text={i18n.t("editor:MatrixValuesEditor.s_16")} onClick={() => write(pointsAppendPoint(t, si))} />
          </Box>
        ))}
        <AddButton text={i18n.t("editor:MatrixValuesEditor.s_17")} onClick={() => write(pointsAppendSeries(t))} />
      </Box>
    );
  }

  /* ─ 形态 D：dataset ─ */
  if (keys.shape === "dataset") {
    const t = normalizeDatasetTable(keys.values ? config[keys.values] : undefined);
    const write = (next: DatasetTable) => {
      if (keys.values) onChange(keys.values, serializeDatasetTable(next));
    };
    return (
      <Box sx={{ overflowX: "auto" }}>
        {/* 表头行本身就是 dataset.source 的第一行 —— 编辑它 = 编辑数据，不是另立一套名字 */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, mb: 0.25 }}>
          {t.headers.map((h, ci) => (
            <Box key={`dh${ci}`} sx={{ display: "flex", alignItems: "center", flex: 1, minWidth: MIN_CELL, gap: 0 }}>
              <TextField
                value={h} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }}
                sx={cellSx}
                onChange={(e) => write(datasetEditHeader(t, ci, e.target.value))}
              />
              {ci > 0 && t.headers.length > 2 && (
                <DelButton label={i18n.t(`editor:MatrixValuesEditor.t_18`, { p0: h })} onClick={() => write(datasetRemoveCol(t, ci))} />
              )}
            </Box>
          ))}
          <Box sx={{ width: 22, flex: "none" }} />
        </Box>
        {t.rows.map((row, ri) => (
          <Box key={`dr${ri}`} sx={{ display: "flex", alignItems: "center", gap: 0.25, mb: 0.25 }}>
            {row.map((v, ci) => (
              <TextField
                key={`dc${ci}`} value={String(v ?? "")} size="small" slotProps={{ inputLabel: { shrink: true } }}
                sx={{ ...cellSx, flex: 1, minWidth: MIN_CELL }}
                onChange={(e) => write(datasetEditCell(t, ri, ci, e.target.value))}
              />
            ))}
            <DelButton label={i18n.t(`editor:MatrixValuesEditor.t_19`, { p0: ri + 1 })} onClick={() => write(datasetRemoveRow(t, ri))} />
          </Box>
        ))}
        <Box sx={{ display: "flex", gap: 0.5 }}>
          <Box sx={{ flex: 1 }}><AddButton text={i18n.t("editor:MatrixValuesEditor.s_20")} onClick={() => write(datasetAppendRow(t))} /></Box>
          <Box sx={{ flex: 1 }}><AddButton text={i18n.t("editor:MatrixValuesEditor.s_21")} onClick={() => write(datasetAppendCol(t))} /></Box>
        </Box>
      </Box>
    );
  }

  /* ─ 形态 B：grid（热力图）─ */
  const t = normalizeGridTable(keys.cols ? config[keys.cols] : undefined, keys.rowLabels ? config[keys.rowLabels] : undefined, keys.cells ? config[keys.cells] : undefined);
  const skipEmpty = field.matrixSkipEmpty !== false;
  const write = (next: GridTable) => {
    if (keys.cols) onChange(keys.cols, next.cols);
    if (keys.rowLabels) onChange(keys.rowLabels, next.rowLabels);
    if (keys.cells) onChange(keys.cells, serializeGridCells(next, skipEmpty));
  };
  return (
    <Box sx={{ overflowX: "auto" }}>
      {/* 列头 = X 轴类目（可改可删） */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, mb: 0.25 }}>
        <Head text={field.matrixLabelHeader ?? "Y ＼ X"} sx={{ width: MIN_LABEL, flex: "none" }} />
        {t.cols.map((c, ci) => (
          <Box key={`h${ci}`} sx={{ display: "flex", alignItems: "center", flex: 1, minWidth: MIN_CELL, gap: 0 }}>
            <TextField
              value={c} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }}
              sx={cellSx}
              onChange={(e) => write(gridEditCol(t, ci, e.target.value))}
            />
            <DelButton label={i18n.t(`editor:MatrixValuesEditor.t_22`, { p0: ci + 1 })} onClick={() => write(gridRemoveCol(t, ci))} />
          </Box>
        ))}
        <Box sx={{ width: 22, flex: "none" }} />
      </Box>
      {/* 行：行名 + 各格数值（空格 = 不写这条数据，而不是写 0） */}
      {t.cells.map((row, ri) => (
        <Box key={`gr${ri}`} sx={{ display: "flex", alignItems: "center", gap: 0.25, mb: 0.25 }}>
          <TextField
            value={t.rowLabels[ri] ?? ""} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }}
            sx={{ ...cellSx, width: MIN_LABEL, flex: "none" }}
            onChange={(e) => write(gridEditRowLabel(t, ri, e.target.value))}
          />
          {row.map((v, ci) => (
            <TextField
              key={`gc${ci}`} value={v == null ? "" : String(v)} size="small" fullWidth placeholder="—"
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ ...cellSx, flex: 1, minWidth: MIN_CELL }}
              onChange={(e) => write(gridEditCell(t, ri, ci, e.target.value))}
            />
          ))}
          <DelButton label={i18n.t(`editor:MatrixValuesEditor.t_23`, { p0: ri + 1 })} onClick={() => write(gridRemoveRow(t, ri))} />
        </Box>
      ))}
      <Box sx={{ display: "flex", gap: 0.5 }}>
        <Box sx={{ flex: 1 }}><AddButton text={i18n.t("editor:MatrixValuesEditor.s_24")} onClick={() => write(gridAppendCol(t))} /></Box>
        <Box sx={{ flex: 1 }}><AddButton text={i18n.t("editor:MatrixValuesEditor.s_25")} onClick={() => write(gridAppendRow(t))} /></Box>
      </Box>
    </Box>
  );
}
