import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    minWorkers: 1,
    maxWorkers: 1,
    fileParallelism: false,
  },
});
