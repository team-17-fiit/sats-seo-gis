// =============================================================================
// Zdieľanie odkazov na trasy a miesta (T4-19 / S4-6) – skutočný prehliadač.
// -----------------------------------------------------------------------------
// - počítač: tlačidlo skopíruje kanonickú adresu stránky do schránky a ohlási to (role=status),
// - telefón: otvorí systémové zdieľanie (navigator.share) s adresou a názvom,
// - keď schránka nejde: ukáže odkaz na ručné skopírovanie,
// - SK aj EN, ovládateľné klávesnicou. Logika výberu spôsobu: src/lib/share.test.ts.
// =============================================================================
import { test, expect, devices } from '@playwright/test';

/** Kanonická adresa stránky z <link rel="canonical"> (rovnakú zdieľa tlačidlo). */
const canonical = (page) => page.locator('link[rel="canonical"]').getAttribute('href').then((h) => new URL(h, page.url()).href);

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

test.describe('počítač – skopírovanie odkazu', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'čítanie schránky v teste podporuje len Chromium');
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  for (const [name, url, button, copied] of [
    ['SK trasa', '/trasy/cesta-marie/', 'Zdieľať', 'Odkaz je skopírovaný.'],
    ['EN miesto', '/en/places/devin/', 'Share', 'Link copied.'],
  ]) {
    test(`${name}: klávesnicou skopíruje kanonickú adresu a ohlási to`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto(url);
      const btn = page.getByRole('button', { name: button });
      await btn.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('status')).toHaveText(copied);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await canonical(page));
      await expect(page.getByRole('status')).toHaveText('', { timeout: 6000 }); // potvrdenie po chvíli zmizne
      expect(errors).toEqual([]);
    });
  }

  test('schránka zakázaná: ukáže odkaz na ručné skopírovanie', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException('zakázané', 'NotAllowedError'));
    });
    await page.goto('/trasy/cesta-marie/');
    await page.getByRole('button', { name: 'Zdieľať' }).click();
    await expect(page.getByRole('status')).toHaveText('Odkaz sa nepodarilo skopírovať, skopírujte ho ručne.');
    const input = page.getByRole('textbox', { name: 'Odkaz na túto stránku' });
    await expect(input).toHaveValue(await canonical(page));
    await input.focus();
    expect(await page.evaluate(() => getSelection()?.toString() || document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd))).toBe(await canonical(page));
  });
});

test.describe('telefón – systémové zdieľanie', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'emulácia mobilu (isMobile) je len v Chromiu');
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test('otvorí navigator.share s adresou a názvom, nič nekopíruje', async ({ page }) => {
    await page.addInitScript(() => {
      window.__shared = [];
      navigator.share = (data) => { window.__shared.push(data); return Promise.resolve(); };
      navigator.canShare = () => true;
      navigator.clipboard.writeText = () => { window.__copied = true; return Promise.resolve(); };
    });
    await page.goto('/miesta/devin/');
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await page.getByRole('button', { name: 'Zdieľať' }).tap();
    await expect.poll(() => page.evaluate(() => window.__shared)).toEqual([
      { url: await canonical(page), title: await page.locator('h1').textContent() },
    ]);
    expect(await page.evaluate(() => window.__copied ?? false)).toBe(false);
    await expect(page.getByRole('status')).toHaveText('');
  });
});
