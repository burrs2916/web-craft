import i18n from "../core/i18n";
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
  { value: "auto", label: i18n.t("components:ApiConfigForm.label_1") },
  { value: "static", label: i18n.t("components:ApiConfigForm.label_2") },
  { value: "dynamic", label: i18n.t("components:ApiConfigForm.label_3") },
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
      <SectionHeader title={i18n.t("components:ApiConfigForm.s_4")} />

      {/* 站点模式 */}
      <FieldRow
        label={i18n.t("components:ApiConfigForm.s_5")}
        hint={i18n.t("components:ApiConfigForm.s_6")}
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
        label={i18n.t("components:ApiConfigForm.s_7")}
        hint={i18n.t("components:ApiConfigForm.s_8")}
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
      <FieldRow label={i18n.t("components:ApiConfigForm.s_9")}>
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
              {i18n.t(`components:ApiConfigForm.t_30`)}
            </Typography>
          }
        />
      </FieldRow>

      {/* 超时 */}
      <FieldRow label={i18n.t("components:ApiConfigForm.s_10")}>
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
        label={i18n.t("components:ApiConfigForm.s_11")}
        hint={i18n.t("components:ApiConfigForm.s_12")}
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
        label={i18n.t("components:ApiConfigForm.s_13")}
        hint={i18n.t("components:ApiConfigForm.s_14")}
      >
        <TextField
          select
          size="small"
          value={value.credentials ?? "same-origin"}
          onChange={(e) => onChange({ credentials: e.target.value as SceneApiConfig["credentials"] })}
          sx={{ minWidth: 200 }}
        >
          <MenuItem value="omit" dense>{i18n.t("components:ApiConfigForm.s_15")}</MenuItem>
          <MenuItem value="same-origin" dense>{i18n.t("components:ApiConfigForm.s_16")}</MenuItem>
          <MenuItem value="include" dense>{i18n.t("components:ApiConfigForm.s_17")}</MenuItem>
        </TextField>
      </FieldRow>

      <Divider sx={{ my: 0.5 }} />

      {/* 默认请求头 */}
      <SectionHeader title={i18n.t("components:ApiConfigForm.s_18")} hint={i18n.t("components:ApiConfigForm.s_19")} />

      {headerEntries.map(([key, val], idx) => (
        <Box key={idx} sx={{ display: "flex", gap: 0.75, alignItems: "center" }}>
          <TextField
            size="small"
            value={key}
            placeholder={i18n.t("components:ApiConfigForm.s_20")}
            onChange={(e) => handleHeaderKeyChange(key, idx, e.target.value)}
            sx={{ flex: 1 }}
          />
          <Typography variant="body2" sx={{ color: "text.disabled" }}>:</Typography>
          <TextField
            size="small"
            value={val as string}
            placeholder={i18n.t("components:ApiConfigForm.s_21")}
            onChange={(e) => handleHeaderChange(key, idx, e.target.value)}
            sx={{ flex: 2 }}
          />
          <Button
            size="small"
            variant="text"
            onClick={() => handleRemoveHeader(key)}
            sx={{ minWidth: "auto", color: "error.main" }}
          >
            {i18n.t(`components:ApiConfigForm.t_31`)}
          </Button>
        </Box>
      ))}

      <Button
        size="small"
        variant="outlined"
        onClick={handleAddHeader}
        sx={{ alignSelf: "flex-start", textTransform: "none", fontSize: 11 }}
      >
        {i18n.t(`components:ApiConfigForm.t_32`)}
      </Button>

      <Divider sx={{ my: 0.5 }} />

      {/* 全局加载反馈（原 API Tab 的全局区块，随全局配置一起迁到「我的网站 → 全局配置」） */}
      <SectionHeader title={i18n.t("components:ApiConfigForm.s_22")} hint={i18n.t("components:ApiConfigForm.s_23")} />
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
            <FieldRow label={i18n.t("components:ApiConfigForm.s_24")}>
              <Switch size="small" checked={lf.enabled} onChange={(e) => setLF({ enabled: e.target.checked })} />
            </FieldRow>
            {lf.enabled && (
              <>
                <FieldRow label={i18n.t("components:ApiConfigForm.s_25")}>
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
                <FieldRow label={i18n.t("components:ApiConfigForm.s_26")}>
                  <TextField
                    size="small"
                    type="number"
                    value={lf.size ?? 36}
                    onChange={(e) => setLF({ size: num(e.target.value, 36, 16, 120) })}
                    sx={{ width: 110 }}
                    slotProps={{ htmlInput: { min: 16, max: 120 } }}
                  />
                </FieldRow>
                <FieldRow label={i18n.t("components:ApiConfigForm.s_27")}>
                  <TextField
                    size="small"
                    type="number"
                    value={lf.strokeWidth ?? 4}
                    onChange={(e) => setLF({ strokeWidth: num(e.target.value, 4, 2, 8) })}
                    sx={{ width: 110 }}
                    slotProps={{ htmlInput: { min: 2, max: 8 } }}
                  />
                </FieldRow>
                <FieldRow label={i18n.t("components:ApiConfigForm.s_28")}>
                  <TextField
                    size="small"
                    type="number"
                    value={lf.speed ?? 1}
                    onChange={(e) => setLF({ speed: num(e.target.value, 1, 0.3, 3, false) })}
                    sx={{ width: 110 }}
                    slotProps={{ htmlInput: { min: 0.3, max: 3, step: 0.1 } }}
                  />
                </FieldRow>
                <FieldRow label={i18n.t("components:ApiConfigForm.s_29")}>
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
          {i18n.t(`components:ApiConfigForm.t_33`)}
        </Typography>
        <Typography variant="caption" sx={{ fontSize: 10.5, color: "text.secondary", lineHeight: 1.7, display: "block" }}>
          {i18n.t(`components:ApiConfigForm.t_34`)}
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
