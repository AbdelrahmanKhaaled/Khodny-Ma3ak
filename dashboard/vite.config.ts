import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import type { Connect, Plugin } from 'vite';

/**
 * Confidential client material lives in /references. Vite serves any file under the project root in dev,
 * and fs.deny does not cover root-relative URLs, so block those paths explicitly (dev + preview).
 */
const blockReferences = (): Plugin => {
  const guard: Connect.NextHandleFunction = (req, res, next) => {
    const url = decodeURIComponent((req.url ?? '').split('?')[0]).toLowerCase();
    if (/(^|\/)references(\/|$)/.test(url) || url.includes('/@fs/') && url.includes('/references/')) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    next();
  };
  return { name: 'block-confidential-references', configureServer: (s) => { s.middlewares.use(guard); }, configurePreviewServer: (s) => { s.middlewares.use(guard); } };
};

// Confidential references live in /references (outside /public and /src) and are never bundled.
export default defineConfig({
  plugins: [blockReferences(), react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, fs: { deny: ['references/**', '../references/**', '**/references/**'] } },
  preview: { port: 4173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('recharts') || id.includes('d3-') || id.includes('victory')) return 'charts';
          if (id.includes('@mui') || id.includes('@emotion')) return 'mui';
          if (id.includes('motion')) return 'motion';
          if (id.includes('react-router') || id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'react';
          return 'vendor';
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
