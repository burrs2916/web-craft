import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Switch from "@mui/material/Switch";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import BoltIcon from "@mui/icons-material/Bolt";
import { useEffect, useRef } from "react";
import type { EventBinding, EventTriggerSource } from "../../types/editor";
import { useEditorStore } from "../../store/editorStore";

interface EventBindingListItemProps {
  binding: EventBinding;
  isSource: boolean;
  highlighted?: boolean;
  onEdit: () => void;
  onDelete: () => void;
  sourceComponentName?: string;
}

/** 触发源 → 主题色 token（用于卡片左侧色条 + BoltIcon） */
const TRIGGER_SOURCE_COLORS: Record<EventTriggerSource, { border: string; icon: string }> = {
  interaction: { border: "primary.main", icon: "primary.main" },
  data:        { border: "secondary.main", icon: "secondary.main" },
  threshold:   { border: "warning.main", icon: "warning.main" },
  timer:       { border: "info.main",     icon: "info.main" },
  state:       { border: "success.main",  icon: "success.main" },
};

const ACTION_LABELS: Record<string, string> = {
  highlight: i18n.t("editor:EventBindingListItem.highlight_1"),
  hide: i18n.t("editor:EventBindingListItem.hide_2"),
  show: i18n.t("editor:EventBindingListItem.show_3"),
  setData: i18n.t("editor:EventBindingListItem.setData_4"),
  navigate: i18n.t("editor:EventBindingListItem.navigate_5"),
  navigateToScene: i18n.t("editor:EventBindingListItem.navigateToScene_6"),
  toggleVisible: i18n.t("editor:EventBindingListItem.toggleVisible_7"),
  toggleData: i18n.t("editor:EventBindingListItem.toggleData_8"),
  setVariable: i18n.t("editor:EventBindingListItem.setVariable_9"),
  switchView: i18n.t("editor:EventBindingListItem.switchView_10"),
  playSound: i18n.t("editor:EventBindingListItem.playSound_11"),
  openDialog: i18n.t("editor:EventBindingListItem.openDialog_12"),
  closeDialog: i18n.t("editor:EventBindingListItem.closeDialog_13"),
  callApi: i18n.t("editor:EventBindingListItem.callApi_14"),
  executeScript: i18n.t("editor:EventBindingListItem.executeScript_15"),
};

const EVENT_LABELS: Record<string, string> = {
  onClick: i18n.t("editor:EventBindingListItem.onClick_16"),
  onDblClick: i18n.t("editor:EventBindingListItem.onDblClick_17"),
  onMouseEnter: i18n.t("editor:EventBindingListItem.onMouseEnter_18"),
  onMouseLeave: i18n.t("editor:EventBindingListItem.onMouseLeave_19"),
  onDataChange: i18n.t("editor:EventBindingListItem.onDataChange_20"),
  onThreshold: i18n.t("editor:EventBindingListItem.onThreshold_21"),
  onTimer: i18n.t("editor:EventBindingListItem.onTimer_22"),
  onStateChange: i18n.t("editor:EventBindingListItem.onStateChange_23"),
};

const TRIGGER_SOURCE_LABELS: Record<string, string> = {
  interaction: i18n.t("editor:EventBindingListItem.interaction_24"),
  data: i18n.t("editor:EventBindingListItem.data_25"),
  threshold: i18n.t("editor:EventBindingListItem.threshold_26"),
  timer: i18n.t("editor:EventBindingListItem.timer_27"),
  state: i18n.t("editor:EventBindingListItem.state_28"),
};

export function EventBindingListItem({ binding, isSource, highlighted, onEdit, onDelete, sourceComponentName }: EventBindingListItemProps) {
  const components = useEditorStore((s) => s.components);
  const eventDefinitions = useEditorStore((s) => s.eventDefinitions);
  const dataSources = useEditorStore((s) => s.dataSources);
  const updateEventBinding = useEditorStore((s) => s.updateEventBinding);
  const definitionName = binding.definitionId
    ? eventDefinitions.find((d) => d.id === binding.definitionId)?.name
    : undefined;
  // callApi 引用接口定义：摘要直接显示定义名（活引用的可见性 —— 用户看列表即知调用的是哪个接口）
  const refDsName = typeof binding.params?.dataSourceId === "string"
    ? dataSources?.find((d) => d.id === binding.params?.dataSourceId)?.name
    : undefined;

  const targetComp = components.find((c) => c.id === binding.targetComponentId);
  const sourceComp = components.find((c) => c.id === binding.sourceComponentId);

  const eventLabel = EVENT_LABELS[binding.sourceEvent] ?? binding.sourceEvent;
  const actionLabel = ACTION_LABELS[binding.targetAction] ?? binding.targetAction;
  const targetName = targetComp?.name ?? binding.targetComponentId;
  const sourceName = sourceComponentName
    ?? (binding.sourceComponentId === '*'
      ? i18n.t("editor:EventBindingListItem.s_29")
      : (sourceComp?.name ?? binding.sourceComponentId));
  const isEnabled = binding.enabled !== false;
  const triggerLabel = TRIGGER_SOURCE_LABELS[binding.triggerSource ?? 'interaction'] ?? '';

  const handleToggleEnabled = () => {
    updateEventBinding(binding.id, { enabled: !isEnabled });
  };

  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (highlighted && rootRef.current) {
      rootRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [highlighted]);

  const triggerSrc = (binding.triggerSource ?? "interaction") as EventTriggerSource;
  const colors = TRIGGER_SOURCE_COLORS[triggerSrc] ?? TRIGGER_SOURCE_COLORS.interaction;

  return (
    <Box
      ref={rootRef}
      sx={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        py: 0.75,
        px: 1,
        pl: 1.75,
        borderRadius: 1,
        border: 1,
        borderColor: highlighted ? 'primary.main' : 'divider',
        boxShadow: highlighted ? (theme) => `0 0 0 1px ${theme.palette.primary.main}, 0 0 8px ${theme.palette.primary.main}33` : 'none',
        opacity: isEnabled ? 1 : 0.5,
        backgroundColor: (theme) =>
          highlighted
            ? theme.palette.mode === 'dark'
              ? 'rgba(90,80,237,0.18)'
              : 'rgba(75,63,227,0.10)'
            : theme.palette.mode === 'dark'
              ? 'rgba(255,255,255,0.03)'
              : 'rgba(0,0,0,0.02)',
        '&:hover': {
          backgroundColor: (theme) =>
            theme.palette.mode === 'dark'
              ? 'rgba(255,255,255,0.06)'
              : 'rgba(0,0,0,0.04)',
        },
        transition: highlighted ? 'background-color 0.3s, box-shadow 0.3s' : undefined,
      }}
    >
      {/* 触发源色条（左侧 3px） */}
      <Box
        sx={{
          position: 'absolute',
          left: 0,
          top: 4,
          bottom: 4,
          width: 3,
          borderTopRightRadius: 3,
          borderBottomRightRadius: 3,
          bgcolor: colors.border,
          opacity: isEnabled ? 1 : 0.4,
        }}
      />

      <BoltIcon sx={{ fontSize: 14, color: isEnabled ? colors.icon : 'text.disabled', flexShrink: 0 }} />

      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="caption"
          sx={{
            display: 'block',
            fontWeight: 500,
            lineHeight: 1.3,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {triggerLabel && (
            <Box component="span" sx={{ fontSize: '0.6rem', color: 'text.secondary', mr: 0.5 }}>
              [{triggerLabel}]
            </Box>
          )}
          {isSource ? eventLabel : `${sourceName} → ${eventLabel}`}
          {' → '}
          <Box component="span" sx={{ color: 'primary.main' }}>
            {binding.targetAction === 'callApi' ? i18n.t("editor:EventBindingListItem.s_30") : `${targetName}.${actionLabel}`}
            {binding.params?.boundCompApi ? i18n.t("editor:EventBindingListItem.s_31") : ''}
            {refDsName ? i18n.t(`editor:EventBindingListItem.t_32`, { p0: refDsName }) : binding.params?.dataSourceId ? i18n.t("editor:EventBindingListItem.s_33") : ''}
          </Box>
        </Typography>
        {binding.definitionId && (
          <Typography
            variant="caption"
            sx={{
              display: "block",
              fontSize: "0.62rem",
              color: "text.secondary",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            定义：{definitionName ?? i18n.t(`editor:EventBindingListItem.t_34`, { p0: binding.definitionId })}
          </Typography>
        )}
        {binding.condition && (
          <Typography
            variant="caption"
            sx={{
              display: 'block',
              fontSize: '0.65rem',
              color: 'text.secondary',
              fontFamily: 'monospace',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            if ({binding.condition})
          </Typography>
        )}
      </Box>

      <Tooltip title={isEnabled ? i18n.t("editor:EventBindingListItem.s_35") : i18n.t("editor:EventBindingListItem.s_36")}>
        <Switch
          size="small"
          checked={isEnabled}
          onChange={handleToggleEnabled}
          sx={{ transform: 'scale(0.7)' }}
        />
      </Tooltip>

      <Tooltip title={i18n.t("editor:EventBindingListItem.s_37")}>
        <IconButton size="small" onClick={onEdit} sx={{ p: 0.25 }}>
          <EditIcon sx={{ fontSize: 14 }} />
        </IconButton>
      </Tooltip>
      <Tooltip title={i18n.t("editor:EventBindingListItem.s_38")}>
        <IconButton size="small" onClick={onDelete} sx={{ p: 0.25 }}>
          <DeleteIcon sx={{ fontSize: 14 }} />
        </IconButton>
      </Tooltip>
    </Box>
  );
}
