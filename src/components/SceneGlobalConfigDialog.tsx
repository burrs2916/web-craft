import i18n from "../core/i18n";
import { useState, useEffect } from "react";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import Button from "@mui/material/Button";
import CloseIcon from "@mui/icons-material/Close";
import SettingsIcon from "@mui/icons-material/Settings";
import Typography from "@mui/material/Typography";
import { useEditorStore } from "../store/editorStore";
import type { SceneApiConfig } from "../types/scene";
import { ApiConfigForm } from "./ApiConfigForm";

/**
 * SceneGlobalConfigDialog — 场景级全局 API 配置对话框
 *
 * 承载 SceneApiConfig 全部字段：baseUrl / authEnabled / defaultHeaders / timeout
 * / siteMode / loadingFeedback。
 *
 * 两种使用方式：
 *   1. 编辑器内（SceneEditor）：不传 apiConfig/onChange，内部走 editorStore
 *   2. 卡片上（WebsitesPage）：传 apiConfig + onChange，受控模式走 sceneStore.updateScene
 */
interface SceneGlobalConfigDialogProps {
  open: boolean;
  onClose: () => void;
  /** 受控模式：外部传入 apiConfig（WebsitesPage 用，走 sceneStore） */
  apiConfig?: SceneApiConfig;
  /** 受控模式：外部接收变更（WebsitesPage 用） */
  onChange?: (config: SceneApiConfig) => void;
}

export function SceneGlobalConfigDialog({ open, onClose, apiConfig: externalConfig, onChange }: SceneGlobalConfigDialogProps) {
  // 编辑器内模式：订阅 editorStore
  const editorApiConfig = useEditorStore((s) => s.apiConfig);
  const setEditorApiConfig = useEditorStore((s) => s.setApiConfig);

  const isControlled = Boolean(externalConfig && onChange);
  const currentConfig: SceneApiConfig = externalConfig ?? editorApiConfig;

  // 本地草稿（受控模式下编辑完再一次性提交）
  const [draft, setDraft] = useState<SceneApiConfig>(currentConfig);

  useEffect(() => {
    if (open) setDraft(currentConfig);
  }, [open, currentConfig]);

  const handleChange = (patch: Partial<SceneApiConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    if (isControlled) {
      onChange!({ ...draft, ...patch });
    } else {
      setEditorApiConfig({ ...editorApiConfig, ...patch });
    }
  };

  const handleSave = () => {
    if (isControlled) onChange!(draft);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      slotProps={{
        paper: { sx: { borderRadius: 2, overflow: "hidden" } },
      }}
    >
      {/* 标题 */}
      <DialogTitle sx={{
        display: "flex", alignItems: "center", gap: 1,
        px: 2, py: 1.5, bgcolor: "action.hover",
        borderBottom: 1, borderColor: "divider",
      }}>
        <SettingsIcon sx={{ fontSize: 18, color: "primary.main" }} />
        <Typography component="span" variant="subtitle2" sx={{ fontWeight: 700, flex: 1 }}>
          {i18n.t(`components:SceneGlobalConfigDialog.t_1`)}
        </Typography>
        <Button size="small" variant="text" onClick={onClose} sx={{ minWidth: 0, p: 0.5, color: "text.secondary" }}>
          <CloseIcon sx={{ fontSize: 16 }} />
        </Button>
      </DialogTitle>

      {/* 正文：统一用受控表单，不直接订阅 store */}
      <DialogContent sx={{ px: 2.5, py: 2, display: "flex", flexDirection: "column", gap: 1.5 }}>
        <ApiConfigForm value={draft} onChange={handleChange} />
      </DialogContent>

      {/* 底部 */}
      <DialogActions sx={{ px: 2, py: 1, borderTop: 1, borderColor: "divider", bgcolor: "action.hover" }}>
        <Button onClick={onClose} size="small" variant="outlined">
          {i18n.t(`components:SceneGlobalConfigDialog.t_2`)}
        </Button>
        <Button onClick={handleSave} size="small" variant="contained">
          {i18n.t(`components:SceneGlobalConfigDialog.t_3`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
