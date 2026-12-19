import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';

const EMPTY_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8efe8' } }],
};
const KEY = 'sats-seo-gis:my-places';
const SHARED = '/?m=48.14382,17.10674,Hrad%20Dev%C3%ADn&m=48.73,19.15,Chata%2C%20pod%20lesom';

test.skip(({ browserName }) => browserName !== 'chromium', 'WebGL mapa v teste len v Chromiu');
test.skip(({ isMobile }) => isMobile, 'pridávanie myšou overuje desktop');

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) =>
    route.request().url().includes('/styles/')
      ? route.fulfill({ json: EMPTY_STYLE })
      : route.fulfill({ status: 200, contentType: 'application/x-protobuf', body: '' }),
  );
});

async function loadMap(page) {
  await page.locator('#load-map').click();
  await expect(page.locator('#map[data-ready="true"]')).toBeAttached({ timeout: 15000 });
}

async function addPlace(page, name) {
  await page.locator('#map .my-places-tools button').first().click();
  await page.getByRole('button', { name: 'Pridať sem' }).click();
  const input = page.locator('#my-place-form').getByLabel('Názov miesta');
  await input.fill(name);
  await input.press('Enter');
}

test('miesta prežijú obnovenie stránky', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.my-places-saved')).toHaveCount(0);
  await loadMap(page);
  await addPlace(page, 'Chata pod lesom');
  await expect(page.locator('#my-places-list li')).toHaveCount(1);
  await expect(page.locator('#my-places .note')).toContainText('uložené v tomto prehliadači');

  await page.reload();
  await expect(page.locator('#map .my-places-saved')).toHaveText('Moje miesta: 1. Zobrazia sa po načítaní mapy.');
  await expect(page.locator('#map[data-ready]')).toHaveCount(0);
  await loadMap(page);
  await expect(page.locator('#my-places-list li')).toHaveCount(1);
  await expect(page.locator('#my-places-list')).toContainText('Chata pod lesom');
  await expect(page.locator('#map .my-places-tools button').first()).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#map .my-places-saved')).toHaveCount(0);

  await page.getByRole('button', { name: 'Zmazať: Chata pod lesom' }).click();
  await page.reload();
  await expect(page.locator('.my-places-saved')).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
});

test('odkaz s miestami načíta mapu, pridá miesta a vyčistí adresu', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(SHARED);
  await expect(page.locator('#map[data-ready="true"]')).toBeAttached({ timeout: 15000 });
  await expect(page.locator('#my-places-list li')).toHaveCount(2);
  await expect(page.locator('#my-places-list')).toContainText('Hrad Devín');
  await expect(page.locator('#my-places-list')).toContainText('Chata, pod lesom');
  await expect(page.locator('.my-places-notice')).toHaveText('Z odkazu pribudli miesta: 2. Moje miesta: 2.');
  await expect(page).toHaveURL((url) => !url.searchParams.has('m'));
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/$/);
  const stored = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), KEY));
  expect(stored.places.map((p) => p.name)).toEqual(['Hrad Devín', 'Chata, pod lesom']);

  await page.goto(SHARED);
  await expect(page.locator('.my-places-notice')).toHaveText('Miesta z odkazu už medzi svojimi máte.');
  await expect(page.locator('#my-places-list li')).toHaveCount(2);

  const scan = await new AxeBuilder({ page }).include('#my-places').analyze();
  expect(scan.violations.map((v) => v.id)).toEqual([]);
  expect(errors).toEqual([]);
});

test('Zdieľať skopíruje odkaz, ktorý miesta prenesie do iného prehliadača', async ({ page, context, browser, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await loadMap(page);
  await addPlace(page, 'Vyhliadka & lavička');
  await page.locator('#my-places').getByRole('button', { name: 'Zdieľať' }).click();
  await expect(page.locator('#my-places .share-status')).toHaveText('Odkaz je skopírovaný.');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(new RegExp(`^${baseURL}/\\?m=-?\\d+(\\.\\d+)?,-?\\d+(\\.\\d+)?,Vyhliadka%20%26%20lavi%C4%8Dka$`));

  const other = await browser.newContext();
  const fresh = await other.newPage();
  await fresh.route('https://tiles.openfreemap.org/**', (route) =>
    route.request().url().includes('/styles/')
      ? route.fulfill({ json: EMPTY_STYLE })
      : route.fulfill({ status: 200, contentType: 'application/x-protobuf', body: '' }),
  );
  await fresh.goto(link);
  await expect(fresh.locator('#my-places-list li')).toHaveCount(1);
  await expect(fresh.locator('#my-places-list')).toContainText('Vyhliadka & lavička');
  await other.close();
});

test('bez úložiska miesta fungujú a stránka na to upozorní', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await loadMap(page);
  await addPlace(page, 'Bez úložiska');
  await expect(page.locator('#my-places-list li')).toHaveCount(1);
  await expect(page.locator('#my-places .note')).toContainText('nepovolil uloženie');
});

test('anglická stránka: odkaz s miestami', async ({ page }) => {
  await page.goto('/en/?m=48.14382,17.10674,Dev%C3%ADn%20castle');
  await expect(page.locator('#my-places-list li')).toHaveCount(1);
  await expect(page.locator('.my-places-notice')).toHaveText('Places added from the link: 1. My places: 1.');
  await expect(page.locator('#my-places').getByRole('button', { name: 'Share' })).toBeVisible();
});
