/**
 * DatasetTransformEditor — 数据集折线图「数据转换步骤」结构化编辑器
 * （ConfigField.type === "dataset-transform"，2026-10-30 图表组数据区去 JSON 化的最后一箱）
 *
 * 为什么现在才表单化：上一轮挂账的理由是「各档 config 形态不同，表单化只能覆盖一档 = 半套假控件」。
 * 本轮实测 ECharts 6.1 的 dataset transform 注册档只有 filter / sort 两种
 * （lib/component/transform/install.js，snapshot 档并不存在）—— 两档全部可表达，做成整套而不是半套：
 *   · 过滤行：列 + 条件（等于 / 不等于 / 大于 / 大于等于 / 小于 / 小于等于 / 正则）+ 值；
 *   · 排序行：列 + 升序 / 降序；
 *   · 多步骤按顺序生效，先筛后挑顺序自己调。
 *
 * 三条铁律（沿用 MatrixValuesEditor 模具）：
 *   1. **存储结构与 ECharts 原生一字不变**：写回 `[{type:"filter"|"sort", config:{…}}]`，
 *      「等于」用 `{dimension, value}`、「序比较」用 `{dimension, ">": …}`（与手写 JSON 互通）；
 *      消费端是两端孪生（chartDatasetTransform.ts ↔ codegen 运行时），本编辑器不碰渲染层；
 *   2. **表达不了的条目不许被悄悄吃掉**：历史 JSON 里的组合条件 / parser / lookup 等条目
 *      原样保留（passthrough）并亮「进阶写法 · 已原样透传」徽章 —— 它们还在的一天，
 *      两端就按旧透传行为走一天（面板不撒谎）；
 *   3. **纯函数化**：normalize / edit / serialize 模块级导出，契约测试直测行为不读源码。
 */
import i18n from "../../../../core/i18n";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import IconButton from "@mui/material/IconButton";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
/* ⚠ 深路径 import 刻意为之（见 MatrixValuesEditor 同款注释）：新增图标一律走深路径 */
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import ArrowUpwardOutlinedIcon from "@mui/icons-material/ArrowUpwardOutlined";
import ArrowDownwardOutlinedIcon from "@mui/icons-material/ArrowDownwardOutlined";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import SortByAlphaIcon from "@mui/icons-material/SortByAlpha";
import type { ConfigField } from "../../../../types/editor";
import {
  normalizeTransformItems, splitDatasetSource,
  DATASET_FILTER_OP_PRESETS, DATASET_FILTER_OP_KEYS,
} from "../../../renderers/echarts/chartDatasetTransform";
import type { DatasetFilterOp } from "../../../renderers/echarts/chartDatasetTransform";

/* ───────────────────────── 值形态（编辑器内部行模型） ───────────────────────── */

export interface TransformRow {
  /** 表单可表达的步骤；null = 进阶条目（原样透传，不可编辑只可删） */
  step:
    | { kind: "filter"; dimension: string | number; op: DatasetFilterOp; valueText: string }
    | { kind: "sort"; dimension: string | number; order: "asc" | "desc" }
    | null;
  /** 透传条目保留的原始对象（step 为 null 时有值） */
  raw?: unknown;
}

const ORDER_KEYS = ["gt", "gte", "lt", "lte"] as const;

function isOrderOp(op: DatasetFilterOp): boolean {
  return (ORDER_KEYS as readonly string[]).includes(op);
}

/** 单条 ECharts 原生条目 → 编辑行（表达不了 → 透传行） */
export function itemToRow(item: unknown): TransformRow {
  if (item == null || typeof item !== "object" || Array.isArray(item)) return { step: null, raw: item };
  const rec = item as Record<string, unknown>;
  const type = typeof rec.type === "string" ? String(rec.type).replace(/^echarts:/, "") : "";
  const cf = rec.config;
  if ((type !== "filter" && type !== "sort") || cf == null || typeof cf !== "object" || Array.isArray(cf)) {
    return { step: null, raw: item };
  }
  const conf = cf as Record<string, unknown>;
  const dim = conf.dimension;
  if (typeof dim !== "string" && typeof dim !== "number") return { step: null, raw: item };
  if (type === "sort") {
    const ks = Object.keys(conf);
    if (ks.some((k) => k !== "dimension" && k !== "order")) return { step: null, raw: item };
    if (conf.order !== "asc" && conf.order !== "desc") return { step: null, raw: item };
    return { step: { kind: "sort", dimension: dim, order: conf.order } };
  }
  if (Object.keys(conf).some((k) => k !== "dimension" && k !== "parser" && k !== "and" && k !== "or" && k !== "not" && !DATASET_FILTER_OP_KEYS_REVERSE[k])) {
    return { step: null, raw: item };
  }
  let op: DatasetFilterOp | null = null;
  let valueText = "";
  for (const k of Object.keys(conf)) {
    const mapped = DATASET_FILTER_OP_KEYS_REVERSE[k];
    if (!mapped) continue;
    if (op !== null) return { step: null, raw: item };
    op = mapped;
    valueText = conf[k] == null ? "" : String(conf[k]);
  }
  if (op === null) return { step: null, raw: item };
  if (Object.keys(conf).some((k) => k !== "dimension" && k !== "parser" && !DATASET_FILTER_OP_KEYS_REVERSE[k])) {
    return { step: null, raw: item };
  }
  return { step: { kind: "filter", dimension: dim, op, valueText } };
}

/** 反查表：config 键 → 档位（DATASET_FILTER_OP_KEYS 的镜像，构建一次） */
const DATASET_FILTER_OP_KEYS_REVERSE: Partial<Record<string, DatasetFilterOp>> = (() => {
  const out: Partial<Record<string, DatasetFilterOp>> = {};
  for (const [op, key] of Object.entries(DATASET_FILTER_OP_KEYS)) out[key] = op as DatasetFilterOp;
  return out;
})();

/** 编辑行 → ECharts 原生条目（透传行原样返回） */
export function rowToItem(row: TransformRow): unknown {
  if (!row.step) return row.raw ?? { type: "unknown", config: {} };
  const st = row.step;
  if (st.kind === "sort") return { type: "sort", config: { dimension: st.dimension, order: st.order } };
  const value = isOrderOp(st.op) ? toNumOrText(st.valueText) : st.valueText;
  return { type: "filter", config: { dimension: st.dimension, [DATASET_FILTER_OP_KEYS[st.op]]: value } };
}

/** 序比较的右值按数值落库（ECharts 该档 rval 必须是数；写成串在旧版会直接 throw） */
function toNumOrText(t: string): number | string {
  const trimmed = t.trim();
  if (trimmed === "") return NaN as unknown as number;
  const n = Number(trimmed);
  return isNaN(n) ? t : n;
}

/** 存值 → 编辑行列表（数组 / JSON 串 / 解析失败各有归法，绝不清空用户数据） */
export function rowsFromValue(raw: unknown): { rows: TransformRow[]; unparseable: boolean } {
  if (raw == null || raw === "") return { rows: [], unparseable: false };
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) return { rows: p.map(itemToRow), unparseable: false };
      return { rows: [{ step: null, raw }], unparseable: false };
    } catch {
      return { rows: [{ step: null, raw }], unparseable: true };
    }
  }
  if (Array.isArray(raw)) return { rows: raw.map(itemToRow), unparseable: false };
  return { rows: [{ step: null, raw }], unparseable: false };
}

/* ─────────────── 列选项（与两端消费端同一表头判据，不另抄一份） ─────────────── */

export interface DimensionOption {
  /** select 用的字符串编码值（`s:` 列名 / `i:` 下标）—— MUI Select 的 value 必须是字符串 */
  code: string;
  label: string;
  dimension: string | number;
}

/** datasetSource 当前有哪些列可挑：有表头给列名，没表头给「第N列」下标 */
export function dimensionOptions(rawSource: unknown): DimensionOption[] {
  let source: unknown[] = [];
  const norm = normalizeTransformItems(rawSource);
  if (norm.parsed && norm.items) source = norm.items;
  else if (Array.isArray(rawSource)) source = rawSource as unknown[];
  if (!source.length) return [];
  const { header, rows } = splitDatasetSource(source);
  if (header) {
    return header.map((h) => ({ code: `s:${h}`, label: i18n.t(`editor:DatasetTransformEditor.t_1`, { p0: h }), dimension: String(h) }));
  }
  let colCount = 0;
  for (const r of rows) if (Array.isArray(r)) colCount = Math.max(colCount, r.length);
  if (!colCount && rows.length && rows.every((r) => typeof r === "number")) colCount = 1;
  const out: DimensionOption[] = [];
  for (let i = 0; i < colCount; i++) out.push({ code: `i:${i}`, label: i18n.t(`editor:DatasetTransformEditor.t_2`, { p0: i + 1 }), dimension: i });
  return out;
}

/** 已存 dimension（名或下标）→ select 编码值；对不上现有列时也给出可显示的 code（UI 亮幽灵项，不丢原值） */
export function encodeDimension(dimension: string | number, options: DimensionOption[]): string {
  for (const o of options) {
    if (o.dimension === dimension) return o.code;
  }
  if (typeof dimension === "number") return `i:${dimension}`;
  return `s:${String(dimension)}`;
}

export function decodeDimension(code: string, options: DimensionOption[]): string | number {
  for (const o of options) if (o.code === code) return o.dimension;
  if (code.startsWith("i:")) return Number(code.slice(2)) || 0;
  return code.startsWith("s:") ? code.slice(2) : code;
}

/* ───────────────────────── 编辑动作（纯函数，契约锁直测） ───────────────────────── */

export function rowsAddFilter(rows: TransformRow[], options: DimensionOption[]): TransformRow[] {
  const dim = options.length ? options[0].dimension : 0;
  return [...rows, { step: { kind: "filter", dimension: dim, op: "eq" as DatasetFilterOp, valueText: "" } }];
}
export function rowsAddSort(rows: TransformRow[], options: DimensionOption[]): TransformRow[] {
  const dim = options.length ? options[0].dimension : 0;
  return [...rows, { step: { kind: "sort", dimension: dim, order: "asc" as const } }];
}
export function rowsRemove(rows: TransformRow[], idx: number): TransformRow[] {
  return rows.filter((_, i) => i !== idx);
}
export function rowsMove(rows: TransformRow[], idx: number, dir: -1 | 1): TransformRow[] {
  const to = idx + dir;
  if (to < 0 || to >= rows.length) return rows;
  const next = rows.slice();
  const tmp = next[idx]!;
  next[idx] = next[to]!;
  next[to] = tmp;
  return next;
}
export function rowsEdit(rows: TransformRow[], idx: number, patch: Partial<Extract<TransformRow["step"], { kind: "filter" }>> & Partial<Extract<TransformRow["step"], { kind: "sort" }>>): TransformRow[] {
  const row = rows[idx];
  if (!row || !row.step) return rows;
  return rows.map((r, i) => (i === idx ? { ...r, step: { ...r.step!, ...patch } as TransformRow["step"] } : r));
}

/** 行模型 → 写回值（全空 = undefined，cfg 里干脆没这个键 = 出厂形态） */
export function serializeRows(rows: TransformRow[]): unknown {
  if (!rows.length) return undefined;
  return rows.map(rowToItem);
}

/* ───────────────────────── 组件 ───────────────────────── */

interface DatasetTransformEditorProps {
  field: ConfigField;
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}

const selSx = { minWidth: 0, "& .MuiSelect-select": { fontSize: 11, py: 0.5 } } as const;

export function DatasetTransformEditor({ field, config, onChange }: DatasetTransformEditorProps) {
  const { rows, unparseable } = rowsFromValue(config[field.key]);
  const options = dimensionOptions(config.datasetSource);
  const hasPassthrough = rows.some((r) => !r.step);

  const write = (next: TransformRow[]) => onChange(field.key, serializeRows(next));

  return (
    <Box sx={{ display: "grid", gap: 0.75 }}>
      <Typography sx={{ fontSize: 10, color: "text.secondary", lineHeight: 1.4 }}>
        {rows.length
          ? i18n.t("editor:DatasetTransformEditor.s_3")
          : i18n.t("editor:DatasetTransformEditor.s_4")}
      </Typography>

      {unparseable && (
        <Typography sx={{ fontSize: 10, color: "warning.main" }}>
          {i18n.t(`editor:DatasetTransformEditor.t_24`)}
        </Typography>
      )}
      {!options.length && (
        <Typography sx={{ fontSize: 10, color: "text.secondary" }}>
          {i18n.t(`editor:DatasetTransformEditor.t_25`)}
        </Typography>
      )}

      {rows.map((row, idx) => {
        if (!row.step) {
          const t = (row.raw as Record<string, unknown> | null | undefined)?.type;
          return (
            <Box key={idx} sx={{ border: "1px solid rgba(255,170,60,0.4)", borderRadius: 1, px: 0.75, py: 0.5 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                <Chip size="small" label={i18n.t("editor:DatasetTransformEditor.s_5")} color="warning" sx={{ height: 18, fontSize: 10 }} />
                <Typography sx={{ fontSize: 10, color: "text.secondary", flex: 1 }} noWrap>
                  {typeof t === "string" ? t: i18n.t("editor:DatasetTransformEditor.t_6")}
                </Typography>
                <IconButton size="small" onClick={() => write(rowsRemove(rows, idx))} title={i18n.t("editor:DatasetTransformEditor.s_7")}>
                  <DeleteOutlineOutlinedIcon sx={{ fontSize: 13 }} />
                </IconButton>
              </Box>
              <Typography sx={{ fontSize: 9, color: "text.secondary", mt: 0.25 }}>
                {i18n.t(`editor:DatasetTransformEditor.t_26`)}
              </Typography>
            </Box>
          );
        }
        const st = row.step;
        const dimCode = encodeDimension(st.dimension, options) ?? `s:${String(st.dimension)}`;
        const dimInOpts = options.some((o) => o.code === dimCode);
        return (
          <Box key={idx} sx={{ border: "1px solid rgba(255,255,255,0.14)", borderRadius: 1, px: 0.75, py: 0.6, borderColor: "divider" }}>
            <Box sx={{ display: "flex", alignItems: "center" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
                {st.kind === "filter"
                  ? <FilterAltOutlinedIcon sx={{ fontSize: 13, color: "primary.main" }} />
                  : <SortByAlphaIcon sx={{ fontSize: 13, color: "primary.main" }} />}
                <Typography sx={{ fontSize: 10, fontWeight: 600 }}>{st.kind === "filter" ? i18n.t("editor:DatasetTransformEditor.s_8") : i18n.t("editor:DatasetTransformEditor.s_9")}</Typography>
                <Box sx={{ flex: 1 }} />
                <IconButton size="small" disabled={idx === 0} onClick={() => write(rowsMove(rows, idx, -1))} title={i18n.t("editor:DatasetTransformEditor.s_10")}>
                  <ArrowUpwardOutlinedIcon sx={{ fontSize: 13 }} />
                </IconButton>
                <IconButton size="small" disabled={idx === rows.length - 1} onClick={() => write(rowsMove(rows, idx, 1))} title={i18n.t("editor:DatasetTransformEditor.s_11")}>
                  <ArrowDownwardOutlinedIcon sx={{ fontSize: 13 }} />
                </IconButton>
                <IconButton size="small" onClick={() => write(rowsRemove(rows, idx))} title={i18n.t("editor:DatasetTransformEditor.s_12")}>
                  <DeleteOutlineOutlinedIcon sx={{ fontSize: 13 }} />
                </IconButton>
              </Box>
              <Box sx={{ display: "flex", gap: 0.5, alignItems: "center", flexWrap: "wrap" }}>
                {options.length ? (
                  <Select
                    size="small"
                    sx={selSx}
                    value={dimCode}
                    onChange={(e) => write(rowsEdit(rows, idx, { dimension: decodeDimension(e.target.value, options) }))}
                  >
                    {!dimInOpts && (
                      <MenuItem value={dimCode} sx={{ fontSize: 11 }}>
                        {typeof st.dimension === "number"
                          ? i18n.t(`editor:DatasetTransformEditor.t_13`, { p0: st.dimension + 1 })
                          : i18n.t(`editor:DatasetTransformEditor.t_14`, { p0: String(st.dimension) })}
                      </MenuItem>
                    )}
                    {options.map((o) => (
                      <MenuItem key={o.code} value={o.code} sx={{ fontSize: 11 }}>{o.label}</MenuItem>
                    ))}
                  </Select>
                ) : (
                  <TextField
                    size="small"
                    sx={selSx}
                    value={String(st.dimension)}
                    onChange={(e) => write(rowsEdit(rows, idx, { dimension: e.target.value }))}
                    placeholder={i18n.t("editor:DatasetTransformEditor.s_15")}
                  />
                )}
                {st.kind === "filter" ? (
                  <>
                    <Select
                      size="small"
                      sx={{ ...selSx, minWidth: 88 }}
                      value={st.op}
                      onChange={(e) => write(rowsEdit(rows, idx, { op: e.target.value as DatasetFilterOp }))}
                    >
                      {DATASET_FILTER_OP_PRESETS.map((o) => (
                        <MenuItem key={o.value} value={o.value} sx={{ fontSize: 11 }}>{o.label}</MenuItem>
                      ))}
                    </Select>
                    <TextField
                      size="small"
                      sx={{ ...selSx, flex: 1, minWidth: 60 }}
                      value={st.valueText}
                      onChange={(e) => write(rowsEdit(rows, idx, { valueText: e.target.value }))}
                      placeholder={st.op === "reg" ? i18n.t("editor:DatasetTransformEditor.s_16") : i18n.t("editor:DatasetTransformEditor.s_17")}
                    />
                  </>
                ) : (
                  <Select
                    size="small"
                    sx={{ ...selSx, minWidth: 88 }}
                    value={st.order}
                    onChange={(e) => write(rowsEdit(rows, idx, { order: e.target.value as "asc" | "desc" }))}
                  >
                    <MenuItem value="asc" sx={{ fontSize: 11 }}>{i18n.t("editor:DatasetTransformEditor.s_18")}</MenuItem>
                    <MenuItem value="desc" sx={{ fontSize: 11 }}>{i18n.t("editor:DatasetTransformEditor.s_19")}</MenuItem>
                  </Select>
                )}
              </Box>
              {st.kind === "filter" && isOrderOp(st.op) && st.valueText.trim() !== "" && isNaN(Number(st.valueText)) && (
                <Typography sx={{ fontSize: 9, color: "warning.main", mt: 0.4 }}>
                  {i18n.t(`editor:DatasetTransformEditor.t_27`, { p0: st.op === "gt" ? i18n.t("editor:DatasetTransformEditor.s_20") : st.op === "gte" ? i18n.t("editor:DatasetTransformEditor.s_21") : st.op === "lt" ? i18n.t("editor:DatasetTransformEditor.s_22") : i18n.t("editor:DatasetTransformEditor.s_23") })}
                </Typography>
              )}
            </Box>
          </Box>
        );
      })}

      {hasPassthrough && (
        <Typography sx={{ fontSize: 9, color: "text.secondary" }}>
          {i18n.t(`editor:DatasetTransformEditor.t_28`)}
        </Typography>
      )}

      <Box sx={{ display: "flex", gap: 0.5 }}>
        <Button size="small" variant="outlined" startIcon={<AddIcon sx={{ fontSize: 14 }} />} onClick={() => write(rowsAddFilter(rows, options))} sx={{ fontSize: 10, py: 0.1, borderColor: "divider" }}>
          {i18n.t(`editor:DatasetTransformEditor.t_29`)}
        </Button>
        <Button size="small" variant="outlined" startIcon={<AddIcon sx={{ fontSize: 14 }} />} onClick={() => write(rowsAddSort(rows, options))} sx={{ fontSize: 10, py: 0.1, borderColor: "divider" }}>
          {i18n.t(`editor:DatasetTransformEditor.t_30`)}
        </Button>
      </Box>
    </Box>
  );
}

export default DatasetTransformEditor;
