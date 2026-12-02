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
  interaction: "用户交互",
  data: "数据变化",
  threshold: "阈值越限",
  timer: "定时触发",
  state: "状态切换",
};

const EVENT_LABELS: Record<string, string> = {
  onClick: "点击",
  onDblClick: "双击",
  onMouseEnter: "鼠标进入",
  onMouseLeave: "鼠标离开",
  input: "输入",
  change: "值变化",
  focus: "聚焦",
  blur: "失焦",
  keyup: "按键抬起",
  "node-click": "节点点击",
  onDataChange: "数据变化",
  onThreshold: "阈值越限",
  onTimer: "定时触发",
  onStateChange: "状态切换",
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
        <Typography sx={{ fontSize: 12, fontWeight: 600 }}>事件定义</Typography>
        <Chip
          size="small"
          label={`网站级 · ${eventDefinitions.length}`}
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
          定义
        </Button>
      </Box>

      {expanded && (
        <Box sx={{ px: 1.25, py: 1, display: "flex", flexDirection: "column", gap: 0.75 }}>
          <Typography sx={{ fontSize: 10, color: "text.secondary", lineHeight: 1.4 }}>
            先在这里定义「触发 + 动作」，再到下方把它绑定到具体组件实例。定义属当前网站，可被多个实例/视图复用。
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
              <Typography sx={{ fontSize: 11, color: "text.secondary" }}>暂无事件定义 — 点击创建第一条</Typography>
            </Box>
          )}

          {/* 定义列表 */}
          {eventDefinitions.map((def) => {
            const refs = refCounts.get(def.id) ?? 0;
            const target = components.find((c) => c.id === def.targetComponentId);
            const eventLabel = EVENT_LABELS[def.sourceEvent ?? ""] ?? def.sourceEvent ?? "未设触发事件";
            const actionLabel = def.targetAction
              ? `${target?.name ?? def.targetComponentId ?? "?"}.${def.targetAction}`
              : "未设动作";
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
                  label={`引用 ${refs}`}
                  color={refs > 0 ? "primary" : "default"}
                  variant={refs > 0 ? "filled" : "outlined"}
                  sx={{ height: 16, fontSize: 9, "& .MuiChip-label": { px: 0.5 } }}
                />
                <Tooltip title="编辑定义">
                  <IconButton size="small" onClick={() => openEdit(def)} sx={{ p: 0.2 }}>
                    <EditIcon sx={{ fontSize: 13 }} />
                  </IconButton>
                </Tooltip>
                <Tooltip title={refs > 0 ? `仍被 ${refs} 条绑定引用` : "删除定义"}>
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
                  {draft.id ? "编辑事件定义" : "新建事件定义"}
                </Typography>
              </Box>
              <TextField
                size="small"
                label="定义名称"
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
                  label="触发类型"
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
                      {TRIGGER_LABELS.state}（未实现）
                    </MenuItem>
                  )}
                </TextField>
                <TextField
                  select
                  size="small"
                  label="触发事件"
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
                  label="目标组件（当前视图，可选）"
                  value={draft.targetComponentId}
                  onChange={(e) => setDraft({ ...draft, targetComponentId: e.target.value, targetAction: "" })}
                  sx={{ flex: 1 }}
                  slotProps={{ input: { sx: { fontSize: 12, bgcolor: "background.paper", borderRadius: 1 } } }}
                >
                  <MenuItem value="" sx={{ fontSize: 12 }}>（不指定，绑定时再选）</MenuItem>
                  {components.map((c) => (
                    <MenuItem key={c.id} value={c.id} sx={{ fontSize: 12 }}>
                      {c.name}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  size="small"
                  label="目标动作（可选）"
                  value={draft.targetAction}
                  onChange={(e) => setDraft({ ...draft, targetAction: e.target.value })}
                  sx={{ flex: 1 }}
                  slotProps={{ input: { sx: { fontSize: 12, bgcolor: "background.paper", borderRadius: 1 } } }}
                  disabled={!draft.targetComponentId}
                >
                  <MenuItem value="" sx={{ fontSize: 12 }}>（不指定）</MenuItem>
                  {draftActions.map((a) => (
                    <MenuItem key={a.name} value={a.name} sx={{ fontSize: 12 }}>
                      {a.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Box>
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
