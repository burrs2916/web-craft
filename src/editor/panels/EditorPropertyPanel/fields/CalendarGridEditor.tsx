/**
 * 日历「网格」复合控件 —— 把 12 个平铺字段收成 3 组。
 *
 * 为什么要收：这一屏要配的事是「行高多少 / 边框线怎么画 / 文字多大」，
 * 面板上却是 12 行下拉+数字+颜色框（外框线宽、线色、圆角、网格线、网格线色…），
 * 翻三屏才配得完一个日历。
 *
 * 关键约束：**写回仍是现有那些 key**，不造新数据结构 ——
 * `resolveCalendarStyle` / codegen / 编辑区渲染器一个字都不用改。
 *
 * 三组的边界来自真实依赖（不是排版偏好）：
 * - 尺寸：`cellSize`（含 "fill" 档 = 自适应高度）+ `customCellSize`
 * - 线条：`showGridLines`+`gridLineColor`（网格线）、`borderWidth`+`borderColor`+`borderRadius`（外框）
 * - 文字：`fontSize`+`weekdayFontSize`+`headerBgColor`+`weekdayColor`（星期栏）
 */
import Box from "@mui/material/Box";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AspectRatioIcon from "@mui/icons-material/AspectRatio";
import BorderOuterIcon from "@mui/icons-material/CropSquare";
import TextFieldsIcon from "@mui/icons-material/TextFields";

/** 行高档位：值必须与 resolveCalendarStyle 的 CALENDAR_CELL_MAP + "fill"/"custom" 一致 */
const SIZE_OPTIONS = [
  { label: "自适应高度（铺满日历框）", value: "fill" },
  { label: "小（每行 28px）", value: "small" },
  { label: "中（每行 34px）", value: "medium" },
  { label: "大（每行 42px）", value: "large" },
  { label: "自定义", value: "custom" },
];

export function CalendarGridEditor({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  // 缺省与 resolveCalendarStyle 一致：cellSize 缺省 = fill（自适应高度）
  const size = String(config.cellSize ?? "fill");
  // ⚠️ 老配置可能只存了 `fillHeight: false`（没 cellSize 键）——
  // 解析器认它，面板必须也认，否则显示成「中（34px）」而实际是「铺满」，
  // 用户改档位后 cellSize 生效、那个 false 成了幽灵键。双向同步，不留孤儿。
  const isFill = size === "fill";
  const isCustom = size === "custom";

  // 选行高档位时同时清掉老键（cellSize 是新的唯一真源）
  const pickSize = (v: string) => {
    onChange("cellSize", v);
    if (config.fillHeight != null) onChange("fillHeight", undefined);
  };
  const gridLinesOn = config.showGridLines !== false;
  const borderWidth = Number(config.borderWidth ?? 1);
  const borderOn = borderWidth > 0;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
      {/* —— 尺寸 —— */}
      <Card icon={<AspectRatioIcon fontSize="small" />} title="行高与尺寸">
        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.6 }}>
          <TextField
            select
            size="small"
            label="每行高度"
            value={size}
            onChange={(e) => pickSize(String(e.target.value))}
            slotProps={{ select: { displayEmpty: true } }}
            sx={{ fontSize: 12 }}
          >
            {SIZE_OPTIONS.map((o) => (
              <MenuItem key={o.value} value={o.value} sx={{ fontSize: 12 }}>
                {o.label}
              </MenuItem>
            ))}
          </TextField>
          {isCustom && (
            <TextField
              label="自定义行高(px)"
              size="small"
              type="number"
              value={config.customCellSize ?? ""}
              slotProps={{ htmlInput: { min: 16, max: 120 } }}
              onChange={(e) => {
                const n = Number(e.target.value);
                onChange("customCellSize", e.target.value === "" || isNaN(n) ? undefined : n);
              }}
              sx={{ fontSize: 12 }}
            />
          )}
          {isFill && (
            <Hint text="日历会随拖动框高度自动均分每一周；下面三档固定行高仅在关闭自适应时生效" />
          )}
          <TextField
            label="圆角"
            size="small"
            type="number"
            value={config.borderRadius ?? ""}
            slotProps={{ htmlInput: { min: 0, max: 40 } }}
            onChange={(e) => {
              const n = Number(e.target.value);
              onChange("borderRadius", e.target.value === "" || isNaN(n) ? undefined : n);
            }}
            sx={{ fontSize: 12 }}
          />
        </Box>
      </Card>

      {/* —— 线条 —— */}
      <Card
        icon={<BorderOuterIcon fontSize="small" />}
        title="边框与网格线"
        toggleLabel="网格线"
        toggleOn={gridLinesOn}
        onToggle={(v) => onChange("showGridLines", v)}
      >
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: 0.75 }}>
          {gridLinesOn && (
            <ColorSlot
              label="网格线色"
              value={String(config.gridLineColor ?? "")}
              onChange={(v) => onChange("gridLineColor", v)}
            />
          )}
          <TextField
            label="外框线宽"
            size="small"
            type="number"
            value={borderWidth}
            slotProps={{ htmlInput: { min: 0, max: 8 } }}
            onChange={(e) => {
              const n = Number(e.target.value);
              onChange("borderWidth", e.target.value === "" || isNaN(n) ? 0 : n);
            }}
            sx={{ fontSize: 12 }}
          />
          {borderOn && (
            <ColorSlot
              label="外框颜色"
              value={String(config.borderColor ?? "")}
              onChange={(v) => onChange("borderColor", v)}
            />
          )}
        </Box>
        {!gridLinesOn && !borderOn && <Hint text="网格线与外框都关了，日历会是一个没有分隔的纯色块" />}
      </Card>

      {/* —— 文字 —— */}
      <Card icon={<TextFieldsIcon fontSize="small" />} title="文字与星期栏">
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: 0.75 }}>
          <NumberSlot
            label="日期字号"
            value={config.fontSize}
            min={8}
            max={28}
            onChange={(v) => onChange("fontSize", v)}
          />
          <NumberSlot
            label="星期字号"
            value={config.weekdayFontSize}
            min={8}
            max={28}
            onChange={(v) => onChange("weekdayFontSize", v)}
          />
          <ColorSlot
            label="星期栏背景"
            value={String(config.headerBgColor ?? "")}
            onChange={(v) => onChange("headerBgColor", v)}
          />
          <ColorSlot
            label="星期文字色"
            value={String(config.weekdayColor ?? "")}
            onChange={(v) => onChange("weekdayColor", v)}
            placeholder="跟随标题"
          />
        </Box>
        {!config.weekdayColor && (
          <Hint text="星期文字色留空时会跟随上方「标题颜色」（解析器口径：weekdayColor → headerColor → 白）" />
        )}
      </Card>
    </Box>
  );
}

/** 一张分组卡（图标 + 标题 + 可选开关 + 内容） */
function Card({
  icon,
  title,
  toggleLabel,
  toggleOn,
  onToggle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  toggleLabel?: string;
  toggleOn?: boolean;
  onToggle?: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, p: 0.75 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minHeight: 26 }}>
        <Box sx={{ display: "inline-flex", color: "text.secondary" }}>{icon}</Box>
        <Typography sx={{ flex: 1, fontSize: 12, fontWeight: 600 }}>{title}</Typography>
        {toggleLabel && (
          <FormControlLabel
            labelPlacement="start"
            sx={{ margin: 0, "& .MuiFormControlLabel-label": { fontSize: 11, color: "text.secondary" } }}
            label={toggleOn ? `${toggleLabel} 已开` : `${toggleLabel} 已关`}
            control={
              <Switch size="small" checked={Boolean(toggleOn)} onChange={(e) => onToggle?.(e.target.checked)} />
            }
          />
        )}
      </Box>
      <Box sx={{ mt: 0.5 }}>{children}</Box>
    </Box>
  );
}

function Hint({ text }: { text: string }) {
  return (
    <Typography sx={{ fontSize: 9.5, color: "text.disabled", lineHeight: 1.4, mt: 0.4 }}>
      {text}
    </Typography>
  );
}

function ColorSlot({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  const isHex = /^#[0-9a-fA-F]{3,8}$/.test(value);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
      <Tooltip title={value || "未设置"}>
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
          placeholder={placeholder ?? "默认"}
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

function NumberSlot({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: unknown;
  min: number;
  max: number;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <TextField
      label={label}
      size="small"
      type="number"
      value={value ?? ""}
      slotProps={{ htmlInput: { min, max }, inputLabel: { shrink: true } }}
      onChange={(e) => {
        const n = Number(e.target.value);
        onChange(e.target.value === "" || isNaN(n) ? undefined : n);
      }}
      sx={{ fontSize: 12 }}
    />
  );
}
