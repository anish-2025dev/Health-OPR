import { defineConfig, devices } from '@playwright/test';
import { apiEnv } from './env.js';

/**
 * End-to-end browser tests of the critical journeys (P6, T-5): the real API, the staff web app and the
 * patient website against a throwaway database seeded by e2e/seed.js. Run with `npm run e2e`.
 */
const ci = Boolean(process.env.CI);
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: ci ? 1 : 0,
  timeout: 60_000,
  reporter: ci ? [['list'], ['html', { open: 'never', outputFolder: 'report' }]] : 'list',
  use: {
    trace: 'off',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'node apps/api/src/server.js',
      cwd: '..',
      env: { ...process.env, ...apiEnv },
      url: 'http://localhost:4000/api/v1/health/ready',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npx vite --port 5173 --strictPort',
      cwd: '../apps/web',
      url: 'http://localhost:5173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npx vite --mode patient --port 5174 --strictPort',
      cwd: '../apps/web',
      url: 'http://localhost:5174',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
