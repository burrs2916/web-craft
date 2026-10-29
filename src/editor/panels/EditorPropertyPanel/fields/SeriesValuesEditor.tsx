/**
 * SeriesValuesEditor — 多系列数据集编辑器（ConfigField.type === "series-values"）
 *
 * 用于柱状图属性栏「图表数据」：支持分组 / 堆叠多系列。一次编辑写回三个 config key：
 *   - categories：共享 X 轴类目（所有系列共用同一组类目）
 *   - values：    number[][]（每个元素是一个系列的数值数组，与 categories 等长）
 *   - seriesName：string[]（每个系列一个名字）
 *
 * 与发布端 / 编辑端渲染层完全同源：BarChartRenderer（editor）与 echarts.ts echart-bar 分支
 * 早已支持 values 为 number[][] 的多系列形态；旧单系列配置（values:number[]、seriesName:"x"）
 * 经本编辑器读入时自动归一为 [[...]] / ["x"]，渲染结果与旧形态逐字节一致 —— 老实例零回归。
 *
 * 设计铁律（对齐 CategoryValuesEditor / panel-honesty）：
 *   - 复合控件必须显式列出它写的全部 config key（field.seriesKeys），且每个 key 真被 onChange 写回；
 *   - 纯函数化（normalize* / *Edit / *Append / *RemoveAt / sync*）抽成模块级，契约测试直测，杜绝假控件。
 *   - 数值一律存 number（中间态 -/./空 → 0），保证渲染层 Math.max/map 不踩 NaN（渲染层把 values 当 number[][]）。
 */
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import IconButton from "@mui/material/IconButton";
import Button from "@mui/material/Button";
/* ⚠️ 深路径 import 刻意为之：barrel 具名 import 会执行整个 icons barrel（7000+ 模块，
   node 测试环境 beforeAll 直接超时）。新增图标一律走深路径。 */
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import type { ConfigField } from "../../../../types/editor";
import { fieldSx } from "../../property/sharedStyles";

/** 数值写回：能 parseFloat 就转数字，中间态（空串/负号/小数点）原样保留不丢输入 */
export function parseNumText(text: string): number | string {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed === "-" || trimmed === ".") return text;
  const n = Number(trimmed);
  return Number.isNaN(n) ? text : n;
}

/** 数值落库：中间态一律归 0，保证渲染层 number[][] 语义干净（Math.max/map 不踩 NaN） */
function numOrZero(n: unknown): number {
  if (typeof n === "number" && !Number.isNaN(n)) return n;
  const t = String(n ?? "").trim();
  if (t === "" || t === "-" || t === ".") return 0;
  const v = Number(t);
  return Number.isNaN(v) ? 0 : v;
}

function toArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** 工业五色（与 BarChartRenderer 同源）：picker 默认色反映未自定义时的实际回退色 */
const INDUSTRIAL_COLORS = ["#1089E7", "#F57474", "#56D0E3", "#F8B448", "#8B78F6"];

/**
 * 把 values 归一为 number[][]：
 *   - 已是 number[][]（多系列）→ 每个元素逐项转 number；
 *   - 单系列 number[] 或标量数组 → 包成 [[...]]；
 *   - 空 / 非法 → [[]]（至少保留一个空系列，面板不崩）。
 */
export function normalizeSeriesValues(raw: unknown): number[][] {
  if (Array.isArray(raw) && raw.length > 0 && Array.isArray(raw[0])) {
    return (raw as unknown[][]).map((s) => s.map((n) => numOrZero(n)));
  }
  const flat = Array.isArray(raw) ? (raw as unknown[]).map((n) => numOrZero(n)) : [];
  return [flat];
}

/** 把 seriesName 归一为 string[]，长度补齐到 seriesCount（缺位补「系列N」）。
 *  兼容三种历史写法：string[]（多系列）/ 单字符串（旧单系列 "数据"）/ 空（缺省）。 */
export function normalizeSeriesNames(raw: unknown, seriesCount: number): string[] {
  const arr = Array.isArray(raw)
    ? (raw as unknown[]).map((v) => String(v ?? ""))
    : raw != null && raw !== ""
      ? [String(raw)]
      : [];
  const out: string[] = [];
  for (let i = 0; i < seriesCount; i++) out.push(arr[i] != null && arr[i] !== "" ? arr[i] : `系列${i + 1}`);
  return out;
}

/** 每个系列补齐 / 截断到 catCount 长度（短补 0，长截断）—— 保证「每系列与类目等长」 */
export function syncSeriesToCategories(series: number[][], catCount: number): number[][] {
  return series.map((s) => {
    const copy = s.slice(0, catCount);
    while (copy.length < catCount) copy.push(0);
    return copy;
  });
}

/* ── 分类（共享 X 轴）增删改 ── */
export function categoryEdit(cats: string[], index: number, text: string): string[] {
  const c = cats.slice();
  c[index] = text;
  return c;
}
export function categoryAppend(cats: string[]): string[] {
  return [...cats, ""];
}
export function categoryRemoveAt(cats: string[], index: number): string[] {
  return cats.filter((_, i) => i !== index);
}

/* ── 系列增删改 ── */
export function seriesEditName(names: string[], si: number, text: string): string[] {
  const n = names.slice();
  n[si] = text;
  return n;
}
/** 改某系列某分类位的数值（落库为 number） */
export function seriesEditValue(series: number[][], si: number, ci: number, text: string): number[][] {
  const next = series.map((s) => s.slice());
  if (!next[si]) next[si] = [];
  next[si][ci] = numOrZero(parseNumText(text));
  return next;
}
/** 追加一个新系列（长度 = 类目数）。预填可见样例值（复制首系列，无则 100）：
 *  曾填全 0 —— 0 高度柱子画布上不可见，用户加了系列图却毫无变化（联动断裂感），
 *  2026-10-28 改为预填可见样例，加系列立刻看到第二组彩柱出现，再改成真实值。 */
export function seriesAppend(series: number[][], catCount: number): number[][] {
  const seed = series[0] && series[0].length > 0 ? series[0].slice() : [];
  const padded = seed.slice(0, catCount);
  while (padded.length < catCount) padded.push(100);
  return [...series, padded];
}
export function seriesRemoveAt(series: number[][], si: number): number[][] {
  return series.filter((_, i) => i !== si);
}
/** 改某系列颜色（独立配色，优先于全局 barColor / 工业五色） */
export function seriesEditColor(colors: string[], si: number, color: string): string[] {
  const c = colors.slice();
  c[si] = color;
  return c;
}
/** 颜色数组对齐系列数（短补空串、长截断） */
export function syncColorsToSeries(colors: string[], count: number): string[] {
  const copy = (colors || []).slice(0, count);
  while (copy.length < count) copy.push("");
  return copy;
}

interface SeriesValuesEditorProps {
  field: ConfigField;
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}

export function SeriesValuesEditor({ field, config, onChange }: SeriesValuesEditorProps) {
  const keys = field.seriesKeys ?? { categories: "categories", values: "values", names: "seriesName" };
  const hasColors = Boolean(keys.colors);
  const cats = toArr(config[keys.categories]).map((c) => String(c));
  const series = normalizeSeriesValues(config[keys.values]);
  const names = normalizeSeriesNames(config[keys.names], series.length);
  const colors = keys.colors ? toArr(config[keys.colors]).map((c) => String(c)) : null;
  const catLabel = field.labelsLabel ?? "分类";
  const valLabel = field.valuesLabel ?? "数值";

  /** 三/四 key 写回：写前把每个系列同步到当前类目长度（保证等长）；colors 仅在声明时写回 */
  const write = (nextCats: string[], nextSeries: number[][], nextNames: string[], nextColors?: string[]) => {
    const synced = syncSeriesToCategories(nextSeries, nextCats.length);
    onChange(keys.categories, nextCats);
    onChange(keys.values, synced);
    onChange(keys.names, nextNames);
    if (keys.colors) {
      const cs = nextColors != null ? nextColors : colors ?? [];
      onChange(keys.colors, syncColorsToSeries(cs, synced.length));
    }
  };

  return (
    <Box>
      {/* ── 分类（共享 X 轴类目）── */}
      <Typography sx={{ fontSize: 10, color: "text.secondary", fontWeight: 600, mb: 0.25, mt: 0.25 }}>
        X 轴类目（横）
      </Typography>
      {cats.map((cat, ci) => (
        <Box key={`cat-${ci}`} sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
          <TextField
            value={cat}
            size="small"
            fullWidth
            placeholder={catLabel}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{ ...fieldSx, flex: 1, "& .MuiInputBase-input": { fontSize: 10.5 } }}
            onChange={(e) => write(categoryEdit(cats, ci, e.target.value), series, names, colors ?? [])}
          />
          <IconButton
            size="small"
            onClick={() => write(categoryRemoveAt(cats, ci), series, names, colors ?? [])}
            sx={{ width: 26, height: 26, flexShrink: 0, color: "text.disabled", "&:hover": { color: "error.main" } }}
            aria-label={`删除第 ${ci + 1} 个分类`}
          >
            <DeleteOutlineOutlinedIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Box>
      ))}
      <Button
        size="small"
        fullWidth
        startIcon={<AddIcon sx={{ fontSize: 14 }} />}
        onClick={() => write(categoryAppend(cats), series, names, colors ?? [])}
        sx={{
          mb: 0.75, py: 0.3, fontSize: 10.5, color: "text.secondary",
          border: "1px dashed", borderColor: "divider", borderRadius: 1,
          "&:hover": { borderColor: "primary.main", color: "primary.main" },
        }}
      >
        添加分类
      </Button>

      {/* ── 系列 ── */}
      <Typography sx={{ fontSize: 10, color: "text.secondary", fontWeight: 600, mb: 0.25 }}>
        数据系列（{series.length}）· 一个系列 = 图例里的一项（一组同色柱子）
      </Typography>
      {series.map((data, si) => (
        <Box
          key={`s-${si}`}
          sx={{
            border: "1px solid", borderColor: "divider", borderRadius: 1,
            p: 0.75, mb: 0.75, bgcolor: "action.hover",
          }}
        >
          {/* 系列名 + 删除系列 */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
            <TextField
              value={names[si] != null ? String(names[si]) : ""}
              size="small"
              fullWidth
              placeholder="系列名（图例里显示）"
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ ...fieldSx, flex: 1, "& .MuiInputBase-input": { fontSize: 10.5 } }}
              onChange={(e) => write(cats, series, seriesEditName(names, si, e.target.value), colors ?? [])}
            />
            {hasColors && (
              <Box
                sx={{
                  position: "relative", width: 22, height: 22, borderRadius: 0.5,
                  border: 1, borderColor: "divider", overflow: "hidden", flexShrink: 0, cursor: "pointer",
                }}
                title="系列颜色（优先于全局柱体颜色 / 工业五色）"
              >
                <input
                  type="color"
                  value={(colors ?? [])[si] ? (colors ?? [])[si] : INDUSTRIAL_COLORS[si % INDUSTRIAL_COLORS.length]}
                  onInput={(e) => write(cats, series, names, seriesEditColor(colors ?? [], si, (e.target as HTMLInputElement).value))}
                  onChange={(e) => write(cats, series, names, seriesEditColor(colors ?? [], si, e.target.value))}
                  style={{ width: 32, height: 32, border: "none", padding: 0, background: "none", cursor: "pointer", marginLeft: -5, marginTop: -5 }}
                />
              </Box>
            )}
            <IconButton
              size="small"
              onClick={() => write(cats, seriesRemoveAt(series, si), names, colors ?? [])}
              sx={{ width: 26, height: 26, flexShrink: 0, color: "text.disabled", "&:hover": { color: "error.main" } }}
              aria-label={`删除第 ${si + 1} 个系列`}
            >
              <DeleteOutlineOutlinedIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Box>

          {/* 列头：分类 / 数值 */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.25, pl: 0.25 }}>
            <Typography sx={{ fontSize: 9.5, color: "text.secondary", width: "42%", fontWeight: 500 }}>
              {catLabel}
            </Typography>
            <Typography sx={{ fontSize: 9.5, color: "text.secondary", flex: 1, fontWeight: 500 }}>
              {valLabel}
            </Typography>
            <Box sx={{ width: 26, flexShrink: 0 }} />
          </Box>

          {/* 该系列每分类的数值（与共享类目一一对应） */}
          {cats.map((cat, ci) => (
            <Box key={`s-${si}-c-${ci}`} sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.4 }}>
              <Typography
                sx={{
                  fontSize: 9.5, color: "text.secondary", width: "42%", flex: "none",
                  whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                }}
                title={cat}
              >
                {cat || `类目${ci + 1}`}
              </Typography>
              <TextField
                value={data[ci] != null ? String(data[ci]) : ""}
                size="small"
                fullWidth
                placeholder="0"
                slotProps={{ inputLabel: { shrink: true } }}
                sx={{
                  ...fieldSx, flex: 1,
                  "& .MuiInputBase-input": { fontSize: 10.5 },
                }}
                onChange={(e) => write(cats, seriesEditValue(series, si, ci, e.target.value), names, colors ?? [])}
              />
              <Box sx={{ width: 26, flexShrink: 0 }} />
            </Box>
          ))}
        </Box>
      ))}
      <Button
        size="small"
        fullWidth
        startIcon={<AddIcon sx={{ fontSize: 14 }} />}
        onClick={() => write(cats, seriesAppend(series, cats.length), names, colors ?? [])}
        sx={{
          py: 0.35, fontSize: 10.5, color: "text.secondary",
          border: "1px dashed", borderColor: "divider", borderRadius: 1,
          "&:hover": { borderColor: "primary.main", color: "primary.main" },
        }}
      >
        添加系列
      </Button>
    </Box>
  );
}
