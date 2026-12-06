// =============================================================================
// Príbehová karta v štruktúrovaných dátach (T4-12 / S4-4) – skutočný prehliadač nad buildom.
// -----------------------------------------------------------------------------
// Na stránke miesta s kartou musí JSON-LD (Place.subjectOf = CreativeWork) opisovať presne to,
// čo vidí návštevník: ten istý text, jeho skutočný jazyk, licenciu a všetky zdroje.
// Rovnaké pravidlá pre všetky stránky kontroluje SEO audit (npm run test:seo, pravidlá story-*);
// tu sa overuje to, čo audit nevidí: karta v záložke, prístupnosť po otvorení, chyby v konzole.
// =============================================================================
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa', 'best-practice'];
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Entita miesta z JSON-LD stránky (tá, ktorá má geo). */
async function placeLd(page) {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  return blocks.map((b) => JSON.parse(b)).find((d) => d.geo);
}

for (const [name, url, tab, lang] of [
  ['SK', '/miesta/devin/', 'Príbeh miesta', 'sk'],
  ['EN bez prekladu (T4-11)', '/en/places/devin/', 'Story of the place', 'sk'],
]) {
  test(`${name}: JSON-LD príbehu sa zhoduje s viditeľnou kartou`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(url);

    // karta je v záložke – po kliknutí viditeľná, s nadpisom h2
    await page.locator('label', { hasText: tab }).click();
    const card = page.locator('#story');
    await expect(card.getByRole('heading', { level: 2, name: tab })).toBeVisible();

    const work = (await placeLd(page))?.subjectOf;
    expect(work?.['@type']).toBe('CreativeWork');

    const textBox = card.locator(':scope > div').first();
    const visible = (await textBox.locator('p').allTextContents()).map(flat).join(' ');
    expect(flat(work.text)).toBe(visible);
    expect(work.inLanguage).toBe(lang);
    expect((await textBox.getAttribute('lang')) ?? (await page.locator('html').getAttribute('lang'))).toBe(lang);

    expect(work.license).toBe(await card.locator('a[rel~="license"]').getAttribute('href'));
    const sources = await card.locator('.story-source a[href]:not([rel~="license"])').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect([work.isBasedOn].flat()).toEqual(sources);

    expect(errors).toEqual([]);
  });
}

// a11y.spec.js kontroluje stránky v predvolenom stave, keď je karta v zatvorenej záložke skrytá
for (const colorScheme of ['light', 'dark']) {
  test(`otvorená karta je prístupná (axe, WCAG 2.2 AA, ${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/miesta/devin/');
    await page.locator('label', { hasText: 'Príbeh miesta' }).click();
    await expect(page.locator('#story')).toBeVisible();
    const results = await new AxeBuilder({ page }).include('#story').withTags(WCAG_TAGS).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}

test('miesto bez karty nemá príbeh v JSON-LD', async ({ page }) => {
  await page.goto('/vrcholy/rysy/');
  expect(await page.locator('#story').count()).toBe(0);
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.some((b) => JSON.parse(b).subjectOf)).toBe(false);
});
