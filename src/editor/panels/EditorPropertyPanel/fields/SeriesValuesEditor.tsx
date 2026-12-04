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
import i18n from "../../../../core/i18n";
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
import { SERIES_PALETTE, resolveSeriesColor } from "../../../chart/chartPalettes";
import { toColorInput } from "./CategoryValuesEditor";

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

/**
 * 色块缺省色（2026-10-30 诚实化）：以前这里写死工业五色（柱状图那套），于是折线图出现
 * 「色块是蓝的、画布是另一个颜色」—— 折线的真实回落根本不是这张表。现在色块显示的值
 * 就是渲染器真正会用的那个色：系列自己写的色 > 全局色（colorGlobalKey）> 该图声明的回落色板
 * （colorFallbacks，未声明则沿用柱状图工业五色 = 老行为）。
 * 判据与两端渲染共用 chartPalettes.resolveSeriesColor，三方一致性由
 * `codegen/__test__/echart-series-colors.test.ts` 逐图核对。
 */
export function seriesSwatchColor(
  colors: unknown, index: number, globalColor: string, palette: readonly string[],
): string {
  return resolveSeriesColor(colors, index, globalColor, palette);
}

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
  for (let i = 0; i < seriesCount; i++) out.push(arr[i] != null && arr[i] !== "" ? arr[i] : i18n.t(`editor:SeriesValuesEditor.t_1`, { p0: i + 1 }));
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

/** 删掉数组的某一个下标（其余整体左移）—— 平行数组共用的唯一删除口径 */
function removeAt<T>(arr: T[], index: number): T[] {
  return arr.filter((_, i) => i !== index);
}

/**
 * 删除系列：values / names / colors 是「同一张表的三列」，必须删同一个下标。
 *
 * 2026-10-30 修「面板设置的系列颜色与编辑预览对不上」的真实触发路径（三方对拍在 11 个静态场景
 * 全部逐字相同，错位只可能来自写回侧；实测点击「删除第 1 个系列」抓到）：旧实现只删了 values，
 * names 与 colors 原样写回 → 幸存的那条线顶着**被删系列**的名字与颜色
 * （数据是「去年」、图例写「今年」、线画成红色），且 names 还会残留成比系列多一项。
 * 颜色先按「删前的系列数」补齐/截断再删下标，结果长度恒等于新的系列数。
 */
export function seriesRemoveParallel(
  series: number[][], names: unknown, colors: unknown[] | null | undefined, si: number,
): { series: number[][]; names: string[]; colors: string[] | null } {
  const count = series.length;
  return {
    series: seriesRemoveAt(series, si),
    names: removeAt(normalizeSeriesNames(names, count), si),
    colors: colors != null ? removeAt(syncColorsToSeries(colors, count), si) : null,
  };
}

/**
 * 删除类目：类目与**每一个系列行**都删同一个下标。
 *
 * 旧实现只删类目，长度差交给 write() 里的 `syncSeriesToCategories`（= `slice(0, n)` 尾部截断）：
 * 删掉「Mon」后「Tue」拿到的仍是 Mon 的数值，整条曲线静默错位一格、末位数值被吃掉。
 * 颜色错位用户看得见，数据错位看不见 —— 后者更严重，必须按了下标删。
 * `syncSeriesToCategories` 仍然保留原职责（把「短于类目」的行补 0），两者互补不冲突。
 */
export function categoryRemoveParallel(
  cats: string[], series: number[][], ci: number,
): { cats: string[]; series: number[][] } {
  return { cats: categoryRemoveAt(cats, ci), series: series.map((s) => removeAt(s, ci)) };
}
/**
 * 改某系列颜色（独立配色，优先于全局色 barColor/lineColor 与回落色板）。
 * ⚠ 必须先补齐再写位：对空数组直接 `c[1] = "#fff"` 造出的是**稀疏数组**，存进 JSON 就是
 * `[null,"#fff"]` —— 渲染端老实现 `map(String)` 把那个洞读成颜色字符串 "null"，非空即被当成
 * 合法颜色，第 1 个系列在画布与发布页双双变黑，而面板色块显示的是色板色
 * （2026-10-30 用户报「设置的颜色和编辑预览无法对应」的根因之一）。
 */
export function seriesEditColor(colors: string[], si: number, color: string): string[] {
  const c = syncColorsToSeries(colors, Math.max(Array.isArray(colors) ? colors.length : 0, si + 1));
  c[si] = color;
  return c;
}
/**
 * 颜色数组对齐系列数：短补空串、长截断，并把洞 / null 归一成空串。
 * 空串是这套配色唯一的「没写」记号 —— 渲染端与发布端都按「空 = 走下一级回落」处理。
 */
export function syncColorsToSeries(colors: unknown, count: number): string[] {
  const src = Array.isArray(colors) ? (colors as unknown[]) : [];
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const c = src[i];
    out.push(c == null ? "" : String(c));
  }
  return out;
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
  const colors = keys.colors ? syncColorsToSeries(config[keys.colors], series.length) : null;
  // 色块缺省色 = 该图两端真正生效的那张回落表（注册侧声明 colorFallbacks）+ 全局色键（colorGlobalKey）。
  // 未声明的两项按柱状图口径兜底：工业五色 + 无全局色 → 与 2026-10-30 之前的显示完全一致。
  const palette = field.colorFallbacks && field.colorFallbacks.length ? field.colorFallbacks : SERIES_PALETTE;
  const globalColor = field.colorGlobalKey ? String(config[field.colorGlobalKey] ?? "") : "";
  const catLabel = field.labelsLabel ?? i18n.t("editor:SeriesValuesEditor.s_2");
  const valLabel = field.valuesLabel ?? i18n.t("editor:SeriesValuesEditor.s_3");

  /** 三/四 key 写回：写前把每个系列同步到当前类目长度（保证等长）；colors 仅在声明时写回 */
  const write = (nextCats: string[], nextSeries: number[][], nextNames: string[], nextColors?: string[] | null) => {
    const synced = syncSeriesToCategories(nextSeries, nextCats.length);
    onChange(keys.categories, nextCats);
    onChange(keys.values, synced);
    // names 恒等于系列数：加系列补「系列N」（与两端渲染器的无名兜底同一个串 → 画面零变化），
    // 删系列/历史残留的多余尾巴一并截掉，不留「names 比 values 长」这种必然错位的形态。
    onChange(keys.names, normalizeSeriesNames(nextNames, synced.length));
    if (keys.colors) {
      const cs = nextColors != null ? nextColors : colors ?? [];
      onChange(keys.colors, syncColorsToSeries(cs, synced.length));
    }
  };

  return (
    <Box>
      {/* ── 分类（共享 X 轴类目）── */}
      <Typography sx={{ fontSize: 10, color: "text.secondary", fontWeight: 600, mb: 0.25, mt: 0.25 }}>
        {i18n.t(`editor:SeriesValuesEditor.t_11`)}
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
            onClick={() => { const nx = categoryRemoveParallel(cats, series, ci); write(nx.cats, nx.series, names, colors); }}
            sx={{ width: 26, height: 26, flexShrink: 0, color: "text.disabled", "&:hover": { color: "error.main" } }}
            aria-label={i18n.t(`editor:SeriesValuesEditor.t_4`, { p0: ci + 1 })}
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
        {i18n.t(`editor:SeriesValuesEditor.t_12`)}
      </Button>

      {/* ── 系列 ── */}
      <Typography sx={{ fontSize: 10, color: "text.secondary", fontWeight: 600, mb: 0.25 }}>
        {i18n.t(`editor:SeriesValuesEditor.t_13`, { p0: series.length })}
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
              placeholder={i18n.t("editor:SeriesValuesEditor.s_5")}
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ ...fieldSx, flex: 1, "& .MuiInputBase-input": { fontSize: 10.5 } }}
              onChange={(e) => write(cats, series, seriesEditName(names, si, e.target.value), colors ?? [])}
            />
            {hasColors && (() => {
              // 色块显示的就是「这个系列实际会拿到的颜色」（同一个 resolveSeriesColor 判据），
              // 非 #rrggbb 写法（"red" / "rgba(...)"）色块无法回显 → title 里说实话，不再假称色板色。
              const own = colors ? colors[si] : "";
              const effective = seriesSwatchColor(colors ?? [], si, globalColor, palette);
              const shown = toColorInput(own || effective, palette[si % palette.length]!);
              return (
                <Box
                  sx={{
                    position: "relative", width: 22, height: 22, borderRadius: 0.5,
                    border: 1, borderColor: "divider", overflow: "hidden", flexShrink: 0, cursor: "pointer",
                  }}
                  title={
                    own && shown.lossy
                      ? i18n.t(`editor:SeriesValuesEditor.t_6`, { p0: own })
                      : (own ? i18n.t("editor:SeriesValuesEditor.s_8") : i18n.t(`editor:SeriesValuesEditor.t_7`, { p0: effective }))
                  }
                >
                  <input
                    type="color"
                    value={shown.value}
                    onInput={(e) => write(cats, series, names, seriesEditColor(colors ?? [], si, (e.target as HTMLInputElement).value))}
                    onChange={(e) => write(cats, series, names, seriesEditColor(colors ?? [], si, e.target.value))}
                    style={{ width: 32, height: 32, border: "none", padding: 0, background: "none", cursor: "pointer", marginLeft: -5, marginTop: -5 }}
                  />
                </Box>
              );
            })()}
            <IconButton
              size="small"
              onClick={() => { const nx = seriesRemoveParallel(series, names, hasColors ? colors : null, si); write(cats, nx.series, nx.names, nx.colors); }}
              sx={{ width: 26, height: 26, flexShrink: 0, color: "text.disabled", "&:hover": { color: "error.main" } }}
              aria-label={i18n.t(`editor:SeriesValuesEditor.t_9`, { p0: si + 1 })}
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
                {cat || i18n.t(`editor:SeriesValuesEditor.t_10`, { p0: ci + 1 })}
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
        {i18n.t(`editor:SeriesValuesEditor.t_14`)}
      </Button>
    </Box>
  );
}
