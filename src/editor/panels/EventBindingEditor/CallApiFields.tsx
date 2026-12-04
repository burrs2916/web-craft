import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Button from "@mui/material/Button";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import type { EventBindingForm } from "./useEventBindingForm";
import i18n from "../../../core/i18n";
import { useEditorStore } from "../../../store/editorStore";
import { apiDataSourceOptions, endpointOfDataSource } from "../../data/endpointRef";

/** 动作类型为「调用接口」时的表单分区（请求来源 / 地址 / 请求体 / 请求头 / 响应落地）。 */
export function CallApiFields({
  form,
  onNavigateToApi,
}: {
  form: EventBindingForm;
  /** 跳转到 API Tab 并选中指定组件（用于 callApi → 查看该组件接口配置） */
  onNavigateToApi?: (compId: string) => void;
}) {
  const {
    sourceComp,
    sourceCompApi,
    bindCompApi, setBindCompApi,
    apiDataSourceId, setApiDataSourceId,
    apiUrl, setApiUrl,
    apiMethod, setApiMethod,
    apiBody, setApiBody,
    apiAuth, setApiAuth,
    apiHeadersText, setApiHeadersText,
    apiResponsePath, setApiResponsePath,
    apiWriteVar, setApiWriteVar,
    apiVarPersist, setApiVarPersist,
    sceneVarNames,
    apiRefreshSources, setApiRefreshSources,
    apiTargetComponents,
  } = form;

  // ── 匹配：这个 callApi 地址对应哪个组件的 API 配置 ──
  const components = useEditorStore((s) => s.components);
  const dataSources = useEditorStore((s) => s.dataSources) ?? [];
  const apiConfig = useEditorStore((s) => s.apiConfig);

  /** 拼接 baseUrl + path 成完整 endpoint，用于匹配 */
  const buildEndpoint = (baseUrl: string, path: string) => {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    if (baseUrl) {
      const b = baseUrl.replace(/\/+$/, "");
      const e = path.replace(/^\/+/, "");
      return `${b}/${e}`;
    }
    return path;
  };

  /** 从 components/dataSources 中找 apiUrl 匹配的组件 id */
  const matchedCompId = (() => {
    const urlToMatch = bindCompApi
      ? (sourceCompApi?.url ?? "")
      : apiUrl;
    if (!urlToMatch) return undefined;

    for (const comp of components) {
      const cfg = comp.config ?? {};
      const boundSourceId = String(cfg.dataSourceId ?? "");
      let candidate = "";
      if (boundSourceId) {
        const src = dataSources.find((d) => d.id === boundSourceId);
        if (src) candidate = String(src.apiUrl ?? src.apiPath ?? "");
      } else {
        candidate = String(cfg.apiUrl ?? cfg.apiPath ?? "");
      }
      if (!candidate) continue;
      const fullCandidate = buildEndpoint(apiConfig?.baseUrl ?? "", candidate);
      if (fullCandidate === urlToMatch || fullCandidate.endsWith(urlToMatch) || urlToMatch.endsWith(fullCandidate)) {
        return comp.id;
      }
    }
    return undefined;
  })();

  const showApiJump = Boolean(onNavigateToApi) && Boolean(matchedCompId);

  // 接口定义引用模式：地址/方式随定义活引用（改定义即全绑定生效，不在绑定侧落实体地址）
  const definitionMode = !bindCompApi && Boolean(apiDataSourceId);
  const referencedDs = definitionMode
    ? dataSources.find((d) => d.id === apiDataSourceId)
    : undefined;
  const referencedEndpoint = endpointOfDataSource(referencedDs);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      {/* 绑定源：本组件接口 / 接口定义 / 自定义 URL */}
      <TextField
        select
        size="small"
        label={i18n.t("editor:CallApiFields.s_1")}
        value={bindCompApi ? "boundComp" : definitionMode ? "definition" : "custom"}
        onChange={(e) => {
          const v = e.target.value;
          setBindCompApi(v === "boundComp");
          // 请求来源互斥：切走"引用接口定义"时清引用，切走"绑定组件"时清绑定（UI 层与保存层双保险）
          if (v === "definition") {
            setApiDataSourceId(apiDataSourceId || dataSources.find((d) => d.dataMode === "api")?.id || "");
          } else {
            setApiDataSourceId("");
          }
          if (v === "boundComp" && sourceCompApi) {
            setApiUrl(sourceCompApi.url);
            setApiMethod(sourceCompApi.method);
          }
        }}
        fullWidth
        slotProps={{
          select: {
            native: false,
          },
        }}
      >
        <MenuItem value="custom">{i18n.t("editor:CallApiFields.s_2")}</MenuItem>
        <MenuItem value="definition" disabled={apiDataSourceOptions(dataSources).length === 0}>
          {apiDataSourceOptions(dataSources).length > 0
            ? i18n.t("editor:CallApiFields.s_3")
            : i18n.t("editor:CallApiFields.s_4")}
        </MenuItem>
        <MenuItem value="boundComp" disabled={!sourceCompApi}>
          {sourceCompApi
            ? i18n.t(`editor:CallApiFields.t_4`, { p0: sourceComp?.name ?? i18n.t("editor:CallApiFields.s_5") })
            : i18n.t("editor:CallApiFields.s_6")}
        </MenuItem>
      </TextField>

      {bindCompApi ? (
        // 绑定组件接口：只读摘要 + 跳转按钮
        <Box sx={{ px: 0.5 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontSize: 11, color: "text.primary", wordBreak: "break-all", mb: 0.25 }}>
                {sourceCompApi?.url ?? i18n.t("editor:CallApiFields.s_8")}
              </Typography>
              <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary" }}>
                {sourceCompApi?.method ?? "GET"}
                {sourceCompApi && sourceCompApi.interval > 0 ? i18n.t(`editor:CallApiFields.t_7`, { p0: sourceCompApi.interval }) : ""} · {i18n.t("editor:CallApiFields.saveNote")}
              </Typography>
            </Box>
            {showApiJump && (
              <Button
                size="small"
                endIcon={<ArrowForwardIcon sx={{ fontSize: 14 }} />}
                onClick={() => onNavigateToApi?.(matchedCompId!)}
                sx={{ fontSize: 10, textTransform: "none", minWidth: "auto", px: 0.75, flexShrink: 0 }}
              >
                {i18n.t("editor:CallApiFields.t_38")}
              </Button>
            )}
          </Box>
        </Box>
      ) : definitionMode ? (
        // 引用接口定义：选择定义 + 只读摘要（地址/方式随定义活引用，不在绑定侧手填）
        <>
          <TextField
            select
            size="small"
            label={i18n.t("editor:CallApiFields.s_10")}
            value={apiDataSourceId}
            onChange={(e) => setApiDataSourceId(e.target.value)}
            fullWidth
          >
            {apiDataSourceOptions(dataSources).map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
            ))}
          </TextField>
          <Box sx={{ px: 0.5 }}>
            <Typography variant="body2" sx={{ fontSize: 11, color: referencedEndpoint ? "text.primary" : "error.main", wordBreak: "break-all", mb: 0.25 }}>
              {referencedEndpoint ? referencedEndpoint.path : i18n.t("editor:CallApiFields.path_9")}
            </Typography>
            <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary" }}>
              {referencedEndpoint ? `${referencedEndpoint.method} · ` : ""}{i18n.t("editor:CallApiFields.relativePathNote")}
            </Typography>
          </Box>
        </>
      ) : (
        <>
          <Box sx={{ display: "flex", gap: 0.75, alignItems: "flex-end" }}>
            <TextField
              size="small"
              label={i18n.t("editor:CallApiFields.s_11")}
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="https://api.example.com/xxx"
              fullWidth
              required
              helperText={i18n.t("editor:CallApiFields.s_13")}
            />
            {showApiJump && (
              <Button
                size="small"
                endIcon={<ArrowForwardIcon sx={{ fontSize: 14 }} />}
                onClick={() => onNavigateToApi?.(matchedCompId!)}
                sx={{ fontSize: 10, textTransform: "none", minWidth: "auto", px: 0.75 }}
              >
                API
              </Button>
            )}
          </Box>
          <TextField
            select
            size="small"
            label={i18n.t("editor:CallApiFields.s_14")}
            value={apiMethod}
            onChange={(e) => setApiMethod(e.target.value)}
            fullWidth
          >
            <MenuItem value="GET">{i18n.t("editor:CallApiFields.s_15")}</MenuItem>
            <MenuItem value="POST">{i18n.t("editor:CallApiFields.s_16")}</MenuItem>
            <MenuItem value="PUT">{i18n.t("editor:CallApiFields.s_17")}</MenuItem>
            <MenuItem value="PATCH">{i18n.t("editor:CallApiFields.s_18")}</MenuItem>
            <MenuItem value="DELETE">{i18n.t("editor:CallApiFields.s_19")}</MenuItem>
          </TextField>
        </>
      )}
      <TextField
        size="small"
        label={i18n.t("editor:CallApiFields.s_20")}
        value={apiBody}
        onChange={(e) => setApiBody(e.target.value)}
        placeholder='{"key": "value"}'
        fullWidth
        multiline
        minRows={2}
        maxRows={4}
        sx={{ "& .MuiInputBase-input": { fontFamily: "monospace", fontSize: "0.8rem" } }}
      />
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography variant="caption" sx={{ fontSize: 11, color: "text.secondary", flex: 1 }}>
          {i18n.t("editor:CallApiFields.t_40")}
        </Typography>
        <input
          type="checkbox"
          style={{ accentColor: "#1976d2", width: 16, height: 16, cursor: "pointer" }}
          checked={apiAuth}
          onChange={(e) => setApiAuth(e.target.checked)}
        />
      </Box>

      {/* 请求头 */}
      <TextField
        size="small"
        label={i18n.t("editor:CallApiFields.s_21")}
        value={apiHeadersText}
        onChange={(e) => setApiHeadersText(e.target.value)}
        placeholder={'X-Custom-Key: value\nContent-Type: application/json'}
        fullWidth
        multiline
        minRows={2}
        maxRows={4}
        slotProps={{ htmlInput: { spellCheck: false } }}
        sx={{ "& .MuiInputBase-input": { fontFamily: "monospace", fontSize: "0.78rem" } }}
      />

      {/* 响应路径 */}
      <TextField
        size="small"
        label={i18n.t("editor:CallApiFields.s_22")}
        value={apiResponsePath}
        onChange={(e) => setApiResponsePath(e.target.value)}
        placeholder={i18n.t("editor:CallApiFields.s_23")}
        fullWidth
        helperText={i18n.t("editor:CallApiFields.s_24")}
      />

      {/* 成功写入场景变量 */}
      <TextField
        select
        size="small"
        label={i18n.t("editor:CallApiFields.s_25")}
        value={apiWriteVar}
        onChange={(e) => setApiWriteVar(e.target.value)}
        fullWidth
        slotProps={{
          select: { native: false },
        }}
      >
        {sceneVarNames.length === 0 && <MenuItem value="" disabled>{i18n.t("editor:CallApiFields.s_26")}</MenuItem>}
        {sceneVarNames.map((name) => (
          <MenuItem key={name} value={name}>{name}</MenuItem>
        ))}
      </TextField>
      {sceneVarNames.length > 0 && (
        <TextField
          size="small"
          label={i18n.t("editor:CallApiFields.s_27")}
          value={apiWriteVar}
          onChange={(e) => setApiWriteVar(e.target.value)}
          placeholder="customVarName"
          fullWidth
        />
      )}

      {/* 变量持久化（缺口8）：写入的同时落到本地/会话存储，刷新或下次访问自动回种 */}
      <TextField
        select
        size="small"
        label={i18n.t("editor:CallApiFields.s_28")}
        value={apiVarPersist}
        onChange={(e) => setApiVarPersist(e.target.value)}
        fullWidth
        helperText={
          apiWriteVar.trim()
            ? apiVarPersist
              ? i18n.t("editor:CallApiFields.s_29")
              : i18n.t("editor:CallApiFields.s_30")
            : i18n.t("editor:CallApiFields.s_31")
        }
      >
        <MenuItem value="">{i18n.t("editor:CallApiFields.s_32")}</MenuItem>
        <MenuItem value="localStorage">{i18n.t("editor:CallApiFields.s_33")}</MenuItem>
        <MenuItem value="sessionStorage">{i18n.t("editor:CallApiFields.s_34")}</MenuItem>
      </TextField>

      {/* 成功后刷新组件接口 */}
      <TextField
        select
        size="small"
        label={i18n.t("editor:CallApiFields.s_35")}
        value={apiRefreshSources}
        onChange={(e) => setApiRefreshSources(e.target.value as unknown as string[])}
        fullWidth
        slotProps={{ select: { native: false, multiple: true } }}
        helperText={apiTargetComponents.length === 0 ? i18n.t("editor:CallApiFields.s_36") : i18n.t("editor:CallApiFields.s_37")}
      >
        {apiTargetComponents.map((c) => (
          <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>
        ))}
      </TextField>
    </Box>
  );
}