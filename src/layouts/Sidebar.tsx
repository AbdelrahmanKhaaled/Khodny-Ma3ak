import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { Tooltip } from '@mui/material';
import { ChevronDown, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { NAV, type NavLeaf, type NavNode } from '@/routes/nav';
import { useCan } from '@/store/authStore';
import { useUiStore } from '@/store/uiStore';
import { services } from '@/services';
import { Logo } from '@/components/ui/Logo';
import { t } from '@/i18n';

export function useNavBadges() {
  const can = useCan();
  return useQuery({
    queryKey: ['nav-badges', can('verification.view'), can('reports.view'), can('delivery.view')],
    queryFn: async () => {
      const [v, r, d] = await Promise.all([
        can('verification.view') ? services.verification.queue({ filters: { verification: 'pending' }, pageSize: 1 }).then((x) => x.total) : 0,
        can('reports.view') ? services.reports.list({ filters: { status: 'active' }, pageSize: 1 }).then((x) => x.total) : 0,
        can('delivery.view') ? services.deliveryIssues.list({ filters: { status: 'unresolved' }, pageSize: 1 }).then((x) => x.total) : 0,
      ]);
      return { verification: v, reports: r, delivery: d };
    },
    staleTime: 60_000,
  });
}

function Count({ n, collapsed }: { n?: number; collapsed?: boolean }) {
  if (!n) return null;
  return collapsed ? (
    <span className="absolute end-2 top-1.5 size-2 rounded-full bg-warning ring-2 ring-sidebar" aria-label={`${n}`} />
  ) : (
    <span className="tabular ms-auto rounded-full bg-white/12 px-2 text-[11px] font-bold leading-5 text-white">{n}</span>
  );
}

const itemBase = 'group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[14px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sky';
const itemIdle = 'text-sidebar-text hover:bg-white/6 hover:text-white';
const itemActive = 'bg-white/10 font-bold text-white';

function Leaf({ item, collapsed, badge, nested, onNavigate }: { item: NavLeaf; collapsed: boolean; badge?: number; nested?: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  const link = (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      onClick={onNavigate}
      className={({ isActive }) => `${itemBase} ${isActive ? itemActive : itemIdle} ${nested && !collapsed ? 'ps-11' : ''} ${collapsed ? 'justify-center px-0' : ''}`}
    >
      {({ isActive }) => (
        <>
          {isActive && <motion.span layoutId="nav-active" className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-sky" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          {!(nested && !collapsed) && <Icon className={`size-[19px] shrink-0 ${isActive ? 'text-sky' : 'opacity-85'}`} aria-hidden />}
          {!collapsed && <span className="truncate">{item.label}</span>}
          {collapsed && <span className="sr-only">{item.label}</span>}
          <Count n={badge} collapsed={collapsed} />
        </>
      )}
    </NavLink>
  );
  return collapsed ? <Tooltip title={item.label} placement="left">{link}</Tooltip> : link;
}

function Branch({ node, collapsed, onNavigate }: { node: NavNode; collapsed: boolean; onNavigate?: () => void }) {
  const loc = useLocation();
  const can = useCan();
  const children = (node.children ?? []).filter((c) => can(c.perm));
  const activeChild = children.some((c) => loc.pathname.startsWith(c.to)) || (loc.pathname.startsWith('/shipments/') && node.key === 'shipping');
  const [open, setOpen] = useState(true);
  const Icon = node.icon;
  if (collapsed) return <>{children.map((c) => <Leaf key={c.key} item={c} collapsed onNavigate={onNavigate} />)}</>;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${itemBase} w-full ${activeChild ? 'text-white' : itemIdle}`}>
        <Icon className={`size-[19px] shrink-0 ${activeChild ? 'text-sky' : 'opacity-85'}`} aria-hidden />
        <span className="truncate">{node.label}</span>
        <ChevronDown className={`ms-auto size-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="relative overflow-hidden">
            <span className="absolute inset-y-1 start-[21px] w-px bg-white/10" aria-hidden />
            <div className="flex flex-col gap-0.5 py-0.5">
              {children.map((c) => <Leaf key={c.key} item={c} collapsed={false} nested onNavigate={onNavigate} />)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function SidebarContent({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const can = useCan();
  const { data: badges } = useNavBadges();
  const toggle = useUiStore((s) => s.toggleSidebar);
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-text">
      <div className={`flex h-[76px] shrink-0 items-center ${collapsed ? 'justify-center px-2' : 'justify-between px-5'}`}>
        <NavLink to="/" onClick={onNavigate} aria-label={t.app.name} className="rounded-xl focus-visible:ring-2 focus-visible:ring-sky">
          <Logo plate className={collapsed ? 'h-7' : 'h-9'} plateClassName={collapsed ? 'px-1.5 py-1.5' : 'px-3 py-1.5'} />
        </NavLink>
        {!collapsed && <span className="rounded-md border border-white/15 px-2 py-0.5 text-[11px] text-white/70">{t.app.console}</span>}
      </div>
      <nav aria-label="القائمة الرئيسية" className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 [scrollbar-color:rgba(255,255,255,.15)_transparent]">
        {NAV.map((g) => {
          const items = g.items.filter((i) => can(i.perm));
          if (!items.length) return null;
          return (
            <div key={g.id} className="mt-4 first:mt-1">
              {collapsed ? <div className="mx-auto my-2 h-px w-8 bg-white/10" /> : <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wide text-white/40">{t.nav.groups[g.id]}</p>}
              <div className="flex flex-col gap-0.5">
                {items.map((i) =>
                  i.children ? (
                    <Branch key={i.key} node={i} collapsed={collapsed} onNavigate={onNavigate} />
                  ) : (
                    <Leaf key={i.key} item={i as NavLeaf} collapsed={collapsed} badge={i.badge ? badges?.[i.badge] : undefined} onNavigate={onNavigate} />
                  ),
                )}
              </div>
            </div>
          );
        })}
      </nav>
      {!onNavigate && (
        <div className="border-t border-white/10 p-3">
          <button type="button" onClick={toggle} className={`${itemBase} ${itemIdle} w-full ${collapsed ? 'justify-center px-0' : ''}`} aria-label={collapsed ? t.topbar.expand : t.topbar.collapse}>
            {collapsed ? <PanelRightOpen className="size-[19px]" /> : <PanelRightClose className="size-[19px]" />}
            {!collapsed && <span>{t.topbar.collapse}</span>}
          </button>
        </div>
      )}
    </div>
  );
}
