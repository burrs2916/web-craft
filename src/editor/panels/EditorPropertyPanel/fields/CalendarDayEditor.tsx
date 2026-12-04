/**
 * 日历「单日编辑」面板 —— 画布点某一天 → 属性栏只配这一天。
 *
 * 用户诉求原话：「直接在属性中设置鬼知道设置什么」。之前只有一份「所有日期」的列表，
 * 配 20 天时根本不知道自己在配哪天。现在点画布上的格子，属性栏顶部固定显示
 * 「正在配置 2026-12-25」，下面就是这一天的全部能力。
 *
 * 三条设计约束：
 * 1. **不破坏批量能力**：下面的「日期标记 / 每格自定义」列表原样保留，
 *    这里是它的「聚焦视图」，不是替代品。
 * 2. **写回走真源**：一律调 `upsertCalendarOverride` / `upsertCalendarMark`，
 *    和 list-editor 写的是同一个字段、同一套解析，改这里不会和那边打架。
 * 3. **只在编辑区有焦点时出现**（`focusedCell` 为空就整块不渲染，不占属性栏空间）。
 */
import i18n from "../../../../core/i18n";
import { useCallback, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import ClearIcon from "@mui/icons-material/Close";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";

import { useEditorStore } from "../../../../store/editorStore";
import {
  normalizeCalendarOverrides,
  normalizeCalendarMarks,
  upsertCalendarOverride,
  upsertCalendarMark,
  daysInMonth,
  CALENDAR_ICON_OPTIONS,
  internationalDayInfo,
} from "../../../data/tableData";
import type { CalendarOverride } from "../../../data/tableData";
import { IconTriggerRow } from "../../../components/IconTriggerRow";


function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** YYYY-MM-DD → 加减天数（同月内前后翻页用；跨月交给上层切视图） */
function shiftDate(dateKey: string, delta: number): string {
  const y = Number(dateKey.slice(0, 4));
  const m = Number(dateKey.slice(5, 7));
  const d = Number(dateKey.slice(8, 10));
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

/** 把 2026-12-25 显示成「2026 年 12 月 25 日（周五）」——比裸字符串好认一个数量级 */
function humanDate(dateKey: string, locale: "zh" | "en"): string {
  const y = Number(dateKey.slice(0, 4));
  const m = Number(dateKey.slice(5, 7));
  const d = Number(dateKey.slice(8, 10));
  const dow = new Date(y, m - 1, d).getDay();
  if (locale === "en") {
    const dowEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dow] ?? "";
    return `${dowEn}, ${d} ${new Date(y, m - 1, d).toLocaleString("en-US", { month: "long" })} ${y}`;
  }
  const dowZh = [i18n.t("editor:CalendarDayEditor.s_1"), i18n.t("editor:CalendarDayEditor.s_2"), i18n.t("editor:CalendarDayEditor.s_3"), i18n.t("editor:CalendarDayEditor.s_4"), i18n.t("editor:CalendarDayEditor.s_5"), i18n.t("editor:CalendarDayEditor.s_6"), i18n.t("editor:CalendarDayEditor.s_7")][dow] ?? "";
  return i18n.t(`editor:CalendarDayEditor.t_8`, { p0: y, p1: m, p2: d, p3: dowZh });
}

export function CalendarDayEditor({
  value,
  config,
  componentId,
  onChange,
}: {
  /** 复用 schema 上的 key（= "cellOverrides"），不在面板里写死字段名 */
  value: unknown;
  config: Record<string, unknown>;
  componentId?: string;
  onChange: (key: string, value: unknown) => void;
}) {
  const focusedCell = useEditorStore((s) => s.focusedCell);
  const setFocusedCell = useEditorStore((s) => s.setFocusedCell);
  const locale = String(config.locale) === "en" ? "en" : "zh";
  // 焦点必须属于当前这个组件（store 里可能残留别的日历的，见 selectComponent 里的清理）
  const date = focusedCell && focusedCell.componentId === componentId ? focusedCell.date : "";
  // 面板内部的临时态：改哪一项（未提交的值存在 config 里，config 才是真源）
  const [markDraft, setMarkDraft] = useState<{ label: string; color: string } | null>(null);

  const override = useMemo<CalendarOverride | null>(() => {
    if (!date) return null;
    return normalizeCalendarOverrides(value).find((o) => o.date === date) ?? null;
  }, [value, date]);

  const marksOfDay = useMemo(
    () => (date ? normalizeCalendarMarks(config.marks).filter((m) => m.date === date) : []),
    [config.marks, date],
  );

  const setOverride = useCallback((patch: Partial<CalendarOverride>) => {
    if (!date) return;
    onChange("cellOverrides", upsertCalendarOverride(value, date, patch));
  }, [date, onChange, value]);

  const setMark = useCallback((patch: { label?: string; color?: string }, index = 0) => {
    if (!date) return;
    onChange("marks", upsertCalendarMark(config.marks, date, patch, index));
  }, [date, onChange, config.marks]);

  if (!date) return null;

  const intl = internationalDayInfo(date, locale);
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const total = daysInMonth(y, m - 1);
  const dayNum = Number(date.slice(8, 10));

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 1,
        p: 1,
        border: "1px solid",
        borderColor: "primary.main",
        borderRadius: 1,
        bgcolor: "action.hover",
      }}
    >
      {/* ── 头：正在配哪天 + 前后翻 + 清除 ── */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
        <CalendarMonthIcon sx={{ fontSize: 15, color: "primary.main", flexShrink: 0 }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 10, color: "text.secondary", lineHeight: 1.3 }}>
            {i18n.t(`editor:CalendarDayEditor.t_27`)}
          </Typography>
          <Typography noWrap sx={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.3 }}>
            {humanDate(date, locale)}
          </Typography>
        </Box>
        <Tooltip title={i18n.t("editor:CalendarDayEditor.s_9")}>
          <span>
            <Button
              size="small"
              disabled={dayNum <= 1}
              onClick={() => setFocusedCell({ componentId: componentId ?? "", date: shiftDate(date, -1) })}
              sx={{ minWidth: 0, p: 0.25, color: "text.secondary" }}
            >
              <ChevronLeftIcon fontSize="small" />
            </Button>
          </span>
        </Tooltip>
        <Tooltip title={i18n.t("editor:CalendarDayEditor.s_10")}>
          <span>
            <Button
              size="small"
              disabled={dayNum >= total}
              onClick={() => setFocusedCell({ componentId: componentId ?? "", date: shiftDate(date, 1) })}
              sx={{ minWidth: 0, p: 0.25, color: "text.secondary" }}
            >
              <ChevronRightIcon fontSize="small" />
            </Button>
          </span>
        </Tooltip>
        <Tooltip title={i18n.t("editor:CalendarDayEditor.s_11")}>
          <Button
            size="small"
            onClick={() => setFocusedCell(null)}
            sx={{ minWidth: 0, p: 0.25, color: "text.secondary" }}
          >
            <ClearIcon fontSize="small" />
          </Button>
        </Tooltip>
      </Box>

      {intl && (
        <Typography sx={{ fontSize: 9.5, color: "text.disabled", lineHeight: 1.4 }}>
          {i18n.t(`editor:CalendarDayEditor.t_28`, { p0: intl.name })}
        </Typography>
      )}

      {/* ── 这一天的自定义样式 ── */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
        <TextField
          label={i18n.t("editor:CalendarDayEditor.s_12")}
          size="small"
          value={override?.label ?? ""}
          placeholder={i18n.t("editor:CalendarDayEditor.s_13")}
          onChange={(e) => setOverride({ label: e.target.value })}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
        />
        <TextField
          label={i18n.t("editor:CalendarDayEditor.s_14")}
          size="small"
          value={override?.subLabel ?? ""}
          placeholder={i18n.t("editor:CalendarDayEditor.s_15")}
          onChange={(e) => setOverride({ subLabel: e.target.value })}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
        />
        {/*
          图标：与「每格自定义」列表、导航栏菜单项用**同一个** IconTriggerRow
          （折叠式：一行预览，点箭头才展开 IconPicker；参考 MenuItemsEditor 的菜单项图标）。
          白名单 = CALENDAR_ICON_OPTIONS，三处同源：同一个控件、同一份候选。
        */}
        <IconTriggerRow
          label={i18n.t("editor:CalendarDayEditor.s_16")}
          options={CALENDAR_ICON_OPTIONS}
          value={override?.icon ?? ""}
          onChange={(v) => setOverride({ icon: v || undefined })}
        />

        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.75 }}>
          <ColorField
            label={i18n.t("editor:CalendarDayEditor.s_17")}
            value={override?.bgColor ?? ""}
            onChange={(v) => setOverride({ bgColor: v })}
          />
          <ColorField
            label={i18n.t("editor:CalendarDayEditor.s_18")}
            value={override?.textColor ?? ""}
            onChange={(v) => setOverride({ textColor: v })}
          />
          <ColorField
            label={i18n.t("editor:CalendarDayEditor.s_19")}
            value={override?.borderColor ?? ""}
            onChange={(v) => setOverride({ borderColor: v })}
          />
          <TextField
            label={i18n.t("editor:CalendarDayEditor.s_20")}
            size="small"
            type="number"
            value={override?.fontSize ?? ""}
            slotProps={{ htmlInput: { min: 8, max: 48 }, inputLabel: { shrink: true } }}
            onChange={(e) => {
              const n = Number(e.target.value);
              setOverride({ fontSize: e.target.value === "" || isNaN(n) ? undefined : n });
            }}
            sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
          />
          <TextField
            label={i18n.t("editor:CalendarDayEditor.s_21")}
            size="small"
            type="number"
            value={override?.labelFontSize ?? ""}
            slotProps={{ htmlInput: { min: 8, max: 32 }, inputLabel: { shrink: true } }}
            onChange={(e) => {
              const n = Number(e.target.value);
              setOverride({ labelFontSize: e.target.value === "" || isNaN(n) ? undefined : n });
            }}
            sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
          />
          <TextField
            label={i18n.t("editor:CalendarDayEditor.s_22")}
            size="small"
            type="number"
            value={override?.iconSize ?? ""}
            slotProps={{ htmlInput: { min: 8, max: 64 }, inputLabel: { shrink: true } }}
            onChange={(e) => {
              const n = Number(e.target.value);
              setOverride({ iconSize: e.target.value === "" || isNaN(n) ? undefined : n });
            }}
            sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
          />
        </Box>
      </Box>

      {/* ── 这一天的标记（小圆点/文字，可多条）── */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, pt: 0.5, borderTop: "1px solid", borderColor: "divider" }}>
        <Typography sx={{ fontSize: 9.5, color: "text.disabled" }}>{i18n.t("editor:CalendarDayEditor.s_23")}</Typography>
        {marksOfDay.map((mk, i) => (
          <Box key={`${mk.date}-${i}`} sx={{ display: "flex", gap: 0.5, alignItems: "center" }}>
            <Box sx={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, bgcolor: mk.color || "text.disabled" }} />
            <Typography noWrap sx={{ flex: 1, fontSize: 11 }}>{mk.label || i18n.t("editor:CalendarDayEditor.s_24")}</Typography>
            <Button
              size="small"
              onClick={() => setMark({ label: "", color: "" }, i)}
              sx={{ minWidth: 0, p: 0.25, fontSize: 10, color: "error.main", textTransform: "none" }}
            >
              {i18n.t(`editor:CalendarDayEditor.t_29`)}
            </Button>
          </Box>
        ))}
        <Box sx={{ display: "flex", gap: 0.5, alignItems: "center" }}>
          <TextField
            size="small"
            placeholder={i18n.t("editor:CalendarDayEditor.s_25")}
            value={markDraft?.label ?? ""}
            onChange={(e) => setMarkDraft({ label: e.target.value, color: markDraft?.color ?? "" })}
            slotProps={{ htmlInput: { style: { fontSize: 12, paddingTop: 6, paddingBottom: 6 } } }}
            sx={{ flex: 1 }}
          />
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
            }}
          >
            <input
              type="color"
              value={/^#[0-9a-fA-F]{3,8}$/.test(markDraft?.color ?? "") ? markDraft!.color : "#4f9eff"}
              onChange={(e) => setMarkDraft({ label: markDraft?.label ?? "", color: e.target.value })}
              style={{ position: "absolute", inset: -4, width: "calc(100% + 8px)", height: "calc(100% + 8px)", cursor: "pointer", border: "none", padding: 0 }}
            />
          </Box>
          <Button
            size="small"
            variant="outlined"
            disabled={!(markDraft?.label ?? "").trim()}
            onClick={() => {
              setMark({ label: (markDraft?.label ?? "").trim(), color: markDraft?.color ?? "" }, marksOfDay.length);
              setMarkDraft(null);
            }}
            sx={{ flexShrink: 0, textTransform: "none", fontSize: 11 }}
          >
            {i18n.t(`editor:CalendarDayEditor.t_30`)}
          </Button>
        </Box>
      </Box>

      {!override && marksOfDay.length === 0 && (
        <Typography sx={{ fontSize: 9.5, color: "text.disabled", lineHeight: 1.4 }}>
          {i18n.t(`editor:CalendarDayEditor.t_31`)}
        </Typography>
      )}
    </Box>
  );
}

/** 颜色输入：取色盘 + 十六进制文本框（留空 = 不用该配色） */
function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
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
          backgroundImage: value
            ? "none"
            : "repeating-conic-gradient(#bbb 0% 25%, #fff 0% 50%) 50% / 8px 8px",
        }}
      >
        <input
          type="color"
          value={/^#[0-9a-fA-F]{3,8}$/.test(value) ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          style={{ position: "absolute", inset: -4, width: "calc(100% + 8px)", height: "calc(100% + 8px)", cursor: "pointer", border: "none", padding: 0 }}
        />
      </Box>
      <TextField
        label={label}
        size="small"
        value={value}
        placeholder={i18n.t("editor:CalendarDayEditor.s_26")}
        onChange={(e) => onChange(e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ flex: 1, minWidth: 0, "& .MuiInputBase-input": { fontSize: 11.5, fontFamily: "monospace" } }}
      />
    </Box>
  );
}
