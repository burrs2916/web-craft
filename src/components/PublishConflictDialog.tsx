import i18n from "../core/i18n";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Typography,
} from '@mui/material';
import type { WriteConflictDto } from '../services/codegenGuard';

/// 发布写回 diff 确认对话框（刀 2d · M5-B 残片 UI 半）。
///
/// 数据源是 `check_write_conflicts` 的纯读预检报告：发布产物将覆盖
/// 「同名但不是本工具生成」的用户文件时弹出。确认 = Rust 侧 `.orig`
/// 首备优先保留原件后覆盖；取消 = 整段发布作废（预检在任何磁盘动作之前，
/// 取消等价于没点过发布）。归属裁决在 Rust 门禁，这里只把事实讲给人看。

interface PublishConflictDialogProps {
  open: boolean;
  conflicts: WriteConflictDto[];
  /// 用户批准「保留原件并覆盖」
  onConfirm: () => void;
  /// 用户取消（或关窗）——调用方按 PublishCancelledError 语义处理
  onCancel: () => void;
}

export function PublishConflictDialog({ open, conflicts, onConfirm, onCancel }: PublishConflictDialogProps) {
  return (
    <Dialog open={open} onClose={onCancel} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>发布将改写你项目里的 {conflicts.length} 个文件</DialogTitle>
      <DialogContent dividers>
        <Alert severity="warning" sx={{ mb: 2 }}>
          输出目录里存在同名、但<b>{i18n.t("components:PublishConflictDialog.s_1")}</b>的文件（多半是你接管项目里的原有源码）。
          确认覆盖时原件会先备份为 <Box component="code" sx={{ fontSize: 12 }}>.orig</Box>
          （已有 <Box component="code" sx={{ fontSize: 12 }}>.orig</Box> 的不重复备份，你的原始源码永远在）。
          取消则本次发布作废，你的项目一个字节都不会变。
        </Alert>
        {conflicts.map((c, i) => (
          <Box key={c.rel} sx={{ mb: i === conflicts.length - 1 ? 0 : 1.5 }}>
            {i > 0 && <Divider sx={{ mb: 1.5 }} />}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="body2" component="code" sx={{ fontWeight: 600, wordBreak: 'break-all' }}>
                {c.rel}
              </Typography>
              <Chip size="small" label={`+${c.added} / −${c.removed}`} color="warning" variant="outlined" />
              <Typography variant="caption" color="text.secondary">
                {i18n.t(`components:PublishConflictDialog.t_3`, { p0: c.oldLines, p1: c.newLines, p2: c.backupRel })}
              </Typography>
            </Box>
            {c.diffPreview && (
              <Box
                component="pre"
                sx={{
                  mt: 0.75,
                  p: 1,
                  maxHeight: 160,
                  overflow: 'auto',
                  bgcolor: (t) => (t.palette.mode === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'),
                  border: (t) => `1px solid ${t.palette.divider}`,
                  borderRadius: 1,
                  fontSize: 11,
                  lineHeight: 1.5,
                  whiteSpace: 'pre',
                  color: 'text.secondary',
                }}
              >
                {c.diffPreview}
              </Box>
            )}
            {c.diffTruncated && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                {i18n.t(`components:PublishConflictDialog.t_4`)}
              </Typography>
            )}
          </Box>
        ))}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onCancel}>{i18n.t("components:PublishConflictDialog.s_2")}</Button>
        <Button variant="contained" color="warning" onClick={onConfirm}>
          {i18n.t(`components:PublishConflictDialog.t_5`, { p0: conflicts.length })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
