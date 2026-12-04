import { useMemo, useState } from "react";
import i18n from "../../core/i18n";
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
import PlaylistAddIcon from "@mui/icons-material/PlaylistAdd";
import { useEditorStore } from "../../store/editorStore";
import type { EventTriggerSource } from "../../types/editor";
import type { SceneEventDefinition } from "../../types/scene";
import { getActionsForTarget, getEventsForComponent, IMPLEMENTED_TRIGGER_SOURCE_IDS } from "../utils/eventActionRegistry";

const TRIGGER_LABELS: Record<EventTriggerSource, string> = {
  interaction: i18n.t("editor:EventDefinitionSection.interaction_1"),
  data: i18n.t("editor:EventDefinitionSection.data_2"),
  threshold: i18n.t("editor:EventDefinitionSection.threshold_3"),
  timer: i18n.t("editor:EventDefinitionSection.timer_4"),
  state: i18n.t("editor:EventDefinitionSection.state_5"),
};

const EVENT_LABELS: Record<string, string> = {
  onClick: i18n.t("editor:EventDefinitionSection.onClick_6"),
  onDblClick: i18n.t("editor:EventDefinitionSection.onDblClick_7"),
  onMouseEnter: i18n.t("editor:EventDefinitionSection.onMouseEnter_8"),
  onMouseLeave: i18n.t("editor:EventDefinitionSection.onMouseLeave_9"),
  input: i18n.t("editor:EventDefinitionSection.input_10"),
  change: i18n.t("editor:EventDefinitionSection.change_11"),
  focus: i18n.t("editor:EventDefinitionSection.focus_12"),
  blur: i18n.t("editor:EventDefinitionSection.blur_13"),
  keyup: i18n.t("editor:EventDefinitionSection.keyup_14"),
  "node-click": i18n.t("editor:EventDefinitionSection.s_15"),
  onDataChange: i18n.t("editor:EventDefinitionSection.onDataChange_16"),
  onThreshold: i18n.t("editor:EventDefinitionSection.onThreshold_17"),
  onTimer: i18n.t("editor:EventDefinitionSection.onTimer_18"),
  onStateChange: i18n.t("editor:EventDefinitionSection.onStateChange_19"),
};

interface Draft {
  id?: string;
  name: string;
  triggerSource: EventTriggerSource;
  sourceEvent: string;
  targetComponentId: string;
  targetAction: string;
}

const EMPTY_DRAFT: Draft = {
  name: "",
  triggerSource: "interaction",
  sourceEvent: "onClick",
  targetComponentId: "",
  targetAction: "",
};

/**
 * 站点级事件定义区（「先定义、再绑定」的定义侧）。
 *
 * - 定义归属当前网站（SceneDSL.eventDefinitions），不跨网站；
 * - 同网站内可被多个组件实例 / 多个视图通过 EventBinding.definitionId 复用；
 * - 删除仍被引用的定义前必须让用户确认（删后绑定失去定义 = 悬空引用）。
 */
export function EventDefinitionSection() {
  const eventDefinitions = useEditorStore((s) => s.eventDefinitions);
  const components = useEditorStore((s) => s.components);
  const views = useEditorStore((s) => s.views);
  const activeViewId = useEditorStore((s) => s.activeViewId);
  const eventBindings = useEditorStore((s) => s.eventBindings);
  const addEventDefinition = useEditorStore((s) => s.addEventDefinition);
  const updateEventDefinition = useEditorStore((s) => s.updateEventDefinition);
  const removeEventDefinition = useEditorStore((s) => s.removeEventDefinition);

  const [expanded, setExpanded] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);

  // 全站引用计数：活动视图取活态绑定，其余视图取各自 views[i].eventBindings。
  const refCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of views) {
      const list = v.id === activeViewId ? eventBindings : (v.eventBindings ?? []);
      for (const b of list) {
        if (b.definitionId) map.set(b.definitionId, (map.get(b.definitionId) ?? 0) + 1);
      }
    }
    return map;
  }, [views, activeViewId, eventBindings]);

  const draftTarget = components.find((c) => c.id === draft?.targetComponentId);
  const draftEvents = useMemo(
    () => getEventsForComponent(undefined, draft?.triggerSource ?? "interaction"),
    [draft?.triggerSource],
  );
  const draftActions = useMemo(
    () => getActionsForTarget(draftTarget?.type),
    [draftTarget?.type],
  );

  const openAdd = () => {
    setExpanded(true);
    setDraft({ ...EMPTY_DRAFT });
  };

  const openEdit = (def: SceneEventDefinition) => {
    setExpanded(true);
    setDraft({
      id: def.id,
      name: def.name,
      triggerSource: (def.triggerSource ?? "interaction") as EventTriggerSource,
      sourceEvent: def.sourceEvent ?? "onClick",
      targetComponentId: def.targetComponentId ?? "",
      targetAction: def.targetAction ?? "",
    });
  };

  const saveDraft = () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return;
    const payload: Partial<SceneEventDefinition> = {
      name,
      triggerSource: draft.triggerSource,
      sourceEvent: draft.sourceEvent,
      targetComponentId: draft.targetComponentId || undefined,
      targetAction: draft.targetAction || undefined,
    };
    if (draft.id) updateEventDefinition(draft.id, payload);
    else addEventDefinition(payload);
    setDraft(null);
  };

  const deleteDefinition = (def: SceneEventDefinition) => {
    const refs = refCounts.get(def.id) ?? 0;
    if (refs > 0 && !window.confirm(i18n.t("common.dialog.event_delete_with_refs", { name: def.name, refs }))) {
      return;
    }
    removeEventDefinition(def.id);
    if (draft?.id === def.id) setDraft(null);
  };

  return (
    <Box
      sx={{
        mb: 1.5,
        borderRadius: 1,
        border: 1,
        borderColor: "divider",
        overflow: "hidden",
      }}
    >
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
        <PlaylistAddIcon sx={{ fontSize: 15, color: "primary.main" }} />
        <Typography sx={{ fontSize: 12, fontWeight: 600 }}>{i18n.t("editor:EventDefinitionSection.s_20")}</Typography>
        <Chip
          size="small"
          label={i18n.t(`editor:EventDefinitionSection.t_21`, { p0: eventDefinitions.length })}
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
          disabled={Boolean(draft) && !draft?.id}
          sx={{ fontSize: 10, textTransform: "none", minWidth: "auto", height: 22 }}
        >
          {i18n.t(`editor:EventDefinitionSection.t_40`)}
        </Button>
      </Box>

      {expanded && (
        <Box sx={{ px: 1.25, py: 1, display: "flex", flexDirection: "column", gap: 0.75 }}>
          <Typography sx={{ fontSize: 10, color: "text.secondary", lineHeight: 1.4 }}>
            {i18n.t(`editor:EventDefinitionSection.t_41`)}
          </Typography>

          {/* 空态引导 */}
          {eventDefinitions.length === 0 && !draft && (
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
              <Typography sx={{ fontSize: 11, color: "text.secondary" }}>{i18n.t("editor:EventDefinitionSection.s_22")}</Typography>
            </Box>
          )}

          {/* 定义列表 */}
          {eventDefinitions.map((def) => {
            const refs = refCounts.get(def.id) ?? 0;
            const target = components.find((c) => c.id === def.targetComponentId);
            const eventLabel = EVENT_LABELS[def.sourceEvent ?? ""] ?? def.sourceEvent ?? i18n.t("editor:EventDefinitionSection.s_23");
            const actionLabel = def.targetAction
              ? `${target?.name ?? def.targetComponentId ?? "?"}.${def.targetAction}`
              : i18n.t("editor:EventDefinitionSection.s_24");
            return (
              <Box
                key={def.id}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.5,
                  px: 1,
                  py: 0.6,
                  borderRadius: 1,
                  border: 1,
                  borderColor: draft?.id === def.id ? "primary.main" : "divider",
                  bgcolor: (t) => (t.palette.mode === "dark" ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.015)"),
                }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 11.5, fontWeight: 600, lineHeight: 1.3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {def.name}
                  </Typography>
                  <Typography sx={{ fontSize: 9.5, color: "text.secondary", lineHeight: 1.35, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    [{TRIGGER_LABELS[(def.triggerSource ?? "interaction") as EventTriggerSource]}] {eventLabel} → {actionLabel}
                  </Typography>
                </Box>
                <Chip
                  size="small"
                  label={i18n.t(`editor:EventDefinitionSection.t_25`, { p0: refs })}
                  color={refs > 0 ? "primary" : "default"}
                  variant={refs > 0 ? "filled" : "outlined"}
                  sx={{ height: 16, fontSize: 9, "& .MuiChip-label": { px: 0.5 } }}
                />
                <Tooltip title={i18n.t("editor:EventDefinitionSection.s_26")}>
                  <IconButton size="small" onClick={() => openEdit(def)} sx={{ p: 0.2 }}>
                    <EditIcon sx={{ fontSize: 13 }} />
                  </IconButton>
                </Tooltip>
                <Tooltip title={refs > 0 ? i18n.t(`editor:EventDefinitionSection.t_27`, { p0: refs }) : i18n.t("editor:EventDefinitionSection.s_28")}>
                  <IconButton size="small" onClick={() => deleteDefinition(def)} sx={{ p: 0.2, color: "error.main" }}>
                    <DeleteIcon sx={{ fontSize: 13 }} />
                  </IconButton>
                </Tooltip>
              </Box>
            );
          })}

          {/* inline 定义编辑器（与绑定编辑卡同一视觉语言：主色描边 + 淡主色底） */}
          {draft && (
            <Box
              sx={{
                display: "flex",
                flexDirection: "column",
                gap: 1,
                p: 1.25,
                borderRadius: 1.5,
                border: 1,
                borderColor: (t) => (t.palette.mode === "dark" ? "rgba(90,80,237,0.65)" : "rgba(75,63,227,0.55)"),
                bgcolor: (t) => (t.palette.mode === "dark" ? "rgba(90,80,237,0.10)" : "rgba(75,63,227,0.05)"),
                boxShadow: (t) => (t.palette.mode === "dark" ? "none" : "0 1px 3px rgba(75,63,227,0.10)"),
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                {draft.id ? <EditIcon sx={{ fontSize: 13, color: "primary.main" }} /> : <AddIcon sx={{ fontSize: 13, color: "primary.main" }} />}
                <Typography sx={{ fontSize: 11.5, fontWeight: 700 }}>
                  {draft.id ? i18n.t("editor:EventDefinitionSection.s_29") : i18n.t("editor:EventDefinitionSection.s_30")}
                </Typography>
              </Box>
              <TextField
                size="small"
                label={i18n.t("editor:EventDefinitionSection.s_31")}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                required
                fullWidth
                slotProps={{ input: { sx: { fontSize: 12, bgcolor: "background.paper", borderRadius: 1 } } }}
              />
              <Box sx={{ display: "flex", gap: 1 }}>
                <TextField
                  select
                  size="small"
                  label={i18n.t("editor:EventDefinitionSection.s_32")}
                  value={draft.triggerSource}
                  onChange={(e) => {
                    const v = e.target.value as EventTriggerSource;
                    const first = getEventsForComponent(undefined, v)[0]?.name ?? "";
                    setDraft({ ...draft, triggerSource: v, sourceEvent: first });
                  }}
                  sx={{ flex: 1 }}
                  slotProps={{ input: { sx: { fontSize: 12, bgcolor: "background.paper", borderRadius: 1 } } }}
                >
                  {IMPLEMENTED_TRIGGER_SOURCE_IDS.map((src) => (
                    <MenuItem key={src} value={src} sx={{ fontSize: 12 }}>
                      {TRIGGER_LABELS[src]}
                    </MenuItem>
                  ))}
                  {/* state 未实现：存量定义显示禁用项避免静默丢值，新建选不了 */}
                  {draft.triggerSource === "state" && (
                    <MenuItem value="state" disabled sx={{ fontSize: 12 }}>
                      {i18n.t(`editor:EventDefinitionSection.t_42`, { p0: TRIGGER_LABELS.state })}
                    </MenuItem>
                  )}
                </TextField>
                <TextField
                  select
                  size="small"
                  label={i18n.t("editor:EventDefinitionSection.s_33")}
                  value={draft.sourceEvent}
                  onChange={(e) => setDraft({ ...draft, sourceEvent: e.target.value })}
                  sx={{ flex: 1 }}
                  slotProps={{ input: { sx: { fontSize: 12, bgcolor: "background.paper", borderRadius: 1 } } }}
                >
                  {draftEvents.map((ev) => (
                    <MenuItem key={ev.name} value={ev.name} sx={{ fontSize: 12 }}>
                      {ev.label}（{ev.name}）
                    </MenuItem>
                  ))}
                </TextField>
              </Box>
              <Box sx={{ display: "flex", gap: 1 }}>
                <TextField
                  select
                  size="small"
                  label={i18n.t("editor:EventDefinitionSection.s_34")}
                  value={draft.targetComponentId}
                  onChange={(e) => setDraft({ ...draft, targetComponentId: e.target.value, targetAction: "" })}
                  sx={{ flex: 1 }}
                  slotProps={{ input: { sx: { fontSize: 12, bgcolor: "background.paper", borderRadius: 1 } } }}
                >
                  <MenuItem value="" sx={{ fontSize: 12 }}>{i18n.t("editor:EventDefinitionSection.s_35")}</MenuItem>
                  {components.map((c) => (
                    <MenuItem key={c.id} value={c.id} sx={{ fontSize: 12 }}>
                      {c.name}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  size="small"
                  label={i18n.t("editor:EventDefinitionSection.s_36")}
                  value={draft.targetAction}
                  onChange={(e) => setDraft({ ...draft, targetAction: e.target.value })}
                  sx={{ flex: 1 }}
                  slotProps={{ input: { sx: { fontSize: 12, bgcolor: "background.paper", borderRadius: 1 } } }}
                  disabled={!draft.targetComponentId}
                >
                  <MenuItem value="" sx={{ fontSize: 12 }}>{i18n.t("editor:EventDefinitionSection.s_37")}</MenuItem>
                  {draftActions.map((a) => (
                    <MenuItem key={a.name} value={a.name} sx={{ fontSize: 12 }}>
                      {a.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Box>
              <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
                <Button size="small" onClick={() => setDraft(null)} sx={{ textTransform: "none" }}>
                  {i18n.t(`editor:EventDefinitionSection.t_43`)}
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  onClick={saveDraft}
                  disabled={!draft.name.trim()}
                  sx={{ textTransform: "none", minWidth: 72 }}
                >
                  {draft.id ? i18n.t("editor:EventDefinitionSection.s_38") : i18n.t("editor:EventDefinitionSection.s_39")}
                </Button>
              </Box>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}
