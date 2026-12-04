/**
 * 日历「配色」复合控件 —— 把 8 个平铺字段收成 3 组。
 *
 * 为什么要合并：这三个概念在用户脑子是一条 —— 「周末 / 今天 / 选中长什么样」，
 * 但面板上是 8 个平铺开关+颜色框（周末色、今日边框、今日背景、选中底、选中字…），
 * 翻两屏才配得完一个日历。收成 3 张卡片，每张自带「要不要这个效果」的开关。
 *
 * 关键约束：**写回仍是现有那 8 个 key**，不造新数据结构 ——
 * 解析器（`resolveCalendarStyle`）、codegen、编辑区渲染器一个字都不用改。
 *
 * 三组的开关与颜色的关系（来自真实依赖，不是设计偏好）：
 * - 周末：`showWeekend` 关 → 周末格直接用日期色，`weekendColor` 完全不参与
 * - 今天：`showTodayHighlight` 关 → 边框圈与背景**都**不画，两个颜色一起不参与
 * - 选中：无开关（选中是日历的核心反馈，不该关），只有两种颜色
 */
import i18n from "../../../../core/i18n";
import Box from "@mui/material/Box";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CalendarTodayIcon from "@mui/icons-material/CalendarToday";
import StarIcon from "@mui/icons-material/StarBorder";
import TouchAppIcon from "@mui/icons-material/TouchApp";

/** 一组配色 = 一个可选开关 + 若干颜色键 */
type Group = {
  key: string;
  icon: React.ReactNode;
  title: string;
  /** 有值 = 这组可关；null = 必显（没有"要不要"的选项） */
  toggleKey: string | null;
  colors: Array<{ key: string; label: string }>;
  hint: string;
};

const GROUPS: Group[] = [
  {
    key: "weekend",
    icon: <StarIcon fontSize="small" />,
    title: i18n.t("editor:CalendarColorEditor.title_1"),
    toggleKey: "showWeekend",
    colors: [{ key: "weekendColor", label: i18n.t("editor:CalendarColorEditor.label_2") }],
    hint: i18n.t("editor:CalendarColorEditor.hint_3"),
  },
  {
    key: "today",
    icon: <CalendarTodayIcon fontSize="small" />,
    title: i18n.t("editor:CalendarColorEditor.title_4"),
    toggleKey: "showTodayHighlight",
    colors: [
      { key: "todayBorderColor", label: i18n.t("editor:CalendarColorEditor.label_5") },
      { key: "todayBgColor", label: i18n.t("editor:CalendarColorEditor.label_6") },
    ],
    hint: i18n.t("editor:CalendarColorEditor.hint_7"),
  },
  {
    key: "selected",
    icon: <TouchAppIcon fontSize="small" />,
    title: i18n.t("editor:CalendarColorEditor.title_8"),
    toggleKey: null,
    colors: [
      { key: "selectedBgColor", label: i18n.t("editor:CalendarColorEditor.label_9") },
      { key: "selectedTextColor", label: i18n.t("editor:CalendarColorEditor.label_10") },
    ],
    hint: i18n.t("editor:CalendarColorEditor.hint_11"),
  },
];

export function CalendarColorEditor({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
      {GROUPS.map((g) => {
        // 缺省值与 resolveCalendarStyle 一致（表层不重复解析，但要显示真值）
        const on = g.toggleKey === null ? true : config[g.toggleKey] !== false;
        return (
          <Box
            key={g.key}
            sx={{
              border: "1px solid",
              borderColor: "divider",
              borderRadius: 1,
              p: 0.75,
              opacity: on ? 1 : 0.55,
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minHeight: 26 }}>
              <Box sx={{ display: "inline-flex", color: "text.secondary" }}>{g.icon}</Box>
              <Typography sx={{ flex: 1, fontSize: 12, fontWeight: 600 }}>{g.title}</Typography>
              {g.toggleKey && (
                <FormControlLabel
                  labelPlacement="start"
                  sx={{ margin: 0, "& .MuiFormControlLabel-label": { fontSize: 11, color: "text.secondary" } }}
                  label={on ? i18n.t("editor:CalendarColorEditor.s_12") : i18n.t("editor:CalendarColorEditor.s_13")}
                  control={
                    <Switch
                      size="small"
                      checked={on}
                      onChange={(e) => onChange(g.toggleKey!, e.target.checked)}
                    />
                  }
                />
              )}
            </Box>
            {on ? (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))",
                  gap: 0.75,
                  mt: 0.5,
                }}
              >
                {g.colors.map((c) => (
                  <ColorSlot
                    key={c.key}
                    label={c.label}
                    value={String(config[c.key] ?? "")}
                    onChange={(v) => onChange(c.key, v)}
                  />
                ))}
              </Box>
            ) : (
              <Typography sx={{ fontSize: 9.5, color: "text.disabled", mt: 0.25, lineHeight: 1.4 }}>
                {g.hint}
              </Typography>
            )}
          </Box>
        );
      })}
    </Box>
  );
}

/** 颜色槽：取色盘 + 十六进制文本（留空 = 跟随默认/透明） */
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
      <Tooltip title={value || i18n.t("editor:CalendarColorEditor.s_14")}>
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
            // 空值用棋盘格提示「透明 / 未设置」
            backgroundImage: value
              ? "none"
              : "repeating-conic-gradient(#bbb 0% 25%, #fff 0% 50%) 50% / 8px 8px",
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
          placeholder={i18n.t("editor:CalendarColorEditor.s_15")}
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
