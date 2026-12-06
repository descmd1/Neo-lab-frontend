import { defineConfig, devices } from '@playwright/test';

/**
 * E2E (FE-21). Runs against the STATIC builds, not the dev server:
 *  - demo:       ./out-demo (in-browser mock backend)  → `npm run build:demo` first
 *  - production: ./out      (http mode, no mock)       → `npm run build` first
 * Mobile Chromium emulation. This is NOT device testing (that stays an external check).
 * Browser: Playwright's bundled Chromium by default (CI). Set PW_CHANNEL=msedge or chrome to use an installed
 * Chromium-based browser instead (used locally when the Playwright browser download is unavailable).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Pixel 5'], channel: process.env.PW_CHANNEL || undefined, trace: 'retain-on-failure' },
  projects: [
    { name: 'demo', testMatch: /.*\.demo\.spec\.ts/, use: { baseURL: 'http://localhost:4173' } },
    { name: 'production', testMatch: /.*\.prod\.spec\.ts/, use: { baseURL: 'http://localhost:4174' } },
  ],
  webServer: [
    // E2E_DEMO_DIR lets the same specs run against another demo build (e.g. a before-fix build for evidence).
    { command: `node scripts/serve-static.mjs ${process.env.E2E_DEMO_DIR || 'out-demo'} 4173`, url: 'http://localhost:4173', reuseExistingServer: !process.env.CI },
    { command: 'node scripts/serve-static.mjs out 4174', url: 'http://localhost:4174', reuseExistingServer: !process.env.CI },
  ],
});
