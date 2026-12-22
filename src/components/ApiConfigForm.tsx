import i18n from "../core/i18n";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Switch from "@mui/material/Switch";
import FormControlLabel from "@mui/material/FormControlLabel";
import type { SceneApiConfig, SceneApiEnvironment, SceneLoadingFeedback, SceneStaticAuth } from "../types/scene";

const DEFAULT_LOADING_FEEDBACK: SceneLoadingFeedback = {
  enabled: true,
  color: "#0D9488",
  size: 36,
  speed: 1,
  strokeWidth: 4,
  masked: true,
};

/** 分组定义：独立窗口左侧导航与表单分节共用同一份（顺序即展示顺序） */
export const API_CONFIG_SECTIONS = [
  { key: "base", labelKey: "t_35" },
  { key: "auth", labelKey: "t_36" },
  { key: "request", labelKey: "t_37" },
  { key: "headers", labelKey: "t_38" },
  { key: "loading", labelKey: "t_39" },
  { key: "help", labelKey: "t_40" },
] as const;

export type ApiConfigSectionKey = (typeof API_CONFIG_SECTIONS)[number]["key"];

interface ApiConfigFormProps {
  value: SceneApiConfig;
  onChange: (patch: Partial<SceneApiConfig>) => void;
  /** 只渲染指定分组（独立窗口按导航切换）；缺省渲染全部分组 */
  section?: ApiConfigSectionKey;
}

export function ApiConfigForm({ value, onChange, section }: ApiConfigFormProps) {
  const render = (key: ApiConfigSectionKey) => sectionFns[key](value, onChange);
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
      {section ? render(section) : API_CONFIG_SECTIONS.map((s) => (
        <Box key={s.key} sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {render(s.key)}
        </Box>
      ))}
    </Box>
  );
}

/* ─────────────── 通用控件 ─────────────── */

/**
 * 平铺按钮组（替代下拉框）：全部选项一屏可见，点选即切换。
 * 全站设置类界面约定「能不用下拉就不用」——选项 ≤4 个一律用本组件。
 */
function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <Box sx={{ display: "inline-flex", alignSelf: "flex-start", border: 1, borderColor: "divider", borderRadius: 1, overflow: "hidden" }}>
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <Box
            key={opt.value}
            onClick={() => !active && onChange(opt.value)}
            sx={{
              px: 1.75,
              py: 0.5,
              fontSize: 12,
              cursor: "pointer",
              userSelect: "none",
              whiteSpace: "nowrap",
              bgcolor: active ? "primary.main" : "transparent",
              color: active ? "primary.contrastText" : "text.secondary",
              fontWeight: active ? 600 : 400,
              borderRight: idx < options.length - 1 ? 1 : 0,
              borderColor: "divider",
              "&:hover": { bgcolor: active ? "primary.main" : "action.hover", color: active ? "primary.contrastText" : "text.primary" },
            }}
          >
            {opt.label}
          </Box>
        );
      })}
    </Box>
  );
}

/** 布局基元：标签在上、控件在下、说明最底（与全局配置窗口草图一致的纵向节奏） */
function FieldRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, minWidth: 0 }}>
      <Typography variant="caption" sx={{ fontSize: 12, color: "text.secondary", fontWeight: 500 }}>
        {label}
      </Typography>
      {children}
      {hint && (
        <Typography variant="caption" sx={{ fontSize: 10.5, color: "text.disabled", lineHeight: 1.6 }}>
          {hint}
        </Typography>
      )}
    </Box>
  );
}

function SectionHeader({ title, hint }: { title: string; hint?: string }) {
  return (
    <Box>
      <Typography component="h3" variant="subtitle2" sx={{ fontSize: 13, fontWeight: 700 }}>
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

/** 全宽文本框统一样式 */
const inputSx = { width: "100%", maxWidth: 460 } as const;

/* ─────────────── 分节实现 ─────────────── */

const sectionFns: Record<ApiConfigSectionKey, (v: SceneApiConfig, onChange: (p: Partial<SceneApiConfig>) => void) => React.ReactNode> = {
  base: (value, onChange) => (
    <BaseSection value={value} onChange={onChange} />
  ),
  auth: (value, onChange) => (
    <AuthSection value={value} onChange={onChange} />
  ),
  request: (value, onChange) => (
    <RequestSection value={value} onChange={onChange} />
  ),
  headers: (value, onChange) => {
    const headers = value.defaultHeaders ?? {};
    // 渲染**不过滤**空键：「添加请求头」靠塞一个 {"": ""} 占位行起手——
    // 过滤会让新行永远显示不出来（按钮看起来无效）。空键只在序列化时剔除。
    const headerEntries = Object.entries(headers);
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
    return (
      <>
        <SectionHeader title={i18n.t("components:ApiConfigForm.s_18")} hint={i18n.t("components:ApiConfigForm.s_19")} />
        {headerEntries.map(([key, val], idx) => (
          <Box key={idx} sx={{ display: "flex", gap: 0.75, alignItems: "center", maxWidth: 560 }}>
            <TextField
              size="small"
              value={key}
              placeholder={i18n.t("components:ApiConfigForm.s_20")}
              onChange={(e) => handleHeaderKeyChange(key, idx, e.target.value)}
              sx={{ flex: 2 }}
            />
            <Typography variant="body2" sx={{ color: "text.disabled" }}>:</Typography>
            <TextField
              size="small"
              value={val as string}
              placeholder={i18n.t("components:ApiConfigForm.s_21")}
              onChange={(e) => handleHeaderChange(key, idx, e.target.value)}
              sx={{ flex: 3 }}
            />
            <Button
              size="small"
              variant="text"
              onClick={() => {
                const copy = { ...headers };
                delete copy[key];
                onChange({ defaultHeaders: copy });
              }}
              sx={{ minWidth: "auto", color: "error.main" }}
            >
              {i18n.t(`components:ApiConfigForm.t_31`)}
            </Button>
          </Box>
        ))}
        <Button
          size="small"
          variant="outlined"
          onClick={() => onChange({ defaultHeaders: { ...headers, "": "" } })}
          sx={{ alignSelf: "flex-start", textTransform: "none", fontSize: 11 }}
        >
          {i18n.t(`components:ApiConfigForm.t_32`)}
        </Button>
      </>
    );
  },
  loading: (value, onChange) => (
    <LoadingSection value={value} onChange={onChange} />
  ),
  help: () => (
    <>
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
      <Box sx={{ p: 1.25, borderRadius: 1, border: 1, borderColor: "divider", bgcolor: "action.hover" }}>
        <Typography variant="subtitle2" sx={{ fontSize: 12, color: "text.primary", fontWeight: 600, display: "block", mb: 0.5 }}>
          {i18n.t(`components:ApiConfigForm.t_41`)}
        </Typography>
        <Typography variant="caption" sx={{ fontSize: 10.5, color: "text.secondary", lineHeight: 1.7, display: "block" }}>
          {i18n.t(`components:ApiConfigForm.t_42`)}
        </Typography>
      </Box>
    </>
  ),
};

/* ── 基础：站点模式 / 多环境 / 缺省基地址 / 超时 ── */
function BaseSection({ value, onChange }: { value: SceneApiConfig; onChange: (p: Partial<SceneApiConfig>) => void }) {
  const envs = value.environments ?? [];
  const activeId = value.activeEnvironmentId || envs[0]?.id || "";

  const setEnvs = (next: SceneApiEnvironment[]) => onChange({ environments: next });

  const handleAddEnv = () => {
    const next = [...envs];
    // 第一个环境默认继承现有 baseUrl（用户大概率就是把当前地址收编成正式环境）
    const seed = envs.length === 0 ? (value.baseUrl || "") : "";
    next.push({ id: `env-${Date.now().toString(36)}`, name: seed ? i18n.t("components:ApiConfigForm.s_54") : "", baseUrl: seed });
    // 新环境默认激活
    setEnvs(next);
    onChange({ activeEnvironmentId: next[next.length - 1].id });
  };

  const handleRemoveEnv = (id: string) => {
    const next = envs.filter((e) => e.id !== id);
    setEnvs(next);
    if (activeId === id) onChange({ activeEnvironmentId: next[0]?.id ?? "" });
  };

  return (
    <>
      <SectionHeader title={i18n.t("components:ApiConfigForm.s_4")} />

      <FieldRow label={i18n.t("components:ApiConfigForm.s_5")} hint={i18n.t("components:ApiConfigForm.s_6")}>
        <Segmented<NonNullable<SceneApiConfig["siteMode"]>>
          value={value.siteMode ?? "auto"}
          options={[
            { value: "auto", label: i18n.t("components:ApiConfigForm.s_60") },
            { value: "static", label: i18n.t("components:ApiConfigForm.s_61") },
            { value: "dynamic", label: i18n.t("components:ApiConfigForm.s_62") },
          ]}
          onChange={(v) => onChange({ siteMode: v })}
        />
      </FieldRow>

      <FieldRow label={i18n.t("components:ApiConfigForm.s_35")} hint={i18n.t("components:ApiConfigForm.s_36")}>
        {envs.length === 0 ? (
          <Button size="small" variant="outlined" onClick={handleAddEnv} sx={{ textTransform: "none", fontSize: 11, alignSelf: "flex-start" }}>
            {i18n.t("components:ApiConfigForm.s_42")}
          </Button>
        ) : (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1, width: "100%", maxWidth: 640 }}>
            {envs.map((env) => {
              const isActive = env.id === activeId;
              return (
                <Box key={env.id} sx={{ display: "flex", gap: 0.75, alignItems: "center" }}>
                  <TextField
                    size="small"
                    value={env.name}
                    placeholder={i18n.t("components:ApiConfigForm.s_38")}
                    onChange={(e) => setEnvs(envs.map((x) => (x.id === env.id ? { ...x, name: e.target.value } : x)))}
                    sx={{ width: 120, flexShrink: 0 }}
                  />
                  <TextField
                    size="small"
                    value={env.baseUrl}
                    placeholder="https://dev.example.com"
                    onChange={(e) => setEnvs(envs.map((x) => (x.id === env.id ? { ...x, baseUrl: e.target.value } : x)))}
                    sx={{ flex: 1, minWidth: 160 }}
                  />
                  <Button
                    size="small"
                    variant={isActive ? "contained" : "outlined"}
                    color={isActive ? "success" : "inherit"}
                    onClick={() => onChange({ activeEnvironmentId: env.id })}
                    sx={{ textTransform: "none", fontSize: 11, minWidth: 68, flexShrink: 0 }}
                  >
                    {isActive ? i18n.t("components:ApiConfigForm.s_55") : i18n.t("components:ApiConfigForm.s_40")}
                  </Button>
                  <Button
                    size="small"
                    variant="text"
                    onClick={() => handleRemoveEnv(env.id)}
                    sx={{ minWidth: "auto", color: "error.main", flexShrink: 0 }}
                  >
                    {i18n.t(`components:ApiConfigForm.t_31`)}
                  </Button>
                </Box>
              );
            })}
            <Button size="small" variant="outlined" onClick={handleAddEnv} sx={{ textTransform: "none", fontSize: 11, alignSelf: "flex-start" }}>
              {i18n.t("components:ApiConfigForm.s_42")}
            </Button>
          </Box>
        )}
      </FieldRow>

      <FieldRow
        label={envs.length > 0 ? i18n.t("components:ApiConfigForm.s_37") : i18n.t("components:ApiConfigForm.s_7")}
        hint={i18n.t("components:ApiConfigForm.s_8")}
      >
        <TextField
          size="small"
          value={value.baseUrl ?? ""}
          placeholder="https://api.example.com"
          onChange={(e) => onChange({ baseUrl: e.target.value })}
          sx={inputSx}
        />
      </FieldRow>

      <FieldRow label={i18n.t("components:ApiConfigForm.s_10")}>
        <TextField
          size="small"
          type="number"
          value={value.timeout ?? 10000}
          onChange={(e) => onChange({ timeout: Math.max(1000, Number(e.target.value) || 10000) })}
          sx={{ width: 140 }}
          slotProps={{ htmlInput: { min: 1000, step: 500 } }}
        />
      </FieldRow>
    </>
  );
}

/* ── 认证：全局开关 + 静态凭证（Bearer / API Key） ── */
function AuthSection({ value, onChange }: { value: SceneApiConfig; onChange: (p: Partial<SceneApiConfig>) => void }) {
  const auth: SceneStaticAuth = value.auth ?? { mode: "bearer", headerName: "X-API-Key", token: "" };
  const setAuth = (patch: Partial<SceneStaticAuth>) => onChange({ auth: { ...auth, ...patch } });

  return (
    <>
      <SectionHeader title={i18n.t("components:ApiConfigForm.s_43")} hint={i18n.t("components:ApiConfigForm.s_49")} />

      <FieldRow label={i18n.t("components:ApiConfigForm.s_9")}>
        <FormControlLabel
          sx={{ alignSelf: "flex-start" }}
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

      <FieldRow label={i18n.t("components:ApiConfigForm.s_44")} hint={i18n.t("components:ApiConfigForm.s_45")}>
        <Segmented<SceneStaticAuth["mode"]>
          value={auth.mode}
          options={[
            { value: "bearer", label: i18n.t("components:ApiConfigForm.s_50") },
            { value: "apiKey", label: i18n.t("components:ApiConfigForm.s_51") },
          ]}
          onChange={(v) => setAuth({ mode: v })}
        />
      </FieldRow>

      {auth.mode === "apiKey" && (
        <FieldRow label={i18n.t("components:ApiConfigForm.s_46")}>
          <TextField
            size="small"
            value={auth.headerName ?? "X-API-Key"}
            onChange={(e) => setAuth({ headerName: e.target.value })}
            sx={{ width: 220 }}
          />
        </FieldRow>
      )}

      <FieldRow label={i18n.t("components:ApiConfigForm.s_47")}>
        <TextField
          size="small"
          type="password"
          value={auth.token ?? ""}
          onChange={(e) => setAuth({ token: e.target.value })}
          placeholder="eyJhbGciOi... / sk-..."
          sx={inputSx}
        />
      </FieldRow>

      <Box sx={{ p: 1, borderRadius: 1, border: 1, borderColor: "divider", bgcolor: "action.hover" }}>
        <Typography variant="caption" sx={{ fontSize: 10.5, color: "text.secondary", lineHeight: 1.7, display: "block" }}>
          {i18n.t(`components:ApiConfigForm.s_48`)}
        </Typography>
      </Box>
    </>
  );
}

/* ── 请求策略：缓存 / 凭证 / 重试 ── */
function RequestSection({ value, onChange }: { value: SceneApiConfig; onChange: (p: Partial<SceneApiConfig>) => void }) {
  const retry = value.retry ?? { attempts: 0, backoffMs: 1000 };
  const setRetry = (patch: Partial<typeof retry>) => onChange({ retry: { ...retry, ...patch } });

  return (
    <>
      <SectionHeader title={i18n.t("components:ApiConfigForm.s_52")} />

      <FieldRow label={i18n.t("components:ApiConfigForm.s_11")} hint={i18n.t("components:ApiConfigForm.s_12")}>
        <TextField
          size="small"
          type="number"
          value={value.cacheTtl ?? 0}
          onChange={(e) => onChange({ cacheTtl: Math.max(0, Number(e.target.value) || 0) })}
          sx={{ width: 140 }}
          slotProps={{ htmlInput: { min: 0, step: 30 } }}
        />
      </FieldRow>

      <FieldRow label={i18n.t("components:ApiConfigForm.s_13")} hint={i18n.t("components:ApiConfigForm.s_14")}>
        <Segmented<NonNullable<SceneApiConfig["credentials"]>>
          value={value.credentials ?? "same-origin"}
          options={[
            { value: "omit", label: i18n.t("components:ApiConfigForm.s_63") },
            { value: "same-origin", label: i18n.t("components:ApiConfigForm.s_64") },
            { value: "include", label: i18n.t("components:ApiConfigForm.s_65") },
          ]}
          onChange={(v) => onChange({ credentials: v })}
        />
      </FieldRow>

      <FieldRow label={i18n.t("components:ApiConfigForm.s_56")} hint={i18n.t("components:ApiConfigForm.s_57")}>
        <Segmented<string>
          value={String(retry.attempts)}
          options={[
            { value: "0", label: i18n.t("components:ApiConfigForm.s_58") },
            { value: "1", label: "× 1" },
            { value: "2", label: "× 2" },
            { value: "3", label: "× 3" },
          ]}
          onChange={(v) => setRetry({ attempts: Number(v) })}
        />
      </FieldRow>

      {retry.attempts > 0 && (
        <FieldRow label={i18n.t("components:ApiConfigForm.s_59")}>
          <TextField
            size="small"
            type="number"
            value={retry.backoffMs}
            onChange={(e) => setRetry({ backoffMs: Math.max(100, Math.min(10000, Number(e.target.value) || 1000)) })}
            sx={{ width: 140 }}
            slotProps={{ htmlInput: { min: 100, max: 10000, step: 100 } }}
          />
        </FieldRow>
      )}
    </>
  );
}

/* ── 加载反馈（原区块原样迁移，布局基元换成纵向 FieldRow） ── */
function LoadingSection({ value, onChange }: { value: SceneApiConfig; onChange: (p: Partial<SceneApiConfig>) => void }) {
  const lf = value.loadingFeedback ?? DEFAULT_LOADING_FEEDBACK;
  const setLF = (patch: Partial<SceneLoadingFeedback>) => onChange({ loadingFeedback: { ...lf, ...patch } });
  const num = (raw: string, fallback: number, min: number, max: number, int = true) => {
    const n = int ? parseInt(raw, 10) : parseFloat(raw);
    if (isNaN(n)) return fallback;
    return Math.min(Math.max(int ? Math.round(n) : n, min), max);
  };
  return (
    <>
      <SectionHeader title={i18n.t("components:ApiConfigForm.s_22")} hint={i18n.t("components:ApiConfigForm.s_23")} />
      <FieldRow label={i18n.t("components:ApiConfigForm.s_24")}>
        <Switch size="small" checked={lf.enabled} onChange={(e) => setLF({ enabled: e.target.checked })} />
      </FieldRow>
      {lf.enabled && (
        <>
          <FieldRow label={i18n.t("components:ApiConfigForm.s_25")}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <input
                type="color"
                value={lf.color ?? DEFAULT_LOADING_FEEDBACK.color}
                onChange={(e) => setLF({ color: e.target.value })}
                style={{ width: 44, height: 30, padding: 0, border: "none", background: "transparent", cursor: "pointer" }}
              />
              <Typography variant="caption" sx={{ fontSize: 11, color: "text.disabled" }}>
                {lf.color ?? DEFAULT_LOADING_FEEDBACK.color}
              </Typography>
            </Box>
          </FieldRow>
          <FieldRow label={i18n.t("components:ApiConfigForm.s_26")}>
            <TextField
              size="small"
              type="number"
              value={lf.size ?? 36}
              onChange={(e) => setLF({ size: num(e.target.value, 36, 16, 120) })}
              sx={{ width: 140 }}
              slotProps={{ htmlInput: { min: 16, max: 120 } }}
            />
          </FieldRow>
          <FieldRow label={i18n.t("components:ApiConfigForm.s_27")}>
            <TextField
              size="small"
              type="number"
              value={lf.strokeWidth ?? 4}
              onChange={(e) => setLF({ strokeWidth: num(e.target.value, 4, 2, 8) })}
              sx={{ width: 140 }}
              slotProps={{ htmlInput: { min: 2, max: 8 } }}
            />
          </FieldRow>
          <FieldRow label={i18n.t("components:ApiConfigForm.s_28")}>
            <TextField
              size="small"
              type="number"
              value={lf.speed ?? 1}
              onChange={(e) => setLF({ speed: num(e.target.value, 1, 0.3, 3, false) })}
              sx={{ width: 140 }}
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
}
