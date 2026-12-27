// E2E testy (Playwright). Spúšťajú sa nad zbuildovanou statickou stránkou (out/) na porte 4173.
import { test, expect } from '@playwright/test';

test('stránka má správny titulok a meta description', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Aktívny turizmus/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.+/);
});

test('mapa sa načíta po kliknutí', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Zobraziť interaktívnu mapu/ }).click();
  await expect(page.locator('#map canvas')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#map[data-ready="true"]')).toBeAttached({ timeout: 15000 });
});

// T2-02: bez WebGL / pri šetrení dát sa kreslí statický náhľad – blízke body (4 tatranské štíty) sa zlúčia.
test('statický náhľad zlúči blízke vrcholy do zhluku', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Zobraziť interaktívnu mapu/ }).click();
  await expect(page.locator('#map[data-ready="true"][data-adapter="static"]')).toBeAttached({ timeout: 15000 });

  const clusters = page.locator('#map [data-cluster-count]');
  await expect(clusters.first()).toBeAttached();
  const counts = await clusters.evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-cluster-count'))));
  const singles = await page.locator('#map circle[data-id]').count();
  expect(counts.every((n) => n > 1)).toBe(true);
  expect(counts.reduce((a, b) => a + b, 0) + singles).toBe(6); // žiadny vrchol sa nestratí
});

// Pohľad vyhľadávača: bez JavaScriptu musí byť obsah aj odkazy priamo v HTML.
test.describe('bez JavaScriptu (pohľad crawlera)', () => {
  test.use({ javaScriptEnabled: false });

  test('zoznam vrcholov obsahuje odkazy a podstránka má schema.org', async ({ page, request }) => {
    await page.goto('/');
    const first = page.locator('#peak-list a').first();
    await expect(first).toBeVisible();
    const href = await first.getAttribute('href');

    // Surové HTML podstránky, tak ako ho dostane crawler (žiadny prehliadač, žiadny JS).
    const html = await (await request.get(href)).text();
    expect(html).toMatch(/<h1>[^<]+<\/h1>/);
    expect(html).toMatch(/<link rel="canonical" href="[^"]+"/);
    expect(html).toContain('"@type":"Mountain"');
  });
});

// T5-18: vrstvu sa dá vypnúť; voľba je v odkaze aj v prehliadači a platí aj pre statický náhľad.
test('vrcholy na úvodnej mape sa dajú vypnúť, voľba ostane v odkaze aj po obnovení', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
  });
  await page.goto('/');
  const peaks = page.getByLabel('Vrcholy');
  await expect(peaks).toBeChecked();
  await peaks.uncheck();
  await expect(page).toHaveURL(/[?&]skryt=peaks/);
  await page.getByRole('button', { name: /Zobraziť interaktívnu mapu/ }).click();
  await expect(page.locator('#map[data-ready="true"]')).toBeAttached({ timeout: 15000 });
  await expect(page.locator('g[data-layer="peaks"]')).toHaveAttribute('display', 'none');
  await page.reload();
  await expect(page.getByLabel('Vrcholy')).not.toBeChecked();
  await page.getByLabel('Vrcholy').check();
  await expect(page).not.toHaveURL(/skryt=/);
});

// T5-14: profil trasy – z odkazu, prepnutie zmení dĺžku, čas, adresu a stiahne čiaru zvoleného profilu.
test('prepínač profilu na stránke trasy: odkaz ?p=, dĺžka a čas, čiara profilu', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
  });
  const lines = [];
  page.on('request', (r) => { if (r.url().includes('/geo/trasy/')) lines.push(r.url().split('/').pop()); });
  await page.goto('/trasy/hlavna-os/?p=bike');
  await expect(page.getByLabel('Na bicykli')).toBeChecked();
  const facts = page.locator('#map-profile-facts');
  await expect(facts).toContainText('Dĺžka');
  const bikeFacts = await facts.innerText();
  await page.getByRole('button', { name: /Zobraziť interaktívnu mapu/ }).click();
  await expect(page.locator('#map[data-ready="true"]')).toBeAttached({ timeout: 15000 });
  expect(lines).toEqual(['hlavna-os.bike.json']);
  await page.getByLabel('Autom po diaľnici').check();
  await expect(page).toHaveURL(/[?&]p=car_fast/);
  await expect(facts).not.toHaveText(bikeFacts);
  await expect.poll(() => lines).toContain('hlavna-os.car_fast.json');
  await page.getByLabel('Pešo').check();
  await expect(page).not.toHaveURL(/[?&]p=/);
});
