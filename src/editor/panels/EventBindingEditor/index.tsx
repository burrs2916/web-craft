import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CloseIcon from "@mui/icons-material/Close";
import IconButton from "@mui/material/IconButton";
import type { EventBinding } from "../../../types/editor";
import i18n from "../../../core/i18n";
import { SectionLabel } from "./SectionLabel";
import { useEventBindingForm } from "./useEventBindingForm";
import { CallApiFields } from "./CallApiFields";
import { TargetActionFields } from "./TargetActionFields";
import { ActionParamsFields } from "./ActionParamsFields";
import { ActionSequenceEditor } from "./ActionSequenceEditor";

export { ActionSequenceEditor } from "./ActionSequenceEditor";

interface EventBindingEditorProps {
  binding: EventBinding;
  onSave: (binding: EventBinding) => void;
  onCancel: () => void;
  /** embedded 模式：不渲染 Dialog 外壳，只渲染表单 body + 底部按钮，适合 inline 卡片展开 */
  embedded?: boolean;
  /** 跳转到 API Tab 并选中指定组件（callApi 字段 → 该组件接口配置） */
  onNavigateToApi?: (compId: string) => void;
}

/**
 * EventBindingEditor - 事件绑定编辑
 *   - Dialog 模式（默认）: 弹出独立对话框编辑
 *   - embedded 模式:      inline 卡片展开，不打断面板内上下文
 */
export function EventBindingEditor({ binding, onSave, onCancel, embedded, onNavigateToApi }: EventBindingEditorProps) {
  const form = useEventBindingForm(binding, onSave);
  const {
    definitions, definitionId, setDefinitionId, applyDefinition,
    triggerSource, setTriggerSource,
    sourceEvent, setSourceEvent,
    events,
    actionType, setActionType,
    steps, setSteps,
    condition, setCondition,
    enabled, setEnabled,
    throttle, setThrottle,
    debounce, setDebounce,
    handleSave,
    isValid,
  } = form;

  // ── 表单 body（DialogContent 内容 + 底部按钮） ──
  const body = (
    <>
      {/* 站点级事件定义引用（先定义、再绑定） */}
      <Box>
        <SectionLabel>{i18n.t("editor:EventBindingEditor.refDefinition")}</SectionLabel>
        <TextField
          select
          size="small"
          label={i18n.t("editor:EventBindingEditor.eventDefinition")}
          value={definitionId}
          onChange={(e) => {
            const v = e.target.value as string;
            if (!v) {
              setDefinitionId("");
              return;
            }
            applyDefinition(v);
          }}
          fullWidth
        >
          <MenuItem value="">{i18n.t("editor:EventBindingEditor.noReference")}</MenuItem>
          {definitions.map((d) => (
            <MenuItem key={d.id} value={d.id}>
              {d.name}
            </MenuItem>
          ))}
          {/* 引用已删除的定义时也展示出来，避免下拉静默跳成"不引用" */}
          {definitionId && !definitions.some((d) => d.id === definitionId) && (
            <MenuItem value={definitionId}>{i18n.t(`editor:EventBindingEditor.defDeleted`, { p0: definitionId })}</MenuItem>
          )}
        </TextField>
        <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: "block", fontSize: "0.65rem" }}>
          {i18n.t("editor:EventBindingEditor.refDefinitionHint")}
        </Typography>
      </Box>

      {/* 触发源 */}
      <Box>
        <SectionLabel>{i18n.t("editor:EventBindingEditor.triggerSource")}</SectionLabel>
        <TextField
          select
          size="small"
          label={i18n.t("editor:EventBindingEditor.triggerType")}
          value={triggerSource}
          onChange={(e) => {
            setTriggerSource(e.target.value);
            setSourceEvent('');
          }}
          fullWidth
        >
          <MenuItem value="interaction">{i18n.t("editor:EventBindingEditor.interaction")}</MenuItem>
          <MenuItem value="data">{i18n.t("editor:EventBindingEditor.dataChange")}</MenuItem>
          <MenuItem value="threshold">{i18n.t("editor:EventBindingEditor.thresholdExceeded")}</MenuItem>
          <MenuItem value="timer">{i18n.t("editor:EventBindingEditor.timerTrigger")}</MenuItem>
          {/* state 未实现（两端均无运行时）：存量绑定显示禁用项避免静默丢值，新建选不了 */}
          {triggerSource === "state" && <MenuItem value="state" disabled>{i18n.t("editor:EventBindingEditor.stateNotImplemented")}</MenuItem>}
        </TextField>
      </Box>

      {/* 触发条件 */}
      <Box>
        <SectionLabel>{i18n.t("editor:EventBindingEditor.triggerCondition")}</SectionLabel>
        <TextField
          select
          size="small"
          label={i18n.t("editor:EventBindingEditor.triggerEvent")}
          value={sourceEvent}
          onChange={(e) => setSourceEvent(e.target.value)}
          fullWidth
          required
        >
          {events.map((event) => (
            <MenuItem key={event.name} value={event.name}>
              {event.label}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      {/* 动作设置 */}
      <Box>
        <SectionLabel>{i18n.t("editor:EventBindingEditor.actionSettings")}</SectionLabel>
        <TextField
          select
          size="small"
          label={i18n.t("editor:EventBindingEditor.actionTypeLabel")}
          value={actionType}
          onChange={(e) => {
            const v = e.target.value as "target" | "callApi" | "sequence";
            setActionType(v);
            if (v === "sequence" && steps.length === 0 && binding.targetAction && binding.targetComponentId) {
              setSteps([{
                targetComponentId: binding.targetComponentId,
                targetAction: binding.targetAction,
                params: binding.params ? { ...binding.params } : undefined,
              }]);
            }
          }}
          fullWidth
          sx={{ mb: 1.5 }}
        >
          <MenuItem value="target">{i18n.t("editor:EventBindingEditor.targetComponentAction")}</MenuItem>
          <MenuItem value="callApi">{i18n.t("editor:EventBindingEditor.callApi")}</MenuItem>
          <MenuItem value="sequence">{i18n.t("editor:EventBindingEditor.actionSequence")}</MenuItem>
        </TextField>

        {actionType === "callApi" ? (
          <CallApiFields form={form} onNavigateToApi={onNavigateToApi} />
        ) : actionType === "sequence" ? (
          <ActionSequenceEditor
            steps={steps}
            components={form.components}
            allActions={form.allActions}
            groupedActions={form.groupedActions}
            onChange={setSteps}
          />
        ) : (
          <TargetActionFields form={form} />
        )}
      </Box>

      {/* 动作参数 */}
      <ActionParamsFields form={form} />

      {/* 条件表达式 */}
      <Box>
        <SectionLabel>{i18n.t("editor:EventBindingEditor.conditionExpr")}</SectionLabel>
        <TextField
          size="small"
          multiline
          minRows={1}
          maxRows={4}
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          placeholder="payload.value > 100"
          fullWidth
          sx={{
            "& .MuiInputBase-input": {
              fontFamily: "monospace",
              fontSize: "0.8rem",
            },
          }}
        />
        <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: "block" }}>
          {i18n.t("editor:EventBindingEditor.availableVars")}
        </Typography>
      </Box>

      {/* 运行时控制 */}
      <Box>
        <SectionLabel>{i18n.t("editor:EventBindingEditor.runtimeControl")}</SectionLabel>
        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
          <TextField
            select
            size="small"
            label={i18n.t("editor:EventBindingEditor.enabledState")}
            value={enabled ? '1' : '0'}
            onChange={(e) => setEnabled(e.target.value === '1')}
            sx={{ flex: '1 1 120px' }}
          >
            <MenuItem value="1">{i18n.t("editor:EventBindingEditor.enabled")}</MenuItem>
            <MenuItem value="0">{i18n.t("editor:EventBindingEditor.disabled")}</MenuItem>
          </TextField>
          <TextField
            size="small"
            label={i18n.t("editor:EventBindingEditor.throttle")}
            value={throttle}
            onChange={(e) => setThrottle(e.target.value)}
            placeholder="0"
            type="number"
            sx={{ flex: '1 1 100px' }}
          />
          <TextField
            size="small"
            label={i18n.t("editor:EventBindingEditor.debounce")}
            value={debounce}
            onChange={(e) => setDebounce(e.target.value)}
            placeholder="0"
            type="number"
            sx={{ flex: '1 1 100px' }}
          />
        </Box>
      </Box>
    </>
  );

  const actions = (
    <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, pt: 1.5 }}>
      <Button onClick={onCancel} size="small" sx={{ textTransform: "none" }}>
        {i18n.t("editor:EventBindingEditor.cancel")}
      </Button>
      <Button
        onClick={handleSave}
        variant="contained"
        size="small"
        disabled={!isValid}
        sx={{ textTransform: "none", minWidth: 72 }}
      >
        {i18n.t("editor:EventBindingEditor.save")}
      </Button>
    </Box>
  );

  // ── embedded: 只渲染表单 body + 按钮（与事件定义卡同一视觉语言：主色描边 + 淡主色底）──
  if (embedded) {
    return (
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: 1.5,
          px: 1.5,
          py: 1.5,
          bgcolor: (t) => (t.palette.mode === "dark" ? "rgba(90,80,237,0.10)" : "rgba(75,63,227,0.05)"),
          borderRadius: 1.5,
          border: 1,
          borderColor: (t) => (t.palette.mode === "dark" ? "rgba(90,80,237,0.65)" : "rgba(75,63,227,0.55)"),
          boxShadow: (t) => (t.palette.mode === "dark" ? "none" : "0 1px 3px rgba(75,63,227,0.10)"),
          mb: 1,
        }}
      >
        {body}
        {actions}
      </Box>
    );
  }

  // ── Dialog 模式（默认） ──
  return (
    <Dialog
      open
      onClose={onCancel}
      maxWidth="xs"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            borderRadius: 2,
            maxHeight: "80vh",
          },
        },
      }}
    >
      <DialogTitle
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: 2.5,
          py: 1.5,
          fontSize: 15,
          fontWeight: 600,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        {i18n.t("editor:EventBindingEditor.editEventBinding")}
        <IconButton size="small" onClick={onCancel} sx={{ ml: 1 }}>
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </DialogTitle>

      <DialogContent
        dividers
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: 2,
          px: 2.5,
          py: 2,
        }}
      >
        {body}
      </DialogContent>

      <DialogActions
        sx={{
          px: 2.5,
          py: 1.5,
          borderTop: 1,
          borderColor: "divider",
        }}
      >
        <Button onClick={onCancel} size="small" sx={{ textTransform: "none" }}>
          {i18n.t("editor:EventBindingEditor.cancel")}
        </Button>
        <Button
          onClick={handleSave}
          variant="contained"
          size="small"
          disabled={!isValid}
          sx={{ textTransform: "none", minWidth: 72 }}
        >
          {i18n.t("editor:EventBindingEditor.save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
