/**
 * CheckpointHistoryMenu —— 编辑器顶栏的历史版本菜单（刀 46 就地升级版）。
 *
 * 旧实现是 SceneEditor 内联的一段 Menu JSX，只有"存一版 + 逐行恢复"。
 * 升级为独立组件后补齐分池呈现：
 * - 分池说明（agent 50 · user 20 · anchor 30，互不挤占，见 checkpoint_repo.rs）；
 * - "存一版"（user 池）与"打锚"（anchor 池）两个动作；
 * - 锚点行置顶分组 + "锚点" Chip，且**只有锚点行给删除**（防误删 agent guard 快照）；
 * - 逐行"恢复"沿用 SceneEditor 的 handleCheckpointRestore（恢复前自动存版语义不变）。
 *
 * 抽成独立组件的唯一理由：SceneEditor 顶部已经很长，检查点这块自成一体
 * （props 全部显式传入，不偷 store），后续加导出/对比也有落点。
 */
import Box from "@mui/material/Box";
import i18n from "../../core/i18n";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";

import type { CheckpointMeta } from "../../core/services/checkpoint.service";
import { checkpointSourceLabel } from "../../canvasops/source";

export interface CheckpointHistoryMenuProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  rows: CheckpointMeta[];
  busy: boolean;
  onSave: () => void;
  onAnchor: () => void;
  onRestore: (cp: CheckpointMeta) => void;
  onDelete: (cp: CheckpointMeta) => void;
}

const POOL_NOTE = i18n.t("editor:CheckpointHistoryMenu.s_1");

function cpTime(ts: number): string {
  return new Date(ts).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function CheckpointHistoryMenu({
  open,
  anchorEl,
  onClose,
  rows,
  busy,
  onSave,
  onAnchor,
  onRestore,
  onDelete,
}: CheckpointHistoryMenuProps) {
  // 锚点置顶分组：锚点池是"已知良好状态"，必须第一眼可见
  const anchors = rows.filter((cp) => cp.source === "anchor");
  const others = rows.filter((cp) => cp.source !== "anchor");

  const renderRow = (cp: CheckpointMeta, isAnchor: boolean) => (
    <MenuItem key={cp.id} disableGutters dense sx={{ alignItems: "flex-start", display: "block", py: 0.75 }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            {isAnchor && (
              <Chip label={i18n.t("editor:CheckpointHistoryMenu.s_2")} size="small" color="success" variant="outlined" sx={{ height: 16, fontSize: 10 }} />
            )}
            <Typography variant="body2" noWrap sx={{ fontSize: 12.5 }}>
              {cp.label}
            </Typography>
          </Box>
          <Typography variant="caption" sx={{ display: "block", color: "text.secondary", fontSize: 11 }}>
            {cpTime(cp.createdAt)} · {checkpointSourceLabel(cp.source)} · {(cp.sizeBytes / 1024).toFixed(1)} KB
          </Typography>
        </Box>
        <Button size="small" color="warning" disabled={busy} onClick={() => onRestore(cp)}>
          {i18n.t(`editor:CheckpointHistoryMenu.t_4`)}
        </Button>
        {isAnchor && (
          <Button
            size="small"
            color="error"
            disabled={busy}
            // window.confirm 二次确认：删除检查点为不可逆操作，删除后无法再恢复到该版本
            onClick={() => {
              if (window.confirm(i18n.t("common.dialog.checkpoint_delete_confirm", { label: cp.label }))) onDelete(cp);
            }}
          >
            {i18n.t(`editor:CheckpointHistoryMenu.t_5`)}
          </Button>
        )}
      </Box>
    </MenuItem>
  );

  return (
    <Menu
      anchorEl={anchorEl}
      open={open}
      onClose={onClose}
      slotProps={{ paper: { sx: { minWidth: 380, maxHeight: 460 } } }}
    >
      <Box sx={{ px: 1.5, py: 1, display: "flex", alignItems: "center", gap: 1, borderBottom: "1px solid", borderColor: "divider" }}>
        <Typography variant="caption" sx={{ flex: 1, fontWeight: 600 }}>
          {i18n.t(`editor:CheckpointHistoryMenu.t_6`)}
        </Typography>
        <Button size="small" disabled={busy} onClick={onSave}>
          {i18n.t(`editor:CheckpointHistoryMenu.t_7`)}
        </Button>
        <Button size="small" color="success" disabled={busy} onClick={onAnchor}>
          {i18n.t(`editor:CheckpointHistoryMenu.t_8`)}
        </Button>
      </Box>
      <Typography variant="caption" sx={{ display: "block", px: 1.5, pt: 0.75, color: "text.secondary", fontSize: 11 }}>
        {i18n.t(`editor:CheckpointHistoryMenu.t_9`, { p0: POOL_NOTE })}
      </Typography>
      {rows.length === 0 && (
        <Typography variant="caption" sx={{ display: "block", px: 1.5, py: 1.5, color: "text.secondary" }}>
          {i18n.t(`editor:CheckpointHistoryMenu.t_10`)}
        </Typography>
      )}
      {anchors.length > 0 && (
        <Typography variant="caption" sx={{ display: "block", px: 1.5, pt: 1, color: "success.main", fontSize: 11, fontWeight: 600 }}>
          {i18n.t(`editor:CheckpointHistoryMenu.t_11`)}
        </Typography>
      )}
      {anchors.map((cp) => renderRow(cp, true))}
      {anchors.length > 0 && others.length > 0 && (
        <Typography variant="caption" sx={{ display: "block", px: 1.5, pt: 1, color: "text.secondary", fontSize: 11, fontWeight: 600 }}>
          {i18n.t(`editor:CheckpointHistoryMenu.t_12`)}
        </Typography>
      )}
      {others.map((cp) => renderRow(cp, false))}
    </Menu>
  );
}
