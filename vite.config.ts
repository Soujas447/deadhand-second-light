import { defineConfig } from 'vite';

const sha = (process.env.GITHUB_SHA ?? 'local').slice(0, 7);

export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(`${sha} ${new Date().toISOString().slice(0, 16)}Z`) },
  build: { target: 'es2022', chunkSizeWarningLimit: 900, sourcemap: false },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as never);
