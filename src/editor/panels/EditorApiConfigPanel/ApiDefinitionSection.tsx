import { useMemo, useState } from "react";
import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import ApiIcon from "@mui/icons-material/Api";
import { useEditorStore } from "../../../store/editorStore";
import type { SceneDataSource } from "../../../types/scene";

interface Draft {
  id?: string;
  name: string;
  method: "GET" | "POST";
  path: string;
  auth: "inherit" | "on" | "off";
  interval: string;
  dataPath: string;
}

const EMPTY_DRAFT: Draft = {
  name: "",
  method: "GET",
  path: "",
  auth: "inherit",
  interval: "0",
  dataPath: "",
};

/** 相对路径进 apiPath，完整 URL 进 apiUrl（与 useApiDataFetch 的优先级一致）。 */
function splitEndpoint(raw: string): { apiPath?: string; apiUrl?: string } {
  const v = raw.trim();
  if (!v) return {};
  return /^https?:\/\//i.test(v) ? { apiUrl: v } : { apiPath: v };
}

function endpointOf(ds: SceneDataSource): string {
  return ds.apiUrl || ds.apiPath || "";
}

/** 完整地址预览：完整 URL 原样；相对路径拼全局根地址。 */
function fullUrl(baseUrl: string, endpoint: string): string {
  if (!endpoint) return "";
  if (/^https?:\/\//i.test(endpoint)) return endpoint;
  if (!baseUrl) return endpoint;
  return `${baseUrl.replace(/\/+$/, "")}/${endpoint.replace(/^\/+/, "")}`;
}

/**
 * API Tab 的「接口定义」区 —— 本站具体的 API 接口（先定义、再绑定）。
 *
 * 业务分层：服务器根地址在「我的网站 → 全局配置」，这里只定义相对路径与方法；
 * 组件不再各自散配 URL，而是绑定这里的接口（component.config.dataSourceId）。
 * 定义属当前网站，同网站内可被多个组件复用，不跨网站。
 */
export function ApiDefinitionSection() {
  const dataSources = useEditorStore((s) => s.dataSources);
  const components = useEditorStore((s) => s.components);
  const views = useEditorStore((s) => s.views);
  const activeViewId = useEditorStore((s) => s.activeViewId);
  const baseUrl = useEditorStore((s) => s.apiConfig?.baseUrl ?? "");
  const addDataSource = useEditorStore((s) => s.addDataSource);
  const updateDataSource = useEditorStore((s) => s.updateDataSource);
  const removeDataSource = useEditorStore((s) => s.removeDataSource);

  const [expanded, setExpanded] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);

  // 全站引用计数（三类引用方都要算，缺一类删除保护就有漏网）：
  // ① 数据组件绑定（config.dataSourceId）② 认证端点（config.endpoints[].dataSourceId）
  // ③ 事件 callApi（组件 events / 视图 eventBindings 的 params.dataSourceId）。
  // 活动视图取活态 components，其余视图取 views[i].components。
  const refCounts = useMemo(() => {
    const map = new Map<string, number>();
    const bump = (id: unknown) => {
      if (typeof id === "string" && id) map.set(id, (map.get(id) ?? 0) + 1);
    };
    for (const v of views) {
      const list = v.id === activeViewId ? components : (v.components ?? []);
      for (const c of list) {
        const cfg = c.config ?? {};
        bump(cfg.dataSourceId);
        const eps = Array.isArray(cfg.endpoints) ? cfg.endpoints : [];
        for (const ep of eps) bump((ep as Record<string, unknown>)?.dataSourceId);
        for (const b of c.events ?? []) bump(b.params?.dataSourceId);
      }
      for (const b of v.eventBindings ?? []) bump(b.params?.dataSourceId);
    }
    return map;
  }, [views, activeViewId, components]);

  const openAdd = () => {
    setExpanded(true);
    setDraft({ ...EMPTY_DRAFT, name: `接口 ${dataSources.length + 1}` });
  };

  const openEdit = (ds: SceneDataSource) => {
    setExpanded(true);
    setDraft({
      id: ds.id,
      name: ds.name,
      method: ds.apiMethod ?? "GET",
      path: endpointOf(ds),
      auth: ds.authEnabled === true ? "on" : ds.authEnabled === false ? "off" : "inherit",
      interval: String(ds.apiInterval ?? 0),
      dataPath: ds.apiDataPath ?? "",
    });
  };

  const saveDraft = () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return;
    const endpoint = splitEndpoint(draft.path);
    const patch: Partial<SceneDataSource> = {
      name,
      dataMode: "api",
      apiMethod: draft.method,
      apiPath: endpoint.apiPath,
      apiUrl: endpoint.apiUrl,
      authEnabled: draft.auth === "inherit" ? null : draft.auth === "on",
      apiInterval: Math.max(0, parseInt(draft.interval, 10) || 0),
      apiDataPath: draft.dataPath.trim() || undefined,
    };
    if (draft.id) updateDataSource(draft.id, patch);
    else addDataSource(patch);
    setDraft(null);
  };

  const deleteDefinition = (ds: SceneDataSource) => {
    const refs = refCounts.get(ds.id) ?? 0;
    if (refs > 0 && !window.confirm(i18n.t("common.dialog.api_delete_with_refs", { name: ds.name, refs }))) {
      return;
    }
    removeDataSource(ds.id);
    if (draft?.id === ds.id) setDraft(null);
  };

  return (
    <Box sx={{ borderRadius: 1, border: 1, borderColor: "divider", overflow: "hidden" }}>
      {/* 头部 */}
      <Box
        onClick={() => setExpanded((v) => !v)}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.75,
          px: 1.25,
          py: 0.75,
          cursor: "pointer",
          bgcolor: (t) => (t.palette.mode === "dark" ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.02)"),
        }}
      >
        <ApiIcon sx={{ fontSize: 15, color: "primary.main" }} />
        <Typography sx={{ fontSize: 12, fontWeight: 600 }}>接口定义</Typography>
        <Chip
          size="small"
          label={`本站 · ${dataSources.length}`}
          sx={{ height: 17, fontSize: 9.5, "& .MuiChip-label": { px: 0.6 } }}
        />
        <Box sx={{ flex: 1 }} />
        <Button
          size="small"
          startIcon={<AddIcon sx={{ fontSize: 12 }} />}
          onClick={(e) => {
            e.stopPropagation();
            openAdd();
          }}
          sx={{ fontSize: 10, textTransform: "none", minWidth: "auto", height: 22 }}
        >
          新增接口
        </Button>
      </Box>

      {expanded && (
        <Box sx={{ px: 1.25, py: 1, display: "flex", flexDirection: "column", gap: 0.75 }}>
          <Typography sx={{ fontSize: 10, color: "text.secondary", lineHeight: 1.4 }}>
            服务器根地址在「我的网站 → 全局配置」统一维护，这里只定义具体接口的相对路径、方法与取值。
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <Typography sx={{ fontSize: 9.5, color: "text.disabled" }}>根地址</Typography>
            <Typography
              sx={{
                fontFamily: "monospace",
                fontSize: 9.5,
                color: baseUrl ? "text.secondary" : "text.disabled",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {baseUrl || "未配置（去「我的网站 → 全局配置」设置）"}
            </Typography>
          </Box>

          {/* 空态 */}
          {dataSources.length === 0 && !draft && (
            <Box
              onClick={openAdd}
              sx={{
                py: 1.25,
                borderRadius: 1,
                border: 1,
                borderStyle: "dashed",
                borderColor: "divider",
                textAlign: "center",
                cursor: "pointer",
                "&:hover": { borderColor: "action.active" },
              }}
            >
              <Typography sx={{ fontSize: 11, color: "text.secondary" }}>暂无接口定义 — 点击新增第一个具体 API</Typography>
            </Box>
          )}

          {/* 接口列表 */}
          {dataSources.map((ds) => {
            const refs = refCounts.get(ds.id) ?? 0;
            const endpoint = endpointOf(ds);
            const url = fullUrl(baseUrl, endpoint);
            return (
              <Box
                key={ds.id}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.5,
                  px: 1,
                  py: 0.6,
                  borderRadius: 1,
                  border: 1,
                  borderColor: draft?.id === ds.id ? "primary.main" : "divider",
                  bgcolor: (t) => (t.palette.mode === "dark" ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.015)"),
                }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 11.5, fontWeight: 600, lineHeight: 1.3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {ds.name}
                  </Typography>
                  <Typography
                    title={url || "未填写路径"}
                    sx={{ fontSize: 9.5, color: "text.secondary", fontFamily: "monospace", lineHeight: 1.35, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                  >
                    {ds.apiMethod ?? "GET"} {url || "—"}
                  </Typography>
                </Box>
                <Chip
                  size="small"
                  label={`引用 ${refs}`}
                  color={refs > 0 ? "primary" : "default"}
                  variant={refs > 0 ? "filled" : "outlined"}
                  sx={{ height: 16, fontSize: 9, "& .MuiChip-label": { px: 0.5 } }}
                />
                <Tooltip title="编辑接口">
                  <IconButton size="small" onClick={() => openEdit(ds)} sx={{ p: 0.2 }}>
                    <EditIcon sx={{ fontSize: 13 }} />
                  </IconButton>
                </Tooltip>
                <Tooltip title={refs > 0 ? `仍被 ${refs} 处引用` : "删除接口"}>
                  <IconButton size="small" onClick={() => deleteDefinition(ds)} sx={{ p: 0.2, color: "error.main" }}>
                    <DeleteIcon sx={{ fontSize: 13 }} />
                  </IconButton>
                </Tooltip>
              </Box>
            );
          })}

          {/* inline 编辑器 */}
          {draft && (
            <Box
              sx={{
                display: "flex",
                flexDirection: "column",
                gap: 1,
                p: 1,
                borderRadius: 1,
                border: 1,
                borderColor: "primary.main",
                bgcolor: (t) => (t.palette.mode === "dark" ? "rgba(90,80,237,0.10)" : "rgba(75,63,227,0.05)"),
              }}
            >
              <Typography sx={{ fontSize: 11, fontWeight: 600 }}>
                {draft.id ? "编辑接口" : "新增接口"}
              </Typography>
              <TextField
                size="small"
                label="接口名称"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                required
                fullWidth
                slotProps={{ input: { sx: { fontSize: 12 } } }}
              />
              <Box sx={{ display: "flex", gap: 1 }}>
                <TextField
                  select
                  size="small"
                  label="方法"
                  value={draft.method}
                  onChange={(e) => setDraft({ ...draft, method: e.target.value as "GET" | "POST" })}
                  sx={{ width: 92 }}
                  slotProps={{ input: { sx: { fontSize: 12 } } }}
                >
                  <MenuItem value="GET" sx={{ fontSize: 12 }}>GET</MenuItem>
                  <MenuItem value="POST" sx={{ fontSize: 12 }}>POST</MenuItem>
                </TextField>
                <TextField
                  size="small"
                  label="接口路径"
                  value={draft.path}
                  onChange={(e) => setDraft({ ...draft, path: e.target.value })}
                  placeholder="/api/users"
                  sx={{ flex: 1, minWidth: 0 }}
                  slotProps={{ input: { sx: { fontSize: 12 } } }}
                />
              </Box>
              <Typography
                sx={{
                  fontSize: 9.5,
                  fontFamily: "monospace",
                  color: "text.secondary",
                  px: 0.25,
                  wordBreak: "break-all",
                }}
              >
                完整地址：{fullUrl(baseUrl, draft.path.trim()) || "—"}
              </Typography>
              <Box sx={{ display: "flex", gap: 1 }}>
                <TextField
                  select
                  size="small"
                  label="认证"
                  value={draft.auth}
                  onChange={(e) => setDraft({ ...draft, auth: e.target.value as Draft["auth"] })}
                  sx={{ flex: 1 }}
                  slotProps={{ input: { sx: { fontSize: 12 } } }}
                >
                  <MenuItem value="inherit" sx={{ fontSize: 12 }}>跟随全局</MenuItem>
                  <MenuItem value="on" sx={{ fontSize: 12 }}>开启</MenuItem>
                  <MenuItem value="off" sx={{ fontSize: 12 }}>关闭</MenuItem>
                </TextField>
                <TextField
                  size="small"
                  type="number"
                  label="轮询（秒）"
                  value={draft.interval}
                  onChange={(e) => setDraft({ ...draft, interval: e.target.value })}
                  sx={{ width: 108 }}
                  slotProps={{ input: { sx: { fontSize: 12 } }, htmlInput: { min: 0 } }}
                />
              </Box>
              <TextField
                size="small"
                label="响应取值路径"
                value={draft.dataPath}
                onChange={(e) => setDraft({ ...draft, dataPath: e.target.value })}
                placeholder="如 data.items（留空取整个响应）"
                fullWidth
                slotProps={{ input: { sx: { fontSize: 12 } } }}
              />
              <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
                <Button size="small" onClick={() => setDraft(null)} sx={{ textTransform: "none" }}>
                  取消
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  onClick={saveDraft}
                  disabled={!draft.name.trim()}
                  sx={{ textTransform: "none", minWidth: 72 }}
                >
                  {draft.id ? "保存" : "创建"}
                </Button>
              </Box>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}
