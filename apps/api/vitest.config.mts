import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/api',
  resolve: {
    alias: {
      '@org/shared': resolve(import.meta.dirname, '../../packages/shared/src/index.ts'),
      '@org/db': resolve(import.meta.dirname, '../../packages/db/src/index.ts'),
    },
  },
  test: {
    name: '@org/api',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}', '../../packages/shared/src/**/*.spec.ts'],
    passWithNoTests: true,
    reporters: ['default'],
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
    },
  },
}));
