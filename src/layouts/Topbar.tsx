import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Switch, Tooltip } from '@mui/material';
import { Menu as MenuIcon, Search, Moon, Sun, LogOut, UserRound, Eye, RotateCcw, Bug, ChevronDown, Check, FlaskConical } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useUiStore } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { services, API_MODE } from '@/services';
import { setSimulateErrors, simulateErrorsEnabled } from '@/services/mock';
import { Avatar } from '@/components/ui/Text';
import { ConfirmDialog } from '@/components/ui/Overlays';
import { toast } from '@/store/toastStore';
import { NotificationCenter } from './NotificationCenter';
import { t } from '@/i18n';

export function Topbar() {
  const mode = useUiStore((s) => s.mode);
  const toggleMode = useUiStore((s) => s.toggleMode);
  const setMobileNav = useUiStore((s) => s.setMobileNav);
  const setCommand = useUiStore((s) => s.setCommand);
  const { admin, roles, viewAsRoleId, setViewAs, signOut } = useAuthStore();
  const nav = useNavigate();
  const qc = useQueryClient();
  const anchor = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const [roleMenu, setRoleMenu] = useState<HTMLElement | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [simErr, setSimErr] = useState(simulateErrorsEnabled());
  const role = roles.find((r) => r.id === (viewAsRoleId ?? admin?.roleId));
  const ownRole = roles.find((r) => r.id === admin?.roleId);

  return (
    <header className="sticky top-0 z-30 flex h-[68px] items-center gap-2 border-b border-line bg-canvas px-3 sm:px-5 lg:px-8">
      <IconButton className="lg:!hidden" onClick={() => setMobileNav(true)} aria-label={t.topbar.menu}>
        <MenuIcon className="size-5" />
      </IconButton>

      <button
        type="button"
        onClick={() => setCommand(true)}
        className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-line bg-card px-3 text-start text-sm text-ink-2 transition-colors hover:border-line-strong sm:max-w-[440px]"
        aria-label={t.topbar.search}
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate max-sm:hidden">{t.topbar.search}</span>
        <span className="truncate sm:hidden">{t.common.search}</span>
        <kbd className="ms-auto rounded-md border border-line bg-canvas px-1.5 py-0.5 text-[11px] max-md:hidden"><bdi dir="ltr">Ctrl K</bdi></kbd>
      </button>

      <div className="ms-auto flex items-center gap-1">
        <Tooltip title="مصادقة وبيانات تجريبية — ليست بيئة إنتاج">
          <span className="me-1 hidden items-center gap-1.5 rounded-full border border-warning/40 bg-warning-bg px-2.5 py-1 text-[11px] font-bold text-warning-text md:inline-flex">
            <FlaskConical className="size-3.5" aria-hidden />
            {t.app.demo}{API_MODE === 'mock' ? ' · بيانات وهمية' : ''}
          </span>
        </Tooltip>
        {viewAsRoleId && (
          <button type="button" onClick={() => setViewAs(undefined)} className="me-1 hidden items-center gap-1.5 rounded-full bg-action px-2.5 py-1 text-[11px] font-bold text-white sm:inline-flex dark:text-[#06131f]" title="إنهاء المعاينة">
            <Eye className="size-3.5" aria-hidden /> معاينة: {role?.name}
          </button>
        )}
        <Tooltip title={t.topbar.theme}>
          <IconButton onClick={toggleMode} aria-label={`${t.topbar.theme}: ${mode === 'light' ? t.topbar.dark : t.topbar.light}`}>
            {mode === 'light' ? <Moon className="size-5" /> : <Sun className="size-5" />}
          </IconButton>
        </Tooltip>
        <NotificationCenter />
        <button
          ref={anchor}
          type="button"
          onClick={() => setMenu(true)}
          aria-haspopup="menu"
          aria-label={`قائمة الحساب: ${admin?.name ?? ""}`}
          aria-expanded={menu}
          className="ms-1 flex items-center gap-2.5 rounded-xl py-1 pe-1 ps-2 hover:bg-highlight"
        >
          <Avatar name={admin?.name ?? 'Admin'} size={34} />
          <span className="hidden min-w-0 flex-col text-start leading-tight lg:flex">
            <span className="truncate text-sm font-bold text-ink">{admin?.name}</span>
            <span className="truncate text-[11px] text-ink-2">{ownRole?.name}</span>
          </span>
          <ChevronDown className="hidden size-4 text-ink-2 lg:block" aria-hidden />
        </button>
      </div>

      <Menu
        anchorEl={anchor.current}
        open={menu}
        onClose={() => setMenu(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: 300, mt: 1 } } }}
      >
        <div className="px-4 pb-3 pt-2">
          <p className="font-bold text-ink">{admin?.name}</p>
          <p className="text-xs text-ink-2"><bdi dir="ltr">{admin?.email}</bdi></p>
          <p className="mt-1 text-xs text-ink-2s">{ownRole?.name}</p>
        </div>
        <Divider />
        <MenuItem onClick={() => { setMenu(false); nav('/profile'); }}>
          <ListItemIcon><UserRound className="size-4" /></ListItemIcon>
          <ListItemText>{t.nav.profile}</ListItemText>
        </MenuItem>
        {ownRole?.id === 'super_admin' && (
          <MenuItem onClick={(e) => setRoleMenu(e.currentTarget)}>
            <ListItemIcon><Eye className="size-4" /></ListItemIcon>
            <ListItemText primary={t.topbar.viewAs} secondary={role?.name} slotProps={{ secondary: { sx: { fontSize: 11 } } }} />
          </MenuItem>
        )}
        <MenuItem onClick={() => { const v = !simErr; setSimErr(v); setSimulateErrors(v); toast.info(v ? 'تم تفعيل محاكاة أخطاء الشبكة (35٪ من الطلبات)' : 'تم إيقاف محاكاة الأخطاء'); }}>
          <ListItemIcon><Bug className="size-4" /></ListItemIcon>
          <ListItemText primary="محاكاة أخطاء الشبكة" secondary="لاختبار حالات الخطأ" slotProps={{ secondary: { sx: { fontSize: 11 } } }} />
          <Switch size="small" checked={simErr} tabIndex={-1} />
        </MenuItem>
        <MenuItem onClick={() => { setMenu(false); setResetOpen(true); }}>
          <ListItemIcon><RotateCcw className="size-4" /></ListItemIcon>
          <ListItemText>{t.topbar.resetDemo}</ListItemText>
        </MenuItem>
        <Divider />
        <MenuItem onClick={() => { setMenu(false); signOut(); qc.clear(); nav('/login', { replace: true }); toast.info('تم تسجيل الخروج'); }} sx={{ color: 'error.main' }}>
          <ListItemIcon sx={{ color: 'inherit' }}><LogOut className="size-4" /></ListItemIcon>
          <ListItemText>{t.auth.logout}</ListItemText>
        </MenuItem>
      </Menu>

      <Menu anchorEl={roleMenu} open={!!roleMenu} onClose={() => setRoleMenu(null)} anchorOrigin={{ vertical: 'top', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <p className="max-w-64 px-4 pb-2 pt-1 text-[11px] leading-5 text-ink-2">معاينة واجهة الأدوار الأخرى (عرض فقط داخل المتصفح). العمليات تُسجّل باسمك.</p>
        {roles.map((r) => (
          <MenuItem key={r.id} selected={r.id === (viewAsRoleId ?? admin?.roleId)} onClick={() => { setViewAs(r.id === admin?.roleId ? undefined : r.id); setRoleMenu(null); setMenu(false); toast.info(`المعاينة كدور: ${r.name}`); nav('/'); }}>
            <ListItemText>{r.name}</ListItemText>
            {r.id === (viewAsRoleId ?? admin?.roleId) && <Check className="size-4 text-action" />}
          </MenuItem>
        ))}
      </Menu>

      <ConfirmDialog
        open={resetOpen}
        tone="warning"
        title={t.topbar.resetDemo}
        body={t.topbar.resetDemoConfirm}
        confirmLabel={t.common.reset}
        loading={resetting}
        onClose={() => setResetOpen(false)}
        onConfirm={async () => {
          setResetting(true);
          await services.demo.reset();
          await qc.invalidateQueries();
          setResetting(false);
          setResetOpen(false);
          toast.success(t.topbar.resetDone);
        }}
      />
    </header>
  );
}
