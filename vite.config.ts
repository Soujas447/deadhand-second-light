import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900, sourcemap: false },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as never);
