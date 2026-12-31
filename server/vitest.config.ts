import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    pool: 'forks',
    maxWorkers: 2,
    isolate: true,
    testTimeout: 30000,
    include: ['server/test/**/*.test.ts'],
  },
});
