import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import CircularProgress from "@mui/material/CircularProgress";
import { useEditorStore } from "../../../store/editorStore";
import { useWebsiteAuthStore } from "../../../store/websiteAuthStore";
import { probeApiData } from "../../hooks/useApiDataFetch";
import { echarts } from "../../renderers/echarts/echartsCore";
import { applyChartMapping, type ChartDataMap } from "../../chart/applyChartMapping";

// ─── 图表接口数据映射面板（type: "chart-api-mapper"）───
// 非开发者视角：不碰 JSON、不写路径。点「获取并预览」拉真实接口返回 →
// 自动识别「哪列当横轴、哪几列当柱子」→ 直接出图表预览 → 看一眼对不对，
// 不对就点下拉改两下。最终写回 3 个路径键（chartMapCategories / chartMapValues /
// chartMapSeriesName），由 applyChartMapping 在编辑端 / 发布端同源收敛成图表契约。

interface CandCol {
  path: string;
  label: string;
  kind: "cat" | "num";
  sample: string;
}

const CAT_HINT = /(date|time|day|month|year|name|label|title|category|类目|日期|名称)/i;

function findPrimaryArray(raw: unknown): { basePath: string; array: unknown[] } {
  let found: { basePath: string; array: unknown[] } | null = null;
  const walk = (obj: unknown, prefix: string, depth: number) => {
    if (found || depth > 4 || obj == null) return;
    if (Array.isArray(obj)) {
      if (obj.length > 0 && typeof obj[0] === "object") found = { basePath: prefix, array: obj as unknown[] };
      return;
    }
    if (typeof obj === "object") {
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (found) return;
        const p = prefix ? `${prefix}.${k}` : k;
        if (Array.isArray(v)) {
          if (v.length > 0 && typeof v[0] === "object") { found = { basePath: p, array: v as unknown[] }; return; }
        } else if (v && typeof v === "object") {
          walk(v, p, depth + 1);
        }
      }
    }
  };
  walk(raw, "", 0);
  if (!found && Array.isArray(raw)) found = { basePath: "", array: raw };
  return found ?? { basePath: "", array: [] };
}

function enumerateColumns(basePath: string, array: unknown[]): CandCol[] {
  const first = array[0] as Record<string, unknown> | undefined;
  if (!first || typeof first !== "object") return [];
  const prefix = basePath ? `${basePath}[].` : "[]. ";
  return Object.keys(first).map((k) => {
    const sample = first[k];
    const kind: "cat" | "num" = typeof sample === "number" ? "num" : "cat";
    return { path: prefix.trim() + k, label: k, kind, sample: sample == null ? "" : String(sample).slice(0, 40) };
  });
}

function autoDetect(cols: CandCol[]): ChartDataMap {
  const cat = cols.find((c) => c.kind === "cat" && CAT_HINT.test(c.label)) ?? cols.find((c) => c.kind === "cat");
  const nums = cols.filter((c) => c.kind === "num");
  return {
    chartMapCategories: cat?.path ?? "",
    chartMapValues: nums.map((c) => c.path).join(","),
    chartMapSeriesName: "",
  };
}

export function ChartApiMapperField({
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
  const [raw, setRaw] = useState<unknown>(null);
  const [cols, setCols] = useState<CandCol[]>([]);
  const previewRef = useRef<HTMLDivElement | null>(null);

  // 当前已保存的映射（重新打开时回填下拉）
  const cur: ChartDataMap = {
    chartMapCategories: String(config.chartMapCategories ?? ""),
    chartMapValues: String(config.chartMapValues ?? ""),
    chartMapSeriesName: String(config.chartMapSeriesName ?? ""),
  };

  const selectedValues = useMemo(
    () => (cur.chartMapValues ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    [cur.chartMapValues],
  );

  // 实时预览数据（编辑端同源 applyChartMapping）
  const preview = useMemo(() => {
    if (!raw) return null;
    return applyChartMapping(raw, cur);
  }, [raw, cur.chartMapCategories, cur.chartMapValues, cur.chartMapSeriesName]);

  // 把预览画成小柱状图
  useEffect(() => {
    if (!previewRef.current) return;
    const inst = echarts.init(previewRef.current);
    if (!preview || preview.categories.length === 0) {
      inst.setOption({ title: { text: "配置后出预览", left: "center", top: "center", textStyle: { color: "#999", fontSize: 12 } } });
      return () => inst.dispose();
    }
    const series = Array.isArray(preview.values[0])
      ? (preview.values as number[][]).map((d, i) => ({
          name: preview.seriesName[i] ?? `系列${i + 1}`,
          type: "bar",
          data: d,
        }))
      : [{ name: preview.seriesName[0] ?? "数据", type: "bar", data: preview.values as number[] }];
    inst.setOption({
      grid: { left: 30, right: 10, top: 24, bottom: 24, containLabel: true },
      tooltip: { trigger: "axis" },
      legend: series.length > 1 ? { top: 0, textStyle: { fontSize: 10 } } : undefined,
      xAxis: { type: "category", data: preview.categories, axisLabel: { fontSize: 10, color: "#888" } },
      yAxis: { type: "value", axisLabel: { fontSize: 10, color: "#888" } },
      series,
    });
    return () => inst.dispose();
  }, [preview]);

  const handleFetch = async () => {
    setError("");
    setLoading(true);
    try {
      const { data, error: err } = await probeApiData(
        {
          dataMode: "api",
          apiUrl: String(config.apiUrl ?? ""),
          apiPath: String(config.apiPath ?? ""),
          apiMethod: String(config.apiMethod ?? "GET") === "POST" ? "POST" : "GET",
          apiHeaders: config.apiHeaders,
          apiBody: config.apiBody,
          apiDataPath: String(config.apiDataPath ?? ""),
          authEnabled:
            config.authEnabled === true || config.authEnabled === false
              ? (config.authEnabled as boolean)
              : null,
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
      setRaw(data);
      const { basePath, array } = findPrimaryArray(data);
      const c = enumerateColumns(basePath, array);
      setCols(c);
      if (c.length > 0) {
        // 首次（尚无配置）自动识别并写回
        if (!cur.chartMapValues) {
          const det = autoDetect(c);
          onChange("chartMapCategories", det.chartMapCategories);
          onChange("chartMapValues", det.chartMapValues);
          onChange("chartMapSeriesName", det.chartMapSeriesName);
        }
      } else {
        setError("返回数据里没找到可用的对象数组（图表需要 [{字段:值}, ...] 形态）");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const setMap = (patch: Partial<ChartDataMap>) => {
    if (patch.chartMapCategories !== undefined) onChange("chartMapCategories", patch.chartMapCategories);
    if (patch.chartMapValues !== undefined) onChange("chartMapValues", patch.chartMapValues);
    if (patch.chartMapSeriesName !== undefined) onChange("chartMapSeriesName", patch.chartMapSeriesName);
  };

  const toggleValue = (path: string) => {
    const next = selectedValues.includes(path)
      ? selectedValues.filter((p) => p !== path)
      : [...selectedValues, path];
    setMap({ chartMapValues: next.join(",") });
  };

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
          {loading ? "获取中…" : "获取并预览"}
        </Button>
        {!config.apiUrl && (
          <Typography sx={{ fontSize: 9, color: "text.disabled" }}>请先在上方填 API 地址</Typography>
        )}
      </Box>

      {error && (
        <Typography sx={{ fontSize: 9.5, color: "error.main", mb: 0.5, wordBreak: "break-all" }}>
          {error}
        </Typography>
      )}

      {/* 实时预览 */}
      <Box
        ref={previewRef}
        sx={{ width: "100%", height: 140, mb: 0.5, bgcolor: "action.hover", borderRadius: 0.75 }}
      />

      {cols.length > 0 && (
        <Box sx={{ mb: 0.5 }}>
          {/* X 轴类目 */}
          <Typography sx={{ fontSize: 9.5, color: "text.secondary", mb: 0.25 }}>横轴用哪一列？</Typography>
          <Select
            size="small"
            fullWidth
            value={cur.chartMapCategories || ""}
            onChange={(e) => setMap({ chartMapCategories: e.target.value })}
            sx={{ fontSize: 10, mb: 0.5, "& .MuiSelect-select": { py: 0.25, px: 0.5, fontSize: 10 } }}
          >
            <MenuItem value="">（用 1、2、3… 编号）</MenuItem>
            {cols.map((c) => (
              <MenuItem key={c.path} value={c.path} sx={{ fontSize: 11 }}>
                {c.label}
              </MenuItem>
            ))}
          </Select>

          {/* 数值（多系列多选） */}
          <Typography sx={{ fontSize: 9.5, color: "text.secondary", mb: 0.25 }}>柱子高度用哪几列？（可多选 = 多系列）</Typography>
          <Box sx={{ maxHeight: 160, overflowY: "auto", border: 1, borderColor: "divider", borderRadius: 0.75 }}>
            {cols.map((c) => (
              <FormControlLabel
                key={c.path}
                sx={{ display: "flex", alignItems: "center", gap: 0.5, px: 0.5, py: 0.1, m: 0, "&:hover": { bgcolor: "action.hover" } }}
                control={
                  <Checkbox
                    size="small"
                    checked={selectedValues.includes(c.path)}
                    onChange={() => toggleValue(c.path)}
                    sx={{ p: 0.25 }}
                  />
                }
                label={
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: 10, fontFamily: "monospace" }}>{c.label}</Typography>
                    <Typography sx={{ fontSize: 8.5, color: "text.disabled", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {c.kind === "num" ? "数值" : "文本"} · {c.sample || "—"}
                    </Typography>
                  </Box>
                }
              />
            ))}
          </Box>

          {/* 系列名称（可选） */}
          <Typography sx={{ fontSize: 9.5, color: "text.secondary", mt: 0.5, mb: 0.25 }}>
            系列名称（留空自动用列名，多系列逗号分隔）
          </Typography>
          <input
            value={cur.chartMapSeriesName}
            onChange={(e) => setMap({ chartMapSeriesName: e.target.value })}
            placeholder="如 销量,访客"
            style={{ width: "100%", fontSize: 10, padding: "4px 6px", borderRadius: 6, border: "1px solid rgba(128,128,128,0.3)", boxSizing: "border-box" }}
          />
        </Box>
      )}

      {cols.length === 0 && !loading && !error && (
        <Typography sx={{ fontSize: 9, color: "text.disabled" }}>
          点「获取并预览」拉取接口真实返回，自动识别字段并直接出图表
        </Typography>
      )}
    </Box>
  );
}
