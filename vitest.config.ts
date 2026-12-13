import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.{ts,tsx}',
      'apps/*/src/**/*.test.{ts,tsx}',
      'fixtures/src/**/*.test.ts',
      'design/mockups/tools/**/*.test.ts',
    ],
    environment: 'node',
  },
});
