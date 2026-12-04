import i18n from "../../../core/i18n";
import { useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import IconButton from "@mui/material/IconButton";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import CircularProgress from "@mui/material/CircularProgress";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import { useEditorStore } from "../../../store/editorStore";
import { useWebsiteAuthStore } from "../../../store/websiteAuthStore";
import { probeApiData } from "../../hooks/useApiDataFetch";
import {
  normalizeTablePayload,
  inferColumnDefs,
  parseTableDataModel,
  type ColumnDef,
} from "../../data/tableData";

// ─── API 列识别面板（type: "api-columns-picker"）───
// 表格组件专用：按组件 API 配置取数（probeApiData，与 useApiDataFetch 取数口径
// 严格同文件同规则，含全局数据源绑定覆盖 / auth 三态 / baseUrl 拼接）→
// normalizeTablePayload 归一 → 首条记录 inferColumnDefs 自动识别字段 →
// 用户逐字段决策：勾选 = 列显隐（visible）、下拉 = 单元格渲染形态（type）。
// 结果合并写回 config.tableData.columns（保留已有列属性与 API 之外的列），
// 运行时经 mergeColumnDefs「panel 优先」机制生效 —— 零运行时/发布端改动。
//
// 铁律：取消勾选的字段必须写 visible:false 而不是删除——
// 删了会被 mergeColumnDefs 的「API 有、面板没有 → 保留推断」分支复活。

const CELL_TYPE_OPTIONS: Array<{ value: ColumnDef["type"]; label: string }> = [
  { value: "text", label: i18n.t("editor:ApiColumnsPicker.label_1") },
  { value: "number", label: i18n.t("editor:ApiColumnsPicker.label_2") },
  { value: "date", label: i18n.t("editor:ApiColumnsPicker.label_3") },
  { value: "boolean", label: i18n.t("editor:ApiColumnsPicker.label_4") },
  { value: "status", label: i18n.t("editor:ApiColumnsPicker.label_5") },
  { value: "link", label: i18n.t("editor:ApiColumnsPicker.label_6") },
  { value: "image", label: i18n.t("editor:ApiColumnsPicker.label_7") },
  { value: "select", label: i18n.t("editor:ApiColumnsPicker.label_8") },
];

interface ColumnItem {
  field: string;
  type: ColumnDef["type"];
  sample: string;
  checked: boolean;
}

/** 从 config.tableData 取当前面板列定义与原始 rows（与 TableDataEditor / resolve 同口径） */
function readPanelModel(config: Record<string, unknown>): {
  columns: ColumnDef[];
  rawRows: unknown[];
} {
  let td: unknown = config.tableData;
  if (typeof td === "string") {
    try {
      td = JSON.parse(td);
    } catch {
      td = null;
    }
  }
  if (td != null && typeof td === "object" && !Array.isArray(td)) {
    const obj = td as Record<string, unknown>;
    return {
      columns: parseTableDataModel(obj)?.columns ?? [],
      rawRows: Array.isArray(obj.rows) ? obj.rows : [],
    };
  }
  return { columns: [], rawRows: [] };
}

function writePanelModel(
  config: Record<string, unknown>,
  columns: ColumnDef[],
): string {
  const { rawRows } = readPanelModel(config);
  return JSON.stringify({ columns, rows: rawRows });
}

export function ApiColumnsPickerField({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const apiConfig = useEditorStore((s) => s.apiConfig);
  const dataSources = useEditorStore((s) => s.dataSources);
  const buildAuthHeaders = useWebsiteAuthStore((s) => s.buildAuthHeaders);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // null = 尚未取数（展示 tableData 已保存的列）
  const [items, setItems] = useState<ColumnItem[] | null>(null);
  const [extraFields, setExtraFields] = useState<ColumnDef[]>([]);

  const initialColumns = readPanelModel(config).columns;
  const display: ColumnItem[] =
    items ??
    initialColumns.map((c) => ({
      field: c.field,
      type: c.type ?? "text",
      sample: "",
      checked: c.visible !== false,
    }));

  const handleFetch = async () => {
    setError("");
    setLoading(true);
    try {
      const { data, error: err } = await probeApiData(
        {
          dataMode: "api",
          apiUrl: String(config.apiUrl ?? ""),
          apiPath: String(config.apiPath ?? ""),
          apiMethod: (String(config.apiMethod ?? "GET") === "POST" ? "POST" : "GET"),
          apiHeaders: config.apiHeaders,
          apiBody: config.apiBody,
          apiDataPath: String(config.apiDataPath ?? ""),
          authEnabled: (config.authEnabled === true || config.authEnabled === false
            ? config.authEnabled
            : null) as boolean | null,
          dataSourceId: String(config.dataSourceId ?? ""),
        },
        {
          globalConfig: apiConfig ?? { baseUrl: "", authEnabled: false, defaultHeaders: {}, timeout: 10000 },
          buildAuthHeaders,
          dataSources,
        },
      );
      if (err) {
        setError(err);
        return;
      }
      const model = normalizeTablePayload(data);
      const sample =
        model && model.data && model.data.length > 0
          ? (model.data[0] as Record<string, unknown>)
          : null;
      if (!sample || typeof sample !== "object") {
        setError(i18n.t("editor:ApiColumnsPicker.s_9"));
        return;
      }
      const inferred = inferColumnDefs(sample);
      if (inferred.length === 0) {
        setError(i18n.t("editor:ApiColumnsPicker.s_10"));
        return;
      }
      const existing = new Map(initialColumns.map((c) => [c.field, c]));
      const inferredFields = new Set(inferred.map((c) => c.field));
      // API 之外的面板列（mergeColumnDefs 语义：面板有、API 没有 → 保留）
      const extras = initialColumns.filter((c) => !inferredFields.has(c.field));
      setExtraFields(extras);
      setItems(
        inferred.map((inf) => {
          const saved = existing.get(inf.field);
          return {
            field: inf.field,
            type: saved?.type ?? inf.type,
            sample:
              sample[inf.field] == null
                ? ""
                : String(sample[inf.field]).slice(0, 60),
            checked: saved ? saved.visible !== false : true,
          };
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  // 勾选/形态变更 → 合并写回 tableData.columns（保留已有列的 header/width/align/format 等属性）
  const commitItems = (next: ColumnItem[]) => {
    const existing = new Map(initialColumns.map((c) => [c.field, c]));
    const columns: ColumnDef[] = next.map((it) => {
      const saved = existing.get(it.field);
      const base: ColumnDef = saved ?? { field: it.field, header: it.field, type: it.type, align: it.type === "number" ? "right" : "left", sortable: true, visible: true };
      return { ...base, field: it.field, type: it.type, visible: it.checked };
    });
    onChange("tableData", writePanelModel(config, [...columns, ...extraFields]));
  };

  const patchItem = (idx: number, patch: Partial<ColumnItem>) => {
    if (items == null) return;
    const next = items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
    setItems(next);
    commitItems(next);
  };

  // 列顺序调整：列表顺序 = tableData.columns 顺序 = 渲染列顺序（勾选列表即所见）
  const moveItem = (idx: number, dir: -1 | 1) => {
    if (items == null) return;
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[idx], next[target]] = [next[target], next[idx]];
    setItems(next);
    commitItems(next);
  };

  const checkedCount = display.filter((it) => it.checked).length;
  const allChecked = display.length > 0 && checkedCount === display.length;

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
        <Button
          size="small"
          variant="outlined"
          onClick={handleFetch}
          disabled={loading}
          sx={{ fontSize: 10, minWidth: 0, px: 1 }}
        >
          {loading ? <CircularProgress size={10} sx={{ mr: 0.5 }} /> : null}
          {loading ? i18n.t("editor:ApiColumnsPicker.s_11") : i18n.t("editor:ApiColumnsPicker.s_12")}
        </Button>
        {items != null && display.length > 0 && (
          <>
            <Button
              size="small"
              variant="text"
              sx={{ fontSize: 10, minWidth: 0, px: 0.5 }}
              onClick={() => {
                const next = display.map((it) => ({ ...it, checked: !allChecked }));
                setItems(next);
                commitItems(next);
              }}
            >
              {allChecked ? i18n.t("editor:ApiColumnsPicker.s_13") : i18n.t("editor:ApiColumnsPicker.s_14")}
            </Button>
            <Typography sx={{ fontSize: 9, color: "text.disabled" }}>
              {i18n.t(`editor:ApiColumnsPicker.t_17`, { p0: checkedCount, p1: display.length })}
            </Typography>
          </>
        )}
      </Box>
      {items == null && (
        <Typography sx={{ fontSize: 9, color: "text.disabled", mb: 0.5 }}>
          {i18n.t(`editor:ApiColumnsPicker.t_18`)}
        </Typography>
      )}

      {error && (
        <Typography sx={{ fontSize: 9.5, color: "error.main", mb: 0.5, wordBreak: "break-all" }}>
          {error}
        </Typography>
      )}

      {display.length > 0 && (
        <Box sx={{ maxHeight: 220, overflowY: "auto", border: 1, borderColor: "divider", borderRadius: 0.75 }}>
          {display.map((it, idx) => (
            <Box
              key={it.field}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 0.5,
                px: 0.5,
                py: 0.25,
                borderBottom: "1px solid rgba(128,128,128,0.08)",
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              <Checkbox
                size="small"
                checked={it.checked}
                onChange={(e) => patchItem(idx, { checked: e.target.checked })}
                sx={{ p: 0.25 }}
              />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  sx={{ fontSize: 10, fontFamily: "monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                title={it.sample ? `${it.field} = ${it.sample}` : it.field}
              >
                {it.field}
              </Typography>
              <IconButton
                size="small"
                onClick={() => moveItem(idx, -1)}
                disabled={idx === 0}
                sx={{ p: 0.1, color: "text.disabled", "&:hover": { color: "text.primary" } }}
                title={i18n.t("editor:ApiColumnsPicker.s_15")}
              >
                <ArrowUpwardIcon sx={{ fontSize: 11 }} />
              </IconButton>
              <IconButton
                size="small"
                onClick={() => moveItem(idx, 1)}
                disabled={idx === display.length - 1}
                sx={{ p: 0.1, color: "text.disabled", "&:hover": { color: "text.primary" } }}
                title={i18n.t("editor:ApiColumnsPicker.s_16")}
              >
                <ArrowDownwardIcon sx={{ fontSize: 11 }} />
              </IconButton>
                <Typography
                  sx={{ fontSize: 8.5, color: "text.disabled", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {it.sample || "—"}
                </Typography>
              </Box>
              <Select
                size="small"
                value={it.type}
                onChange={(e) => patchItem(idx, { type: e.target.value as ColumnDef["type"] })}
                sx={{ fontSize: 10, "& .MuiSelect-select": { py: 0.25, px: 0.5, fontSize: 10 }, minWidth: 64 }}
              >
                {CELL_TYPE_OPTIONS.map((o) => (
                  <MenuItem key={o.value} value={o.value} sx={{ fontSize: 11 }}>
                    {o.label}
                  </MenuItem>
                ))}
              </Select>
            </Box>
          ))}
        </Box>
      )}

      {items != null && extraFields.length > 0 && (
        <Typography sx={{ fontSize: 9, color: "text.disabled", mt: 0.5 }}>
          {i18n.t(`editor:ApiColumnsPicker.t_19`, { p0: extraFields.length })}
        </Typography>
      )}
    </Box>
  );
}
