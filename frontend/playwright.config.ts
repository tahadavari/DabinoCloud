import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e', fullyParallel: false, workers: 1,
  use: { baseURL: process.env.DESK_BASE_URL ?? 'http://localhost:8088', browserName: 'chromium', channel: process.env.DESK_BROWSER_CHANNEL },
  timeout: 45000,
});
