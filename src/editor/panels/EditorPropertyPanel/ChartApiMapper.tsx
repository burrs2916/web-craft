import i18n from "../../../core/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import { useEditorStore } from "../../../store/editorStore";
import { useWebsiteAuthStore } from "../../../store/websiteAuthStore";
import { probeApiData } from "../../hooks/useApiDataFetch";
import { echarts } from "../../renderers/echarts/echartsCore";
import {
  applyChartMapping,
  CHART_MAP_SHAPES,
  roleConfigKey,
  shapeDef,
  shapeMissingRoles,
  type ChartDataMap,
  type ChartMapShape,
} from "../../chart/applyChartMapping";
import type { ConfigField } from "../../../types/editor";

// ─── 图表接口数据映射面板（type: "chart-api-mapper"）───
// 非开发者视角：不碰 JSON、不写路径。点「获取并预览」拉真实接口返回 →
// 自动识别每个「角色」该用哪一列 → 直接出该图真实形态的预览 → 看一眼对不对，
// 不对就点两下拉改。写回的键全部是 chartMap*（角色名 → chartMap + 首字母大写），
// 由 applyChartMapping / assembleChartShape 在编辑端与发布端同源收敛成该图的数据契约。
//
// 形状（shape）随组件定义声明（configSchema 里该字段的 mapShape），面板不问「这是什么图」、
// 也不猜类型：桑基要「起点/终点/流量」、K 线要「开/收/低/高」、仪表盘只要「一个读数」——
// 各图问各图的问题，缺哪一列就直说，绝不出半套图（面板诚实性）。

interface CandCol {
  path: string;
  label: string;
  kind: "cat" | "num";
  sample: string;
}

/** 每个角色的语义提示：自动识别时优先按列名命中，命中不了才按列类型兜底 */
const ROLE_HINT: Record<string, RegExp> = {
  source: /(source|from|start|fromName|起点|来源)/i,
  target: /(target|to|end|toName|终点|去向)/i,
  x: /(x|col|hour|week|横|列)/i,
  y: /(y|row|day|纵|行)/i,
  open: /(open|开盘)/i,
  close: /(close|收盘)/i,
  low: /(low|min|最低)/i,
  high: /(high|max|最高)/i,
  median: /(median|中位|q2|50)/i,
  q1: /(q1|25|下四分位|lower)/i,
  q3: /(q3|75|上四分位|upper)/i,
  min: /(min|最小|下边缘|lower)/i,
  max: /(max|最大|上边缘|upper|量程)/i,
  value: /(value|amount|count|sales|num|total|值|数量|销量|读数)/i,
  name: /(name|label|title|series|主题|名称)/i,
  categories: /(date|time|day|month|category|name|类目|日期)/i,
  parent: /(parent|pid|parentId|父|上级)/i,
  pointName: /(name|city|place|站点|城市|地点)/i,
  pointLng: /(lng|lon|longitude|经)/i,
  pointLat: /(lat|latitude|纬)/i,
  linkFrom: /(from|source|起点|出发)/i,
  linkTo: /(to|target|终点|到达)/i,
};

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

/**
 * 按形状角色自动猜列：先满足必填、再按语义提示、最后按列类型兜底；
 * 已占用的列不再重复分配（除 name-value 的 categories/values 这类天然不同池的角色）。
 */
function autoDetectRoles(shape: ChartMapShape, cols: CandCol[]): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  const def = shapeDef(shape);
  // 先给必填角色挑（按声明顺序），避免「文本列被可选角色先抢走」
  const order = [...def.roles].sort((a, b) => Number(Boolean(b.required)) - Number(Boolean(a.required)));
  for (const role of order) {
    const pool = cols.filter((c) => !used.has(c.path));
    if (role.multi) {
      const nums = pool.filter((c) => c.kind === "num");
      if (nums.length) {
        nums.forEach((c) => used.add(c.path));
        out[role.key] = nums.map((c) => c.path).join(",");
      }
      continue;
    }
    const hint = ROLE_HINT[role.key];
    const byHint = hint ? pool.find((c) => hint.test(c.label)) : undefined;
    const byKind = pool.find((c) => (role.kind === "num" ? c.kind === "num" : c.kind === "cat"));
    const pick = role.kind === "num"
      ? byHint ?? byKind
      : byHint ?? byKind ?? pool[0];
    if (pick) {
      used.add(pick.path);
      out[role.key] = pick.path;
    }
  }
  return out;
}

/** 各形状的面板预览 option —— 用该图真实图型预览，所见即所配 */
function buildPreviewOption(shape: ChartMapShape, m: Record<string, unknown>): Record<string, unknown> | null {
  const list = (k: string): unknown[] => (Array.isArray(m[k]) ? (m[k] as unknown[]) : []);
  const SMALL = { fontSize: 9, color: "#888" } as const;
  switch (shape) {
    case "name-value": {
      const cats = list("categories") as string[];
      const vals = m.values as number[] | number[][];
      if (!cats.length || !vals || !vals.length) return null;
      const multi = Array.isArray(vals[0]);
      const names = (m.seriesName as string[]) ?? [];
      const series = multi
        ? (vals as number[][]).map((d, i) => ({ name: names[i] ?? i18n.t(`editor:ChartApiMapper.t_1`, { p0: i + 1 }), type: "bar", data: d }))
        : [{ name: names[0] ?? i18n.t("editor:ChartApiMapper.s_2"), type: "bar", data: vals as number[] }];
      return {
        grid: { left: 30, right: 10, top: 24, bottom: 24, containLabel: true },
        tooltip: { trigger: "axis" },
        legend: series.length > 1 ? { top: 0, textStyle: { fontSize: 10 } } : undefined,
        xAxis: { type: "category", data: cats, axisLabel: SMALL },
        yAxis: { type: "value", axisLabel: SMALL },
        series,
      };
    }
    case "hierarchy": {
      const data = list("data");
      if (!data.length) return null;
      return { series: [{ type: "treemap", data, breadcrumb: { show: false }, label: { fontSize: 9 } }] };
    }
    case "node-link": {
      if (!list("links").length) return null;
      return {
        series: [{ type: "sankey", left: 4, right: 40, top: 6, bottom: 6, data: list("nodes"), links: list("links"), label: { fontSize: 9 }, lineStyle: { color: "gradient", opacity: 0.4 } }],
      };
    }
    case "node-graph": {
      if (!list("nodes").length) return null;
      return {
        series: [{
          type: "graph", layout: "force", roam: false, left: 6, right: 6, top: 6, bottom: 6,
          data: list("nodes"), links: list("links"), categories: list("categories"),
          label: { show: true, fontSize: 9, position: "right" },
          force: { repulsion: 90, edgeLength: 34 },
        }],
      };
    }
    case "grid-matrix": {
      const xs = list("xAxisData"), ys = list("yAxisData"), rows = list("data") as number[][];
      if (!xs.length || !ys.length || !rows.length) return null;
      const vals = rows.map((r) => Number(r[2]) || 0);
      return {
        grid: { left: 34, right: 8, top: 8, bottom: 22, containLabel: true },
        xAxis: { type: "category", data: xs, axisLabel: SMALL, splitArea: { show: true, areaStyle: { color: ["rgba(255,255,255,0.03)", "transparent"] } } },
        yAxis: { type: "category", data: ys, axisLabel: SMALL },
        visualMap: { show: false, min: Math.min(...vals), max: Math.max(...vals) },
        series: [{ type: "heatmap", data: rows, label: { show: false } }],
      };
    }
    case "ohlc": {
      if (!list("xAxisData").length) return null;
      return {
        grid: { left: 34, right: 8, top: 8, bottom: 22, containLabel: true },
        xAxis: { type: "category", data: list("xAxisData"), axisLabel: SMALL },
        yAxis: { type: "value", scale: true, axisLabel: SMALL },
        series: [{ type: "candlestick", data: list("data") }],
      };
    }
    case "quantiles": {
      if (!list("categories").length) return null;
      return {
        grid: { left: 34, right: 8, top: 8, bottom: 22, containLabel: true },
        xAxis: { type: "category", data: list("categories"), axisLabel: SMALL },
        yAxis: { type: "value", scale: true, axisLabel: SMALL },
        series: [{ type: "boxplot", data: list("data") }],
      };
    }
    case "triple": {
      if (!list("data").length) return null;
      return {
        singleAxis: { type: "category", data: [], axisLabel: SMALL, top: 26, bottom: 20 },
        series: [{ type: "themeRiver", data: list("data"), label: { show: false } }],
      };
    }
    case "dim-rows": {
      const axes = list("parallelAxis") as Record<string, unknown>[];
      if (!axes.length || !list("data").length) return null;
      return {
        parallel: { left: 14, right: 14, top: 18, bottom: 14 },
        parallelAxis: axes.map((a) => ({ ...a, nameTextStyle: { fontSize: 9 } })),
        series: [{ type: "parallel", lineStyle: { width: 1, opacity: 0.6 }, data: list("data") }],
      };
    }
    case "scalar": {
      const v = m.value;
      if (typeof v !== "number") return null;
      return {
        series: [{
          type: "gauge", min: typeof m.min === "number" ? m.min : 0, max: typeof m.max === "number" ? m.max : 100,
          radius: "86%", splitNumber: 4, axisLabel: { fontSize: 8 }, pointer: { width: 3 },
          detail: { fontSize: 14, offsetCenter: [0, "58%"] }, data: [{ value: v }],
        }],
      };
    }
    case "geo-flow": {
      const pts = list("pointsData") as { name: string; value: number[] }[];
      if (!pts.length) return null;
      return {
        grid: { left: 34, right: 10, top: 10, bottom: 22, containLabel: true },
        xAxis: { type: "value", scale: true, axisLabel: SMALL, name: i18n.t("editor:ChartApiMapper.name_3"), nameTextStyle: { fontSize: 8 } },
        yAxis: { type: "value", scale: true, axisLabel: SMALL, name: i18n.t("editor:ChartApiMapper.name_4"), nameTextStyle: { fontSize: 8 } },
        series: [{
          type: "scatter", symbolSize: 8,
          data: pts.map((p) => p.value),
          label: { show: true, position: "top", fontSize: 8, formatter: (pp: { dataIndex: number }) => pts[pp.dataIndex]?.name ?? "" },
        }],
      };
    }
    default:
      return null;
  }
}

export function ChartApiMapperField({
  config,
  onChange,
  field,
}: {
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  field?: ConfigField;
}) {
  const apiConfig = useEditorStore((s) => s.apiConfig);
  const dataSources = useEditorStore((s) => s.dataSources);
  const buildAuthHeaders = useWebsiteAuthStore((s) => s.buildAuthHeaders);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [raw, setRaw] = useState<unknown>(null);
  const [cols, setCols] = useState<CandCol[]>([]);
  const previewRef = useRef<HTMLDivElement | null>(null);

  // 形状随组件定义走（configSchema 里该字段的 mapShape）：桑基问「起点/终点/流量」，
  // K 线问「开/收/低/高」，各图问各图的问题；没声明的一律按类目-数值老口径。
  const declaredShape = field?.mapShape as ChartMapShape | undefined;
  const shape: ChartMapShape = declaredShape && CHART_MAP_SHAPES[declaredShape] ? declaredShape : "name-value";
  const def = shapeDef(shape);
  const isNameValue = shape === "name-value";

  /** 当前已保存的角色路径（重新打开时回填下拉） */
  const roleValues = useMemo(() => {
    const out: Record<string, string> = {};
    for (const r of def.roles) out[r.key] = String(config[roleConfigKey(r.key)] ?? "");
    return out;
  }, [config, def.roles]);

  const missing = useMemo(() => shapeMissingRoles(shape, config), [shape, config]);

  const preview = useMemo<Record<string, unknown> | null>(() => {
    if (!raw || missing.length) return null;
    try {
      return applyChartMapping(raw, config as ChartDataMap) as unknown as Record<string, unknown>;
    } catch {
      return null;
    }
  }, [raw, config, missing.length]);

  const option = useMemo(() => (preview ? buildPreviewOption(shape, preview) : null), [shape, preview]);

  useEffect(() => {
    if (!previewRef.current) return;
    // 预览是辅助展示件，不是配置本体：canvas 环境不可用（jsdom 无 2d 上下文、
    // 零尺寸容器、GPU/合成层限制等）时 init/setOption 会在 zrender 内部抛错
    // （实测 `Cannot set properties of null (setting 'dpr')`）——若放任冒泡，
    // 整个接口面板跟着崩，用户连「配映射」这件事本身都做不了。兜底成预览区
    // 空白即可，映射角色与「获取并预览」链路不受影响。
    let inst: ReturnType<typeof echarts.init> | null = null;
    try {
      inst = echarts.init(previewRef.current);
      if (!option) {
        inst.setOption({
          title: {
            text: missing.length ? i18n.t(`editor:ChartApiMapper.t_5`, { p0: missing.map((r) => r.label.replace(/^这一列是|^这一列是/, "").replace(/（.*?）/g, "")).join("、") }) : i18n.t("editor:ChartApiMapper.s_6"),
            left: "center", top: "center", textStyle: { color: missing.length ? "#ed6c02" : "#999", fontSize: 11 },
          },
        });
      } else {
        // 第二参 true = notMerge：形状之间 option 骨架完全不同（有 singleAxis / parallel / visualMap…），
        // 沿用合并模式会把上一形状的残留键留在预览里，看着像「配错了还出图」。
        inst.setOption(option as Parameters<typeof inst.setOption>[0], true);
      }
    } catch {
      // 预览不可用：留空白，不打断配置
    }
    return () => {
      try { inst?.dispose(); } catch { /* dispose 失败同样忽略 */ }
    };
  }, [option, missing]);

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
        // 首次（尚无配置）按形状逐角色自动识别并写回
        if (missing.length === def.roles.filter((r) => r.required).length) {
          const det = autoDetectRoles(shape, c);
          if (!isNameValue) onChange("chartMapShape", shape);
          for (const r of def.roles) {
            if (det[r.key] !== undefined) onChange(roleConfigKey(r.key), det[r.key]);
          }
        }
      } else {
        setError(i18n.t("editor:ChartApiMapper.s_7"));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const setRole = (roleKey: string, path: string) => {
    if (!isNameValue) onChange("chartMapShape", shape);    // 只有结构型形状才需要落 shape
    onChange(roleConfigKey(roleKey), path);
  };

  const selectedOf = (roleKey: string): string[] =>
    (roleValues[roleKey] ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  const toggleMulti = (roleKey: string, path: string) => {
    const cur = selectedOf(roleKey);
    const next = cur.includes(path) ? cur.filter((p) => p !== path) : [...cur, path];
    setRole(roleKey, next.join(","));
  };

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
        <Button size="small" variant="outlined" onClick={handleFetch} disabled={loading} sx={{ fontSize: 10, minWidth: 0, px: 1 }}>
          {loading ? <CircularProgress size={10} sx={{ mr: 0.5 }} /> : null}
          {loading ? i18n.t("editor:ChartApiMapper.s_8") : i18n.t("editor:ChartApiMapper.s_9")}
        </Button>
        {!config.apiUrl && (
          <Typography sx={{ fontSize: 9, color: "text.disabled" }}>{i18n.t("editor:ChartApiMapper.s_10")}</Typography>
        )}
      </Box>

      {/* 本图数据形态：所有形状都说（含 name-value）。用户配接口前必须先知道「这张图吃
          什么形态的数据」，否则只能凭猜去改后端 —— 只给结构型图说、不给最常见的类目-数值图说，
          等于把最常用的一条路留在黑箱里。 */}
      <Typography sx={{ fontSize: 9, color: "text.disabled", mb: 0.5 }}>
        {i18n.t(`editor:ChartApiMapper.t_19`, { p0: def.label, p1: def.hint })}
      </Typography>

      {error && (
        <Typography sx={{ fontSize: 9.5, color: "error.main", mb: 0.5, wordBreak: "break-all" }}>{error}</Typography>
      )}

      {/* 实时预览（该图真实图型） */}
      <Box ref={previewRef} sx={{ width: "100%", height: 140, mb: 0.5, bgcolor: "action.hover", borderRadius: 0.75 }} />

      {/* 角色提问区：**拉取前后都在**（2026-10-30）。旧写法把整区挂在 cols.length>0 之后 →
          用户点进映射面板只看到一个空预览框，完全不知道该让后端返回什么、也不知道这张图要问几列；
          桑基与饼图的面板长得一模一样（形状差异化被空态吃掉了）。
          现在未拉取时问句照常列出、选列控件置灰并写明「拉取后可选」—— 看得见问题、点不动答案，
          不是能改但没反应的假控件。 */}
      <Box sx={{ mb: 0.5 }}>
        {def.roles.map((role) => {
          const hasCols = cols.length > 0;
          if (role.multi) {
            const picked = selectedOf(role.key);
            return (
              <Box key={role.key} sx={{ mb: 0.5 }}>
                <Typography sx={{ fontSize: 9.5, color: role.required && !picked.length ? "warning.main" : "text.secondary", mb: 0.25 }}>
                  {role.label}
                </Typography>
                {hasCols ? (
                  <Box sx={{ maxHeight: 160, overflowY: "auto", border: 1, borderColor: "divider", borderRadius: 0.75 }}>
                    {cols.map((c) => (
                      <FormControlLabel
                        key={c.path}
                        sx={{ display: "flex", alignItems: "center", gap: 0.5, px: 0.5, py: 0.1, m: 0, "&:hover": { bgcolor: "action.hover" } }}
                        control={<Checkbox size="small" checked={picked.includes(c.path)} onChange={() => toggleMulti(role.key, c.path)} sx={{ p: 0.25 }} />}
                        label={
                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: 10, fontFamily: "monospace" }}>{c.label}</Typography>
                            <Typography sx={{ fontSize: 8.5, color: "text.disabled", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {c.kind === "num" ? i18n.t("editor:ChartApiMapper.s_11") : i18n.t("editor:ChartApiMapper.s_12")} · {c.sample || "—"}
                            </Typography>
                          </Box>
                        }
                      />
                    ))}
                  </Box>
                ) : (
                  <Box sx={{ border: 1, borderColor: "divider", borderStyle: "dashed", borderRadius: 0.75, px: 0.75, py: 0.5 }}>
                    <Typography sx={{ fontSize: 9, color: "text.disabled" }}>{i18n.t("editor:ChartApiMapper.s_13")}</Typography>
                  </Box>
                )}
                {role.help && <Typography sx={{ fontSize: 8.5, color: "text.disabled", mt: 0.25 }}>{role.help}</Typography>}
              </Box>
            );
          }
          return (
            <Box key={role.key} sx={{ mb: 0.5 }}>
              <Typography sx={{ fontSize: 9.5, color: role.required && !roleValues[role.key] ? "warning.main" : "text.secondary", mb: 0.25 }}>
                {role.label}
                {role.kind === "num" ? i18n.t("editor:ChartApiMapper.s_14") : ""}
              </Typography>
              {hasCols ? (
                <Select
                  size="small"
                  fullWidth
                  value={roleValues[role.key] ?? ""}
                  onChange={(e) => setRole(role.key, e.target.value)}
                  sx={{ fontSize: 10, "& .MuiSelect-select": { py: 0.25, px: 0.5, fontSize: 10 } }}
                >
                  <MenuItem value="">{i18n.t("editor:ChartApiMapper.s_15")}</MenuItem>
                  {cols.map((c) => (
                    <MenuItem key={c.path} value={c.path} sx={{ fontSize: 11 }}>
                      {c.label}
                      <Box component="span" sx={{ ml: 0.5, color: "text.disabled", fontSize: 9 }}>
                        {c.kind === "num" ? i18n.t("editor:ChartApiMapper.s_16") : i18n.t("editor:ChartApiMapper.s_17")}
                      </Box>
                    </MenuItem>
                  ))}
                </Select>
              ) : (
                <TextField
                  size="small"
                  fullWidth
                  disabled
                  placeholder={i18n.t("editor:ChartApiMapper.s_18")}
                  sx={{ fontSize: 10, "& .MuiInputBase-input": { fontSize: 10 } }}
                />
              )}
              {role.help && <Typography sx={{ fontSize: 8.5, color: "text.disabled", mt: 0.25 }}>{role.help}</Typography>}
            </Box>
          );
        })}
      </Box>

      {cols.length === 0 && !loading && !error && (
        <Typography sx={{ fontSize: 9, color: "text.disabled" }}>
          {i18n.t(`editor:ChartApiMapper.t_20`)}
        </Typography>
      )}
    </Box>
  );
}
