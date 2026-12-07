import { defineConfig } from '@playwright/test';
import { config } from 'dotenv';
config({ path: '.env.local', quiet: true });
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  expect: { timeout: 15000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    channel: process.env.E2E_BROWSER_CHANNEL ?? 'msedge',
    headless: true,
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1',
        url: 'http://localhost:3000',
        reuseExistingServer: true,
        timeout: 120000,
      },
});
