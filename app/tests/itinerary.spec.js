// =============================================================================
// Itinerár uložený v odkaze (T4-18, UC-4) – skutočný prehliadač.
// -----------------------------------------------------------------------------
// - zostavenie itinerára klávesnicou (miesto, zastávky celej trasy, posun, odobratie, vymazanie),
// - každá zmena je hneď v adrese (?i=…), odkaz otvorený v novom okne ukáže ten istý itinerár,
// - neznáme miesta z odkazu sa vynechajú a ohlásia, adresa sa opraví,
// - zmeny ohlasuje role="status", fokus sa po odobratí / posune nestratí,
// - Zdieľať skopíruje adresu aj s itinerárom, stránka trasy otvorí plánovač so svojimi zastávkami,
// - axe nad vyplneným itinerárom (prázdny plánovač kontroluje a11y.spec.js zo sitemap).
// Logika (parsovanie, limity, poradie): src/lib/itinerary.test.ts.
// =============================================================================
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa', 'best-practice'];
const DEVIN = 'Devín a sútok Dunaja s Moravou';
const BOJNICE = 'Bojnický zámok a ZOO';
const STIAVNICA = 'Banská Štiavnica';

/** Hlásenie plánovača (na stránke je aj role=status tlačidla Zdieľať). */
const announcer = (page) => page.locator('.itinerary-status');
const stops = (page) => page.locator('#itinerary-stops > li');
const query = (page) => new URL(page.url()).searchParams.get('i');

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

/** Počká na hydratáciu – kým nie je plánovač pripravený, tlačidlá sú vypnuté. */
async function ready(page, add = 'Pridať miesto') {
  await expect(page.getByRole('button', { name: add, exact: true })).toBeEnabled();
}

test('SK: itinerár zostavený klávesnicou je v adrese a po obnovení stránky ostane', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/itinerar/');
  await ready(page);
  await expect(page.getByText('Itinerár je zatiaľ prázdny.')).toBeVisible();

  // miesto: select + tlačidlo, len klávesnicou
  await page.getByLabel('Miesto').focus();
  await page.getByLabel('Miesto').selectOption('devin');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Pridať miesto', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(announcer(page)).toHaveText(`${DEVIN} je v itinerári (1 miesto).`);
  expect(query(page)).toBe('devin');

  // to isté miesto druhýkrát sa nepridá
  await page.keyboard.press('Enter');
  await expect(announcer(page)).toHaveText(`${DEVIN} už v itinerári je.`);

  // zastávky celej trasy
  await page.getByLabel('Zastávky trasy').selectOption('medvedi-chodnik');
  await page.getByRole('button', { name: 'Pridať zastávky trasy' }).click();
  await expect(announcer(page)).toHaveText('Pridané zastávky trasy: 2. V itinerári je 3 miesta.');
  expect(query(page)).toBe('devin,poloniny-park-tmavej-oblohy,vihorlat-medvedi-chodnik');
  await expect(stops(page)).toHaveCount(3);
  await expect(page.locator('.itinerary-summary')).toContainText(/3 miesta · ≈ \d+ km vzdušnou čiarou/);

  // canonical ostáva čistá adresa bez itinerára
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/itinerar\/$/);

  await page.reload();
  await ready(page);
  await expect(stops(page)).toHaveCount(3);
  await expect(stops(page).first().getByRole('link')).toHaveText(DEVIN);
  expect(errors).toEqual([]);
});

test('EN: zdieľaný odkaz otvorí v novom okne rovnaký itinerár v rovnakom poradí', async ({ browser, baseURL }) => {
  const url = `${baseURL}/en/itinerary/?i=banska-stiavnica,devin,bojnicky-zamok`;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await ready(page, 'Add place');
  await expect(stops(page).getByRole('link')).toHaveText(['Banská Štiavnica', 'Devín castle and Danube confluence', 'Bojnice castle and zoo']);
  // odkazy vedú na anglické stránky miest
  await expect(stops(page).first().getByRole('link')).toHaveAttribute('href', /\/en\/places\/banska-stiavnica\/$/);
  await expect(page.locator('.itinerary-summary')).toContainText(/3 places · ≈ \d+ km as the crow flies/);
  await context.close();
});

test('posun a odobratie klávesnicou: fokus ostane na zastávkach, adresa sleduje poradie', async ({ page }) => {
  await page.goto('/itinerar/?i=devin,bojnicky-zamok,banska-stiavnica');
  await ready(page);

  // prvá zastávka: „Vyššie“ je aria-disabled, ale fokusovateľné, a nič nezmení
  const up = page.getByRole('button', { name: `Vyššie: ${DEVIN}` });
  await expect(up).toHaveAttribute('aria-disabled', 'true');
  await up.focus();
  await page.keyboard.press('Enter');
  expect(query(page)).toBe('devin,bojnicky-zamok,banska-stiavnica');

  // Devín nižšie -> fokus zostane na tom istom tlačidle v novom poradí
  const down = page.getByRole('button', { name: `Nižšie: ${DEVIN}` });
  await down.focus();
  await page.keyboard.press('Enter');
  await expect(announcer(page)).toHaveText(`${DEVIN} je teraz 2. z 3.`);
  await expect(down).toBeFocused();
  expect(query(page)).toBe('bojnicky-zamok,devin,banska-stiavnica');
  await expect(stops(page).getByRole('link')).toHaveText([BOJNICE, DEVIN, STIAVNICA]);

  // odobratie -> fokus prejde na „Odobrať“ nasledujúcej zastávky
  await page.getByRole('button', { name: `Odobrať: ${DEVIN}` }).focus();
  await page.keyboard.press('Enter');
  await expect(announcer(page)).toHaveText(`${DEVIN} je odobraté z itinerára (zostáva 2 miesta).`);
  await expect(page.getByRole('button', { name: `Odobrať: ${STIAVNICA}` })).toBeFocused();
  expect(query(page)).toBe('bojnicky-zamok,banska-stiavnica');

  // vymazanie -> prázdny itinerár, fokus na nadpise, adresa bez parametra
  await page.getByRole('button', { name: 'Vymazať itinerár' }).click();
  await expect(announcer(page)).toHaveText('Itinerár je vymazaný.');
  await expect(page.getByRole('heading', { name: 'Môj itinerár' })).toBeFocused();
  expect(new URL(page.url()).search).toBe('');
  expect(new URL(page.url()).pathname).toMatch(/\/itinerar\/$/);
});

test('neznáme a duplicitné miesta z odkazu vynechá, ohlási a opraví adresu', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/itinerar/?i=devin,neexistuje,devin,%3Cscript%3E,bojnicky-zamok&utm_source=test');
  await ready(page);
  await expect(stops(page)).toHaveCount(2);
  await expect(announcer(page)).toHaveText('Niektoré miesta z odkazu sme nenašli a vynechali (počet: 3).');
  const url = new URL(page.url());
  expect(url.searchParams.get('i')).toBe('devin,bojnicky-zamok');
  expect(url.searchParams.get('utm_source')).toBe('test');
  expect(errors).toEqual([]);
});

test('stránka trasy otvorí plánovač so svojimi zastávkami', async ({ page }) => {
  await page.goto('/trasy/medvedi-chodnik/');
  await page.getByRole('link', { name: 'Naplánovať výlet z tejto trasy' }).click();
  await expect(page).toHaveURL(/\/itinerar\/\?i=poloniny-park-tmavej-oblohy,vihorlat-medvedi-chodnik$/);
  await ready(page);
  await expect(stops(page)).toHaveCount(2);
});

test('úvodná stránka má odkaz na plánovač v hlavnej navigácii (SK aj EN)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Plánovač výletu' })).toHaveAttribute('href', /\/itinerar\/$/);
  await page.goto('/en/');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Trip planner' })).toHaveAttribute('href', /\/en\/itinerary\/$/);
});

test.describe('zdieľanie', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'čítanie schránky v teste podporuje len Chromium');

  test('Zdieľať skopíruje adresu aj s aktuálnym itinerárom', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/itinerar/?i=devin');
    await ready(page);
    await page.getByLabel('Miesto').selectOption('bojnicky-zamok');
    await page.getByRole('button', { name: 'Pridať miesto', exact: true }).click();
    await page.getByRole('button', { name: 'Zdieľať' }).click();
    await expect(page.locator('.share-status')).toHaveText('Odkaz je skopírovaný.');
    const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
    expect(copied.pathname).toMatch(/\/itinerar\/$/);
    expect(copied.searchParams.get('i')).toBe('devin,bojnicky-zamok');
  });
});

test.describe('prístupnosť vyplneného itinerára', () => {
  for (const [label, url] of [['SK', '/itinerar/?i=devin,bojnicky-zamok,banska-stiavnica'], ['EN', '/en/itinerary/?i=devin,bojnicky-zamok']]) {
    test(`${label}: axe bez porušení WCAG 2.2 AA`, async ({ page }, testInfo) => {
      await page.goto(url);
      await expect(stops(page).first()).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const blocking = results.violations.filter(
        (v) => !v.tags.includes('best-practice') || v.tags.some((t) => t.startsWith('wcag')) || ['serious', 'critical'].includes(v.impact),
      );
      if (results.violations.length) {
        await testInfo.attach(`axe-itinerary-${label}.json`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
      }
      expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});

test('Otočiť smer obráti poradie zastávok, ich čísla aj adresu (T5-24)', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/itinerar/?i=devin,bojnicky-zamok,banska-stiavnica');
  await ready(page);
  await expect(stops(page)).toHaveCount(3);
  const summary = await page.locator('.itinerary-summary').textContent();

  const reverse = page.getByRole('button', { name: 'Otočiť smer' });
  await reverse.focus();
  await page.keyboard.press('Enter');
  await expect(announcer(page)).toHaveText(`Smer je otočený: začiatok ${STIAVNICA}, koniec ${DEVIN}.`);
  expect(query(page)).toBe('banska-stiavnica,bojnicky-zamok,devin');
  await expect(stops(page).nth(0)).toContainText(STIAVNICA);
  await expect(stops(page).nth(1)).toContainText(BOJNICE);
  await expect(stops(page).nth(2)).toContainText(DEVIN);
  await expect(page.getByRole('button', { name: `Vyššie: ${STIAVNICA}` })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: `Nižšie: ${DEVIN}` })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('.itinerary-summary')).toHaveText(summary ?? '');
  await expect(reverse).toBeFocused();

  await page.reload();
  await ready(page);
  await expect(stops(page).first()).toContainText(STIAVNICA);

  await reverse.click();
  expect(query(page)).toBe('devin,bojnicky-zamok,banska-stiavnica');

  await page.goto('/itinerar/?i=devin');
  await ready(page);
  await expect(page.getByRole('button', { name: 'Otočiť smer' })).toHaveCount(0);

  await page.goto('/en/itinerary/?i=devin,bojnicky-zamok');
  await ready(page, 'Add place');
  await page.getByRole('button', { name: 'Reverse direction' }).click();
  await expect(announcer(page)).toContainText('Direction reversed: starts at');
  expect(query(page)).toBe('bojnicky-zamok,devin');
  expect(errors).toEqual([]);
});

test('upravená trasa s vlastnými bodmi a profilom sa obnoví z odkazu (T5-25)', async ({ page, context, browser }) => {
  const errors = collectErrors(page);
  const pin = '@48.14382:17.10674:Chata%2C%20pod%20lesom';
  await page.goto(`/itinerar/?i=devin,${pin},bojnicky-zamok&p=bike`);
  await ready(page);
  await expect(stops(page)).toHaveCount(3);
  await expect(stops(page).nth(1)).toContainText('Chata, pod lesom');
  await expect(stops(page).nth(1)).toContainText('vlastný bod · 48.14382, 17.10674');
  await expect(page.getByRole('radio', { name: 'Na bicykli' })).toBeChecked();

  await page.getByRole('radio', { name: 'Pešo' }).check();
  await expect(announcer(page)).toHaveText('Spôsob presunu: Pešo.');
  await expect(page).toHaveURL((url) => !url.searchParams.has('p'));
  await page.getByRole('button', { name: 'Nižšie: Devín a sútok Dunaja s Moravou' }).click();
  expect(query(page)).toBe(`${decodeURIComponent(pin)},devin,bojnicky-zamok`);

  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Zdieľať' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain(`i=${pin},devin,bojnicky-zamok`);
  expect(link).not.toContain('p=');

  const other = await browser.newContext();
  const fresh = await other.newPage();
  await fresh.goto(link);
  await expect(fresh.locator('#itinerary-stops > li')).toHaveCount(3);
  await expect(fresh.locator('#itinerary-stops > li').first()).toContainText('Chata, pod lesom');
  await expect(fresh.locator('#itinerary-stops > li').nth(1)).toContainText(DEVIN);
  await expect(fresh.getByRole('radio', { name: 'Pešo' })).toBeChecked();
  await fresh.getByRole('radio', { name: 'Na bicykli' }).check();
  await expect(fresh).toHaveURL(/[?&]p=bike$/);
  await fresh.reload();
  await expect(fresh.getByRole('radio', { name: 'Na bicykli' })).toBeChecked();
  await other.close();
  expect(errors).toEqual([]);
});

test('vlastné miesto z mapy sa dá pridať do itinerára ako bod (T5-25)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sats-seo-gis:my-places', JSON.stringify({ v: 1, places: [{ name: 'Vyhliadka nad Váhom', lon: 18.1, lat: 48.7 }] }));
  });
  await page.goto('/itinerar/?i=devin');
  await ready(page);
  await page.getByLabel('Moje miesto').selectOption({ label: 'Vyhliadka nad Váhom (48.70000, 18.10000)' });
  await page.getByRole('button', { name: 'Pridať moje miesto' }).click();
  await expect(announcer(page)).toHaveText('Vyhliadka nad Váhom je v itinerári (2 miesta).');
  expect(query(page)).toBe('devin,@48.7:18.1:Vyhliadka nad Váhom');
  await expect(page.getByRole('button', { name: 'Odobrať: Vyhliadka nad Váhom' })).toBeVisible();

  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test('bez uložených miest sa výber Moje miesto nezobrazí (T5-25)', async ({ page }) => {
  await page.goto('/itinerar/');
  await ready(page);
  await expect(page.getByLabel('Moje miesto')).toHaveCount(0);
});

// T5-23: pin z mapy sa zaradí za zvolenú zastávku a trasa sa prepočíta po cestách (graf T5-21, výpočet T5-22).
test('pin z mapy za zvolenú zastávku, trasa po cestách', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
  });
  await page.goto('/itinerar/?i=devin,pezinok,trenciansky-hrad');
  await page.getByRole('button', { name: /Zobraziť interaktívnu mapu/ }).click();
  await expect(page.locator('#map[data-ready="true"]')).toBeAttached({ timeout: 15000 });
  await expect(page.locator('#itinerary-route')).toContainText('Po cestách', { timeout: 60000 });
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.5);
  const form = page.locator('#itinerary-pin');
  await expect(form).toBeVisible();
  await form.getByLabel('Názov (nepovinný)').fill('Pin test');
  await form.getByLabel('Zaradiť').selectOption({ label: 'za 1. Devín a sútok Dunaja s Moravou' });
  await form.getByRole('button', { name: 'Pridať zastávku' }).click();
  await expect(page.locator('#itinerary-stops > li').nth(1)).toContainText('Pin test');
  await expect(page).toHaveURL(/i=devin,(@|%40)[\d.]+(:|%3A)[\d.]+(:|%3A)Pin/);
  await expect(page.locator('.itinerary-status')).toContainText('na 2. miesto z 4');
  await expect(page.locator('#itinerary-route')).toContainText('Po cestách', { timeout: 60000 });
});
