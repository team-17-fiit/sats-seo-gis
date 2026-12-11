// =============================================================================
// Moje miesta na mape (T5-15 / S5-6) – pridať, premenovať a zmazať vlastné miesto, myšou aj klávesnicou.
// -----------------------------------------------------------------------------
// Podkladová mapa sa v teste nahradí prázdnym štýlom (len pozadie), aby test nezávisel od OpenFreeMap:
// na funkciu vlastných miest podklad nevplýva a mapa sa načíta rýchlo aj bez internetu.
// Desktop (1280 px) = formulár v bubline na mape; úzke okno a statický náhľad = formulár pod mapou.
// =============================================================================
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa', 'best-practice'];
const EMPTY_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8efe8' } }],
};

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) =>
    route.request().url().includes('/styles/')
      ? route.fulfill({ json: EMPTY_STYLE })
      : route.fulfill({ status: 200, contentType: 'application/x-protobuf', body: '' }),
  );
});

/**
 * Otvorí stránku a načíta interaktívnu mapu; vráti tlačidlo „Pridať miesto“ (prvé tlačidlo v rohu mapy).
 * Pred prvým kliknutím je to dočasné tlačidlo z MapLoader, potom tlačidlo komponentu MyPlaces na tom istom mieste.
 */
async function openMap(page, url = '/', adapter = 'maplibre') {
  await page.goto(url);
  await page.locator('#load-map').click();
  await expect(page.locator(`#map[data-ready="true"][data-adapter="${adapter}"]`)).toBeAttached({ timeout: 15000 });
  const add = page.locator('#map .my-places-tools button').first();
  await expect(add).toBeVisible();
  return add;
}

/** Bod v mape (pomer šírky a výšky) – juhozápad Slovenska, mimo vrcholov a ovládacích prvkov. */
async function spot(page, fx = 0.3, fy = 0.72) {
  const box = await page.locator('#map').boundingBox();
  return { x: box.width * fx, y: box.height * fy };
}

test.describe('desktop: formulár v bubline', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'WebGL mapa v teste len v Chromiu');
  test.skip(({ isMobile }) => isMobile, 'bublina je len na širokej obrazovke; mobil overuje test „úzke okno“');

  test('pridať kliknutím, premenovať a zmazať', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const add = await openMap(page);
    const map = page.locator('#map');

    // bez režimu pridávania klik do mapy nič nepridá
    await map.click({ position: await spot(page) });
    await expect(page.locator('#my-place-form')).toHaveCount(0);
    await expect(page.locator('#my-places')).toHaveCount(0);
    // komponent sa stiahne až po kliknutí na „Pridať miesto“ (nie je v JS mapy)
    await expect(page.locator('#my-places-status')).toHaveCount(0);

    await add.click();
    await expect(add).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.my-places-crosshair')).toBeVisible();
    await expect(map).toHaveClass(/is-adding/);

    const at = await spot(page);
    await map.click({ position: at });
    const form = page.locator('.maplibregl-popup #my-place-form');
    await expect(form).toBeVisible();
    await expect(add).toHaveAttribute('aria-pressed', 'false');
    const input = form.getByLabel('Názov miesta');
    await expect(input).toBeFocused();
    await input.fill('Chata pod lesom');
    await input.press('Enter');

    await expect(page.locator('.maplibregl-popup')).toHaveCount(0);
    const list = page.locator('#my-places-list li');
    await expect(list).toHaveCount(1);
    await expect(list.first()).toContainText('Chata pod lesom');
    await expect(list.first()).toContainText(/\d+\.\d{5}, \d+\.\d{5}/);
    await expect(page.locator('#my-places-heading')).toHaveText('Moje miesta (1)');
    await expect(page.locator('#my-places-status')).toHaveText('Miesto Chata pod lesom je pridané. Moje miesta: 1.');
    await expect(add).toBeFocused();

    // klik na vlastný bod otvorí bublinu na premenovanie
    await map.click({ position: at });
    await expect(form).toBeVisible();
    await expect(form.getByLabel('Názov miesta')).toHaveValue('Chata pod lesom');
    // „Pridať miesto“ uprostred premenovania: nové miesto začne s prázdnym názvom
    await add.click();
    await page.getByRole('button', { name: 'Pridať sem' }).click();
    await expect(form.getByLabel('Názov miesta')).toHaveValue('');
    await form.getByRole('button', { name: 'Zrušiť' }).click();
    await expect(page.locator('.maplibregl-popup')).toHaveCount(0);
    await expect(list).toHaveCount(1);

    // premenovanie zo zoznamu
    await page.getByRole('button', { name: 'Premenovať: Chata pod lesom' }).click();
    await expect(form).toBeVisible();
    await form.getByLabel('Názov miesta').fill('Vyhliadka');
    await form.getByRole('button', { name: 'Uložiť' }).click();
    await expect(list.first()).toContainText('Vyhliadka');
    await expect(page.locator('#my-places-status')).toHaveText('Miesto je premenované na Vyhliadka.');
    await expect(page.getByRole('button', { name: 'Premenovať: Vyhliadka' })).toBeFocused();

    // zmazanie
    await page.getByRole('button', { name: 'Zmazať: Vyhliadka' }).click();
    await expect(page.locator('#my-places')).toHaveCount(0);
    await expect(page.locator('#my-places-status')).toHaveText('Miesto Vyhliadka je zmazané. Moje miesta: 0.');
    await expect(add).toBeFocused();

    expect(errors).toEqual([]);
  });

  test('klávesnica: Pridať sem, Escape a predvolený názov', async ({ page }) => {
    const add = await openMap(page);
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(add).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#my-places-status')).toHaveText(/Pridať sem/);

    // Escape zruší režim pridávania a fokus ostane na tlačidle
    await page.keyboard.press('Escape');
    await expect(add).toHaveAttribute('aria-pressed', 'false');
    await expect(add).toBeFocused();
    await expect(page.locator('#my-places-status')).toHaveText('Pridávanie miesta je zrušené.');

    // Pridať sem = stred mapy; prázdny názov -> Moje miesto 1
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Pridať sem' })).toBeFocused();
    await page.keyboard.press('Enter');
    const input = page.locator('#my-place-form input');
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('placeholder', 'Moje miesto 1');
    await page.keyboard.press('Enter');
    await expect(page.locator('#my-places-list li')).toHaveCount(1);
    await expect(page.locator('#my-places-list li').first()).toContainText('Moje miesto 1');
    // stred úvodnej mapy (19.7, 48.7)
    await expect(page.locator('#my-places-list li').first()).toContainText('48.70000, 19.70000');

    // rozpracované nové miesto: Escape ho zahodí, nič nepribudne
    await add.click();
    await page.getByRole('button', { name: 'Pridať sem' }).click();
    await expect(page.locator('#my-place-form input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#my-place-form')).toHaveCount(0);
    await expect(page.locator('#my-places-list li')).toHaveCount(1);
    await expect(add).toBeFocused();
  });

  test('prístupnosť: otvorená bublina a zoznam (axe, svetlá aj tmavá téma)', async ({ page }) => {
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      const add = await openMap(page);
      await add.click();
      await page.locator('#map').click({ position: await spot(page) });
      await page.locator('#my-place-form input').fill('Prameň');
      await page.locator('#my-place-form input').press('Enter');
      await add.click();
      await page.getByRole('button', { name: 'Pridať sem' }).click();
      await expect(page.locator('.maplibregl-popup #my-place-form')).toBeVisible();
      const results = await new AxeBuilder({ page })
        .include('.my-places-tools')
        .include('.maplibregl-popup')
        .include('.my-places')
        .withTags(WCAG_TAGS)
        .analyze();
      expect(results.violations.map((v) => `${colorScheme} ${v.id}: ${v.help}`)).toEqual([]);
    }
  });

  test('anglická stránka a mapa trasy', async ({ page }) => {
    const add = await openMap(page, '/en/trails/cesta-marie/');
    await expect(add).toHaveText(/Add a place/);
    await add.click();
    await page.getByRole('button', { name: 'Add here' }).click();
    const form = page.locator('.maplibregl-popup #my-place-form');
    await expect(form.getByLabel('Place name')).toHaveAttribute('placeholder', 'My place 1');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#my-places-heading')).toHaveText('My places (1)');
    await expect(page.getByRole('button', { name: 'Delete: My place 1' })).toBeVisible();
  });
});

test('úzke okno: formulár je pod mapou', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebGL mapa v teste len v Chromiu');
  await page.setViewportSize({ width: 390, height: 844 });
  const add = await openMap(page, '/miesta/devin/');
  await add.click();
  await page.getByRole('button', { name: 'Pridať sem' }).click();
  await expect(page.locator('.maplibregl-popup')).toHaveCount(0);
  const form = page.locator('#my-places #my-place-form');
  await expect(form).toBeVisible();
  await expect(form.getByLabel('Názov miesta')).toBeFocused();
  await form.getByLabel('Názov miesta').fill('Parkovisko');
  await form.getByRole('button', { name: 'Uložiť' }).click();
  await expect(page.locator('#my-places-list li')).toHaveText(/Parkovisko/);
  // vodorovný posuv stránky by znamenal, že sa panel nezmestí (WCAG 1.4.10)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('statický náhľad (bez WebGL): klik do mapy a formulár pod mapou', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
  });
  const add = await openMap(page, '/', 'static');
  await add.click();
  await page.locator('#map svg.static-map').click({ position: await spot(page) });
  const form = page.locator('#my-places #my-place-form');
  await expect(form).toBeVisible();
  await form.getByLabel('Názov miesta').fill('Bod v náhľade');
  await form.getByLabel('Názov miesta').press('Enter');
  await expect(page.locator('#my-places-list li')).toHaveText(/Bod v náhľade/);
  // bod sa nakreslí do náhľadu
  await expect(page.locator('#map [data-layer="my-places"] circle[data-id="miesto-1"]')).toBeAttached();
});
