// =============================================================================
// Service worker SATS-SEO-GIS (T4-06, S4-3, ADR-0002)
// -----------------------------------------------------------------------------
// Toto je ŠABLÓNA. Po `next build` z nej scripts/build-sw.mjs vyrobí out/sw.js a doplní:
//   __SW_VERSION__  hash obsahu precache (SW sa preinštaluje, len keď sa naozaj niečo zmenilo)
//   __BASE_PATH__   podcesta webu ('' lokálne a v CI, '/sats-seo-gis' na GitHub Pages)
//   [] za __PRECACHE__  offline stránka + jej CSS/JS z _next/static a ikony (zistené z out/offline/index.html)
// Registruje ho components/RootDocument.tsx (len v produkčnom builde, až po načítaní stránky).
//
// Čo spracúva (všetko ostatné ide priamo na sieť, SW sa do toho nemieša):
//   1. .pmtiles (vlastné dlaždice)   -> handleTilesRequest(): zatiaľ sieť bez zmeny,    T4-08 (Vrábel)
//   2. navigácia (HTML stránky)      -> sieť, bez siete offline stránka,                T4-07 (Kristín) pridá cache stránok
//   3. /_next/static/ (CSS, JS)      -> cache-first (súbory majú hash v názve, nemenia sa)
//   4. ostatné súbory z precache     -> cache-first (ikony offline stránky)
// Nespracúva: iné metódy ako GET, iné domény (OpenFreeMap, Wikimedia, API), požiadavky s Range.
//
// Núdzové vypnutie (keby SW v produkcii robil problémy): konštanty VERSION, BASE a PRECACHE nechať
// (build-sw.mjs ich vyžaduje), všetko pod nimi nahradiť len
//   self.addEventListener('install', () => self.skipWaiting());
//   self.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister()));
// a nasadiť – prehliadače si nový sw.js stiahnu pri najbližšej návšteve a SW odregistrujú.
// =============================================================================

const VERSION = '__SW_VERSION__';
const BASE = '__BASE_PATH__';
const PRECACHE = /* __PRECACHE__ */ [];

const OFFLINE_URL = `${BASE}/offline/`;
const PRECACHED = new Set(PRECACHE);

// Názvy cache. Všetky začínajú "sats-", activate maže len naše staré cache, nie cudzie.
const SHELL_CACHE = `sats-shell-${VERSION}`; // offline stránka a to, čo k nej patrí (mení sa s verziou)
const STATIC_CACHE = 'sats-static'; // /_next/static/ – názvy s hashom, preto platia aj naprieč verziami
const TILES_CACHE = 'sats-tiles-v1'; // vlastné dlaždice PMTiles – patrí T4-08, activate ju nemaže
const STATIC_MAX_ENTRIES = 120; // strop pre sats-static, aby po mnohých nasadeniach nerástla donekonečna

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // HTML vždy čerstvé zo servera; súbory s hashom smú prísť z HTTP cache (stiahnuté už stránkou).
      await cache.addAll(
        PRECACHE.map((url) => new Request(url, { cache: url.includes('/_next/static/') ? 'default' : 'reload' })),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, STATIC_CACHE, TILES_CACHE]);
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('sats-') && !keep.has(n)).map((n) => caches.delete(n)));
      await trimCache(STATIC_CACHE, STATIC_MAX_ENTRIES);
      // Navigation preload: prehliadač stiahne stránku súbežne so štartom SW, navigácia sa nespomalí.
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 1. Dlaždice ako prvé: žiadna iná vetva sa ich nesmie dotknúť (Range požiadavky, veľké súbory).
  if (isTilesRequest(url)) {
    const response = handleTilesRequest(event);
    if (response) event.respondWith(response);
    return;
  }
  // Range mimo dlaždíc (napr. video) necháme prehliadaču – Cache API čiastočné odpovede nevie.
  if (request.headers.has('range')) return;

  // 2. Stránky
  if (request.mode === 'navigate') {
    // Keď Next.js nevie stiahnuť dáta stránky pri kliknutí na odkaz (napr. bez siete), prejde na adresu
    // týchto dát (/trasy/index.txt) – návštevník by videl surový text, po obnovení pripojenia tiež.
    // Presmerujeme na samotnú stránku; tá sa potom načíta zo siete, alebo sa ukáže offline stránka.
    // (index.txt existuje pri každej stránke len kvôli Next.js, žiadny odkaz webu naň nevedie.)
    if (url.pathname.endsWith('/index.txt')) {
      event.respondWith(Response.redirect(new URL(url.pathname.slice(0, -'index.txt'.length), url).href, 302));
      return;
    }
    event.respondWith(handleNavigation(event));
    return;
  }

  // 3. Statické súbory Next.js s hashom v názve
  if (url.pathname.startsWith(`${BASE}/_next/static/`)) {
    event.respondWith(cacheFirst(event, STATIC_CACHE));
    return;
  }

  // 4. Ostatné súbory offline stránky (ikony)
  if (PRECACHED.has(url.pathname + url.search)) {
    event.respondWith(cacheFirst(event, SHELL_CACHE));
  }
});

// ----------------------------------------------------------------------------- 1. PMTiles (T4-08)

/** Je to požiadavka na súbor vlastných dlaždíc? (napr. /tiles/sats.pmtiles) */
function isTilesRequest(url) {
  return url.pathname.endsWith('.pmtiles');
}

/**
 * Stratégia pre .pmtiles. Vráti Promise<Response>, ak ju má SW spracovať, alebo null, ak má
 * požiadavka ísť priamo na sieť (prehliadač ju vtedy pošle sám, Range hlavičky ostanú nedotknuté).
 *
 * T4-06: vždy null -> mapa sa správa presne ako pred zavedením SW.
 *
 * T4-08 (Vrábel) doplní len telo tejto funkcie, nič iné v súbore netreba meniť:
 *   - PMTiles číta súbor po kúskoch (hlavička + adresáre + dlaždice) cez HTTP Range, odpovede sú 206.
 *     cache.put() odpoveď 206 neprijme, takže kľúč musí obsahovať rozsah, napr.
 *     `${request.url}#bytes=${start}-${end}` (z hlavičky request.headers.get('range')),
 *     a uložiť treba new Response(body, { status: 200, headers }) so zachovaným Content-Range.
 *   - Pri čítaní z cache vrátiť znova 206 s pôvodným Content-Range, inak ho pmtiles.js odmietne.
 *   - Súbor sa mení s každým nasadením (snapshot dát): kľúč alebo názov cache má niesť verziu
 *     (ETag / Last-Modified z odpovede), staré dlaždice treba zmazať. TILES_CACHE activate nemaže
 *     práve preto, aby o jej obsahu rozhodovala len táto funkcia.
 *   - Strop veľkosti (napr. počet záznamov, trimCache(TILES_CACHE, n)), dlaždice môžu mať desiatky MB.
 */
function handleTilesRequest(_event) {
  return null;
}

// ----------------------------------------------------------------------------- 2. Stránky (T4-06, T4-07)

/** Sieť; keď nie je pripojenie, offline stránka. Chyba servera (404, 500) sa vráti tak, ako je. */
async function handleNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    // T4-07: pred offline stránkou sa tu pozrieť do cache navštívených stránok trás.
    const offline = await caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE });
    return offline ?? Response.error();
  }
}

// ----------------------------------------------------------------------------- 3. Statické súbory

/** Cache-first: z cache, inak zo siete a uložiť (len úspešné odpovede; sem chodí len vlastný server). */
async function cacheFirst(event, cacheName) {
  const { request } = event;
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    // zápis do cache nebrzdí odpoveď; waitUntil drží SW nažive, kým sa nedokončí
    event.waitUntil(caches.open(cacheName).then((cache) => cache.put(request, copy)));
  }
  return response;
}

/** Nechá v cache najviac `max` záznamov, najstaršie (prvé vložené) zmaže. */
async function trimCache(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}
