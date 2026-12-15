import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: 'web',
  base: './',
  publicDir: false,
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  server: { fs: { allow: [resolve(__dirname)] } },
  test: { root: __dirname, include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
} as any);
