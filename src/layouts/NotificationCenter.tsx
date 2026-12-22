import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { Badge as MuiBadge, Button, IconButton, Popover, Tooltip } from '@mui/material';
import { Bell, CheckCheck, Info, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { services } from '@/services';
import { useUiStore } from '@/store/uiStore';
import { useAction } from '@/hooks/useAction';
import { fmtRelative } from '@/utils/format';
import { EmptyState } from '@/components/feedback/States';
import { t } from '@/i18n';

const toneIcon = {
  info: <Info className="size-4 text-action" />,
  success: <CheckCircle2 className="size-4 text-success" />,
  warning: <AlertTriangle className="size-4 text-warning" />,
  error: <XCircle className="size-4 text-error" />,
};

export function NotificationCenter() {
  const anchor = useRef<HTMLButtonElement>(null);
  const open = useUiStore((s) => s.notificationsOpen);
  const setOpen = useUiStore((s) => s.setNotifications);
  const nav = useNavigate();
  const { data = [] } = useQuery({ queryKey: ['inbox'], queryFn: () => services.notifications.inbox(), refetchInterval: 60_000 });
  const unread = data.filter((n) => !n.read).length;
  const markAll = useAction(() => services.notifications.markAllRead());
  const markOne = useAction((id: string) => services.notifications.markRead(id));
  const items = [...data].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20);

  return (
    <>
      <Tooltip title={t.topbar.notifications}>
        <IconButton ref={anchor} onClick={() => setOpen(!open)} aria-label={`${t.topbar.notifications} (${unread})`} aria-haspopup="dialog">
          <MuiBadge badgeContent={unread} color="error" max={9} overlap="circular" sx={{ '& .MuiBadge-badge': { fontSize: 10, minWidth: 16, height: 16 } }}>
            <Bell className="size-5" />
          </MuiBadge>
        </IconButton>
      </Tooltip>
      <Popover
        open={open}
        anchorEl={anchor.current}
        onClose={() => setOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: 380, maxWidth: 'calc(100vw - 24px)', mt: 1 } } }}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <p className="font-bold text-ink">{t.topbar.notifications} {unread > 0 && <span className="tabular text-xs text-ink-2">({unread} غير مقروء)</span>}</p>
          <Button size="small" variant="text" startIcon={<CheckCheck className="size-4" />} disabled={!unread || markAll.isPending} onClick={() => markAll.mutate(undefined)}>
            {t.topbar.markAllRead}
          </Button>
        </div>
        {items.length === 0 ? (
          <EmptyState compact icon={Bell} title={t.topbar.noNotifications} hint="" />
        ) : (
          <ul className="max-h-[60vh] overflow-y-auto">
            {items.map((n) => (
              <li key={n.id} className="border-b border-line last:border-0">
                <button
                  type="button"
                  onClick={() => { if (!n.read) markOne.mutate(n.id); setOpen(false); if (n.link) nav(n.link); }}
                  className={`flex w-full gap-3 px-4 py-3 text-start hover:bg-highlight/60 ${n.read ? '' : 'bg-highlight/40'}`}
                >
                  <span className="mt-0.5 shrink-0">{toneIcon[n.tone]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-bold text-ink">{n.title}</span>
                      {!n.read && <span className="size-2 shrink-0 rounded-full bg-action" aria-label="غير مقروء" />}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-ink-2s">{n.body}</span>
                    <span className="mt-1 block text-[11px] text-ink-2">{fmtRelative(n.at)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Popover>
    </>
  );
}
