import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In `npm run dev`, /api and local file storage are proxied to the local server (`npm run serve`, port 8787).
// Link previews point at the live domain. Set SITE_URL to override (a custom domain later).
const SITE = (process.env.SITE_URL || 'https://the-sax-trap-portal.netlify.app').replace(/\/$/, '');
const siteUrl = { name: 'site-url', transformIndexHtml: (html: string) => html.replace(/__SITE__/g, SITE) };

export default defineConfig({
  plugins: [react(), siteUrl],
  server: { proxy: { '/api': 'http://localhost:8787', '/local-storage': 'http://localhost:8787' } },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (/node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'react';
          return undefined;
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 60000, hookTimeout: 60000 },
} as any);
