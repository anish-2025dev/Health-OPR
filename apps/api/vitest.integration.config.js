import { defineConfig } from 'vitest/config';

// Integration tests: need PostgreSQL (`make up`). They create and migrate a separate test database.
export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.js'],
    globalSetup: ['tests/integration/global-setup.js'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage/integration',
      // Floors a little below the measured level (2026-11-21: lines 81%, branches 68%) so coverage
      // cannot quietly drop. Raise them as tests are added.
      thresholds: { lines: 78, statements: 75, functions: 78, branches: 64 },
    },
  },
});
