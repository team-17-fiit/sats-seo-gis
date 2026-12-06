// =============================================================================
// Service worker, offline stránka a navštívené stránky offline (T4-06, T4-07 / S4-3, K11, ADR-0002).
// -----------------------------------------------------------------------------
// - SW sa zaregistruje až po načítaní stránky a prevezme ju (clients.claim),
// - bez pripojenia: stránka, ktorá nie je v cache, ukáže offline stránku (adresa ostane),
//   bez chýb v konzole a s funkčnými štýlmi (CSS je v precache),
// - po obnovení pripojenia sa stránka načíta normálne,
// - navštívené stránky (aj tá, kde sa SW zaregistroval) a geometrie trás fungujú bez pripojenia (T4-07),
// - .pmtiles (vlastné dlaždice) SW nespracúva – ostávajú na T4-08,
// - statické súbory z _next/static obsluhuje SW (cache-first).
// Unit testy logiky SW (aj s podcestou GitHub Pages): scripts/build-sw.test.mjs.
// =============================================================================
import { test, expect } from '@playwright/test';

/** Otvorí stránku a počká, kým ju SW naozaj ovláda (prvá návšteva: register -> install -> claim). */
async function openControlled(page, url = '/') {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 15000 });
}

/** Chyby v konzole a JS výnimky počas testu. */
function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`JS výnimka: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  return errors;
}

test.skip(({ browserName }) => browserName === 'webkit', 'WebKit v Playwright nepodporuje offline režim so service workerom');

test('SW sa zaregistruje na celý web a prevezme stránku', async ({ page }) => {
  await openControlled(page);
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, script: reg.active?.scriptURL, preload: (await reg.navigationPreload?.getState())?.enabled };
  });
  expect(new URL(sw.scope).pathname).toBe('/');
  expect(new URL(sw.script).pathname).toBe('/sw.js');
  expect(sw.preload, 'navigation preload je zapnutý (navigácia sa SW nespomalí)').toBe(true);
});

for (const [name, url, h1] of [
  ['SK trasa', '/trasy/cesta-marie/', 'Ste offline'],
  ['EN miesto', '/en/places/devin/', 'Ste offline'],
]) {
  test(`bez pripojenia: ${name} ukáže offline stránku bez chýb`, async ({ page, context }) => {
    await openControlled(page);
    const errors = collectErrors(page);
    await context.setOffline(true);
    await page.goto(url);
    await expect(page.locator('h1')).toHaveText(h1);
    await expect(page).toHaveTitle(/Ste offline/);
    expect(new URL(page.url()).pathname, 'adresa ostane tá, ktorú návštevník otváral').toBe(url);
    // štýly z precache: nadpis má farbu a písmo z globals.css, nie predvolené z prehliadača
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.top')).maxWidth)).not.toBe('none');
    // "Skúsiť znova" vedie na tú istú adresu
    expect(await page.getByRole('link', { name: /Skúsiť znova/ }).evaluate((a) => new URL(a.href).pathname)).toBe(url);
    await page.waitForTimeout(500); // prípadné oneskorené chyby (hydratácia, chýbajúci JS)
    expect(errors).toEqual([]);
  });
}

test('bez pripojenia: klik na odkaz (navigácia v Next.js) skončí na offline stránke', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  await page.locator('a[href="/trasy/"]').first().click();
  await expect(page.locator('h1')).toHaveText('Ste offline');
  expect(new URL(page.url()).pathname).toBe('/trasy/');
});

// ----------------------------------------------------------------------------- T4-07: navštívené stránky

test('stránka, kde návštevník prišiel (napr. z Google), funguje aj bez pripojenia', async ({ page, context }) => {
  await openControlled(page, '/trasy/cesta-marie/');
  // SW ju po aktivácii uloží na pozadí – počkáme, kým je v cache
  await page.waitForFunction(async () => !!(await caches.match(location.href, { cacheName: 'sats-pages' })));
  const h1 = await page.locator('h1').textContent();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('h1')).toHaveText(h1 ?? '');
  await expect(page.locator('h1')).not.toHaveText('Ste offline');
});

test('bez pripojenia: navštívená stránka sa ukáže aj po kliknutí na odkaz, nenavštívená je offline stránka', async ({ page, context }) => {
  await openControlled(page);
  await page.goto('/trasy/', { waitUntil: 'load' }); // navštívená online -> uloží sa
  const h1 = await page.locator('h1').textContent();
  await page.goto('/', { waitUntil: 'load' });
  const errors = collectErrors(page);
  await context.setOffline(true);
  await page.locator('a[href="/trasy/"]').first().click();
  await page.waitForURL((url) => url.pathname === '/trasy/');
  await expect(page.locator('h1')).toHaveText(h1 ?? '');
  await page.goto('/vrcholy/rysy/');
  await expect(page.locator('h1')).toHaveText('Ste offline');
  expect(errors.filter((e) => !e.includes('Failed to fetch') && !e.includes('ERR_INTERNET_DISCONNECTED'))).toEqual([]);
});

test('geometria trasy (/geo/…json) otvorená online je dostupná aj bez pripojenia', async ({ page, context }) => {
  await openControlled(page);
  const load = () => page.evaluate(async () => {
    const res = await fetch('/geo/trasy/cesta-marie.json');
    return { ok: res.ok, type: (await res.json()).type };
  });
  const online = await load();
  expect(online.ok).toBe(true);
  await context.setOffline(true);
  expect(await load()).toEqual(online);
  // geometria, ktorú návštevník neotvoril, offline nie je – fetch zlyhá ako bez SW
  expect(await page.evaluate(() => fetch('/geo/trasy/hlavna-os.json').then(() => 'ok', () => 'chyba'))).toBe('chyba');
});

test('po obnovení pripojenia sa stránka načíta normálne', async ({ page, context }) => {
  await openControlled(page);
  await context.setOffline(true);
  await page.goto('/trasy/');
  await expect(page.locator('h1')).toHaveText('Ste offline');
  await context.setOffline(false);
  await page.getByRole('link', { name: /Skúsiť znova/ }).click();
  await expect(page.locator('h1')).not.toHaveText('Ste offline');
  expect(new URL(page.url()).pathname).toBe('/trasy/');
});

test('neexistujúca stránka online ostane 404 (SW chyby servera neprekrýva)', async ({ page }) => {
  await openControlled(page);
  const res = await page.goto('/neexistuje-sw/');
  expect(res?.status()).toBe(404);
});

test('.pmtiles SW nespracúva – požiadavka s Range ide priamo na sieť (T4-08)', async ({ page }) => {
  await openControlled(page);
  const resPromise = page.waitForResponse((r) => r.url().endsWith('.pmtiles'));
  await page.evaluate(() => fetch('/tiles/sats.pmtiles', { headers: { Range: 'bytes=0-16383' } }).catch(() => {}));
  const res = await resPromise;
  expect(res.fromServiceWorker()).toBe(false);
  expect(await page.evaluate(async () => (await caches.keys()).includes('sats-tiles-v1'))).toBe(false);
});

test('statické súbory (_next/static) obsluhuje SW (cache-first)', async ({ page }) => {
  await openControlled(page, '/trasy/');
  await page.reload({ waitUntil: 'load' }); // prvé načítanie pod SW: uloží súbory, ktoré ešte nemá
  const fromSw = [];
  page.on('response', (r) => { if (r.url().includes('/_next/static/')) fromSw.push(r.fromServiceWorker()); });
  await page.goto('/miesta/devin/', { waitUntil: 'load' });
  expect(fromSw.length).toBeGreaterThan(0);
  expect(fromSw.every(Boolean), 'každý JS/CSS súbor z _next/static išiel cez SW').toBe(true);
});
