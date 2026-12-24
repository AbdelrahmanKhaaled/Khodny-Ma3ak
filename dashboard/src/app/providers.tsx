import { useEffect, useMemo, type ReactNode } from 'react';
import createCache from '@emotion/cache';
import { CacheProvider } from '@emotion/react';
import rtlPlugin from 'stylis-plugin-rtl';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { createAppTheme } from '@/theme/muiTheme';
import { useUiStore } from '@/store/uiStore';
import { ServiceError } from '@/services/contracts';

/** Emotion cache with the RTL stylis plugin so MUI's physical styles are flipped for Arabic (vendor prefixing is unnecessary for supported evergreen browsers). */
const rtlCache = createCache({ key: 'kh', stylisPlugins: [rtlPlugin], prepend: false });

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => !(err instanceof ServiceError && ['not_found', 'forbidden', 'validation'].includes(err.code)) && count < 1,
    },
  },
});

export function AppProviders({ children }: { children: ReactNode }) {
  const mode = useUiStore((s) => s.mode);
  const theme = useMemo(() => createAppTheme(mode), [mode]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.setAttribute('dir', 'rtl');
    root.setAttribute('lang', 'ar');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'dark' ? '#08131E' : '#12304A');
  }, [mode]);

  return (
    <CacheProvider value={rtlCache}>
      <ThemeProvider theme={theme}>
        <CssBaseline enableColorScheme />
        <QueryClientProvider client={queryClient}>
          <MotionConfig reducedMotion="user">{children}</MotionConfig>
        </QueryClientProvider>
      </ThemeProvider>
    </CacheProvider>
  );
}
