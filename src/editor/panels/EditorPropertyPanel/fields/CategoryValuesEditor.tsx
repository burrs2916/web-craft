/**
 * CategoryValuesEditor — 类目/数值成对编辑器（ConfigField.type === "category-values"）
 *
 * 用于替代柱状图属性栏的「分类数据 / 数值数据」两个 JSON 文本框（2026-10-26 用户拍板：
 * JSON 格式非开发人员看不懂）。每行 = 分类输入框 + 数值输入框 + 删除钮，底部添加钮。
 *
 * 存储结构不变：仍是两个平行数组（categories / values，pairKeys 可配），只是编辑 UI 成对化 ——
 * 发布端 codegen 烘 configJson 与老实例逐字节一致（同配置下零漂移）。
 *
 * 长度不齐兼容：用户历史 JSON 手写可能两数组长度不同，按 max(len) 成对展示，
 * 任何写回都把两数组补齐等长（缺位 ""），杜绝「改一行悄悄吞掉另一数组末位」。
 * 成对逻辑抽成模块级纯函数（pairNormalize/pairEdit/pairRemoveAt/pairAppend），契约测试直测。
 *
 * ── 逐数据项配色（2026-10-30 · 饼图 / 漏斗图补齐柱状图同款能力）────────────────
 * 声明 `pairKeys.colors` 时多出一列色块：一行一个颜色，写回与类目等长的第三个平行数组。
 * 为什么放在这个编辑器里而不是「视觉样式」组的某个输入框：颜色是**跟着数据项走的**，
 * 只有和「名称 / 数值」同一行才编辑得动 —— 分成两处就要用户自己数下标；而饼图扇区、
 * 漏斗阶段本来就是「一类别一色」的读图习惯。
 * 三条硬约束（与柱状图 seriesColors 定稿口径一致）：
 *  ① 没声明 colors → 一个键都不写、面板一列都不多（其余用本编辑器的图零变化）；
 *  ② 色块显示的是「这一项实际会拿到的颜色」（逐项色 > 全局色 > 调色板回落），面板不许撒谎；
 *  ③ 任何写回三个数组都同步等长，删一行三个数组一起删，杜绝错位。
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

/** 数值写回：能 parseFloat 就转数字（保持值数组语义），中间态（空串/负号）原样保留不丢输入 */
export function parseNumText(text: string): number | string {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed === "-" || trimmed === ".") return text;
  const n = Number(trimmed);
  return Number.isNaN(n) ? text : n;
}

/** 颜色数组对齐到 len（短补空串、长截断）—— 传 null/undefined 表示本图没有配色列 */
export function syncColorsToLen(colors: unknown[] | null | undefined, len: number): unknown[] {
  const cs = (colors ?? []).slice(0, len);
  while (cs.length < len) cs.push("");
  return cs;
}

/** 补齐平行数组等长（短的一侧尾部补 ""）—— 所有写回共用；colors 传了才同步 colors */
export function pairNormalize(
  labels: unknown[], values: unknown[], colors?: unknown[] | null,
): { labels: unknown[]; values: unknown[]; colors?: unknown[] } {
  const ls = labels.slice();
  const vs = values.slice();
  const len = Math.max(ls.length, vs.length);
  while (ls.length < len) ls.push("");
  while (vs.length < len) vs.push("");
  return { labels: ls, values: vs, ...(colors != null ? { colors: syncColorsToLen(colors, len) } : {}) };
}

/** 编辑第 i 行（kind: label=分类文本 / value=数值文本） */
export function pairEdit(
  labels: unknown[], values: unknown[], index: number, kind: "label" | "value", text: string,
  colors?: unknown[] | null,
): { labels: unknown[]; values: unknown[]; colors?: unknown[] } {
  const { labels: ls, values: vs, colors: cs } = pairNormalize(labels, values, colors);
  if (kind === "label") ls[index] = text;
  else vs[index] = parseNumText(text);
  return cs != null ? { labels: ls, values: vs, colors: cs } : { labels: ls, values: vs };
}

/** 编辑第 i 行颜色（独立配色，优先于全局色 / 调色板回落；空串 = 交回回落） */
export function pairEditColor(
  labels: unknown[], values: unknown[], colors: unknown[], index: number, color: string,
): { labels: unknown[]; values: unknown[]; colors: unknown[] } {
  const next = pairNormalize(labels, values, colors);
  (next.colors as unknown[])[index] = color;
  return next as { labels: unknown[]; values: unknown[]; colors: unknown[] };
}

/** 删除第 i 行（各侧同时删，等长性保持） */
export function pairRemoveAt(
  labels: unknown[], values: unknown[], index: number, colors?: unknown[] | null,
): { labels: unknown[]; values: unknown[]; colors?: unknown[] } {
  const base = {
    labels: labels.filter((_, i) => i !== index),
    values: values.filter((_, i) => i !== index),
  };
  return colors != null
    ? { ...base, colors: colors.filter((_, i) => i !== index) }
    : base;
}

/** 追加一行（各侧各补一个空位） */
export function pairAppend(
  labels: unknown[], values: unknown[], colors?: unknown[] | null,
): { labels: unknown[]; values: unknown[]; colors?: unknown[] } {
  return pairNormalize(
    [...labels, ""],
    [...values, ""],
    colors != null ? [...colors, ""] : null,
  );
}

/** `<input type=color>` 只认 #rrggbb：历史手写 JSON 可能给 "red"/"rgba(...)" 等值 */
const HEX6 = /^#[0-9a-fA-F]{6}$/;
export function toColorInput(v: unknown, fallback: string): { value: string; lossy: boolean } {
  const s = String(v ?? "");
  if (HEX6.test(s)) return { value: s, lossy: false };
  return { value: fallback, lossy: s !== "" };
}

interface CategoryValuesEditorProps {
  field: ConfigField;
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}

function toArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function CategoryValuesEditor({ field, config, onChange }: CategoryValuesEditorProps) {
  const pairKeys = field.pairKeys ?? { labels: "categories", values: "values" };
  const labelsKey = pairKeys.labels;
  const valuesKey = pairKeys.values;
  const colorsKey = pairKeys.colors;
  const hasColors = Boolean(colorsKey);
  const labels = toArr(config[labelsKey]);
  const values = toArr(config[valuesKey]);
  const colors = colorsKey ? toArr(config[colorsKey]) : null;
  const rows = Math.max(labels.length, values.length);
  const labelsLabel = field.labelsLabel ?? i18n.t("editor:CategoryValuesEditor.s_1");
  const valuesLabel = field.valuesLabel ?? i18n.t("editor:CategoryValuesEditor.s_2");
  const fallbacks = field.colorFallbacks && field.colorFallbacks.length ? field.colorFallbacks : null;
  const globalColor = field.colorGlobalKey ? String(config[field.colorGlobalKey] ?? "") : "";
  const lastFallback = fallbacks && fallbacks.length ? fallbacks[0]! : "#1089E7";

  /** 这一项「不选色时实际会拿到的颜色」：全局色优先，其次调色板按位循环 */
  const effectiveColorAt = (i: number): string => {
    if (globalColor) return globalColor;
    return fallbacks && fallbacks.length ? fallbacks[i % fallbacks.length]! : lastFallback;
  };

  /** 平行数组写回：每个 config key 各一次单 key patch（handleChange 是 merge 语义，互不覆盖） */
  const writePair = (next: { labels: unknown[]; values: unknown[]; colors?: unknown[] }) => {
    const { labels: ls, values: vs, colors: cs } = pairNormalize(next.labels, next.values, next.colors);
    onChange(labelsKey, ls);
    onChange(valuesKey, vs);
    if (colorsKey && cs != null) onChange(colorsKey, cs);
  };

  return (
    <Box>
      {/* 列头 */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.25, pl: 0.25 }}>
        <Typography sx={{ fontSize: 10, color: "text.secondary", fontWeight: 500, width: hasColors ? "34%" : "42%" }}>
          {labelsLabel}
        </Typography>
        <Typography sx={{ fontSize: 10, color: "text.secondary", fontWeight: 500, flex: 1 }}>
          {valuesLabel}
        </Typography>
        {/* 占位：与色块 / 删除钮对齐 */}
        {hasColors && <Box sx={{ width: 22, flexShrink: 0 }} />}
        <Box sx={{ width: 26, flexShrink: 0 }} />
      </Box>

      {/* 数据行 */}
      {Array.from({ length: rows }, (_, i) => {
        const shown = toColorInput(colors ? colors[i] : "", effectiveColorAt(i));
        return (
          <Box key={i} sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
            <TextField
              value={labels[i] != null ? String(labels[i]) : ""}
              size="small"
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{ ...fieldSx, width: hasColors ? "34%" : "42%", flex: "none" }}
              onChange={(e) => writePair(pairEdit(labels, values, i, "label", e.target.value, colors))}
            />
            <TextField
              value={values[i] != null ? String(values[i]) : ""}
              size="small"
              fullWidth
              placeholder="0"
              slotProps={{ inputLabel: { shrink: true } }}
              sx={{
                ...fieldSx,
                flex: 1,
                "& .MuiInputBase-input": { fontSize: 10.5 },
              }}
              onChange={(e) => writePair(pairEdit(labels, values, i, "value", e.target.value, colors))}
            />
            {hasColors && (
              <Box
                sx={{
                  position: "relative", width: 22, height: 22, borderRadius: 0.5,
                  border: 1, borderColor: "divider", overflow: "hidden", flexShrink: 0, cursor: "pointer",
                }}
                title={
                  shown.lossy
                    ? i18n.t(`editor:CategoryValuesEditor.t_3`, { p0: String(colors?.[i]) })
                    : (colors && colors[i] ? i18n.t("editor:CategoryValuesEditor.s_5") : i18n.t(`editor:CategoryValuesEditor.t_4`, { p0: effectiveColorAt(i) }))
                }
              >
                <input
                  type="color"
                  value={shown.value}
                  onInput={(e) => writePair(pairEditColor(labels, values, colors ?? [], i, (e.target as HTMLInputElement).value))}
                  onChange={(e) => writePair(pairEditColor(labels, values, colors ?? [], i, e.target.value))}
                  style={{ width: 32, height: 32, border: "none", padding: 0, background: "none", cursor: "pointer", marginLeft: -5, marginTop: -5 }}
                />
              </Box>
            )}
            <IconButton
              size="small"
              onClick={() => writePair(pairRemoveAt(labels, values, i, colors))}
              sx={{ width: 26, height: 26, flexShrink: 0, color: "text.disabled", "&:hover": { color: "error.main" } }}
              aria-label={i18n.t(`editor:CategoryValuesEditor.t_6`, { p0: i + 1 })}
            >
              <DeleteOutlineOutlinedIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Box>
        );
      })}

      <Button
        size="small"
        fullWidth
        startIcon={<AddIcon sx={{ fontSize: 14 }} />}
        onClick={() => writePair(pairAppend(labels, values, colors))}
        sx={{
          mt: rows > 0 ? 0.25 : 0.5,
          py: 0.35,
          fontSize: 10.5,
          color: "text.secondary",
          border: "1px dashed",
          borderColor: "divider",
          borderRadius: 1,
          "&:hover": { borderColor: "primary.main", color: "primary.main" },
        }}
      >
        {i18n.t(`editor:CategoryValuesEditor.t_7`)}
      </Button>
    </Box>
  );
}
