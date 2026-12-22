import { Suspense, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Drawer } from '@mui/material';
import { motion } from 'motion/react';
import { useUiStore } from '@/store/uiStore';
import { layout } from '@/theme/tokens';
import { InlineLoader } from '@/components/feedback/Preloader';
import { SidebarContent } from './Sidebar';
import { Topbar } from './Topbar';
import { CommandPalette } from './CommandPalette';

export function AppShell() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const mobileOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobile = useUiStore((s) => s.setMobileNav);
  const loc = useLocation();
  const width = collapsed ? layout.sidebarCollapsed : layout.sidebarWidth;

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [loc.pathname]);

  return (
    <div className="min-h-dvh bg-canvas">
      <a href="#main" className="sr-only z-[3000] rounded-lg bg-action px-4 py-2 text-white focus:not-sr-only focus:fixed focus:start-4 focus:top-4">تخطَّ إلى المحتوى</a>
      <motion.aside
        initial={false}
        animate={{ width }}
        transition={{ type: 'spring', stiffness: 380, damping: 38 }}
        className="fixed inset-y-0 start-0 z-40 hidden overflow-hidden lg:block"
      >
        <SidebarContent collapsed={collapsed} />
      </motion.aside>
      <Drawer
        anchor="left"
        open={mobileOpen}
        onClose={() => setMobile(false)}
        className="lg:hidden"
        slotProps={{ paper: { sx: { width: 288, border: 0 } } }}
      >
        <SidebarContent collapsed={false} onNavigate={() => setMobile(false)} />
      </Drawer>
      <motion.div
        initial={false}
        animate={{ paddingInlineStart: width }}
        transition={{ type: 'spring', stiffness: 380, damping: 38 }}
        className="flex min-h-dvh flex-col max-lg:!ps-0"
      >
        <Topbar />
        <main id="main" tabIndex={-1} className="mx-auto w-full flex-1 px-3 pb-12 pt-6 outline-none sm:px-5 lg:px-8" style={{ maxWidth: layout.contentMax }}>
          <Suspense fallback={<InlineLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </motion.div>
      <CommandPalette />
    </div>
  );
}
