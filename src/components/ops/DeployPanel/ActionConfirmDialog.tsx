import i18n from "../../../core/i18n";
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Alert from '@mui/material/Alert';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';

export type ServiceAction = 'restart' | 'stop' | 'start' | 'rollback';

export interface ActionConfirmDialogProps {
  open: boolean;
  action: ServiceAction;
  loading: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
}

export function ActionConfirmDialog({ open, action, loading, error, onClose, onConfirm }: ActionConfirmDialogProps) {
  return (
    <Dialog open={open} onClose={() => !loading && onClose()} maxWidth="xs" fullWidth>
      <DialogTitle>
        {action === 'restart' && i18n.t("components:ActionConfirmDialog.s_1")}
        {action === 'stop' && i18n.t("components:ActionConfirmDialog.s_2")}
        {action === 'start' && i18n.t("components:ActionConfirmDialog.s_3")}
        {action === 'rollback' && i18n.t("components:ActionConfirmDialog.s_4")}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2">
          {action === 'restart' && i18n.t("components:ActionConfirmDialog.s_5")}
          {action === 'stop' && i18n.t("components:ActionConfirmDialog.s_6")}
          {action === 'start' && i18n.t("components:ActionConfirmDialog.s_7")}
          {action === 'rollback' && i18n.t("components:ActionConfirmDialog.s_8")}
        </Typography>
        {error && <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button disabled={loading} onClick={onClose}>
          {i18n.t(`components:ActionConfirmDialog.t_13`)}
        </Button>
        <Button
          variant="contained"
          color={action === 'stop' ? 'error' : action === 'rollback' ? 'warning' : 'primary'}
          disabled={loading}
          startIcon={loading ? <CircularProgress size={16} color="inherit" /> : undefined}
          onClick={onConfirm}
        >
          {action === 'restart' && i18n.t("components:ActionConfirmDialog.s_9")}
          {action === 'stop' && i18n.t("components:ActionConfirmDialog.s_10")}
          {action === 'start' && i18n.t("components:ActionConfirmDialog.s_11")}
          {action === 'rollback' && i18n.t("components:ActionConfirmDialog.s_12")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}