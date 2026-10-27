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

/** 数值写回：能 parseFloat 就转数字（保持值数组语义），中间态（空串/负号）原样保留不丢输入 */
export function parseNumText(text: string): number | string {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed === "-" || trimmed === ".") return text;
  const n = Number(trimmed);
  return Number.isNaN(n) ? text : n;
}

/** 补齐两数组等长（短的一侧尾部补 ""）—— 所有写回共用，保证平行数组永远等长 */
export function pairNormalize(labels: unknown[], values: unknown[]): { labels: unknown[]; values: unknown[] } {
  const ls = labels.slice();
  const vs = values.slice();
  const len = Math.max(ls.length, vs.length);
  while (ls.length < len) ls.push("");
  while (vs.length < len) vs.push("");
  return { labels: ls, values: vs };
}

/** 编辑第 i 行（kind: label=分类文本 / value=数值文本） */
export function pairEdit(
  labels: unknown[], values: unknown[], index: number, kind: "label" | "value", text: string,
): { labels: unknown[]; values: unknown[] } {
  const { labels: ls, values: vs } = pairNormalize(labels, values);
  if (kind === "label") ls[index] = text;
  else vs[index] = parseNumText(text);
  return { labels: ls, values: vs };
}

/** 删除第 i 行（两侧同时删，等长性保持） */
export function pairRemoveAt(labels: unknown[], values: unknown[], index: number): { labels: unknown[]; values: unknown[] } {
  return {
    labels: labels.filter((_, i) => i !== index),
    values: values.filter((_, i) => i !== index),
  };
}

/** 追加一行（两侧各补一个空位） */
export function pairAppend(labels: unknown[], values: unknown[]): { labels: unknown[]; values: unknown[] } {
  return pairNormalize([...labels, ""], [...values, ""]);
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
  const labels = toArr(config[labelsKey]);
  const values = toArr(config[valuesKey]);
  const rows = Math.max(labels.length, values.length);
  const labelsLabel = field.labelsLabel ?? "分类";
  const valuesLabel = field.valuesLabel ?? "数值";

  /** 成对写回：两个 config key 各一次单 key patch（handleChange 是 merge 语义，互不覆盖） */
  const writePair = (next: { labels: unknown[]; values: unknown[] }) => {
    const { labels: ls, values: vs } = pairNormalize(next.labels, next.values);
    onChange(labelsKey, ls);
    onChange(valuesKey, vs);
  };

  return (
    <Box>
      {/* 列头 */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.25, pl: 0.25 }}>
        <Typography sx={{ fontSize: 10, color: "text.secondary", fontWeight: 500, width: "42%" }}>
          {labelsLabel}
        </Typography>
        <Typography sx={{ fontSize: 10, color: "text.secondary", fontWeight: 500, flex: 1 }}>
          {valuesLabel}
        </Typography>
        {/* 占位：与删除钮对齐 */}
        <Box sx={{ width: 26, flexShrink: 0 }} />
      </Box>

      {/* 数据行 */}
      {Array.from({ length: rows }, (_, i) => (
        <Box key={i} sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
          <TextField
            value={labels[i] != null ? String(labels[i]) : ""}
            size="small"
            fullWidth
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{ ...fieldSx, width: "42%", flex: "none" }}
            onChange={(e) => writePair(pairEdit(labels, values, i, "label", e.target.value))}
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
            onChange={(e) => writePair(pairEdit(labels, values, i, "value", e.target.value))}
          />
          <IconButton
            size="small"
            onClick={() => writePair(pairRemoveAt(labels, values, i))}
            sx={{ width: 26, height: 26, flexShrink: 0, color: "text.disabled", "&:hover": { color: "error.main" } }}
            aria-label={`删除第 ${i + 1} 行`}
          >
            <DeleteOutlineOutlinedIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Box>
      ))}

      <Button
        size="small"
        fullWidth
        startIcon={<AddIcon sx={{ fontSize: 14 }} />}
        onClick={() => writePair(pairAppend(labels, values))}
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
        添加数据
      </Button>
    </Box>
  );
}
