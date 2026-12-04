/**
 * 日历「外观与预设」复合控件 —— 内容组 8 个平铺字段 + 预设方案。
 *
 * 为什么做预设：前面几轮把 48 个字段收成了复合控件，用户的选择被组织起来了，
 * 但**仍然要逐项调**。海外普通用户的真实需求是"看起来对就行"，
 * 所以给三套开箱即用的方案（极简 / 活动日程 / 节假日），一键套用。
 *
 * 关键约束：**写回仍是现有那些 key**（含预设写入的配色/网格/标记/国际日等），
 * 不造新数据结构 —— 预设不改解析器、不改 codegen，改完后老页面与手调的页面完全同源。
 *
 * 预设的 key 集必须与 `resolveCalendarStyle` 用的 key **逐字一致**：
 * 预设里写错一个 key（比如 `intlDayColor` 写成 `intlTextColor`）就是**静默无效**，
 * 用户点了预设却看不到变化。所以预设表旁必须锁「每个 key 都真被解析器消费」。
 */
import i18n from "../../../../core/i18n";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CheckIcon from "@mui/icons-material/Check";
import EventNoteIcon from "@mui/icons-material/EventNote";
import StarIcon from "@mui/icons-material/StarBorder";
import TuneIcon from "@mui/icons-material/Tune";
import AccountBalanceIcon from "@mui/icons-material/AccountBalance";
import DashboardIcon from "@mui/icons-material/Dashboard";
import { resolveCalendarStyle } from "../../../data/tableStyle";
import { CALENDAR_LOCALE_OPTIONS, calendarLocale } from "../../../data/tableData";

type Key = string;
type Patch = Record<Key, unknown>;

/**
 * 三套预设。每套只是一组 key→value，写回时与手调完全同源。
 * `overrides` 是这套预设会改的 key 全集 —— diagnose 用它报「哪些自定义被覆盖了」。
 */
export type CalendarPreset = {
  id: string;
  label: string;
  hint: string;
  icon: React.ReactNode;
  /**
   * 目标市场：zh / en / any。
   * 只影响**面板里的排序**（推荐的排前面），不隐藏 —— 用户想用哪套都能点到。
   * 依据：中文用户更常用「日历/日程」类密集网格 + 醒目节日色；
   * 英文用户（目标客户）在 SaaS 后台/预约页更常用「干净留白 + 选中态明确」的极简款。
   */
  target: "zh" | "en" | "any";
  patch: Patch;
};

/**
 * 配色基底。深底/浅底各一套 —— **不要手写混搭**。
 *
 * 为什么必须成对：日历自身的边框、网格线、文字色全是半透明白（`rgba(255,255,255,.x)`），
 * 放到浅色页面上等于「白底白字」，整块看不见。浅底预设必须整体换成
 * `rgba(0,0,0,.x)` 系，两套基底字段名一一对应，改一处不会漏另一套。
 */
const DARK_BASE: Patch = {
  headerColor: "#ffffff",
  headerBgColor: "rgba(255,255,255,0.08)",
  weekdayColor: "rgba(255,255,255,0.55)",
  dayColor: "rgba(255,255,255,0.82)",
  weekendColor: "rgba(255,255,255,0.45)",
  gridLineColor: "rgba(255,255,255,0.10)",
  borderColor: "rgba(255,255,255,0.18)",
  intlDayColor: "rgba(255,255,255,0.62)",
  selectedBgColor: "#3b82f6",
  selectedTextColor: "#ffffff",
};

const LIGHT_BASE: Patch = {
  headerColor: "#1f2937",
  headerBgColor: "rgba(15,23,42,0.04)",
  weekdayColor: "rgba(51,65,85,0.65)",
  dayColor: "rgba(17,24,39,0.88)",
  weekendColor: "rgba(71,85,105,0.55)",
  gridLineColor: "rgba(15,23,42,0.10)",
  borderColor: "rgba(15,23,42,0.18)",
  intlDayColor: "rgba(71,85,105,0.75)",
  selectedBgColor: "#2563eb",
  selectedTextColor: "#ffffff",
};

/** 所有预设共享的"非配色"设置：行高铺满、相邻月淡化、网格线默认开 */
const COMMON: Patch = {
  cellSize: "fill",
  showAdjacentDays: true,
  adjacentOpacity: 0.45,
  showGridLines: true,
  borderWidth: 1,
};

export const CALENDAR_PRESETS: CalendarPreset[] = [
  // ————— 深色底（深色仪表盘 / 后台侧栏里的日历）—————
  {
    id: "minimal-dark",
    label: i18n.t("editor:CalendarBasicEditor.label_1"),
    hint: i18n.t("editor:CalendarBasicEditor.hint_2"),
    icon: <StarIcon fontSize="small" />,
    target: "any",
    patch: {
      ...DARK_BASE,
      ...COMMON,
      showGridLines: false,
      borderRadius: 10,
      showWeekend: false,
      showTodayHighlight: false,
      showIntlDays: false,
      adjacentOpacity: 0.4,
      markLabelMode: "dot",
      markColor: "#ffffff",
      showMarkDot: true,
      fillHeight: undefined,
    },
  },
  {
    id: "event-dark",
    label: i18n.t("editor:CalendarBasicEditor.label_3"),
    hint: i18n.t("editor:CalendarBasicEditor.hint_4"),
    icon: <EventNoteIcon fontSize="small" />,
    target: "zh",
    patch: {
      ...DARK_BASE,
      ...COMMON,
      gridLineColor: "rgba(255,255,255,0.12)",
      borderRadius: 6,
      showWeekend: true,
      weekendColor: "rgba(255,255,255,0.38)",
      showTodayHighlight: true,
      todayBorderColor: "#3b82f6",
      todayBgColor: "rgba(59,130,246,0.20)",
      showIntlDays: true,
      intlDayColor: "rgba(255,255,255,0.60)",
      markLabelMode: "both",
      markColor: "#60a5fa",
      showMarkDot: true,
      fillHeight: undefined,
    },
  },
  {
    id: "holiday-dark",
    label: i18n.t("editor:CalendarBasicEditor.label_5"),
    hint: i18n.t("editor:CalendarBasicEditor.hint_6"),
    icon: <CheckIcon fontSize="small" />,
    target: "any",
    patch: {
      ...DARK_BASE,
      ...COMMON,
      borderRadius: 6,
      showWeekend: true,
      showTodayHighlight: true,
      todayBorderColor: "#f59e0b",
      todayBgColor: "rgba(245,158,11,0.18)",
      showIntlDays: true,
      intlDayColor: "#fbbf24",
      adjacentOpacity: 0.35,
      markLabelMode: "label",
      markColor: "#fbbf24",
      showMarkDot: false,
      fillHeight: undefined,
    },
  },
  {
    id: "finance-dark",
    label: i18n.t("editor:CalendarBasicEditor.label_7"),
    hint: i18n.t("editor:CalendarBasicEditor.hint_8"),
    icon: <AccountBalanceIcon fontSize="small" />,
    target: "zh",
    patch: {
      ...DARK_BASE,
      ...COMMON,
      gridLineColor: "rgba(255,255,255,0.14)",
      borderRadius: 4,
      showWeekend: true,
      weekendColor: "rgba(255,255,255,0.32)",
      showTodayHighlight: true,
      todayBorderColor: "#10b981",
      todayBgColor: "rgba(16,185,129,0.16)",
      showIntlDays: false,
      markLabelMode: "both",
      markColor: "#34d399",
      showMarkDot: true,
      selectedBgColor: "#059669",
      fillHeight: undefined,
    },
  },
  // ————— 浅色底（白色卡片 / 文档页里的日历）—————
  {
    id: "minimal-light",
    label: i18n.t("editor:CalendarBasicEditor.label_9"),
    hint: i18n.t("editor:CalendarBasicEditor.hint_10"),
    icon: <StarIcon fontSize="small" />,
    target: "en",
    patch: {
      ...LIGHT_BASE,
      ...COMMON,
      showGridLines: false,
      borderRadius: 10,
      showWeekend: false,
      showTodayHighlight: false,
      showIntlDays: false,
      adjacentOpacity: 0.4,
      markLabelMode: "dot",
      markColor: "#1f2937",
      showMarkDot: true,
      fillHeight: undefined,
    },
  },
  {
    id: "clean-light",
    label: i18n.t("editor:CalendarBasicEditor.label_11"),
    hint: i18n.t("editor:CalendarBasicEditor.hint_12"),
    icon: <DashboardIcon fontSize="small" />,
    target: "en",
    patch: {
      ...LIGHT_BASE,
      ...COMMON,
      borderRadius: 8,
      showWeekend: true,
      weekendColor: "rgba(71,85,105,0.45)",
      showTodayHighlight: true,
      todayBorderColor: "#2563eb",
      todayBgColor: "rgba(37,99,235,0.08)",
      showIntlDays: false,
      adjacentOpacity: 0.45,
      markLabelMode: "both",
      markColor: "#2563eb",
      showMarkDot: true,
      fillHeight: undefined,
    },
  },
  {
    id: "holiday-light",
    label: i18n.t("editor:CalendarBasicEditor.label_13"),
    hint: i18n.t("editor:CalendarBasicEditor.hint_14"),
    icon: <CheckIcon fontSize="small" />,
    target: "any",
    patch: {
      ...LIGHT_BASE,
      ...COMMON,
      borderRadius: 6,
      showWeekend: true,
      showTodayHighlight: true,
      todayBorderColor: "#ea580c",
      todayBgColor: "rgba(234,88,12,0.10)",
      showIntlDays: true,
      intlDayColor: "#ea580c",
      adjacentOpacity: 0.35,
      markLabelMode: "label",
      markColor: "#ea580c",
      showMarkDot: false,
      fillHeight: undefined,
    },
  },
  {
    id: "finance-light",
    label: i18n.t("editor:CalendarBasicEditor.label_15"),
    hint: i18n.t("editor:CalendarBasicEditor.hint_16"),
    icon: <AccountBalanceIcon fontSize="small" />,
    target: "zh",
    patch: {
      ...LIGHT_BASE,
      ...COMMON,
      gridLineColor: "rgba(15,23,42,0.12)",
      borderRadius: 4,
      showWeekend: true,
      weekendColor: "rgba(71,85,105,0.40)",
      showTodayHighlight: true,
      todayBorderColor: "#059669",
      todayBgColor: "rgba(5,150,105,0.10)",
      showIntlDays: false,
      markLabelMode: "both",
      markColor: "#059669",
      showMarkDot: true,
      selectedBgColor: "#047857",
      fillHeight: undefined,
    },
  },
];

/**
 * 按语种推荐排序：同语言的排前面（zh 优先 zh 预设，en 优先 en 预设），
 * `any` 恒排中间。**只排序不隐藏** —— 用户想用哪套都能点到，审美不对就切。
 */
export function sortPresetsByLocale(presets: CalendarPreset[], locale: "zh" | "en"): CalendarPreset[] {
  const rank = (t: CalendarPreset["target"]) => (t === locale ? 0 : t === "any" ? 1 : 2);
  return [...presets].sort((a, b) => rank(a.target) - rank(b.target));
}

export function CalendarBasicEditor({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const locale = calendarLocale(config.locale);

  const applyPreset = (p: CalendarPreset) => {
    // 先清掉「行高」的老键，否则老配置的 fillHeight:false 会把 cellSize:"fill" 顶掉
    if (config.fillHeight != null) onChange("fillHeight", undefined);
    for (const [k, v] of Object.entries(p.patch)) {
      if (k === "fillHeight") continue;
      onChange(k, v);
    }
  };

  /** 哪套预设最接近当前配置（用于标「当前」角标） */
  const currentPresetId = matchPreset(config);
  // 按语种推荐排序：同语言的排前面。只排序不隐藏 —— 用户想用哪套都能点到
  const presets = sortPresetsByLocale(CALENDAR_PRESETS, locale);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
      {/* —— 预设 —— */}
      <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, p: 0.75 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minHeight: 26 }}>
          <TuneIcon fontSize="small" sx={{ color: "text.secondary" }} />
          <Typography sx={{ flex: 1, fontSize: 12, fontWeight: 600 }}>{i18n.t("editor:CalendarBasicEditor.s_17")}</Typography>
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 0.5, mt: 0.5 }}>
          {presets.map((p) => {
            const active = currentPresetId === p.id;
            return (
              <Tooltip key={p.id} title={p.hint}>
                <Button
                  size="small"
                  variant={active ? "contained" : "outlined"}
                  onClick={() => applyPreset(p)}
                  startIcon={p.icon}
                  sx={{
                    minWidth: 0,
                    textTransform: "none",
                    fontSize: 11,
                    px: 0.5,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 0.25,
                    py: 0.75,
                    lineHeight: 1.2,
                  }}
                >
                  {p.label}
                </Button>
              </Tooltip>
            );
          })}
        </Box>
        <Typography sx={{ fontSize: 9.5, color: "text.disabled", mt: 0.5, lineHeight: 1.4 }}>
          {i18n.t(`editor:CalendarBasicEditor.t_37`)}
        </Typography>
      </Box>

      {/* —— 日历外观 —— */}
      <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, p: 0.75 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 600, mb: 0.5 }}>{i18n.t("editor:CalendarBasicEditor.s_18")}</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: 0.75 }}>
          <TextField
            label={i18n.t("editor:CalendarBasicEditor.s_19")}
            type="date"
            size="small"
            value={String(config.value ?? "")}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(e) => onChange("value", e.target.value)}
            helperText={i18n.t("editor:CalendarBasicEditor.s_20")}
            sx={{ fontSize: 12 }}
          />
          <TextField
            select
            label={i18n.t("editor:CalendarBasicEditor.s_21")}
            size="small"
            value={String(config.weekStartsOn ?? 1)}
            onChange={(e) => onChange("weekStartsOn", Number(e.target.value))}
            slotProps={{ select: { displayEmpty: true } }}
            helperText={i18n.t("editor:CalendarBasicEditor.s_22")}
            sx={{ fontSize: 12 }}
          >
            <MenuItem value={0} sx={{ fontSize: 12 }}>{i18n.t("editor:CalendarBasicEditor.s_23")}</MenuItem>
            <MenuItem value={1} sx={{ fontSize: 12 }}>{i18n.t("editor:CalendarBasicEditor.s_24")}</MenuItem>
          </TextField>
          <TextField
            select
            label={i18n.t("editor:CalendarBasicEditor.s_25")}
            size="small"
            value={locale}
            onChange={(e) => onChange("locale", e.target.value)}
            slotProps={{ select: { displayEmpty: true } }}
            helperText={i18n.t("editor:CalendarBasicEditor.s_26")}
            sx={{ fontSize: 12 }}
          >
            {CALENDAR_LOCALE_OPTIONS.map((o) => (
              <MenuItem key={String(o.value)} value={String(o.value)} sx={{ fontSize: 12 }}>
                {o.label}
              </MenuItem>
            ))}
          </TextField>
          <Box sx={{ display: "flex", alignItems: "center", minWidth: 0 }}>
            <FormControlLabel
              labelPlacement="start"
              sx={{ margin: 0, "& .MuiFormControlLabel-label": { fontSize: 11, color: "text.secondary" } }}
              label={config.disabled === true ? i18n.t("editor:CalendarBasicEditor.s_27") : i18n.t("editor:CalendarBasicEditor.s_28")}
              control={
                <Switch
                  size="small"
                  checked={config.disabled !== true}
                  onChange={(e) => onChange("disabled", !e.target.checked)}
                />
              }
            />
          </Box>
        </Box>
      </Box>

      {/* —— 顶部导航 —— */}
      <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, p: 0.75 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 600, mb: 0.5 }}>{i18n.t("editor:CalendarBasicEditor.s_29")}</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: 0.75 }}>
          <Box sx={{ display: "flex", alignItems: "center", minWidth: 0 }}>
            <FormControlLabel
              labelPlacement="start"
              sx={{ margin: 0, "& .MuiFormControlLabel-label": { fontSize: 11, color: "text.secondary" } }}
              label={i18n.t("editor:CalendarBasicEditor.s_30")}
              control={
                <Switch
                  size="small"
                  checked={config.showNav !== false}
                  onChange={(e) => onChange("showNav", e.target.checked)}
                />
              }
            />
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", minWidth: 0 }}>
            <FormControlLabel
              labelPlacement="start"
              sx={{ margin: 0, "& .MuiFormControlLabel-label": { fontSize: 11, color: "text.secondary" } }}
              label={i18n.t("editor:CalendarBasicEditor.s_31")}
              control={
                <Switch
                  size="small"
                  checked={config.showTodayButton === true}
                  onChange={(e) => onChange("showTodayButton", e.target.checked)}
                />
              }
            />
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", minWidth: 0 }}>
            <FormControlLabel
              labelPlacement="start"
              sx={{ margin: 0, "& .MuiFormControlLabel-label": { fontSize: 11, color: "text.secondary" } }}
              label={i18n.t("editor:CalendarBasicEditor.s_32")}
              control={
                <Switch
                  size="small"
                  checked={config.showTodayDate === true}
                  onChange={(e) => onChange("showTodayDate", e.target.checked)}
                />
              }
            />
          </Box>
          <TextField
            label={i18n.t("editor:CalendarBasicEditor.s_33")}
            size="small"
            type="number"
            value={config.headerFontSize ?? ""}
            slotProps={{ htmlInput: { min: 8, max: 32 }, inputLabel: { shrink: true } }}
            onChange={(e) => {
              const n = Number(e.target.value);
              onChange("headerFontSize", e.target.value === "" || isNaN(n) ? undefined : n);
            }}
            sx={{ fontSize: 12 }}
          />
          <ColorSlot
            label={i18n.t("editor:CalendarBasicEditor.s_34")}
            value={String(config.headerColor ?? "")}
            onChange={(v) => onChange("headerColor", v)}
          />
        </Box>
      </Box>
    </Box>
  );
}

/**
 * 当前配置最接近哪套预设（用于「当前」角标）；无匹配返回 null（= 用户自己调过）。
 *
 * 判据只用 4 个「一眼能看出差别」的维度：网格线 / 周末 / 今日高亮 / 标记样式。
 * 不比颜色 —— 同一套配色下用户手调过某个色，不该就变成「认不出预设」。
 * 这几项有的在 CalendarStyle 里（走解析器归一）、有的在 config 里（该层不解析），分别取。
 */
function matchPreset(config: Record<string, unknown>): string | null {
  const sigOf = (c: Record<string, unknown>) => {
    const st = resolveCalendarStyle(c);
    return [
      st.showGridLines, st.showWeekend, st.showToday,
      String(c.markLabelMode ?? "dot"),
    ].join("|");
  };
  const cur = sigOf(config);
  for (const p of CALENDAR_PRESETS) {
    if (sigOf({ ...config, ...p.patch }) === cur) return p.id;
  }
  return null;
}

/** 颜色槽：取色盘 + 十六进制文本（留空 = 用默认） */
function ColorSlot({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const isHex = /^#[0-9a-fA-F]{3,8}$/.test(value);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
      <Tooltip title={value || i18n.t("editor:CalendarBasicEditor.s_35")}>
        <Box
          sx={{
            position: "relative",
            width: 24,
            height: 24,
            borderRadius: 0.75,
            border: "1px solid",
            borderColor: "divider",
            overflow: "hidden",
            flexShrink: 0,
            backgroundImage: value ? "none" : "repeating-conic-gradient(#bbb 0% 25%, #fff 0% 50%) 50% / 8px 8px",
          }}
        >
          <input
            type="color"
            value={isHex ? value : "#000000"}
            onChange={(e) => onChange(e.target.value)}
            style={{
              position: "absolute",
              inset: -4,
              width: "calc(100% + 8px)",
              height: "calc(100% + 8px)",
              cursor: "pointer",
              border: "none",
              padding: 0,
            }}
          />
        </Box>
      </Tooltip>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontSize: 9, color: "text.disabled", lineHeight: 1.2, mb: 0.15 }}>{label}</Typography>
        <Box
          component="input"
          value={value}
          placeholder={i18n.t("editor:CalendarBasicEditor.s_36")}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
          sx={{
            width: "100%",
            fontSize: 11,
            fontFamily: "monospace",
            px: 0.6,
            py: 0.4,
            borderRadius: 0.5,
            border: "1px solid",
            borderColor: "divider",
            bgcolor: "background.paper",
            color: "text.primary",
            outline: "none",
            "&:focus": { borderColor: "primary.main" },
          }}
        />
      </Box>
    </Box>
  );
}
