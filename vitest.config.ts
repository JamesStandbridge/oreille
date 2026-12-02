import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**/*.ts'],
      reporter: ['text-summary', 'text'],
      // packages/core is pure and must stay fully covered (CLAUDE.md).
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
  },
});
