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
  parseColumnDefs,
  mergeColumnDefs,
  inferTreeColumnDefs,
  normalizeTreePayload,
  buildTreeFieldMap,
  type ColumnDef,
  type TreeNodeModel,
} from "../../data/tableData";

// ─── API 列识别面板（type: "tree-api-columns-picker"）───
// 树形表格专用：取数口径与表格家族 ApiColumnsPicker 完全一致（probeApiData →
// normalizeTreePayload → inferTreeColumnDefs 自动识别业务字段），差异只在：
//   - 取数后按「树」归一（normalizeTreePayload + 字段映射），而不是表格的
//     normalizeTablePayload（行数组）；
//   - 推断走 inferTreeColumnDefs（DFS 全树、排除树结构/元字段/映射键），而不是
//     表格的 inferColumnDefs（单条记录）；
//   - 写回目标键是 config.columns（树表格列口径，parseColumnDefs 通吃数组/JSON/CSV），
//     而不是表格的 config.tableData（{columns, rows} 包一层）。
//
// 结果合并写回 config.columns（保留已有列属性与 API 之外的列），运行时经
// mergeColumnDefs「panel 优先」机制生效 —— 零运行时/发布端改动。
//
// 铁律（与表格 picker 一致）：取消勾选的字段必须写 visible:false 而不是删除——
// 删了会被 mergeColumnDefs 的「API 有、面板没有 → 保留推断」分支复活。

const CELL_TYPE_OPTIONS: Array<{ value: ColumnDef["type"]; label: string }> = [
  { value: "text", label: "文本" },
  { value: "number", label: "数字" },
  { value: "date", label: "日期" },
  { value: "boolean", label: "布尔" },
  { value: "status", label: "状态" },
  { value: "link", label: "链接" },
  { value: "image", label: "图片" },
  { value: "select", label: "下拉" },
];

interface ColumnItem {
  field: string;
  type: ColumnDef["type"];
  sample: string;
  checked: boolean;
}

/** 从 config.columns 取当前面板列定义（与列 list-editor / codegen 同口径：parseColumnDefs 通吃） */
function readPanelColumns(config: Record<string, unknown>): ColumnDef[] {
  return parseColumnDefs(config.columns);
}

/** 收集首条非空样本（按字段），用于列表里展示取值示例 */
function treeFieldSamples(tree: TreeNodeModel[]): Map<string, string> {
  const m = new Map<string, string>();
  const walk = (list: TreeNodeModel[]): void => {
    for (const node of list) {
      const rec = node as unknown as Record<string, unknown>;
      for (const k of Object.keys(rec)) {
        if (!m.has(k) && rec[k] != null && rec[k] !== "") {
          m.set(k, String(rec[k]).slice(0, 60));
        }
      }
      if (node.children && node.children.length) walk(node.children);
    }
  };
  walk(tree);
  return m;
}

export function TreeApiColumnsPickerField({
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
  // null = 尚未取数（展示 config.columns 已保存的列）
  const [items, setItems] = useState<ColumnItem[] | null>(null);
  const [extraFields, setExtraFields] = useState<ColumnDef[]>([]);

  const initialColumns = readPanelColumns(config);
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
      const map = buildTreeFieldMap(config);
      const tree = normalizeTreePayload(data, map);
      if (!tree.length) {
        setError("返回数据未归一化为树节点（树列识别需要 [{...}, {...}] 形树，或字段映射后为空）");
        return;
      }
      const inferred = inferTreeColumnDefs(tree, map);
      if (inferred.length === 0) {
        setError("未识别出业务字段列（接口数据可能只有树结构/元字段）");
        return;
      }
      // mergeColumnDefs「panel 优先」：API 列用面板属性覆盖、面板有 API 没有保留
      const merged = mergeColumnDefs(inferred, initialColumns);
      const inferredFields = new Set(inferred.map((c) => c.field));
      const extras = initialColumns.filter((c) => !inferredFields.has(c.field));
      setExtraFields(extras);
      const samples = treeFieldSamples(tree);
      setItems(
        merged.map((col) => ({
          field: col.field,
          type: col.type ?? "text",
          sample: samples.get(col.field) ?? "",
          checked: col.visible !== false,
        })),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  // 勾选/形态变更 → 合并写回 config.columns（保留已有列的 header/width/align/format 等属性）
  const commitItems = (next: ColumnItem[]) => {
    const existing = new Map(initialColumns.map((c) => [c.field, c]));
    const columns: ColumnDef[] = next.map((it) => {
      const saved = existing.get(it.field);
      const base: ColumnDef =
        saved ??
        {
          field: it.field,
          header: it.field,
          type: it.type,
          align: it.type === "number" ? "right" : "left",
          sortable: true,
          visible: true,
        };
      return { ...base, field: it.field, type: it.type, visible: it.checked };
    });
    onChange("columns", JSON.stringify([...columns, ...extraFields]));
  };

  const patchItem = (idx: number, patch: Partial<ColumnItem>) => {
    if (items == null) return;
    const next = items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
    setItems(next);
    commitItems(next);
  };

  // 列顺序调整：列表顺序 = config.columns 顺序 = 渲染列顺序（勾选列表即所见）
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
          {loading ? "获取中…" : "获取字段"}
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
              {allChecked ? "全不显示" : "全显示"}
            </Button>
            <Typography sx={{ fontSize: 9, color: "text.disabled" }}>
              已勾选 {checkedCount}/{display.length}
            </Typography>
          </>
        )}
      </Box>
      {items == null && (
        <Typography sx={{ fontSize: 9, color: "text.disabled", mb: 0.5 }}>
          点击「获取字段」拉取接口数据自动识别树业务字段列；勾选控制显隐，下拉决定单元格形态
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
                  title="上移"
                >
                  <ArrowUpwardIcon sx={{ fontSize: 11 }} />
                </IconButton>
                <IconButton
                  size="small"
                  onClick={() => moveItem(idx, 1)}
                  disabled={idx === display.length - 1}
                  sx={{ p: 0.1, color: "text.disabled", "&:hover": { color: "text.primary" } }}
                  title="下移"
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
          另有 {extraFields.length} 个面板列（API 返回中未出现）保留不变
        </Typography>
      )}
    </Box>
  );
}
