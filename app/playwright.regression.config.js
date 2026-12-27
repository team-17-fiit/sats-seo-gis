// =============================================================================
// Playwright – regresný beh na nasadenom webe (T5-10)
// -----------------------------------------------------------------------------
// Testuje web na adrese SITE_URL (bez lokálneho servera), desktop aj mobil.
//   SITE_URL=https://team-17-fiit.github.io/sats-seo-gis/ npx playwright test -c playwright.regression.config.js
// =============================================================================
import { defineConfig, devices } from '@playwright/test';

const site = process.env.SITE_URL || 'https://team-17-fiit.github.io/sats-seo-gis/';

export default defineConfig({
  testDir: './tests-regression',
  timeout: 90_000,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/regression.json' }]],
  use: { baseURL: site.endsWith('/') ? site : `${site}/` },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
