import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Switch from "@mui/material/Switch";
import FormControlLabel from "@mui/material/FormControlLabel";
import Divider from "@mui/material/Divider";
import MenuItem from "@mui/material/MenuItem";
import type { SceneApiConfig, SceneLoadingFeedback } from "../types/scene";

const DEFAULT_LOADING_FEEDBACK: SceneLoadingFeedback = {
  enabled: true,
  color: "#0D9488",
  size: 36,
  speed: 1,
  strokeWidth: 4,
  masked: true,
};

interface ApiConfigFormProps {
  value: SceneApiConfig;
  onChange: (patch: Partial<SceneApiConfig>) => void;
}

const SITE_MODE_OPTIONS = [
  { value: "auto", label: "自动推断（推荐）" },
  { value: "static", label: "强制静态（离线 · 不发 API）" },
  { value: "dynamic", label: "强制动态（始终发 API）" },
];

export function ApiConfigForm({ value, onChange }: ApiConfigFormProps) {
  const headers = value.defaultHeaders ?? {};
  const headerEntries = Object.entries(headers).filter(([k]) => k);

  const handleHeaderChange = (key: string, idx: number, newVal: string) => {
    const entries = Object.entries(headers);
    entries[idx] = [key, newVal];
    onChange({ defaultHeaders: Object.fromEntries(entries.filter(([k]) => k)) });
  };

  const handleHeaderKeyChange = (oldKey: string, idx: number, newKey: string) => {
    const entries = Object.entries(headers);
    if (entries[idx] && entries[idx][0] === oldKey) {
      entries[idx] = [newKey, entries[idx][1]];
      onChange({ defaultHeaders: Object.fromEntries(entries.filter(([k]) => k)) });
    }
  };

  const handleAddHeader = () => {
    onChange({ defaultHeaders: { ...headers, "": "" } });
  };

  const handleRemoveHeader = (key: string) => {
    const copy = { ...headers };
    delete copy[key];
    onChange({ defaultHeaders: copy });
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, pt: 1.5 }}>
      {/* 基础配置 */}
      <SectionHeader title="基础配置" />

      {/* 站点模式 */}
      <FieldRow
        label="站点模式"
        hint="自动推断：场景里有 API 数据源或组件绑了 API → 动态模式；全部静态数据 → 静态模式（不发请求，产物可离线）"
      >
        <TextField
          select
          size="small"
          value={value.siteMode ?? "auto"}
          onChange={(e) => onChange({ siteMode: e.target.value as SceneApiConfig["siteMode"] })}
          sx={{ minWidth: 200 }}
        >
          {SITE_MODE_OPTIONS.map((opt) => (
            <MenuItem key={opt.value} value={opt.value} dense>
              {opt.label}
            </MenuItem>
          ))}
        </TextField>
      </FieldRow>

      {/* API 基地址 */}
      <FieldRow
        label="API 基地址"
        hint="组件的相对 apiPath 会自动拼接此地址。完整 URL 直连的组件不受影响。"
      >
        <TextField
          size="small"
          value={value.baseUrl ?? ""}
          placeholder="https://api.example.com"
          onChange={(e) => onChange({ baseUrl: e.target.value })}
          sx={{ width: "100%" }}
        />
      </FieldRow>

      {/* 自动认证 */}
      <FieldRow label="自动认证">
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={value.authEnabled ?? false}
              onChange={(e) => onChange({ authEnabled: e.target.checked })}
            />
          }
          label={
            <Typography variant="caption" sx={{ fontSize: 11, color: "text.secondary" }}>
              请求时自动携带认证 token（组件 authEnabled=null 时跟随此开关）
            </Typography>
          }
        />
      </FieldRow>

      {/* 超时 */}
      <FieldRow label="请求超时（ms）">
        <TextField
          size="small"
          type="number"
          value={value.timeout ?? 10000}
          onChange={(e) => onChange({ timeout: Math.max(1000, Number(e.target.value) || 10000) })}
          sx={{ width: 120 }}
        />
      </FieldRow>

      {/* 响应缓存 */}
      <FieldRow
        label="响应缓存（秒）"
        hint="仅对 GET 请求生效：TTL 内同地址直接复用上次响应，不再发请求。0 = 不缓存；轮询取数建议按数据更新频率设置"
      >
        <TextField
          size="small"
          type="number"
          value={value.cacheTtl ?? 0}
          onChange={(e) => onChange({ cacheTtl: Math.max(0, Number(e.target.value) || 0) })}
          sx={{ width: 120 }}
          slotProps={{ htmlInput: { min: 0 } }}
        />
      </FieldRow>

      {/* 凭证模式（cookie 会话） */}
      <FieldRow
        label="凭证模式"
        hint="跨域第三方 API 用 cookie 会话时选「总是携带」（include）；同源接口保持默认即可"
      >
        <TextField
          select
          size="small"
          value={value.credentials ?? "same-origin"}
          onChange={(e) => onChange({ credentials: e.target.value as SceneApiConfig["credentials"] })}
          sx={{ minWidth: 200 }}
        >
          <MenuItem value="omit" dense>不携带（omit）</MenuItem>
          <MenuItem value="same-origin" dense>同源携带（same-origin · 默认）</MenuItem>
          <MenuItem value="include" dense>总是携带（include · 跨域 cookie）</MenuItem>
        </TextField>
      </FieldRow>

      <Divider sx={{ my: 0.5 }} />

      {/* 默认请求头 */}
      <SectionHeader title="默认请求头" hint="所有组件 API 请求自动携带" />

      {headerEntries.map(([key, val], idx) => (
        <Box key={idx} sx={{ display: "flex", gap: 0.75, alignItems: "center" }}>
          <TextField
            size="small"
            value={key}
            placeholder="Header 名"
            onChange={(e) => handleHeaderKeyChange(key, idx, e.target.value)}
            sx={{ flex: 1 }}
          />
          <Typography variant="body2" sx={{ color: "text.disabled" }}>:</Typography>
          <TextField
            size="small"
            value={val as string}
            placeholder="值"
            onChange={(e) => handleHeaderChange(key, idx, e.target.value)}
            sx={{ flex: 2 }}
          />
          <Button
            size="small"
            variant="text"
            onClick={() => handleRemoveHeader(key)}
            sx={{ minWidth: "auto", color: "error.main" }}
          >
            删除
          </Button>
        </Box>
      ))}

      <Button
        size="small"
        variant="outlined"
        onClick={handleAddHeader}
        sx={{ alignSelf: "flex-start", textTransform: "none", fontSize: 11 }}
      >
        + 添加请求头
      </Button>

      <Divider sx={{ my: 0.5 }} />

      {/* 全局加载反馈（原 API Tab 的全局区块，随全局配置一起迁到「我的网站 → 全局配置」） */}
      <SectionHeader title="全局加载反馈" hint="发布端存在进行中的网络请求时自动显示全屏加载指示，请求结束自动隐藏" />
      {(() => {
        const lf = value.loadingFeedback ?? DEFAULT_LOADING_FEEDBACK;
        const setLF = (patch: Partial<SceneLoadingFeedback>) =>
          onChange({ loadingFeedback: { ...lf, ...patch } });
        const num = (raw: string, fallback: number, min: number, max: number, int = true) => {
          const n = int ? parseInt(raw, 10) : parseFloat(raw);
          if (isNaN(n)) return fallback;
          return Math.min(Math.max(int ? Math.round(n) : n, min), max);
        };
        return (
          <>
            <FieldRow label="启用">
              <Switch size="small" checked={lf.enabled} onChange={(e) => setLF({ enabled: e.target.checked })} />
            </FieldRow>
            {lf.enabled && (
              <>
                <FieldRow label="动画色">
                  <input
                    type="color"
                    value={lf.color ?? DEFAULT_LOADING_FEEDBACK.color}
                    onChange={(e) => setLF({ color: e.target.value })}
                    style={{ width: 44, height: 30, padding: 0, border: "none", background: "transparent", cursor: "pointer" }}
                  />
                  <Typography variant="caption" sx={{ fontSize: 11, color: "text.disabled" }}>
                    {lf.color ?? DEFAULT_LOADING_FEEDBACK.color}
                  </Typography>
                </FieldRow>
                <FieldRow label="尺寸（px）">
                  <TextField
                    size="small"
                    type="number"
                    value={lf.size ?? 36}
                    onChange={(e) => setLF({ size: num(e.target.value, 36, 16, 120) })}
                    sx={{ width: 110 }}
                    slotProps={{ htmlInput: { min: 16, max: 120 } }}
                  />
                </FieldRow>
                <FieldRow label="粗细（px）">
                  <TextField
                    size="small"
                    type="number"
                    value={lf.strokeWidth ?? 4}
                    onChange={(e) => setLF({ strokeWidth: num(e.target.value, 4, 2, 8) })}
                    sx={{ width: 110 }}
                    slotProps={{ htmlInput: { min: 2, max: 8 } }}
                  />
                </FieldRow>
                <FieldRow label="转速（秒/圈）">
                  <TextField
                    size="small"
                    type="number"
                    value={lf.speed ?? 1}
                    onChange={(e) => setLF({ speed: num(e.target.value, 1, 0.3, 3, false) })}
                    sx={{ width: 110 }}
                    slotProps={{ htmlInput: { min: 0.3, max: 3, step: 0.1 } }}
                  />
                </FieldRow>
                <FieldRow label="遮罩">
                  <Switch size="small" checked={lf.masked ?? true} onChange={(e) => setLF({ masked: e.target.checked })} />
                </FieldRow>
              </>
            )}
          </>
        );
      })()}

      <Divider sx={{ my: 0.5 }} />

      {/* URL 拼接规则帮助 */}
      <Box sx={{ p: 1.25, borderRadius: 1, border: 1, borderColor: "divider", bgcolor: "action.hover" }}>
        <Typography variant="subtitle2" sx={{ fontSize: 12, color: "text.primary", fontWeight: 600, display: "block", mb: 0.5 }}>
          URL 拼接规则
        </Typography>
        <Typography variant="caption" sx={{ fontSize: 10.5, color: "text.secondary", lineHeight: 1.7, display: "block" }}>
          组件 apiUrl 为完整 URL（http/https 开头）时跳过拼接。
          <br />
          apiPath 为相对路径时：<Box component="code" sx={{ bgcolor: "bg.paper", px: 0.5, py: 0.1, borderRadius: 0.5, fontSize: 10 }}>{`{baseUrl}{apiPath}`}</Box>
        </Typography>
      </Box>
    </Box>
  );
}

function SectionHeader({ title, hint }: { title: string; hint?: string }) {
  return (
    <Box>
      <Typography component="h3" variant="subtitle2" sx={{ fontSize: 12, fontWeight: 700 }}>
        {title}
      </Typography>
      {hint && (
        <Typography variant="caption" sx={{ fontSize: 10.5, color: "text.disabled" }}>
          {hint}
        </Typography>
      )}
    </Box>
  );
}

function FieldRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography variant="caption" sx={{ fontSize: 11, color: "text.secondary", minWidth: 90 }}>
          {label}
        </Typography>
        {children}
      </Box>
      {hint && (
        <Typography variant="caption" sx={{ fontSize: 10, color: "text.disabled", ml: 0 }}>
          {hint}
        </Typography>
      )}
    </Box>
  );
}
