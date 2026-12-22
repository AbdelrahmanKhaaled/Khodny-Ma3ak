import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ThemeMode } from '@/theme/tokens';

interface UiState {
  mode: ThemeMode;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  commandOpen: boolean;
  notificationsOpen: boolean;
  toggleMode: () => void;
  setMode: (m: ThemeMode) => void;
  toggleSidebar: () => void;
  setMobileNav: (o: boolean) => void;
  setCommand: (o: boolean) => void;
  setNotifications: (o: boolean) => void;
}

const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      mode: prefersDark ? 'dark' : 'light',
      sidebarCollapsed: false,
      mobileNavOpen: false,
      commandOpen: false,
      notificationsOpen: false,
      toggleMode: () => set((s) => ({ mode: s.mode === 'light' ? 'dark' : 'light' })),
      setMode: (mode) => set({ mode }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setMobileNav: (mobileNavOpen) => set({ mobileNavOpen }),
      setCommand: (commandOpen) => set({ commandOpen }),
      setNotifications: (notificationsOpen) => set({ notificationsOpen }),
    }),
    { name: 'khodny-admin-ui', partialize: (s) => ({ mode: s.mode, sidebarCollapsed: s.sidebarCollapsed }) },
  ),
);
