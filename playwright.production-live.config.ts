import { defineConfig } from '@playwright/test';

/**
 * Production-only browser smokes. These tests intentionally have no local
 * webServer or E2E transport injection: they must traverse the deployed app
 * and its real signaling / Cloudflare delivery path.
 */
export default defineConfig({
  testDir: './e2e/production-live',
  timeout: 300_000,
  expect: { timeout: 60_000 },
  forbidOnly: Boolean(process.env.CI),
  // A passing network fault or a deployment in progress must not fail the weekly
  // run by itself. The workflow step has room for exactly this one retry.
  retries: 1,
  workers: 1,
  use: {
    baseURL: 'https://musixquare.com',
    headless: true,
    launchOptions: {
      args: ['--autoplay-policy=no-user-gesture-required'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
});
