import { useState, type ReactNode } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Drawer, IconButton, TextField, useMediaQuery, useTheme } from '@mui/material';
import { X, AlertTriangle } from 'lucide-react';
import { t } from '@/i18n';
import { ServiceError } from '@/services/contracts';

/**
 * Inline error inside a modal. Toasts render outside the dialog, and MUI marks everything outside an open modal
 * aria-hidden, so a failed action must also be announced inside the dialog itself.
 */
function DialogError({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ServiceError ? error.message : 'تعذّر تنفيذ العملية. حاول مرة أخرى.';
  return <Alert severity="error" role="alert" sx={{ mt: 2 }}>{msg}</Alert>;
}

export function ConfirmDialog({
  open, title, body, confirmLabel = t.common.confirm, tone = 'primary', onClose, onConfirm, loading, requireReason, reasonLabel = t.common.reason, children, confirmDisabled, error,
}: {
  open: boolean;
  title: ReactNode;
  body?: ReactNode;
  confirmLabel?: string;
  tone?: 'primary' | 'error' | 'warning';
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
  loading?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  children?: ReactNode;
  confirmDisabled?: boolean;
  /** Failed mutation, shown inline (e.g. a conflict). */
  error?: unknown;
}) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const invalid = !!requireReason && reason.trim().length < 3;
  return (
    <Dialog
      open={open}
      onClose={loading ? undefined : onClose}
      maxWidth="xs"
      fullWidth
      slotProps={{ transition: { onExited: () => { setReason(''); setTouched(false); setAttempted(false); } } }}
      aria-labelledby="confirm-title"
    >
      <DialogTitle id="confirm-title" className="flex items-center gap-3">
        {tone !== 'primary' && (
          <span className={`grid size-9 place-items-center rounded-xl ${tone === 'error' ? 'bg-error-bg text-error' : 'bg-warning-bg text-warning-text'}`}>
            <AlertTriangle className="size-5" aria-hidden />
          </span>
        )}
        <span>{title}</span>
      </DialogTitle>
      <DialogContent>
        {body && <div className="text-sm leading-6 text-ink-2s">{body}</div>}
        {children}
        {requireReason && (
          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={2}
            label={reasonLabel}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            error={touched && invalid}
            helperText={touched && invalid ? 'اكتب سببًا واضحًا (3 أحرف على الأقل)' : 'يُسجَّل السبب في سجل التدقيق.'}
            sx={{ mt: 2 }}
          />
        )}
        {attempted && <DialogError error={error} />}
      </DialogContent>
      <DialogActions>
        <Button variant="text" onClick={onClose} disabled={loading}>{t.common.cancel}</Button>
        <Button
          variant="contained"
          color={tone === 'error' ? 'error' : tone === 'warning' ? 'warning' : 'primary'}
          disabled={loading || invalid || confirmDisabled}
          onClick={() => { setTouched(true); if (!invalid) { setAttempted(true); void onConfirm(reason.trim()); } }}
        >
          {loading ? t.common.loading : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function FormDialog({
  open, onClose, title, subtitle, children, actions, maxWidth = 'sm', onSubmit, error,
}: { error?: unknown; open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; actions: ReactNode; maxWidth?: 'xs' | 'sm' | 'md'; onSubmit?: () => void }) {
  const theme = useTheme();
  const full = useMediaQuery(theme.breakpoints.down('sm'));
  const [attempted, setAttempted] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} maxWidth={maxWidth} fullWidth fullScreen={full} slotProps={{ transition: { onExited: () => setAttempted(false) } }}>
      <form onSubmit={(e) => { e.preventDefault(); setAttempted(true); onSubmit?.(); }} noValidate className="flex h-full flex-col">
        <DialogTitle className="flex items-start justify-between gap-4">
          <span>
            <span className="block">{title}</span>
            {subtitle && <span className="mt-1 block text-xs font-normal text-ink-2">{subtitle}</span>}
          </span>
          <IconButton onClick={onClose} aria-label={t.common.close} size="small"><X className="size-5" /></IconButton>
        </DialogTitle>
        <DialogContent dividers className="flex flex-col gap-4">{children}{attempted && !!error && <DialogError error={error} />}</DialogContent>
        <DialogActions>{actions}</DialogActions>
      </form>
    </Dialog>
  );
}

/** Side panel opening from the end side. MUI flips horizontal anchors in RTL, so "right" renders on the physical left. */
export function DetailDrawer({
  open, onClose, title, subtitle, children, footer, width = 560,
}: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  return (
    <Drawer anchor="right" open={open} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: width }, maxWidth: '100vw' } } }}>
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-ink">{title}</h2>
            {subtitle && <div className="mt-1 text-xs text-ink-2">{subtitle}</div>}
          </div>
          <IconButton onClick={onClose} aria-label={t.common.close} size="small"><X className="size-5" /></IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </Drawer>
  );
}
