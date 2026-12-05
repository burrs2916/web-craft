import i18n from "../../../core/i18n";
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import FormControl from '@mui/material/FormControl';
import { TrashIcon } from '@phosphor-icons/react';

export type DeleteMode = 'single' | 'batch' | 'cleanup' | 'failed';

export interface DeleteConfirmDialogProps {
  open: boolean;
  mode: DeleteMode;
  selectedCount: number;
  keepCount: number;
  deleting: boolean;
  onClose: () => void;
  onKeepCountChange: (n: number) => void;
  onConfirm: () => void;
}

export function DeleteConfirmDialog({
  open,
  mode,
  selectedCount,
  keepCount,
  deleting,
  onClose,
  onKeepCountChange,
  onConfirm,
}: DeleteConfirmDialogProps) {
  return (
    <Dialog open={open} onClose={() => !deleting && onClose()} maxWidth="xs" fullWidth>
      <DialogTitle>
        {mode === 'single' && i18n.t("components:DeleteConfirmDialog.s_1")}
        {mode === 'batch' && i18n.t(`components:DeleteConfirmDialog.t_2`, { p0: selectedCount })}
        {mode === 'cleanup' && i18n.t("components:DeleteConfirmDialog.s_3")}
        {mode === 'failed' && i18n.t("components:DeleteConfirmDialog.s_4")}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary">
          {mode === 'single' && i18n.t("components:DeleteConfirmDialog.s_5")}
          {mode === 'batch' && i18n.t("components:DeleteConfirmDialog.s_6")}
          {mode === 'cleanup' && i18n.t("components:DeleteConfirmDialog.s_7")}
          {mode === 'failed' && i18n.t("components:DeleteConfirmDialog.s_9")}
        </Typography>
        {mode === 'cleanup' && (
          <Box sx={{ mt: 2 }}>
            <Typography variant="body2" sx={{ mb: 1, fontWeight: 500 }}>
              {i18n.t(`components:DeleteConfirmDialog.t_17`)}
            </Typography>
            <FormControl size="small" fullWidth>
              <Select
                value={keepCount}
                onChange={(e) => onKeepCountChange(Number(e.target.value))}
              >
                <MenuItem value={5}>{i18n.t("components:DeleteConfirmDialog.s_10")}</MenuItem>
                <MenuItem value={10}>{i18n.t("components:DeleteConfirmDialog.s_11")}</MenuItem>
                <MenuItem value={20}>{i18n.t("components:DeleteConfirmDialog.s_12")}</MenuItem>
                <MenuItem value={50}>{i18n.t("components:DeleteConfirmDialog.s_13")}</MenuItem>
                <MenuItem value={100}>{i18n.t("components:DeleteConfirmDialog.s_14")}</MenuItem>
              </Select>
            </FormControl>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button disabled={deleting} onClick={onClose}>
          {i18n.t(`components:DeleteConfirmDialog.t_18`)}
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={deleting}
          startIcon={deleting ? <CircularProgress size={16} color="inherit" /> : <TrashIcon size={16} />}
          onClick={onConfirm}
        >
          {deleting ? i18n.t("components:DeleteConfirmDialog.s_15") : i18n.t("components:DeleteConfirmDialog.s_16")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}