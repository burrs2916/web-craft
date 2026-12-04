import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Chip from "@mui/material/Chip";
import Collapse from "@mui/material/Collapse";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditorStore } from "../../../store/editorStore";
import { GlobalDataSourceSelect } from "../../fields/GlobalDataSourceSelect";
import { componentRegistry } from "../../registry";
import { createDefaultApiConfig } from "../../../types/scene";
import { jsonObjectOf, jsonTextError, jsonTextOfRows } from "../../data/requestExtras";
import TuneIcon from "@mui/icons-material/Tune";
import LinkIcon from "@mui/icons-material/Link";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import BoltIcon from "@mui/icons-material/Bolt";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ViewColumnIcon from "@mui/icons-material/ViewColumn";
import FilterListIcon from "@mui/icons-material/FilterList";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableRow from "@mui/material/TableRow";
import Paper from "@mui/material/Paper";
import { SectionHeader, Hint, SettingRow, inputSx, type HeaderRow } from "../apiPanelShared";
import { ApiColumnsPickerField } from "../EditorPropertyPanel/ApiColumnsPicker";
import { TreeApiColumnsPickerField } from "../EditorPropertyPanel/TreeApiColumnsPicker";
import { RowFiltersEditorField } from "../EditorPropertyPanel/RowFiltersEditor";
import { ChartApiMapperField } from "../EditorPropertyPanel/ChartApiMapper";

/**
 * 「接口字段映射」的排除表 —— 这几个键**本面板已经渲染**（`apiFields` 生成的那批：
 * 接口地址 / 路径 / 方式 / 请求头 / 请求体 / 数据取值路径），不能在通用映射区重复出现。
 */
const API_MAPPING_RENDERED_KEYS = new Set([
  "apiUrl", "apiPath", "apiMethod", "apiHeaders", "apiBody", "apiDataPath", "apiInterval",
]);

interface ComponentApiSectionProps {
  /** 当前选中组件 id；传入后启用组件级接口视口（需组件存在且匹配） */
  componentId?: string;
  /** 从 API 面板跳转到事件 Tab 并定位指定事件绑定的回调（由 SceneEditor 提供） */
  onNavigateToEvent?: (bindingId: string) => void;
}

/**
 * 「当前组件 · 接口」可编辑视口。
 *
 * 组件级接口区（componentId 传入时启用）针对当前选中组件可直接编辑，
 * 字段与属性面板「数据源」一致（apiMethod / apiUrl / apiDataPath / apiInterval / authEnabled），
 * 通过 updateComponentConfig 写回，两处实时同步。
 *
 * 本区块是全局数据源绑定的**唯一 UI 入口**，由组件 schema 驱动（档位读 dataMode.options、
 * 显隐读各字段 hidden），契约测试守卫本文件源码中的这些标记。
 */
export function ComponentApiSection({ componentId, onNavigateToEvent }: ComponentApiSectionProps) {
  const apiConfig = useEditorStore((s) => s.apiConfig);
  const updateComponentConfig = useEditorStore((s) => s.updateComponentConfig);
  const selectComponent = useEditorStore((s) => s.selectComponent);
  const config = apiConfig ?? createDefaultApiConfig();

  // ── 当前组件（组件级接口视口）──
  const allComponents = useEditorStore((s) => s.components);
  const selComponent = componentId ? allComponents.find((c) => c.id === componentId) : undefined;
  const selCfg = selComponent?.config ?? {};
  // 数据模式取值（static | api | datasource | realtime …），档位列表与可见性均由组件自身 schema 决定。
  // 两类接法（勿混）：
  //   · 绑定型（metric/progress/form-slider/form-date/form-time）：dataMode 本身就是绑定开关，
  //     取 "datasource" 后由发布端 scaffold/data.ts 派生 value 绑定 → 运行时派发 data-update；
  //   · 展示型（echarts 全族/table/list/icon/媒体/部分表单 共 52 个）：dataMode 只有 static/api，
  //     绑定靠 dataSourceId 独立字段（引擎 withEffectiveConfig 用全局源配置覆盖本地取数配置）。
  // 因此面板**不硬编码** mode 档位、也不硬编码 dataSourceId 的显隐——一律读 schema，
  // 否则就是"假控件"（例如把 gauge 的 realtime 档吃掉、给展示型组件塞进语义不符的 datasource）。
  const selMode = String(selCfg.dataMode ?? "static");
  const selDef = selComponent ? componentRegistry.get(selComponent.type) : undefined;
  const schemaFields = selDef?.configSchema ?? [];
  const fieldOf = (key: string) => schemaFields.find((f) => f.key === key);
  /** 逐字段求 hidden(selCfg)：面板可见性与属性栏 schema 完全同源 */
  const isHidden = (key: string) => {
    const f = fieldOf(key);
    return Boolean(f?.hidden && f.hidden(selCfg));
  };
  /** 数据模式档位（含 datasource / realtime 等全部档位，读 schema options） */
  const modeOptions = (fieldOf("dataMode")?.options ?? []).map((o) => ({ v: String(o.value), label: o.label }));
  // 仅当组件 schema 声明了 dataSourceId 才提供「数据源绑定」——不给不消费该字段的组件放假控件
  const supportsDatasource = Boolean(fieldOf("dataSourceId"));
  // 仅当 schema 声明了请求头/请求体才渲染「高级请求」——同上，不给不消费的组件放假控件
  const supportsReqExtras = Boolean(fieldOf("apiHeaders") || fieldOf("apiBody"));
  // 「接口字段映射」：schema 里 group「数据源」的 api* 文本字段（接口响应中的取值/显示/子级字段名）。
  // 属性栏把「数据源」整组过滤，而本面板此前只按 key 取已知取数键 → 这批字段**有能力却无入口**
  // （form-cascader 的 apiValueField/apiLabelField/apiChildrenField、form-select、segmented、
  // form.ts、媒体族 apiSrcField 等同病）。此处按 schema 通用渲染，未声明该键的组件不受影响；
  // 排除表避开本面板已渲染的取数键，避免重复输入框。
  const mappingFields = schemaFields.filter(
    (f) =>
      f.group === i18n.t("editor:ComponentApiSection.s_1") &&
      f.type === "text" &&
      f.key.startsWith("api") &&
      !API_MAPPING_RENDERED_KEYS.has(f.key) &&
      !(f.hidden && f.hidden(selCfg)),
  );
  // 数据字段键：绑定型用 field，图表族用 dataField；都没有则不渲染该输入
  const fieldKey = fieldOf("field") ? "field" : fieldOf("dataField") ? "dataField" : "";
  /**
   * 「数据源绑定」与「本地接口」两个区块的可见性（2026-10-30 修复两端异形）：
   * 旧写法是一条三元链 —— 展示型组件的 dataSourceId **恒显示**（契约锁
   * datasource-panel-contract「绑定入口不会在某些状态下消失」），于是
   * `supportsDatasource && !isHidden(dataSourceId)` 对图表/级联等展示型**恒真**，
   * `selMode === "api"` 那一支永远走不到：用户点了「接口读取」档位，面板却只给绑定
   * 下拉，apiUrl/数据取值路径/图表接口映射全部不可达（能力齐、入口死）。
   * 现拆成两个独立判据：绑定入口继续恒在（契约不动），api 档且未绑全局源时
   * 本地接口区**叠加**出现；已绑定则 apiUrl 被字段自身 hidden 让位，与旧语义一致。
   */
  const bindingVisible = supportsDatasource && !isHidden("dataSourceId");
  const apiLocalVisible = selMode === "api" && !isHidden("apiUrl");
  const compFieldValue = fieldKey ? String(selCfg[fieldKey] ?? "") : "";
  // 认证三级：null/undefined 跟随全局；true=强制认证；false=强制不认证
  const selAuthRaw = (selCfg.authEnabled as boolean | null | undefined) ?? null;
  const selAuthEffective = selAuthRaw ?? Boolean(config.authEnabled);

  // ── 被组件事件 callApi 引用（联动角标）──
  // 关联条件 = 事件 callApi 且（其 url 匹配本组件接口 或 其 refreshSourceIds 含本组件 id）
  const eventBindings = useEditorStore((s) => s.eventBindings);
  const linkedEvents = useMemo(
    () =>
      (selComponent
        ? eventBindings.filter((b) => {
            if (b.targetAction !== "callApi") return false;
            const bUrl = typeof b.params?.url === "string" ? (b.params.url as string) : "";
            const refreshIds = Array.isArray(b.params?.refreshSourceIds)
              ? (b.params.refreshSourceIds as string[])
              : [];
            const urlMatches = !!bUrl && (!!(selCfg.apiUrl as string) && bUrl.includes(selCfg.apiUrl as string));
            const refreshMatches = refreshIds.includes(selComponent.id);
            return urlMatches || refreshMatches;
          })
        : []) as typeof eventBindings,
    [eventBindings, selComponent, selCfg.apiUrl],
  );

  const [colsExpanded, setColsExpanded] = useState(true);
  const [rowFilterExpanded, setRowFilterExpanded] = useState(false);
  // 图表「接口数据映射」默认展开：对图表族这就是接口取数的主操作区
  // （拉真实返回 → 自动识别字段 → 出预览），折叠它等于把唯一入口藏起来。
  const [chartMapExpanded, setChartMapExpanded] = useState(true);
  const [selExpanded, setSelExpanded] = useState(true);

  // ── 当前组件 · 接口可编辑（本地暂存 + blur 提交，字段与属性面板一致）──
  const compUpdate = useCallback(
    (patch: Record<string, unknown>) => {
      if (selComponent) updateComponentConfig(selComponent.id, patch);
    },
    [selComponent, updateComponentConfig],
  );

  const [compMethod, setCompMethod] = useState<string>(String(selCfg.apiMethod ?? "GET"));
  useEffect(() => setCompMethod(String(selCfg.apiMethod ?? "GET")), [selCfg.apiMethod]);
  const [compUrlInput, setCompUrlInput] = useState<string>(String(selCfg.apiUrl ?? ""));
  useEffect(() => setCompUrlInput(String(selCfg.apiUrl ?? "")), [selCfg.apiUrl]);
  const commitCompUrl = useCallback(() => {
    const v = compUrlInput.trim();
    if (v !== (selCfg.apiUrl ?? "")) compUpdate({ apiUrl: v });
  }, [compUrlInput, selCfg.apiUrl, compUpdate]);
  const [compPathInput, setCompPathInput] = useState<string>(String(selCfg.apiDataPath ?? ""));
  useEffect(() => setCompPathInput(String(selCfg.apiDataPath ?? "")), [selCfg.apiDataPath]);
  const commitCompPath = useCallback(() => {
    const v = compPathInput.trim();
    if (v !== (selCfg.apiDataPath ?? "")) compUpdate({ apiDataPath: v });
  }, [compPathInput, selCfg.apiDataPath, compUpdate]);
  const [compIntervalInput, setCompIntervalInput] = useState<string>(String(selCfg.apiInterval ?? ""));
  useEffect(() => setCompIntervalInput(String(selCfg.apiInterval ?? "")), [selCfg.apiInterval]);
  const commitCompInterval = useCallback(() => {
    const n = parseInt(compIntervalInput, 10);
    const v = isNaN(n) || n < 0 ? 0 : Math.round(n);
    setCompIntervalInput(String(v === 0 ? "" : v));
    if (v !== Number(selCfg.apiInterval ?? 0)) compUpdate({ apiInterval: v });
  }, [compIntervalInput, selCfg.apiInterval, compUpdate]);

  // 数据字段（datasource 绑定用，本地暂存 + blur 提交）；键名随组件族：表单族 field / 图表族 dataField
  const [compFieldInput, setCompFieldInput] = useState<string>(compFieldValue);
  useEffect(() => setCompFieldInput(compFieldValue), [compFieldValue]);
  const commitCompField = useCallback(() => {
    if (!selComponent || !fieldKey) return;
    const v = compFieldInput.trim();
    if (v !== String(selCfg[fieldKey] ?? "")) compUpdate({ [fieldKey]: v });
  }, [selComponent, fieldKey, compFieldInput, selCfg, compUpdate]);

  // ── 组件级「高级请求」：请求头（行式）/ 请求体（JSON 文本）──
  // 与全局「默认请求头」段同一范式（行编辑 + blur/增删整体提交），差别只在落库形状：
  // 全局 defaultHeaders 存对象（引擎按 __WC_* 注入），组件级 apiHeaders/apiBody 存 **JSON 文本**
  // —— schema 声明为 text、编辑端 safeParseJSON、发布端 dataLoader JSON.parse，三处同源。
  // 编码/校验一律走 `requestExtras` 口径，面板不得自己拼字符串（否则又是"多处字面量漂移"）。
  const [advExpanded, setAdvExpanded] = useState(false);
  const compHeaderRowsFrom = useCallback(
    (): HeaderRow[] => Object.entries(jsonObjectOf(selCfg.apiHeaders)).map(([key, value]) => ({ key, value })),
    [selCfg.apiHeaders],
  );
  const [compHeaderRows, setCompHeaderRows] = useState<HeaderRow[]>(compHeaderRowsFrom);
  useEffect(() => setCompHeaderRows(compHeaderRowsFrom()), [compHeaderRowsFrom]);
  const compHeaderRowsRef = useRef(compHeaderRows);
  compHeaderRowsRef.current = compHeaderRows;
  const commitCompHeaders = useCallback(
    (rows: HeaderRow[]) => {
      const text = jsonTextOfRows(rows);
      if (text !== String(selCfg.apiHeaders ?? "")) compUpdate({ apiHeaders: text });
    },
    [selCfg.apiHeaders, compUpdate],
  );
  const updateCompHeaderRow = useCallback((idx: number, patch: Partial<HeaderRow>) => {
    setCompHeaderRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }, []);
  const blurCompHeaderRow = useCallback(() => commitCompHeaders(compHeaderRowsRef.current), [commitCompHeaders]);
  const addCompHeaderRow = useCallback(() => {
    const next = [...compHeaderRowsRef.current, { key: "", value: "" }];
    setCompHeaderRows(next);
    commitCompHeaders(next);
  }, [commitCompHeaders]);
  const removeCompHeaderRow = useCallback(
    (idx: number) => {
      const next = compHeaderRowsRef.current.filter((_, i) => i !== idx);
      setCompHeaderRows(next);
      commitCompHeaders(next);
    },
    [commitCompHeaders],
  );

  const [compBodyInput, setCompBodyInput] = useState<string>(String(selCfg.apiBody ?? ""));
  useEffect(() => setCompBodyInput(String(selCfg.apiBody ?? "")), [selCfg.apiBody]);
  const commitCompBody = useCallback(() => {
    const v = compBodyInput.trim();
    if (v !== String(selCfg.apiBody ?? "")) compUpdate({ apiBody: v });
  }, [compBodyInput, selCfg.apiBody, compUpdate]);
  const compBodyError = jsonTextError(compBodyInput);
  const compHeadersConfigured = compHeaderRows.some((r) => r.key.trim() !== "");
  const compExtrasConfigured = compHeadersConfigured || String(selCfg.apiBody ?? "") !== "";

  // 认证三级：跟随全局=true(全局开时跟随)/强制认证/强制不认证
  const setCompAuth = useCallback(
    (v: boolean | null) => {
      if (!selComponent) return;
      if (v === null) {
        const { authEnabled: _, ...rest } = selCfg;
        void _;
        updateComponentConfig(selComponent.id, rest as Record<string, unknown>);
      } else {
        compUpdate({ authEnabled: v });
      }
    },
    [selComponent, selCfg, compUpdate, updateComponentConfig],
  );

  const navigateToEvent = useCallback(
    (bindingId: string) => {
      onNavigateToEvent?.(bindingId);
    },
    [onNavigateToEvent],
  );

  return (
    <Box>
      <SectionHeader
        title={i18n.t(`editor:ComponentApiSection.t_2`)}
        icon={<LinkIcon sx={{ fontSize: 16 }} />}
        expanded={selExpanded}
        onToggle={() => setSelExpanded(!selExpanded)}
        extra={
          selComponent ? (
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
              <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary", fontStyle: "italic", flexShrink: 0 }}>
                {i18n.t(`editor:ComponentApiSection.t_51`)}
              </Typography>
              <Typography variant="caption" sx={{ fontSize: 10, color: "text.disabled", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 100 }}>
                {selComponent.name}
              </Typography>
              {linkedEvents.length > 0 && (
                <Tooltip title={i18n.t(`editor:ComponentApiSection.t_3`, { p0: linkedEvents.length })} arrow placement="top">
                  <Chip
                    icon={<BoltIcon sx={{ fontSize: 12 }} />}
                    size="small"
                    label={i18n.t(`editor:ComponentApiSection.t_4`, { p0: linkedEvents.length })}
                    sx={{ fontSize: 9.5, height: 18, bgcolor: "action.selected", color: "primary.main" }}
                  />
                </Tooltip>
              )}
            </Box>
          ) : undefined
        }
      />
      <Collapse in={selExpanded} unmountOnExit>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1, pl: 0.5, pt: 0.5 }}>
          {!selComponent ? (
            <InterfaceOverview
              allComponents={allComponents}
              baseUrl={config.baseUrl}
              onPickComponent={selectComponent}
              onNavigateToEvent={navigateToEvent}
            />
          ) : (
            <>
              {/* 数据来源：档位与显隐全部来自组件 schema（不再硬编码 static/api） */}
              {modeOptions.length > 0 && !isHidden("dataMode") && (
                <SettingRow label={i18n.t("editor:ComponentApiSection.s_5")}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexWrap: "wrap" }}>
                    {modeOptions.map((m) => (
                      <Chip
                        key={m.v}
                        size="small"
                        label={m.label}
                        variant={selMode === m.v ? "filled" : "outlined"}
                        color={selMode === m.v ? "primary" : "default"}
                        onClick={() => compUpdate({ dataMode: m.v })}
                        sx={{ fontSize: 10, height: 22, cursor: "pointer" }}
                      />
                    ))}
                  </Box>
                </SettingRow>
              )}

              {/* 组件绑定：当前组件消费顶部「接口定义」里的哪一条，并取哪个数据字段。
                  本 Tab 的分工是「顶部定义接口 → 这里绑定组件」，不再把整站 URL 塞进组件。 */}
              {bindingVisible && (
                <>
                  <SettingRow label={i18n.t("editor:ComponentApiSection.s_6")}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <GlobalDataSourceSelect
                        value={String(selCfg.dataSourceId ?? "")}
                        onChange={(v) => compUpdate({ dataSourceId: v })}
                      />
                    </Box>
                  </SettingRow>
                  {fieldKey && !isHidden(fieldKey) && (
                    <SettingRow label={i18n.t("editor:ComponentApiSection.s_7")}>
                      <TextField
                        size="small"
                        value={compFieldInput}
                        onChange={(e) => setCompFieldInput(e.target.value)}
                        onBlur={commitCompField}
                        placeholder={i18n.t("editor:ComponentApiSection.s_8")}
                        sx={{ flex: 1, minWidth: 0, ...inputSx }}
                      />
                    </SettingRow>
                  )}
                  <Hint>
                    {selCfg.dataSourceId
                      ? i18n.t("editor:ComponentApiSection.s_9")
                      : i18n.t("editor:ComponentApiSection.s_10")}
                  </Hint>
                </>
              )}

              {apiLocalVisible && (
                <>
              {/* 服务器根地址（只读，来自「我的网站 → 全局配置」） */}
              <SettingRow label={i18n.t("editor:ComponentApiSection.s_11")}>
                <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 0.75 }}>
                  <Typography
                    variant="caption"
                    title={config.baseUrl || i18n.t("editor:ComponentApiSection.s_12")}
                    sx={{
                      fontFamily: "monospace",
                      fontSize: 10.5,
                      color: config.baseUrl ? "text.primary" : "text.disabled",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    {config.baseUrl || i18n.t("editor:ComponentApiSection.s_13")}
                  </Typography>
                  <Chip
                    size="small"
                    label={i18n.t("editor:ComponentApiSection.s_14")}
                    sx={{ height: 16, fontSize: 9, "& .MuiChip-label": { px: 0.6 }, flexShrink: 0 }}
                  />
                </Box>
              </SettingRow>
              <Hint>
                {i18n.t(`editor:ComponentApiSection.t_52`)}
              </Hint>

              {/* 接口方式 + 地址 */}
              <SettingRow label={i18n.t("editor:ComponentApiSection.s_15")}>
                <TextField
                  select
                  size="small"
                  value={compMethod}
                  onChange={(e) => {
                    setCompMethod(e.target.value);
                    compUpdate({ apiMethod: e.target.value });
                  }}
                  sx={{ width: 104, ...inputSx }}
                >
                  <MenuItem value="GET">GET</MenuItem>
                  <MenuItem value="POST">POST</MenuItem>
                  <MenuItem value="PUT">PUT</MenuItem>
                  <MenuItem value="DELETE">DELETE</MenuItem>
                </TextField>
                <TextField
                  size="small"
                  value={compUrlInput}
                  onChange={(e) => setCompUrlInput(e.target.value)}
                  onBlur={commitCompUrl}
                  placeholder={i18n.t("editor:ComponentApiSection.s_16")}
                  sx={{ flex: 1, minWidth: 0, ...inputSx }}
                />
              </SettingRow>
              <Hint>
                {selCfg.apiUrl && /^https?:\/\//i.test(String(selCfg.apiUrl))
                  ? i18n.t("editor:ComponentApiSection.s_17")
                  : selCfg.apiUrl
                    ? i18n.t(`editor:ComponentApiSection.t_19`, { p0: config.baseUrl || i18n.t("editor:ComponentApiSection.s_18") })
                    : i18n.t("editor:ComponentApiSection.s_20")}
              </Hint>

              <SettingRow label={i18n.t("editor:ComponentApiSection.s_21")}>
                <TextField
                  size="small"
                  value={compPathInput}
                  onChange={(e) => setCompPathInput(e.target.value)}
                  onBlur={commitCompPath}
                  placeholder={i18n.t("editor:ComponentApiSection.s_22")}
                  sx={{ flex: 1, minWidth: 0, ...inputSx }}
                />
                <TextField
                  size="small"
                  type="number"
                  value={compIntervalInput}
                  onChange={(e) => setCompIntervalInput(e.target.value)}
                  onBlur={commitCompInterval}
                  placeholder={i18n.t("editor:ComponentApiSection.s_23")}
                  sx={{ width: 84, ...inputSx }}
                  slotProps={{ htmlInput: { min: 0 } }}
                />
              </SettingRow>
              <Hint>
                {i18n.t(`editor:ComponentApiSection.t_53`)}
              </Hint>

              {/* 认证三级 */}
              <SettingRow label={i18n.t("editor:ComponentApiSection.s_24")}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexWrap: "wrap" }}>
                  <Chip
                    size="small"
                    label={i18n.t(`editor:ComponentApiSection.t_27`, { p0: config.authEnabled ? i18n.t("editor:ComponentApiSection.s_25") : i18n.t("editor:ComponentApiSection.s_26") })}
                    variant={selAuthRaw == null ? "filled" : "outlined"}
                    color={selAuthRaw == null ? "primary" : "default"}
                    onClick={() => setCompAuth(null)}
                    sx={{ fontSize: 10, height: 22, cursor: "pointer" }}
                  />
                  <Chip
                    size="small"
                    label={i18n.t("editor:ComponentApiSection.s_28")}
                    color={selAuthRaw === true ? "warning" : "default"}
                    variant={selAuthRaw === true ? "filled" : "outlined"}
                    onClick={() => setCompAuth(true)}
                    sx={{ fontSize: 10, height: 22, cursor: "pointer" }}
                  />
                  <Chip
                    size="small"
                    label={i18n.t("editor:ComponentApiSection.s_29")}
                    color={selAuthRaw === false ? "default" : "default"}
                    variant={selAuthRaw === false ? "filled" : "outlined"}
                    onClick={() => setCompAuth(false)}
                    sx={{ fontSize: 10, height: 22, cursor: "pointer" }}
                  />
                </Box>
              </SettingRow>
              <Typography variant="caption" sx={{ color: selAuthEffective ? "warning.main" : "text.disabled", fontSize: 10, lineHeight: 1.5, px: 0.5 }}>
                {selAuthEffective
                  ? i18n.t("editor:ComponentApiSection.s_30")
                  : i18n.t("editor:ComponentApiSection.s_31")}
              </Typography>

              {/* 表格专用决策段（schema 驱动：组件声明 apiColumns / rowFilters 键且未 hidden 才渲染，
                  不硬编码组件类型）。与左侧属性栏是同一组受控件，配置写回
                  config.tableData.columns / config.rowFilters，经 mergeColumnDefs /
                  行过滤口径在编辑区与发布端双端生效。 */}
              {fieldOf("apiColumns") && !isHidden("apiColumns") && (
                <Box sx={{ mt: 1 }}>
                  <SectionHeader
                    title={i18n.t("editor:ComponentApiSection.s_32")}
                    icon={<ViewColumnIcon sx={{ fontSize: 16 }} />}
                    expanded={colsExpanded}
                    onToggle={() => setColsExpanded(!colsExpanded)}
                  />
                  <Collapse in={colsExpanded} unmountOnExit>
                    <Box sx={{ pl: 0.5, pt: 0.5 }}>
                      {fieldOf("apiColumns")?.type === "tree-api-columns-picker" ? (
                        <TreeApiColumnsPickerField
                          config={selCfg}
                          onChange={(key, value) => compUpdate({ [key]: value })}
                        />
                      ) : (
                        <ApiColumnsPickerField
                          config={selCfg}
                          onChange={(key, value) => compUpdate({ [key]: value })}
                        />
                      )}
                    </Box>
                  </Collapse>
                </Box>
              )}
              {fieldOf("rowFilters") && !isHidden("rowFilters") && (
                <Box sx={{ mt: 1 }}>
                  <SectionHeader
                    title={i18n.t("editor:ComponentApiSection.s_33")}
                    icon={<FilterListIcon sx={{ fontSize: 16 }} />}
                    expanded={rowFilterExpanded}
                    onToggle={() => setRowFilterExpanded(!rowFilterExpanded)}
                  />
                  <Collapse in={rowFilterExpanded} unmountOnExit>
                    <Box sx={{ pl: 0.5, pt: 0.5 }}>
                      <RowFiltersEditorField
                        config={selCfg}
                        onChange={(key, value) => compUpdate({ [key]: value })}
                      />
                    </Box>
                  </Collapse>
                </Box>
              )}

              {/* 接口字段映射：schema 声明了 api* 文本字段的组件在此获得唯一入口
                  （属性栏已把「数据源」整组过滤）。非受控 + blur 提交 ——
                  受控直连会让每敲一个字都改写 config，进而触发一次取数请求。 */}
              {mappingFields.map((f) => {
                const cur = String(selCfg[f.key] ?? "");
                return (
                  <SettingRow key={f.key} label={f.label}>
                    <TextField
                      size="small"
                      key={`${selComponent?.id ?? ""}-${f.key}-${cur}`}
                      defaultValue={cur}
                      onBlur={(e) => {
                        const v = e.target.value;
                        if (v !== String(selCfg[f.key] ?? "")) compUpdate({ [f.key]: v });
                      }}
                      placeholder={typeof f.placeholder === "string" ? f.placeholder : undefined}
                      sx={{ flex: 1, minWidth: 0, ...inputSx }}
                    />
                  </SettingRow>
                );
              })}
              {mappingFields.length > 0 && (
                <Hint>
                  {i18n.t(`editor:ComponentApiSection.t_54`)}
                </Hint>
              )}

              {/* 图表接口数据映射（schema 里 type:"chart-api-mapper" 的字段，group「数据源」）。
                  属性栏把「数据源」整组过滤掉（产品决策：数据接入统一在 API 面板），所以图表族的
                  「把后端任意返回 JSON 对应到本图」这一步在本面板落地。字段自身 hidden 已含
                  i18n.t(`editor:ComponentApiSection.t_34`) 的判据，与属性栏同源；非图表组件无此字段
                  → mapperField 为空整段不渲染（不给别的组件放假控件）。写回走 config 的
                  chartMap* 三键，编辑区与发布端两端同构消费（见 chartMappingShapes.ts /
                  applyChartMapping.ts）。 */}
              {(() => {
                const mapperField = schemaFields.find(
                  (f) => f.type === "chart-api-mapper" && !(f.hidden && f.hidden(selCfg)),
                );
                if (!mapperField) return null;
                return (
                  <Box sx={{ mt: 1 }}>
                    <SectionHeader
                      title={mapperField.label || i18n.t("editor:ComponentApiSection.s_35")}
                      icon={<TuneIcon sx={{ fontSize: 16 }} />}
                      expanded={chartMapExpanded}
                      onToggle={() => setChartMapExpanded(!chartMapExpanded)}
                    />
                    <Collapse in={chartMapExpanded} unmountOnExit>
                      <Box sx={{ pl: 0.5, pt: 0.5 }}>
                        <ChartApiMapperField
                          field={mapperField}
                          config={selCfg}
                          onChange={(key, value) => compUpdate({ [key]: value })}
                        />
                      </Box>
                    </Collapse>
                  </Box>
                );
              })()}

              {/* 高级请求：请求头 / 请求体。schema 里这两键是 group「数据源」的 text 字段，
                  而属性栏把「数据源」整组过滤 → 此处是唯一可编辑入口（与下方全局「默认请求头」段同一范式）。
                  落库形状 = JSON 文本（schema text / 编辑端 safeParseJSON / 发布端 JSON.parse 三处同源），
                  编码与校验一律走 requestExtras 口径，面板不自己拼字符串。 */}
              {supportsReqExtras && (
                <Box sx={{ mt: 0.5 }}>
                  <SectionHeader
                    title={i18n.t("editor:ComponentApiSection.s_36")}
                    icon={<TuneIcon sx={{ fontSize: 16 }} />}
                    expanded={advExpanded}
                    onToggle={() => setAdvExpanded(!advExpanded)}
                    extra={
                      compExtrasConfigured ? (
                        <Typography variant="caption" sx={{ fontSize: 10, color: "primary.main", fontWeight: 700 }}>
                          {i18n.t(`editor:ComponentApiSection.t_55`)}
                        </Typography>
                      ) : undefined
                    }
                  />
                  <Collapse in={advExpanded} unmountOnExit>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75, pl: 0.5, pt: 0.5 }}>
                      <Typography variant="caption" sx={{ fontSize: 10.5, fontWeight: 700, color: "text.secondary" }}>
                        {i18n.t(`editor:ComponentApiSection.t_56`)}
                      </Typography>
                      {compHeaderRows.map((row, i) => (
                        <Box key={i} sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
                          <TextField
                            size="small"
                            value={row.key}
                            onChange={(e) => updateCompHeaderRow(i, { key: e.target.value })}
                            onBlur={blurCompHeaderRow}
                            placeholder="Header"
                            sx={{ flex: 1, minWidth: 0, ...inputSx }}
                          />
                          <TextField
                            size="small"
                            value={row.value}
                            onChange={(e) => updateCompHeaderRow(i, { value: e.target.value })}
                            onBlur={blurCompHeaderRow}
                            placeholder="Value"
                            sx={{ flex: 1, minWidth: 0, ...inputSx }}
                          />
                          <Tooltip title={i18n.t("editor:ComponentApiSection.s_37")}>
                            <IconButton
                              size="small"
                              onClick={() => removeCompHeaderRow(i)}
                              sx={{ color: "text.disabled", "&:hover": { color: "error.main" }, flexShrink: 0 }}
                            >
                              <DeleteOutlineRoundedIcon sx={{ fontSize: 16 }} />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      ))}
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddIcon sx={{ fontSize: 15 }} />}
                        onClick={addCompHeaderRow}
                        sx={{ textTransform: "none", fontSize: 12, alignSelf: "flex-start" }}
                      >
                        {i18n.t(`editor:ComponentApiSection.t_57`)}
                      </Button>

                      <Divider sx={{ my: 0.5 }} />

                      <Typography variant="caption" sx={{ fontSize: 10.5, fontWeight: 700, color: "text.secondary" }}>
                        {i18n.t(`editor:ComponentApiSection.t_58`)}
                      </Typography>
                      <TextField
                        size="small"
                        multiline
                        minRows={2}
                        maxRows={6}
                        value={compBodyInput}
                        onChange={(e) => setCompBodyInput(e.target.value)}
                        onBlur={commitCompBody}
                        placeholder='{"id":1}'
                        error={Boolean(compBodyError)}
                        helperText={compBodyError ?? undefined}
                        sx={{ "& .MuiInputBase-input": { fontSize: 12, fontFamily: "monospace" } }}
                      />
                      <Hint>
                        {i18n.t(`editor:ComponentApiSection.t_59`)}
                      </Hint>
                    </Box>
                  </Collapse>
                </Box>
              )}

              {/* 联动角标：被事件 callApi 引用 */}
              {linkedEvents.length > 0 && (
                <Box sx={{ mt: 0.5, borderTop: 1, borderColor: "divider", pt: 1, pl: 0.5 }}>
                  <Typography variant="caption" sx={{ fontSize: 10.5, fontWeight: 700, color: "text.primary", display: "flex", alignItems: "center", gap: 0.5 }}>
                    <BoltIcon sx={{ fontSize: 12, color: "primary.main" }} />
                    {i18n.t(`editor:ComponentApiSection.t_60`, { p0: linkedEvents.length })}
                  </Typography>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, mt: 0.5 }}>
                    {linkedEvents.map((b) => {
                      const src = allComponents.find((c) => c.id === b.sourceComponentId);
                      const refreshIds = Array.isArray(b.params?.refreshSourceIds)
                        ? (b.params.refreshSourceIds as string[])
                        : [];
                      const isRefreshDep = refreshIds.includes(selComponent?.id ?? "");
                      const rel = isRefreshDep && src ? i18n.t(`editor:ComponentApiSection.t_38`, { p0: src.name }) : i18n.t(`editor:ComponentApiSection.t_39`, { p0: src?.name ?? b.sourceComponentId });
                      return (
                        <Box key={b.id} sx={{ display: "flex", alignItems: "center", gap: 0.5, fontSize: 10, color: "text.secondary" }}>
                          <BoltIcon sx={{ fontSize: 10, flexShrink: 0 }} />
                          <Typography variant="caption" sx={{ fontSize: 10, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {rel}
                          </Typography>
                          <Tooltip title={i18n.t("editor:ComponentApiSection.s_40")} arrow placement="top">
                            <IconButton size="small" onClick={() => navigateToEvent(b.id)} sx={{ p: 0.25 }}>
                              <ArrowForwardIcon sx={{ fontSize: 12 }} />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>
              )}

                </>
              )}

              {!bindingVisible && !apiLocalVisible && (
                <Hint>
                  {modeOptions.length === 0 && !supportsDatasource
                    ? i18n.t("editor:ComponentApiSection.s_41")
                    : i18n.t("editor:ComponentApiSection.s_42")}
                </Hint>
              )}

              {/* 回头路：切成 api / 绑定数据源后，属性栏的「数据源」组恒被过滤，此处是唯一出口。
                  同时清 dataSourceId——展示型组件绑定后模式档位被 schema 隐藏，只剩这一条退路。 */}
              {(selMode !== "static" || Boolean(selCfg.dataSourceId)) && (
                <Button
                  size="small"
                  variant="text"
                  onClick={() => compUpdate({ dataMode: "static", dataSourceId: "" })}
                  sx={{ alignSelf: "flex-start", textTransform: "none", fontSize: 10.5, color: "text.secondary" }}
                >
                  {i18n.t(`editor:ComponentApiSection.t_61`)}
                </Button>
              )}
            </>
          )}
        </Box>
      </Collapse>
      <Divider sx={{ mt: 1.5 }} />
    </Box>
  );
}

// ─── InterfaceOverview ───────────────────────────────────────────────────────────
// 未选组件时展示的「当前视图接口一览（具体 API）」。
// 目的：让用户一眼看到哪些组件接了 API、各 endpoint 被多少组件消费、
//       认证/轮询状态如何，点击行直接选中对应组件跳到右侧编辑视口。
// 完整地址 = 全局根地址 + 组件里的相对路径，与 API Tab 的「具体接口」同一口径。

interface InterfaceOverviewProps {
  allComponents: { id: string; type: string; name: string; config: Record<string, unknown> }[];
  baseUrl: string;
  onPickComponent: (id: string) => void;
  /** 跳转到事件 Tab 定位指定 binding（全局图谱也需要这个入口） */
  onNavigateToEvent?: (bindingId: string) => void;
}

interface EndpointRow {
  method: string;
  endpoint: string;
  consumers: { id: string; name: string; type: string }[];
  authEnabled: boolean | null;
  interval: number;
  boundToSource: boolean;
  /** 被多少事件 callApi 引用（endpoint 匹配或 refreshSourceIds 命中消费者组件） */
  linkedEventCount: number;
  /** 其中任意一个 bindingId（用于跳转） */
  sampleBindingId?: string;
}

function InterfaceOverview({ allComponents, baseUrl, onPickComponent, onNavigateToEvent }: InterfaceOverviewProps) {
  const dataSources = useEditorStore((s) => s.dataSources) ?? [];
  const eventBindings = useEditorStore((s) => s.eventBindings);

  // 1. 筛出有 API 相关配置的组件（有 apiUrl/apiPath/dataSourceId 或 dataMode==="api"）
  const apiComponents = useMemo(() => {
    return allComponents.filter((c) => {
      const cfg = c.config ?? {};
      const hasLocalApi = Boolean(cfg.apiUrl || cfg.apiPath) || String(cfg.dataMode ?? "") === "api";
      const hasBinding = Boolean(cfg.dataSourceId);
      return hasLocalApi || hasBinding;
    });
  }, [allComponents]);

  // 2. 按 endpoint 聚合（去重），同一 endpoint 可能被多组件消费
  const endpointGroups = useMemo<Record<string, EndpointRow>>(
    () => {
      const groups: Record<string, EndpointRow> = {};
      for (const comp of apiComponents) {
        const cfg = comp.config ?? {};
        const boundSourceId = String(cfg.dataSourceId ?? "");
        let method = String(cfg.apiMethod ?? "GET");
        let endpoint = "";
        let authRaw = cfg.authEnabled as boolean | null | undefined;
        let interval = Number(cfg.apiInterval ?? 0);

        if (boundSourceId) {
          // 优先从绑定的全局数据源取接口配置
          const src = dataSources.find((d) => d.id === boundSourceId);
          if (src) {
            method = String(src.apiMethod ?? method);
            endpoint = String(src.apiUrl ?? src.apiPath ?? "");
            authRaw = src.authEnabled ?? authRaw;
            interval = Number(src.apiInterval ?? interval);
          }
        } else {
          endpoint = String(cfg.apiUrl ?? cfg.apiPath ?? "");
        }

        // 计算完整 endpoint（相对路径拼 baseUrl）
        const displayEndpoint = (() => {
          if (!endpoint) return "";
          if (/^https?:\/\//i.test(endpoint)) return endpoint;
          if (baseUrl) {
            const b = baseUrl.replace(/\/+$/, "");
            const e = endpoint.replace(/^\/+/, "");
            return `${b}/${e}`;
          }
          return endpoint;
        })();

        if (!displayEndpoint) continue;    // 没有实际 endpoint 的跳过

        const key = `${method} ${displayEndpoint}`;
        if (!groups[key]) {
          groups[key] = {
            method,
            endpoint: displayEndpoint,
            consumers: [],
            authEnabled: authRaw ?? null,
            interval,
            boundToSource: Boolean(boundSourceId),
            linkedEventCount: 0,
          };
        }
        groups[key].consumers.push({ id: comp.id, name: comp.name, type: comp.type });
      }

      // 计算每个 endpoint 被多少事件 callApi 引用
      for (const row of Object.values(groups)) {
        const consumerIds = row.consumers.map((c) => c.id);
        let count = 0;
        let sample: string | undefined;
        for (const b of eventBindings) {
          if (b.targetAction !== "callApi") continue;
          const bUrl = typeof b.params?.url === "string" ? (b.params.url as string) : "";
          const refreshIds = Array.isArray(b.params?.refreshSourceIds)
            ? (b.params.refreshSourceIds as string[])
            : [];
          const urlMatch = bUrl && (bUrl === row.endpoint || bUrl.endsWith(row.endpoint));
          const refreshMatch = refreshIds.some((rid) => consumerIds.includes(rid));
          if (urlMatch || refreshMatch) {
            count++;
            if (!sample) sample = b.id;
          }
        }
        row.linkedEventCount = count;
        row.sampleBindingId = sample;
      }

      return groups;
    },
    [apiComponents, dataSources, baseUrl, eventBindings],
  );

  const endpointList = Object.values(endpointGroups).sort((a, b) => a.endpoint.localeCompare(b.endpoint));

  // 3. 统计数字
  const totalWithApi = apiComponents.length;
  const totalEndpoints = endpointList.length;
  const totalBound = apiComponents.filter((c) => Boolean(c.config?.dataSourceId)).length;

  // 4. 空态
  if (totalWithApi === 0) {
    return (
      <Box sx={{ p: 2, textAlign: "center" }}>
        <Typography variant="caption" sx={{ fontSize: 12, fontWeight: 600, color: "text.secondary", display: "block", mb: 1 }}>
          {i18n.t(`editor:ComponentApiSection.t_62`)}
        </Typography>
        <Typography variant="caption" sx={{ fontSize: 10.5, color: "text.disabled", lineHeight: 1.6 }}>
          {i18n.t(`editor:ComponentApiSection.t_63`)}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {/* 统计 chips */}
      <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
        <Chip
          size="small"
          label={i18n.t(`editor:ComponentApiSection.t_43`, { p0: totalWithApi })}
          sx={{ fontSize: 10, height: 22, bgcolor: "action.selected" }}
        />
        <Chip
          size="small"
          label={i18n.t(`editor:ComponentApiSection.t_44`, { p0: totalEndpoints })}
          sx={{ fontSize: 10, height: 22 }}
        />
        {totalBound > 0 && (
          <Chip
            size="small"
            label={i18n.t(`editor:ComponentApiSection.t_45`, { p0: totalBound })}
            color="info"
            variant="outlined"
            sx={{ fontSize: 10, height: 22 }}
          />
        )}
      </Box>

      {/* endpoint 表格 */}
      <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 320 }}>
        <Table size="small" stickyHeader sx={{ "& .MuiTableCell-root": { py: 0.5, fontSize: 11 } }}>
          <TableBody>
            {endpointList.map((row) => {
              const authLabel = row.authEnabled === null ? i18n.t("editor:ComponentApiSection.s_46") : row.authEnabled ? i18n.t("editor:ComponentApiSection.s_47") : i18n.t("editor:ComponentApiSection.s_48");
              const authColor = row.authEnabled === true ? "warning.main" : row.authEnabled === false ? "text.disabled" : "primary.main";
              return (
                <TableRow
                  key={`${row.method}-${row.endpoint}`}
                  hover
                  sx={{ cursor: "pointer" }}
                  onClick={() => {
                    // 点击行 → 选中第一个消费者组件
                    if (row.consumers.length > 0) onPickComponent(row.consumers[0].id);
                  }}
                >
                  <TableCell sx={{ width: 60, fontWeight: 700, color: row.method === "GET" ? "success.main" : "warning.main" }}>
                    {row.method}
                  </TableCell>
                  <TableCell sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="caption" sx={{ fontFamily: "monospace", fontSize: 10.5, color: "text.primary", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 280 }}>
                      {row.endpoint}
                    </Typography>
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.25, mt: 0.25 }}>
                      {row.consumers.map((c) => (
                        <Chip
                          key={c.id}
                          size="small"
                          label={c.name}
                          onClick={(e) => { e.stopPropagation(); onPickComponent(c.id); }}
                          sx={{ fontSize: 9, height: 18, cursor: "pointer" }}
                        />
                      ))}
                    </Box>
                  </TableCell>
                  <TableCell sx={{ width: 56, textAlign: "center" }}>
                    <Typography variant="caption" sx={{ fontSize: 10, color: authColor, fontWeight: 600 }}>
                      {authLabel}
                    </Typography>
                  </TableCell>
                  <TableCell sx={{ width: 50, textAlign: "center" }}>
                    {row.interval > 0 ? (
                      <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary" }}>
                        {row.interval}s
                      </Typography>
                    ) : (
                      <Typography variant="caption" sx={{ fontSize: 10, color: "text.disabled" }}>—</Typography>
                    )}
                  </TableCell>
                  <TableCell sx={{ width: 44, textAlign: "center" }}>
                    {row.boundToSource && (
                      <Chip size="small" label={i18n.t("editor:ComponentApiSection.s_49")} sx={{ fontSize: 8, height: 16, bgcolor: "info.dark", color: "white" }} />
                    )}
                  </TableCell>
                  <TableCell sx={{ width: 60, textAlign: "center" }}>
                    {row.linkedEventCount > 0 ? (
                      <Tooltip title={i18n.t(`editor:ComponentApiSection.t_50`, { p0: row.linkedEventCount })} arrow placement="top">
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (row.sampleBindingId) onNavigateToEvent?.(row.sampleBindingId);
                          }}
                          sx={{ p: 0.25 }}
                        >
                          <BoltIcon sx={{ fontSize: 14, color: "primary.main" }} />
                        </IconButton>
                      </Tooltip>
                    ) : (
                      <Typography variant="caption" sx={{ fontSize: 10, color: "text.disabled" }}>—</Typography>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <Hint>
        {i18n.t(`editor:ComponentApiSection.t_64`)}
      </Hint>
    </Box>
  );
}