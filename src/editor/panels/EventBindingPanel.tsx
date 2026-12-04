import { useState, useMemo, useEffect } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import AddIcon from "@mui/icons-material/Add";
import BoltIcon from "@mui/icons-material/Bolt";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { useEditorStore } from "../../store/editorStore";
import i18n from "../../core/i18n";
import type { EventBinding, EventTriggerSource } from "../../types/editor";
import { DEFAULT_EVENT_BY_SOURCE } from "../../types/editor";
import { EventBindingListItem } from "./EventBindingListItem";
import { EventBindingEditor } from "./EventBindingEditor";
import { EventDefinitionSection } from "./EventDefinitionSection";

interface EventBindingPanelProps {
  /** 当前选中组件 id；不传时展示全局事件图谱 */
  componentId?: string;
  /** 需要高亮定位的事件绑定 id（来自 API 面板跳转），消费后回调清除 */
  highlightBindingId?: string | null;
  onHighlightConsumed?: () => void;
  /** 跳转到 API Tab 并选中指定组件（callApi 字段 → 该组件接口配置） */
  onNavigateToApi?: (compId: string) => void;
}

export const TRIGGER_SOURCE_LABELS: Record<EventTriggerSource, { label: string; icon: string; color: string }> = {
  interaction: { label: i18n.t("editor:EventBindingPanel.label_用户交互_1"), icon: "🖱️", color: "primary" },
  data: { label: i18n.t("editor:EventBindingPanel.label_数据变化_2"), icon: "📊", color: "secondary" },
  threshold: { label: i18n.t("editor:EventBindingPanel.label_阈值越限_3"), icon: "⚠️", color: "warning" },
  timer: { label: i18n.t("editor:EventBindingPanel.label_定时触发_4"), icon: "⏱️", color: "info" },
  state: { label: i18n.t("editor:EventBindingPanel.label_状态切换_5"), icon: "🔄", color: "success" },
};

/**
 * EventBindingPanel - 事件绑定面板
 *
 * 两种模式：
 *   1. componentId 有值 → 组件级视图：此组件触发的事件 / 影响此组件的事件
 *   2. componentId 未传 → 全局事件图谱：按触发源分组展示所有事件绑定
 *
 * 新增/编辑均为 inline 展开（embedded
              onNavigateToApi={onNavigateToApi} EventBindingEditor），不弹 Dialog。
 */
export function EventBindingPanel({
  componentId,
  highlightBindingId,
  onHighlightConsumed,
  onNavigateToApi,
}: EventBindingPanelProps) {
  const eventBindings = useEditorStore((s) => s.eventBindings);
  const addEventBinding = useEditorStore((s) => s.addEventBinding);
  const removeEventBinding = useEditorStore((s) => s.removeEventBinding);
  const updateEventBinding = useEditorStore((s) => s.updateEventBinding);
  const components = useEditorStore((s) => s.components);

  const [editingBinding, setEditingBinding] = useState<EventBinding | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  // ========== 模式 1：组件级视图 ==========
  const isComponentMode = Boolean(componentId);
  const targetId = componentId ?? "";

  const sourceBindings = useMemo(
    () => eventBindings.filter((b) => b.sourceComponentId === targetId),
    [eventBindings, targetId]
  );

  const targetBindings = useMemo(
    () =>
      eventBindings.filter(
        (b) => b.targetComponentId === targetId && b.sourceComponentId !== targetId
      ),
    [eventBindings, targetId]
  );

  // ========== 模式 2：全局事件图谱（按触发源分组） ==========
  const globalGrouped = useMemo(() => {
    if (isComponentMode) return null;
    const groups: Record<EventTriggerSource, EventBinding[]> = {
      interaction: [],
      data: [],
      threshold: [],
      timer: [],
      state: [],
    };
    for (const b of eventBindings) {
      const src: EventTriggerSource = b.triggerSource ?? "interaction";
      groups[src].push(b);
    }
    return groups;
  }, [eventBindings, isComponentMode]);

  // Tier B：声明式 link 与命令式 navigate 冲突检测（组件级）
  const component = useMemo(
    () => (isComponentMode ? components.find((c) => c.id === targetId) : undefined),
    [isComponentMode, components, targetId]
  );
  const linkRaw = (component?.config?.link as string | undefined) ?? "";
  const linkTypeRaw = (component?.config?.linkType as string | undefined) ?? "";
  const hasDeclarativeNav = Boolean(linkRaw.trim()) && Boolean(linkTypeRaw.trim());
  const hasNavBinding = sourceBindings.some((b) =>
    ["navigate", "switchView", "navigateToScene"].includes(String(b.targetAction)),
  );

  // ========== inline 编辑操作 ==========

  /** 按指定触发源快捷新增（pre-filled triggerSource + 默认 sourceEvent） */
  const handleAddWithSource = (src: EventTriggerSource) => {
    setEditingBinding(null);
    const newBinding: EventBinding = {
      id: `eb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      sourceComponentId: targetId,
      triggerSource: src,
      sourceEvent: DEFAULT_EVENT_BY_SOURCE[src],
      targetComponentId: "",
      targetAction: "",
    };
    setEditingBinding(newBinding);
    setIsAdding(true);
  };

  const handleAdd = () => {
    handleAddWithSource("interaction");
  };

  const handleEdit = (binding: EventBinding) => {
    setEditingBinding(null);
    setEditingBinding(binding);
    setIsAdding(false);
  };

  const handleSave = (binding: EventBinding) => {
    if (isAdding) {
      addEventBinding(binding);
    } else {
      updateEventBinding(binding.id, binding);
    }
    setEditingBinding(null);
    setIsAdding(false);
  };

  const handleCancel = () => {
    setEditingBinding(null);
    setIsAdding(false);
  };

  const handleDelete = (id: string) => {
    removeEventBinding(id);
    if (editingBinding?.id === id) {
      setEditingBinding(null);
      setIsAdding(false);
    }
  };

  useEffect(() => {
    if (!highlightBindingId) return;
    const t = setTimeout(() => onHighlightConsumed?.(), 2200);
    return () => clearTimeout(t);
  }, [highlightBindingId, onHighlightConsumed]);

  const isEditing = (b: EventBinding) => !isAdding && editingBinding?.id === b.id;
  const isAddingInline = () => isAdding && editingBinding !== null;

  // ========== 全局事件图谱 ==========
  if (!isComponentMode && globalGrouped) {
    return (
      <Box sx={{ p: 1.5, overflow: "auto", height: "100%" }}>
        {/* 站点级事件定义（先定义、再绑定）—— 全局/组件级都常驻在顶部 */}
        <EventDefinitionSection />
        <Alert
          severity="info"
          icon={<InfoOutlinedIcon sx={{ fontSize: 16 }} />}
          sx={{ mb: 1.5, fontSize: "0.72rem", "& .MuiAlert-message": { py: 0.35 } }}
        >
          {i18n.t(`editor:EventBindingPanel.t_11`, { p0: eventBindings.length })}
        </Alert>

        {/* 新增 inline form（用户点了某分组的"+"后在这里展开） */}
        {isAddingInline() && editingBinding && (
          <Box sx={{ mb: 2 }}>
            <EventBindingEditor
              binding={editingBinding}
              onSave={handleSave}
              onCancel={handleCancel}
              embedded
              onNavigateToApi={onNavigateToApi}
            />
          </Box>
        )}

        {/* 5 个触发源分组（全部展示，空的带引导） */}
        {(Object.keys(globalGrouped) as EventTriggerSource[]).map((src) => {
          const items = globalGrouped[src];
          const meta = TRIGGER_SOURCE_LABELS[src];
          const isEmpty = items.length === 0;
          const isAddingThisSource = isAddingInline() && editingBinding?.triggerSource === src;
          return (
            <Box key={src} sx={{ mb: 2 }}>
              {/* 分组标题 + 统计 chip + 快捷 "+" */}
              <Box sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                mb: 0.75,
              }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                  <Typography variant="subtitle2" sx={{ fontSize: 12.5, fontWeight: 600 }}>
                    {meta.icon} {meta.label}
                  </Typography>
                  <Chip
                    size="small"
                    label={items.length}
                    sx={{ fontSize: 10, height: 18, bgcolor: "action.hover", color: "text.secondary" }}
                  />
                </Box>
                <Button
                  size="small"
                  startIcon={<AddIcon sx={{ fontSize: 12 }} />}
                  onClick={() => handleAddWithSource(src)}
                  disabled={isAddingInline()}
                  sx={{ fontSize: 10, textTransform: "none", minWidth: "auto", height: 22 }}
                >
                  {i18n.t("editor:EventBindingPanel.s_5")}
                </Button>
              </Box>

              {/* 空分组引导（可点击快捷创建） */}
              {isEmpty && !isAddingThisSource && (
                <Box sx={{
                  py: 1.25,
                  pl: 1.5,
                  borderRadius: 1,
                  border: 1,
                  borderStyle: "dashed",
                  borderColor: "divider",
                  color: "text.secondary",
                  cursor: "pointer",
                  "&:hover": { borderColor: "action.active", color: "text.primary" },
                }} onClick={() => handleAddWithSource(src)}>
                  <Typography variant="caption" sx={{ fontSize: 11 }}>
                    {i18n.t(`editor:EventBindingPanel.t_13`, { p0: meta.icon, p1: meta.label })}
                  </Typography>
                </Box>
              )}

              {/* 分组内绑定列表 */}
              {!isEmpty && (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75, pl: 0.5 }}>
                  {items.map((binding) => (
                    isEditing(binding) ? (
                      <EventBindingEditor
                        key={`edit-${binding.id}`}
                        binding={binding}
                        onSave={handleSave}
                        onCancel={handleCancel}
                        embedded
              onNavigateToApi={onNavigateToApi}
                      />
                    ) : (
                      <EventBindingListItem
                        key={binding.id}
                        binding={binding}
                        isSource={true}
                        highlighted={highlightBindingId === binding.id}
                        onEdit={() => handleEdit(binding)}
                        onDelete={() => handleDelete(binding.id)}
                        sourceComponentName={
                          binding.sourceComponentId
                            ? components.find((c) => c.id === binding.sourceComponentId)?.name ?? i18n.t("editor:EventBindingPanel.s_1")
                            : meta.label
                        }
                      />
                    )
                  ))}
                </Box>
              )}
            </Box>
          );
        })}
      </Box>
    );
  }

  // ────────────── 组件级视图 ──────────────
  return (
    <Box sx={{ p: 1.5, overflow: "auto", height: "100%" }}>
      {/* 站点级事件定义（先定义、再绑定）—— 全局/组件级都常驻在顶部 */}
      <EventDefinitionSection />
      {hasDeclarativeNav && (
        <Alert severity="info" sx={{ mb: 1.5, fontSize: "0.75rem", "& .MuiAlert-message": { py: 0.25 } }}>
          {i18n.t(`editor:EventBindingPanel.t_15`, { p0: linkTypeRaw === "page" ? i18n.t("editor:EventBindingPanel.s_2") : linkTypeRaw === "anchor" ? i18n.t("editor:EventBindingPanel.s_3") : i18n.t("editor:EventBindingPanel.s_4") })}
        </Alert>
      )}
      {hasDeclarativeNav && hasNavBinding && (
        <Alert severity="warning" sx={{ mb: 1.5, fontSize: "0.75rem", "& .MuiAlert-message": { py: 0.25 } }}>
          {i18n.t("editor:EventBindingPanel.t_16")}
        </Alert>
      )}

      {/* 源事件绑定标题 + 新增按钮 */}
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          mb: 1,
        }}
      >
        <Typography variant="subtitle2" sx={{ fontSize: 13, fontWeight: 600 }}>
          {i18n.t("editor:EventBindingPanel.t_17")}
        </Typography>
        <Button
          size="small"
          startIcon={<AddIcon sx={{ fontSize: 14 }} />}
          onClick={handleAdd}
          disabled={isAddingInline()}
          sx={{ fontSize: 11, textTransform: "none", minWidth: "auto" }}
        >
          {i18n.t("editor:EventBindingPanel.s_5")}
        </Button>
      </Box>

      {/* 新增 inline form */}
      {isAddingInline() && editingBinding && (
        <EventBindingEditor
          binding={editingBinding}
          onSave={handleSave}
          onCancel={handleCancel}
          embedded
              onNavigateToApi={onNavigateToApi}
        />
      )}

      {sourceBindings.length > 0 ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75, mb: 2 }}>
          {sourceBindings.map((binding) => (
            isEditing(binding) ? (
              <EventBindingEditor
                key={`edit-${binding.id}`}
                binding={binding}
                onSave={handleSave}
                onCancel={handleCancel}
                embedded
              onNavigateToApi={onNavigateToApi}
              />
            ) : (
              <EventBindingListItem
                key={binding.id}
                binding={binding}
                isSource={true}
                highlighted={highlightBindingId === binding.id}
                onEdit={() => handleEdit(binding)}
                onDelete={() => handleDelete(binding.id)}
              />
            )
          ))}
        </Box>
      ) : !isAddingInline() ? (
        <Box
          sx={{
            py: 2,
            mb: 2,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 0.5,
            borderRadius: 1,
            border: 1,
            borderStyle: "dashed",
            borderColor: "divider",
          }}
        >
          <BoltIcon sx={{ fontSize: 20, color: "text.disabled" }} />
          <Typography variant="caption" color="text.secondary" sx={{ textAlign: "center" }}>
            {i18n.t("editor:EventBindingPanel.t_19")}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: "0.65rem" }}>
            {i18n.t("editor:EventBindingPanel.emptyStateAddHint")}
          </Typography>
        </Box>
      ) : null}

      {/* 目标事件绑定 */}
      {targetBindings.length > 0 && (
        <>
          <Typography variant="subtitle2" sx={{ fontSize: 13, fontWeight: 600, mb: 1 }}>
            {i18n.t("editor:EventBindingPanel.t_21")}
          </Typography>
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
            {targetBindings.map((binding) => (
              isEditing(binding) ? (
                <EventBindingEditor
                  key={`edit-${binding.id}`}
                  binding={binding}
                  onSave={handleSave}
                  onCancel={handleCancel}
                  embedded
              onNavigateToApi={onNavigateToApi}
                />
              ) : (
                <EventBindingListItem
                  key={binding.id}
                  binding={binding}
                  isSource={false}
                  highlighted={highlightBindingId === binding.id}
                  onEdit={() => handleEdit(binding)}
                  onDelete={() => handleDelete(binding.id)}
                />
              )
            ))}
          </Box>
        </>
      )}
    </Box>
  );
}
