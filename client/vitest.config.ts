import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'node',
    pool: 'forks',
    fileParallelism: false,
    isolate: true,
    include: ['client/test/**/*.test.ts', 'client/test/**/*.test.tsx'],
  },
});
