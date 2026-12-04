import i18n from "../../../core/i18n";
import { useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import TextField from "@mui/material/TextField";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import DeleteOutlineIcon from "@mui/icons-material/Delete";
import {
  parseRowFilters,
  parseTableDataModel,
  type RowFilterOp,
} from "../../data/tableData";

// ─── 行过滤规则编辑器（type: "row-filters"）───
// 表格组件专用：按字段值筛选行（多规则 AND）。
// 规则解析/匹配口径唯一在 tableData/rows.ts（parseRowFilters / rowMatchesRules）：
// 编辑区 pipeline、发布端 bake 编译期过滤、mountScript 运行时过滤三端同源。
// 字段下拉选项来自「表格数据」列定义——接口模式下先点「API 列识别」获取字段；
// 无列定义时字段名退化为文本输入。

const OP_OPTIONS: Array<{ value: RowFilterOp; label: string; needsValue: boolean }> = [
  { value: "contains", label: i18n.t("editor:RowFiltersEditor.label_1"), needsValue: true },
  { value: "eq", label: i18n.t("editor:RowFiltersEditor.label_2"), needsValue: true },
  { value: "ne", label: i18n.t("editor:RowFiltersEditor.label_3"), needsValue: true },
  { value: "gt", label: i18n.t("editor:RowFiltersEditor.label_4"), needsValue: true },
  { value: "lt", label: i18n.t("editor:RowFiltersEditor.label_5"), needsValue: true },
  { value: "empty", label: i18n.t("editor:RowFiltersEditor.label_6"), needsValue: false },
  { value: "notEmpty", label: i18n.t("editor:RowFiltersEditor.label_7"), needsValue: false },
];

const OP_LABEL = new Map(OP_OPTIONS.map((o) => [o.value, o.label]));
const OP_NEEDS_VALUE = new Map(OP_OPTIONS.map((o) => [o.value, o.needsValue]));

export function RowFiltersEditorField({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const rules: Array<{ field: string; op: RowFilterOp; value: string }> =
    parseRowFilters(config.rowFilters).map((r) => ({ field: r.field, op: r.op, value: r.value ?? "" }));
  const fieldOptions = (parseTableDataModel(config.tableData)?.columns ?? []).map(
    (c) => c.field,
  );
  // 字段名编辑草稿：避免每键写回（与 TableDataEditor 同纪律）
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const commit = (next: Array<{ field: string; op: RowFilterOp; value: string }>) => {
    onChange("rowFilters", next.length === 0 ? "" : JSON.stringify(next));
  };

  const patchRule = (idx: number, patch: Partial<{ field: string; op: RowFilterOp; value: string }>) => {
    const next = rules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    commit(next);
  };

  const addRule = () => {
    const field = fieldOptions[0] ?? "field";
    commit([...rules, { field, op: "contains", value: "" }]);
  };

  const removeRule = (idx: number) => {
    const next = rules.filter((_, i) => i !== idx);
    setDrafts({});
    commit(next);
  };

  return (
    <Box>
      {rules.length === 0 && (
        <Typography sx={{ fontSize: 9, color: "text.disabled", mb: 0.5 }}>
          {i18n.t(`editor:RowFiltersEditor.t_11`)}
        </Typography>
      )}

      {rules.map((rule, idx) => {
        const needsValue = OP_NEEDS_VALUE.get(rule.op) !== false;
        return (
          <Box
            key={idx}
            sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}
          >
            {fieldOptions.length > 0 ? (
              <Select
                size="small"
                value={rule.field}
                onChange={(e) => patchRule(idx, { field: String(e.target.value) })}
                sx={{ fontSize: 10, minWidth: 88, "& .MuiSelect-select": { py: 0.4, px: 0.5, fontSize: 10 } }}
              >
                {fieldOptions.map((f) => (
                  <MenuItem key={f} value={f} sx={{ fontSize: 11 }}>
                    {f}
                  </MenuItem>
                ))}
              </Select>
            ) : (
              <TextField
                size="small"
                placeholder={i18n.t("editor:RowFiltersEditor.s_8")}
                value={drafts[String(idx)] ?? rule.field}
                onChange={(e) => setDrafts((d) => ({ ...d, [idx]: e.target.value }))}
                onBlur={() => {
                  const v = drafts[String(idx)];
                  if (v == null) return;
                  setDrafts((d) => ({ ...d, [String(idx)]: "" }));
                  if (v.trim() && v !== rule.field) patchRule(idx, { field: v.trim() });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLElement).blur();
                }}
                sx={{ minWidth: 88, "& .MuiInputBase-input": { py: 0.4, px: 0.75, fontSize: 10 } }}
              />
            )}
            <Select
              size="small"
              value={rule.op}
              onChange={(e) => patchRule(idx, { op: e.target.value as RowFilterOp })}
              sx={{ fontSize: 10, minWidth: 70, "& .MuiSelect-select": { py: 0.4, px: 0.5, fontSize: 10 } }}
            >
              {OP_OPTIONS.map((o) => (
                <MenuItem key={o.value} value={o.value} sx={{ fontSize: 11 }}>
                  {o.label}
                </MenuItem>
              ))}
            </Select>
            {needsValue && (
              <TextField
                size="small"
                placeholder={i18n.t("editor:RowFiltersEditor.s_9")}
                value={drafts[`v${idx}`] ?? rule.value ?? ""}
                onChange={(e) => setDrafts((d) => ({ ...d, [`v${idx}` as unknown as number]: e.target.value }))}
                onBlur={() => {
                  const k = `v${idx}`;
                  const v = drafts[k];
                  if (v == null) return;
                  setDrafts((d) => ({ ...d, [k]: "" }));
                  if (v !== (rule.value ?? "")) patchRule(idx, { value: v });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLElement).blur();
                }}
                sx={{ flex: 1, minWidth: 0, "& .MuiInputBase-input": { py: 0.4, px: 0.75, fontSize: 10 } }}
              />
            )}
            <IconButton size="small" onClick={() => removeRule(idx)} sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "error.main" } }}>
              <DeleteOutlineIcon sx={{ fontSize: 13 }} />
            </IconButton>
          </Box>
        );
      })}

      <Button
        size="small"
        variant="text"
        onClick={addRule}
        sx={{ textTransform: "none", fontSize: 11, minWidth: 0, p: 0.25, color: "#0D9488" }}
      >
        {i18n.t(`editor:RowFiltersEditor.t_12`)}
      </Button>
      {rules.length > 0 && (
        <Typography sx={{ fontSize: 9, color: "text.disabled", mt: 0.25 }}>
          {rules.map((r) => `${r.field} ${OP_LABEL.get(r.op) ?? r.op}${OP_NEEDS_VALUE.get(r.op) !== false ? ` "${r.value ?? ""}"` : ""}`).join(i18n.t("editor:RowFiltersEditor.s_10"))}
        </Typography>
      )}
    </Box>
  );
}
