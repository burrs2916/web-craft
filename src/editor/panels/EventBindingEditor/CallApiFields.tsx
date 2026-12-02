import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Button from "@mui/material/Button";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import type { EventBindingForm } from "./useEventBindingForm";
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
        label="请求来源"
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
        <MenuItem value="custom">自定义地址</MenuItem>
        <MenuItem value="definition" disabled={apiDataSourceOptions(dataSources).length === 0}>
          {apiDataSourceOptions(dataSources).length > 0
            ? "引用接口定义（API Tab 先定义、此处绑定）"
            : "引用接口定义（API Tab 尚无接口定义）"}
        </MenuItem>
        <MenuItem value="boundComp" disabled={!sourceCompApi}>
          {sourceCompApi
            ? `绑定本组件接口 (${sourceComp?.name ?? "当前组件"})`
            : "绑定本组件接口（未配置）"}
        </MenuItem>
      </TextField>

      {bindCompApi ? (
        // 绑定组件接口：只读摘要 + 跳转按钮
        <Box sx={{ px: 0.5 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontSize: 11, color: "text.primary", wordBreak: "break-all", mb: 0.25 }}>
                {sourceCompApi?.url ?? "该组件未配置接口"}
              </Typography>
              <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary" }}>
                {sourceCompApi?.method ?? "GET"}
                {sourceCompApi && sourceCompApi.interval > 0 ? ` · 每 ${sourceCompApi.interval}s 轮询` : ""} ·
                保存时取源组件接口地址，随编辑时刷新
              </Typography>
            </Box>
            {showApiJump && (
              <Button
                size="small"
                endIcon={<ArrowForwardIcon sx={{ fontSize: 14 }} />}
                onClick={() => onNavigateToApi?.(matchedCompId!)}
                sx={{ fontSize: 10, textTransform: "none", minWidth: "auto", px: 0.75, flexShrink: 0 }}
              >
                API 配置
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
            label="接口定义"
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
              {referencedEndpoint ? referencedEndpoint.path : "该接口定义未填地址，去 API Tab 补全"}
            </Typography>
            <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary" }}>
              {referencedEndpoint ? `${referencedEndpoint.method} · ` : ""}相对路径自动拼全局根地址 · 改定义即本绑定生效
            </Typography>
          </Box>
        </>
      ) : (
        <>
          <Box sx={{ display: "flex", gap: 0.75, alignItems: "flex-end" }}>
            <TextField
              size="small"
              label="接口地址"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="https://api.example.com/xxx"
              fullWidth
              required
              helperText="事件触发时向该地址发起请求"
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
            label="请求方式"
            value={apiMethod}
            onChange={(e) => setApiMethod(e.target.value)}
            fullWidth
          >
            <MenuItem value="GET">GET（只读）</MenuItem>
            <MenuItem value="POST">POST（创建）</MenuItem>
            <MenuItem value="PUT">PUT（全量更新）</MenuItem>
            <MenuItem value="PATCH">PATCH（部分更新）</MenuItem>
            <MenuItem value="DELETE">DELETE（删除）</MenuItem>
          </TextField>
        </>
      )}
      <TextField
        size="small"
        label="请求体(JSON，可选)"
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
          自动注入认证 Token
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
        label="自定义请求头(每行 K: V)"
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
        label="响应取值路径(可选)"
        value={apiResponsePath}
        onChange={(e) => setApiResponsePath(e.target.value)}
        placeholder="如 data.user / data.list"
        fullWidth
        helperText="留空则取整个响应体"
      />

      {/* 成功写入场景变量 */}
      <TextField
        select
        size="small"
        label="成功写入场景变量(可选)"
        value={apiWriteVar}
        onChange={(e) => setApiWriteVar(e.target.value)}
        fullWidth
        slotProps={{
          select: { native: false },
        }}
      >
        {sceneVarNames.length === 0 && <MenuItem value="" disabled>暂无场景变量，可直接输入新名称</MenuItem>}
        {sceneVarNames.map((name) => (
          <MenuItem key={name} value={name}>{name}</MenuItem>
        ))}
      </TextField>
      {sceneVarNames.length > 0 && (
        <TextField
          size="small"
          label="或输入新变量名"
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
        label="变量持久化(可选)"
        value={apiVarPersist}
        onChange={(e) => setApiVarPersist(e.target.value)}
        fullWidth
        helperText={
          apiWriteVar.trim()
            ? apiVarPersist
              ? "写入该变量时会同步保存到浏览器存储；下次访问自动恢复，跨标签页实时同步"
              : "不持久化：变量仅本次访问有效；选择存储区后刷新页面也能恢复"
            : "先填写「成功写入场景变量」后生效"
        }
      >
        <MenuItem value="">不持久化（默认）</MenuItem>
        <MenuItem value="localStorage">本地存储（localStorage · 长期保留）</MenuItem>
        <MenuItem value="sessionStorage">会话存储（sessionStorage · 标签页内保留）</MenuItem>
      </TextField>

      {/* 成功后刷新组件接口 */}
      <TextField
        select
        size="small"
        label="成功后刷新组件接口(可选)"
        value={apiRefreshSources}
        onChange={(e) => setApiRefreshSources(e.target.value as unknown as string[])}
        fullWidth
        slotProps={{ select: { native: false, multiple: true } }}
        helperText={apiTargetComponents.length === 0 ? "无可刷新（尚无组件绑定 API 数据源）" : "请求成功后重拉所选组件的接口数据"}
      >
        {apiTargetComponents.map((c) => (
          <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>
        ))}
      </TextField>
    </Box>
  );
}