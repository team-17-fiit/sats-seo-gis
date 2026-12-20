// Smoke test nasadeného webu (T5-11): vlastná podkladová mapa bez požiadaviek mimo webu.
//
// CI (quality-gate, Lighthouse) beží bez NEXT_PUBLIC_BASEMAP, takže vidí len záložnú mapu OpenFreeMap.
// Vlastný štýl, písma, ikony a dlaždice (T4-01, T4-02, T4-08) sa naozaj stretnú až na produkcii – tu.
// Dôležité: keď sa vlastný štýl nestiahne, mapa sa NEROZBIJE, ale ticho prepne na OpenFreeMap
// (maplibreAdapter.ts, defaultStyle). Práve to by si nikto nevšimol – test preto zakazuje akúkoľvek
// požiadavku mimo našej domény a vyžaduje každý súbor vlastnej mapy.
//
// Spúšťa sa po workflow Deploy (deploy.yml, job smoke) alebo ručne: npm run test:deployed
import { test, expect } from '@playwright/test';

const PAGES = [
  { name: 'úvodná stránka (SK)', path: '', lang: 'sk' },
  { name: 'stránka miesta (SK)', path: 'miesta/devin/', lang: 'sk' },
  { name: 'stránka miesta (EN)', path: 'en/places/devin/', lang: 'en' },
];

/** Súbory vlastnej mapy, ktoré musí mapa stiahnuť (cesta za podcestou webu). */
function expectedFiles(lang) {
  return [
    { what: `štýl /map/style-${lang}.json`, re: new RegExp(`/map/style-${lang}\\.json$`) },
    { what: 'písma /map/fonts/…pbf', re: /\/map\/fonts\/[^/]+\/\d+-\d+\.pbf$/ },
    { what: 'ikony /map/sprites/light', re: /\/map\/sprites\/light(@2x)?\.(json|png)$/ },
    { what: 'podkladová mapa /tiles/basemap.pmtiles', re: /\/tiles\/basemap\.pmtiles$/ },
    { what: 'naše dlaždice /tiles/sats.pmtiles', re: /\/tiles\/sats\.pmtiles$/ },
  ];
}

/** Zbiera požiadavky stránky: mimo domény, neúspešné, úspešné (cesty) a chyby v konzole. */
function watch(page, origin) {
  const log = { foreign: [], failed: [], ok: [], consoleErrors: [] };
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== origin) log.foreign.push(url);
  });
  page.on('response', (res) => {
    const path = new URL(res.url()).pathname;
    if (res.status() >= 400) log.failed.push(`${res.status()} ${path}`);
    else log.ok.push(path);
  });
  page.on('requestfailed', (req) => {
    // zrušené požiadavky (MapLibre zruší dlaždice mimo pohľadu) nie sú chyba
    if (!/ERR_ABORTED/.test(req.failure()?.errorText ?? '')) log.failed.push(`${req.failure()?.errorText} ${req.url()}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => log.consoleErrors.push(String(err)));
  return log;
}

for (const p of PAGES) {
  test(`${p.name}: mapa z vlastných súborov, nič mimo webu, bez chýb v konzole`, async ({ page, baseURL }) => {
    const log = watch(page, new URL(baseURL).origin);

    await page.goto(p.path);
    await page.locator('#load-map').click();
    await expect(page.locator('#map[data-ready="true"][data-adapter="maplibre"]')).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('#map canvas')).toBeVisible();

    // Mapa je pripravená po načítaní štýlu; dlaždice, písma a ikony dobiehajú – počkáme na všetky.
    for (const f of expectedFiles(p.lang)) {
      await expect
        .poll(() => log.ok.some((path) => f.re.test(path)), { message: `mapa nestiahla ${f.what}`, timeout: 20_000 })
        .toBe(true);
    }
    // chvíľa na dokreslenie (neskoré dlaždice, popisy), aby sa zachytili aj ich chyby
    await page.waitForTimeout(2_000);

    expect(log.foreign, 'požiadavky mimo našej domény (napr. OpenFreeMap)').toEqual([]);
    expect(log.failed, 'neúspešné požiadavky').toEqual([]);
    expect(log.consoleErrors, 'chyby v konzole').toEqual([]);
  });
}

// Kontrola kontroly: keď vlastný štýl chýba, mapa ticho prepne na OpenFreeMap – test to musí vidieť.
// (Požiadavky na OpenFreeMap sa zrušia, aby test nezávisel od cudzieho servera; zachytí sa samotný pokus.)
test.describe('kontrola kontroly', () => {
  // service worker by požiadavku na štýl obslúžil sám a page.route by ju nevidel
  test.use({ serviceWorkers: 'block' });

  test('bez vlastného štýlu test zachytí požiadavku na OpenFreeMap', async ({ page, baseURL }) => {
    const log = watch(page, new URL(baseURL).origin);
    await page.route(/\/map\/style-sk\.json$/, (route) => route.fulfill({ status: 404, body: '' }));
    await page.route(/openfreemap\.org/, (route) => route.abort());

    await page.goto('');
    await page.locator('#load-map').click();
    // rovnaká podmienka ako v testoch vyššie (log.foreign musí byť prázdny) tu zlyhá
    await expect.poll(() => log.foreign.some((u) => u.includes('openfreemap.org')), { timeout: 20_000 }).toBe(true);
  });
});
