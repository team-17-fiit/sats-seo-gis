// Regresný beh na nasadenom webe (T5-10, S5-x): hlavné stránky a funkcie po zlúčení opráv, SK aj EN,
// desktop aj mobil (projekty v playwright.regression.config.js). Dopĺňa E2E nad lokálnym buildom
// (app/tests/) tým, čo vidí len produkcia: skutočná podcesta, vlastná podkladová mapa, dlaždice,
// service worker a CDN GitHub Pages. Výsledok: docs/audits/2026-12-20-regression.md.
//
//   SITE_URL=https://team-17-fiit.github.io/sats-seo-gis/ npx playwright test -c playwright.regression.config.js
import { test, expect } from '@playwright/test';

/** Sleduje chyby stránky: chyby v konzole, neúspešné požiadavky a požiadavky mimo našej domény. */
function watch(page, baseURL) {
  const origin = new URL(baseURL).origin;
  const log = { console: [], failed: [], foreign: [] };
  page.on('console', (m) => m.type() === 'error' && log.console.push(m.text()));
  page.on('pageerror', (e) => log.console.push(String(e)));
  page.on('response', (r) => r.status() >= 400 && log.failed.push(`${r.status()} ${new URL(r.url()).pathname}`));
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== origin) log.foreign.push(u);
  });
  return log;
}

function expectClean(log, allowFailed = []) {
  expect(log.console, 'chyby v konzole').toEqual([]);
  expect(log.failed.filter((f) => !allowFailed.some((a) => f.includes(a))), 'neúspešné požiadavky').toEqual([]);
  expect(log.foreign, 'požiadavky mimo našej domény').toEqual([]);
}

/** Šírka obsahu nepresahuje okno (mobil 412 px – vodorovné posúvanie = chyba rozloženia). */
async function expectNoOverflow(page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, 'obsah je širší ako okno').toBeLessThanOrEqual(1);
}

// ---------------------------------------------------------------------------------------------------
// R1 – všetky stránky zo sitemap
test('R1 všetky stránky zo sitemap: 200, H1, bez chýb, bez cudzích požiadaviek, bez pretečenia', async ({ page, request, baseURL }) => {
  test.setTimeout(600_000);
  const xml = await (await request.get('sitemap.xml')).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(urls.length).toBeGreaterThan(50);
  const problems = [];
  for (const url of urls) {
    const log = watch(page, baseURL);
    const res = await page.goto(url, { waitUntil: 'load' });
    const h1 = await page.locator('h1').count();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await page.waitForTimeout(150);
    const issues = [];
    if (res?.status() !== 200) issues.push(`HTTP ${res?.status()}`);
    if (h1 !== 1) issues.push(`H1: ${h1}`);
    if (over > 1) issues.push(`pretečenie ${over}px`);
    if (log.console.length) issues.push(`konzola: ${log.console.join(' | ').slice(0, 200)}`);
    if (log.failed.length) issues.push(`zlyhané: ${log.failed.join(', ')}`);
    if (log.foreign.length) issues.push(`cudzie: ${log.foreign.join(', ')}`);
    if (issues.length) problems.push(`${new URL(url).pathname}: ${issues.join('; ')}`);
    page.removeAllListeners();
  }
  console.log(`R1: ${urls.length} stránok, problémov: ${problems.length}`);
  expect(problems).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------
// R2 – úvodná stránka a mapa (SK, EN)
for (const [lang, path, peaks] of [['SK', '', 'Vrcholy'], ['EN', 'en/', 'Peaks']]) {
  test(`R2 ${lang} úvod: interaktívna mapa, prepínač vrstvy, jazyk`, async ({ page, baseURL }) => {
    const log = watch(page, baseURL);
    await page.goto(path);
    await expectNoOverflow(page);
    await page.locator('#load-map').click();
    await expect(page.locator('#map[data-ready="true"][data-adapter="maplibre"]')).toBeAttached({ timeout: 30_000 });
    const toggle = page.getByLabel(peaks, { exact: true });
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await expect(page).toHaveURL(/[?&]/);
    await toggle.check();
    // prepínač jazyka vedie na tú istú stránku v druhom jazyku
    const other = page.locator('a[hreflang]').first();
    const href = await other.getAttribute('href');
    expect(href).toMatch(lang === 'SK' ? /\/en\/$/ : /\/sats-seo-gis\/$|^\/$/);
    expectClean(log);
  });
}

// ---------------------------------------------------------------------------------------------------
// R3 – trasy: zoznam -> detail -> plánovač zo zastávok trasy
for (const [lang, list, plan] of [['SK', 'trasy/', 'Naplánovať výlet z tejto trasy'], ['EN', 'en/trails/', /Plan a trip/]]) {
  test(`R3 ${lang} trasy: zoznam, detail s mapou, plánovač zo zastávok`, async ({ page, baseURL }) => {
    const log = watch(page, baseURL);
    await page.goto(list);
    const links = page.locator('main a[href*="/tras"], main a[href*="/trails/"]');
    expect(await links.count()).toBeGreaterThanOrEqual(7);
    await links.first().click();
    await expect(page.locator('h1')).toBeVisible();
    await expectNoOverflow(page);
    await page.locator('#load-map').click();
    await expect(page.locator('#map[data-ready="true"]')).toBeAttached({ timeout: 30_000 });
    await page.getByRole('link', { name: plan }).click();
    await expect(page).toHaveURL(/[?&]i=[^&]+,/);
    await expect(page.locator('.itinerary-row').first()).toBeVisible();
    expectClean(log);
  });
}

// ---------------------------------------------------------------------------------------------------
// R4 – plánovač: pridať, posunúť, otočiť smer, profil, zdieľať (SK)
test('R4 SK plánovač: pridať miesto, posun, otočenie, bicykel, odkaz po obnovení', async ({ page, baseURL }) => {
  const log = watch(page, baseURL);
  await page.goto('itinerar/?i=devin,bojnicky-zamok');
  await expect(page.locator('.itinerary-row')).toHaveCount(2);
  await page.getByRole('button', { name: /^Nižšie: Devín/ }).click();
  await expect(page).toHaveURL(/i=bojnicky-zamok,devin/);
  await page.getByRole('button', { name: 'Otočiť smer' }).click();
  await expect(page).toHaveURL(/i=devin,bojnicky-zamok/);
  await page.getByRole('radio', { name: 'Na bicykli' }).check();
  await expect(page).toHaveURL(/[?&]p=bike/);
  const select = page.getByLabel('Miesto');
  await select.selectOption('banska-stiavnica'); // miesto, ktoré v itinerári ešte nie je
  await page.getByRole('button', { name: 'Pridať miesto', exact: true }).click();
  await expect(page.locator('.itinerary-row')).toHaveCount(3);
  const url = page.url();
  await page.reload();
  expect(page.url()).toBe(url);
  await expect(page.locator('.itinerary-row')).toHaveCount(3);
  await expect(page.getByRole('radio', { name: 'Na bicykli' })).toBeChecked();
  await expectNoOverflow(page);
  expectClean(log);
});

// ---------------------------------------------------------------------------------------------------
// R5 – miesto: príbeh, V okolí, mapa okolia (SK, EN)
for (const [lang, path, info] of [['SK', 'miesta/devin/', 'Informácie'], ['EN', 'en/places/devin/', 'Information']]) {
  test(`R5 ${lang} miesto: záložky, V okolí s odkazmi, mapa okolia`, async ({ page, baseURL }) => {
    const log = watch(page, baseURL);
    await page.goto(path);
    await expect(page.getByRole('radiogroup')).toBeVisible();
    await expect(page.getByText(info, { exact: true }).first()).toBeVisible();
    const nearby = page.locator('section', { has: page.getByRole('heading', { name: /V okolí|Nearby/ }) });
    await expect(nearby.locator('a').first()).toBeVisible();
    await page.locator('#load-map').click();
    await expect(page.locator('#map[data-ready="true"]')).toBeAttached({ timeout: 30_000 });
    await expectNoOverflow(page);
    expectClean(log);
  });
}

// ---------------------------------------------------------------------------------------------------
// R6 – moje miesta na mape (len desktop: bublina; mobil má vlastný formulár a overuje ho E2E)
test('R6 SK moje miesta: pridať na mapu, uložiť, ostane po obnovení', async ({ page, baseURL, isMobile }) => {
  test.skip(isMobile, 'na mobile overené v E2E (my-places.spec.js, úzke okno)');
  const log = watch(page, baseURL);
  await page.goto('');
  await page.locator('#load-map').click();
  await expect(page.locator('#map[data-ready="true"][data-adapter="maplibre"]')).toBeAttached({ timeout: 30_000 });
  await page.locator('#map .my-places-tools button').first().click();
  const box = await page.locator('#map').boundingBox();
  await page.locator('#map').click({ position: { x: box.width * 0.3, y: box.height * 0.72 } });
  await page.getByLabel('Názov miesta').fill('Regresia T5-10');
  await page.getByRole('button', { name: 'Uložiť' }).click();
  await expect(page.locator('#my-places')).toContainText('Regresia T5-10');
  await page.reload();
  await page.locator('#load-map').click();
  await expect(page.locator('#my-places')).toContainText('Regresia T5-10', { timeout: 30_000 });
  expectClean(log);
});

// R6m – moje miesta na mobile: E2E (my-places-share.spec.js) ich uloženie a zdieľanie na mobile neoveruje
test('R6m SK moje miesta na mobile: pridať (formulár pod mapou), ostane po obnovení, odkaz s miestami', async ({ page, browser, baseURL, isMobile }) => {
  test.skip(!isMobile, 'desktop overuje R6');
  const log = watch(page, baseURL);
  await page.goto('miesta/devin/');
  await page.locator('#load-map').click();
  await expect(page.locator('#map[data-ready="true"][data-adapter="maplibre"]')).toBeAttached({ timeout: 30_000 });
  await page.locator('#map .my-places-tools button').first().click();
  await page.getByRole('button', { name: 'Pridať sem' }).click();
  const form = page.locator('#my-places #my-place-form');
  await form.getByLabel('Názov miesta').fill('Regresia mobil');
  await form.getByRole('button', { name: 'Uložiť' }).click();
  await expect(page.locator('#my-places-list li')).toHaveText(/Regresia mobil/);
  await expectNoOverflow(page);
  await page.reload();
  await page.locator('#load-map').click();
  await expect(page.locator('#my-places-list li')).toHaveText(/Regresia mobil/, { timeout: 30_000 });
  // odkaz s miestami (T5-16) otvorený na mobile v čistom prehliadači pridá miesta a vyčistí adresu
  const ctx = await browser.newContext({ ...test.info().project.use });
  const other = await ctx.newPage();
  await other.goto('?m=48.14382,17.10674,Hrad%20Dev%C3%ADn&m=48.73,19.15,Chata%2C%20pod%20lesom');
  await expect(other.locator('#my-places-list li')).toHaveCount(2, { timeout: 30_000 });
  await expect(other).toHaveURL((url) => !url.searchParams.has('m'));
  await ctx.close();
  expectClean(log);
});

// ---------------------------------------------------------------------------------------------------
// R7 – 404 a offline
test('R7 neexistujúca stránka vráti 404 so stránkou webu', async ({ page }) => {
  const res = await page.goto('trasy/neexistuje-t5-10/');
  expect(res?.status()).toBe(404);
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('a[href$="/sats-seo-gis/"], a[href="/"]').first()).toBeVisible();
});

test('R8 offline: navštívená stránka sa otvorí bez siete, nenavštívená ukáže offline stránku', async ({ page, context }) => {
  await page.goto('trasy/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // stránka pod kontrolou SW
  await page.goto('miesta/devin/');
  await context.setOffline(true);
  await page.goto('trasy/');
  await expect(page.locator('h1')).toBeVisible();
  await page.goto('miesta/bojnicky-zamok/');
  await expect(page.locator('body')).toContainText(/offline|bez pripojenia|Skúsiť znova/i);
  await context.setOffline(false);
});
