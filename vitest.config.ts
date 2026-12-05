import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'packages/*/tests/**/*.test.ts',
      'apps/desktop/tests/unit/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', 'apps/desktop/tests/e2e/**'],
    testTimeout: 20000,
  },
});
