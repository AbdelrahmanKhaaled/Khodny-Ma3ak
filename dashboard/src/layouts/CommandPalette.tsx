import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Dialog } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Search, CornerDownLeft, Moon, Sun, Gift, Flag, Send, ShieldCheck, RotateCcw, User, IdCard, Route, Package, Car, Handshake, FileWarning, type LucideIcon } from 'lucide-react';
import { useUiStore } from '@/store/uiStore';
import { useCan } from '@/store/authStore';
import { NAV_PAGES } from '@/routes/nav';
import { services } from '@/services';
import { useDebounced } from '@/hooks/useListQuery';
import type { SearchResult } from '@/services/contracts';
import type { Permission } from '@/types/domain';
import { t } from '@/i18n';

interface Entry { id: string; group: string; label: string; hint?: string; icon: LucideIcon; run: () => void }

const kindIcon: Record<SearchResult['kind'], LucideIcon> = { customer: User, captain: IdCard, trip: Route, shipment: Package, ride: Car, request: Handshake, report: FileWarning };

export function CommandPalette() {
  const open = useUiStore((s) => s.commandOpen);
  const setOpen = useUiStore((s) => s.setCommand);
  const toggleMode = useUiStore((s) => s.toggleMode);
  const mode = useUiStore((s) => s.mode);
  const nav = useNavigate();
  const can = useCan();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const dq = useDebounced(q.trim(), 200);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(!useUiStore.getState().commandOpen); }
      if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  const records = useQuery({ queryKey: ['search', dq], queryFn: () => services.search.search(dq), enabled: open && dq.length >= 2, staleTime: 10_000 });

  const go = (to: string) => () => { setOpen(false); nav(to); };
  const entries = useMemo<Entry[]>(() => {
    const ql = q.trim().toLowerCase();
    const match = (s: string) => !ql || s.toLowerCase().includes(ql);
    const pages: Entry[] = NAV_PAGES.filter((p) => can(p.perm) && match(p.label)).map((p) => ({ id: `p-${p.key}`, group: t.command.pages, label: p.label, icon: p.icon, run: go(p.to) }));
    const actions: (Entry & { perm?: Permission })[] = [
      { id: 'a-pkg', group: t.command.actions, label: 'تفعيل باقة لعميل', icon: Gift, run: go('/packages?action=activate'), perm: 'packages.manage' },
      { id: 'a-rep', group: t.command.actions, label: 'تسجيل بلاغ جديد', icon: Flag, run: go('/reports?action=new'), perm: 'reports.manage' },
      { id: 'a-ntf', group: t.command.actions, label: 'إرسال إشعار', icon: Send, run: go('/notifications?action=new'), perm: 'notifications.send' },
      { id: 'a-ver', group: t.command.actions, label: 'فتح قائمة انتظار التحقق', icon: ShieldCheck, run: go('/verification'), perm: 'verification.view' },
      { id: 'a-thm', group: t.command.actions, label: mode === 'light' ? 'تفعيل المظهر الداكن' : 'تفعيل المظهر الفاتح', icon: mode === 'light' ? Moon : Sun, run: () => { toggleMode(); setOpen(false); } },
      { id: 'a-rst', group: t.command.actions, label: t.topbar.resetDemo, icon: RotateCcw, run: go('/settings?tab=demo'), perm: 'settings.view' },
    ];
    const acts = actions.filter((a) => (!a.perm || can(a.perm)) && match(a.label));
    const recs: Entry[] = (dq.length >= 2 ? records.data ?? [] : []).map((r) => ({ id: `r-${r.kind}-${r.id}`, group: t.command.records, label: r.title, hint: r.subtitle, icon: kindIcon[r.kind], run: go(r.href) }));
    return [...recs, ...pages, ...acts];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, dq, records.data, mode, can]);

  useEffect(() => setIdx(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${idx}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(entries.length - 1, i + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    if (e.key === 'Enter') { e.preventDefault(); entries[idx]?.run(); }
  };

  let lastGroup = '';
  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      fullWidth
      maxWidth="sm"
      slotProps={{ transition: { onExited: () => setQ('') }, paper: { sx: { alignSelf: 'flex-start', mt: { xs: 2, sm: '12vh' }, overflow: 'hidden' } } }}
      aria-label="لوحة الأوامر"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="size-5 shrink-0 text-ink-2" aria-hidden />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t.command.placeholder}
          aria-label={t.command.placeholder}
          role="combobox"
          aria-expanded
          aria-controls="cmd-list"
          aria-activedescendant={entries[idx] ? `cmd-${entries[idx].id}` : undefined}
          className="h-14 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-2"
        />
        <kbd className="rounded-md border border-line px-1.5 py-0.5 text-[11px] text-ink-2">Esc</kbd>
      </div>
      <ul id="cmd-list" ref={listRef} role="listbox" className="max-h-[56vh] overflow-y-auto p-2">
        {records.isFetching && dq.length >= 2 && <li className="px-3 py-2 text-xs text-ink-2">{t.common.loading}</li>}
        {!entries.length && !records.isFetching && <li className="px-3 py-10 text-center text-sm text-ink-2">{t.command.empty}</li>}
        {entries.map((e, i) => {
          const header = e.group !== lastGroup ? e.group : null;
          lastGroup = e.group;
          const Icon = e.icon;
          return (
            <li key={e.id}>
              {header && <p className="px-3 pb-1 pt-3 text-[11px] font-bold text-ink-2">{header}</p>}
              <div
                id={`cmd-${e.id}`}
                data-idx={i}
                role="option"
                aria-selected={i === idx}
                onMouseEnter={() => setIdx(i)}
                onClick={e.run}
                className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 ${i === idx ? 'bg-highlight' : ''}`}
              >
                <span className={`grid size-8 place-items-center rounded-lg ${i === idx ? 'bg-card text-action' : 'bg-neutral-bg text-ink-2s'}`}><Icon className="size-4" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-ink">{e.label}</span>
                  {e.hint && <span className="block truncate text-xs text-ink-2">{e.hint}</span>}
                </span>
                {i === idx && <CornerDownLeft className="size-4 text-ink-2" aria-hidden />}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[11px] text-ink-2">
        <span>{t.command.hint}</span>
        <span><kbd className="ltr-run">Ctrl K</kbd></span>
      </div>
    </Dialog>
  );
}
