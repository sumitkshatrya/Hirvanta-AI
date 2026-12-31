import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    pool: 'forks',
    fileParallelism: false,
    isolate: true,
    testTimeout: 30000,
    include: ['workers/test/**/*.test.ts', 'test/**/*.test.ts'],
  },
});
