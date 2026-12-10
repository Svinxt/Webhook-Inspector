import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const server = 'http://localhost:3000';

export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    // The CSP only allows fonts from our own origin, so never inline them.
    assetsInlineLimit: 0,
  },
  server: {
    proxy: { '^/api/': server, '^/h/': server },
  },
  test: { root: '.', include: ['test/**/*.test.ts'] },
});
