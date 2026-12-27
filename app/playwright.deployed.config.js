// =============================================================================
// Playwright – smoke test nasadeného webu (T5-11)
// -----------------------------------------------------------------------------
// Na rozdiel od playwright.config.js nespúšťa lokálny server: testuje web na adrese SITE_URL
// (produkcia po workflow Deploy). Spustenie:
//   SITE_URL=https://team-17-fiit.github.io/sats-seo-gis/ npm run test:deployed
// =============================================================================
import { defineConfig, devices } from '@playwright/test';

const site = process.env.SITE_URL || 'https://team-17-fiit.github.io/sats-seo-gis/';

export default defineConfig({
  testDir: './tests-deployed',
  // GitHub Pages môže pár sekúnd po nasadení ešte vracať starú verziu z CDN – preto opakovanie.
  retries: 2,
  timeout: 60_000,
  reporter: process.env.CI ? [['html', { open: 'never', outputFolder: 'playwright-report-deployed' }], ['list']] : 'list',
  // lomka na konci, aby relatívne adresy (page.goto('miesta/devin/')) zachovali podcestu /sats-seo-gis
  use: { baseURL: site.endsWith('/') ? site : `${site}/` },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
});
