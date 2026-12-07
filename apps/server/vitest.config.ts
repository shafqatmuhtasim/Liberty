import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/__tests__/**/*.test.ts'],
    globalSetup: ['./src/__tests__/pg18.global.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
