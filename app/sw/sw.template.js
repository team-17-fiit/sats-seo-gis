// =============================================================================
// Service worker SATS-SEO-GIS (T4-06, T4-07, S4-3, ADR-0002)
// -----------------------------------------------------------------------------
// Toto je ŠABLÓNA. Po `next build` z nej scripts/build-sw.mjs vyrobí out/sw.js a doplní:
//   __SW_VERSION__  hash obsahu precache (SW sa preinštaluje, len keď sa naozaj niečo zmenilo)
//   __BASE_PATH__   podcesta webu ('' lokálne a v CI, '/sats-seo-gis' na GitHub Pages)
//   [] za __PRECACHE__  offline stránka + jej CSS/JS z _next/static a ikony (zistené z out/offline/index.html)
// Registruje ho components/RootDocument.tsx (len v produkčnom builde, až po načítaní stránky).
//
// Čo spracúva (všetko ostatné ide priamo na sieť, SW sa do toho nemieša):
//   1. .pmtiles (vlastné dlaždice)   -> sieť a uložiť prečítaný rozsah; bez siete uložený rozsah (T4-08)
//   2. navigácia (HTML stránky)      -> sieť a uložiť; bez siete uložená stránka, inak offline stránka (T4-07)
//   3. /geo/*.json (geometrie trás)  -> sieť a uložiť; bez siete uložená kópia (T4-07)
//   4. /_next/static/ (CSS, JS)      -> cache-first (súbory majú hash v názve, nemenia sa)
//      /map/ (písma, ikony mapy)     -> cache-first (pevná verzia z fetch-map-assets.mjs, T4-02);
//      /map/*.json (štýl, popis ikon) -> sieť a uložiť (štýl sa mení s nasadením), bez siete uložený
//   5. ostatné súbory z precache     -> cache-first (ikony offline stránky)
// Ukladá sa len to, čo návštevník naozaj otvoril – nič sa nesťahuje vopred (rozhodnutie pre T4-07).
// Nespracúva: iné metódy ako GET, iné domény (OpenFreeMap, Wikimedia, API), požiadavky s Range mimo .pmtiles.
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
const PAGES_CACHE = 'sats-pages'; // navštívené stránky (T4-07) – ostávajú aj po novom nasadení
const DATA_CACHE = 'sats-data'; // geometrie trás /geo/*.json, ktoré návštevník otvoril na mape (T4-07)
const TILES_CACHE = 'sats-tiles-v1'; // vlastné dlaždice PMTiles – patrí T4-08, activate ju nemaže
// Hlavička a adresáre .pmtiles (všetko pred dátami dlaždíc). Bez nich nejde offline ani jedna dlaždica súboru,
// a pmtiles.js si ich po prvom načítaní drží v pamäti a znova nežiada – preto nesmú vypadnúť pri strope
// TILES_MAX_ENTRIES (inak sa po dlhšom prezeraní mapy offline nezobrazí nič). Maže ich len nový ETag (T5-09).
const TILES_META_CACHE = 'sats-tiles-meta-v1';
// písma a ikony podkladovej mapy (T4-02); pri zmene COMMIT vo fetch-map-assets.mjs zvýšiť číslo -> staré sa zmažú
const MAP_CACHE = 'sats-map-v1';
// Stropy počtu záznamov (najstaršie sa zmažú), aby cache po mnohých návštevách a nasadeniach nerástli donekonečna.
const STATIC_MAX_ENTRIES = 120;
const PAGES_MAX_ENTRIES = 60; // stránka má ~5–15 kB (gzip) -> najviac rádovo 1 MB
const DATA_MAX_ENTRIES = 30; // geometria trasy má desiatky kB
// Dlaždice .pmtiles (bez hlavičky a adresárov) – dlaždica má ~1–80 kB. Do tej istej cache idú vlastné dlaždice
// (sats.pmtiles) aj podkladová mapa (basemap.pmtiles), jeden pohľad na mapu je desiatky dlaždíc.
// 1000 kúskov je rádovo 20–50 MB a pokryje niekoľko trás a miest, ktoré si návštevník pozrel (T5-09).
const TILES_MAX_ENTRIES = 1000;
// Písmo je rozdelené po 256 znakov (súbor ~2–80 kB); slovenské a okolité názvy potrebujú len pár rozsahov.
const MAP_MAX_ENTRIES = 80;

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
      const keep = new Set([SHELL_CACHE, STATIC_CACHE, PAGES_CACHE, DATA_CACHE, TILES_CACHE, TILES_META_CACHE, MAP_CACHE]);
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('sats-') && !keep.has(n)).map((n) => caches.delete(n)));
      await trimCache(STATIC_CACHE, STATIC_MAX_ENTRIES);
      // Navigation preload: prehliadač stiahne stránku súbežne so štartom SW, navigácia sa nespomalí.
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
      await saveOpenPages();
    })(),
  );
});

/**
 * Stránka, na ktorej sa SW zaregistroval (napr. trasa, kam návštevník prišiel z Google), išla ešte mimo SW,
 * takže sa neuložila. Po aktivácii ju (a ďalšie otvorené karty webu) uložíme – raz, pár kB na stránku.
 */
async function saveOpenPages() {
  const windows = await self.clients.matchAll({ type: 'window' });
  await Promise.all(windows.map(({ url }) => savePageIfMissing(url)));
}

/**
 * Stránka, na ktorú návštevník prešiel kliknutím na odkaz webu (Next.js ju neotvára ako navigáciu, len
 * stiahne jej dáta), by sa inak neuložila – po vypnutí siete a obnovení by sa ukázala offline stránka.
 * Web po každej zmene adresy pošle SW správu { type: 'save-page', url } (komponent SavePageOffline, T5-08).
 */
self.addEventListener('message', (event) => {
  const { data } = event;
  if (data?.type !== 'save-page' || typeof data.url !== 'string') return;
  event.waitUntil(savePageIfMissing(data.url));
});

/** Stiahne a uloží stránku webu, ak ešte nie je uložená (pár kB). Bez siete nič – uloží sa nabudúce. */
async function savePageIfMissing(href) {
  let key;
  try {
    key = pageKey(href);
  } catch {
    return;
  }
  if (new URL(key).origin !== self.location.origin || !new URL(key).pathname.startsWith(`${BASE}/`)) return;
  if (await caches.match(key, { cacheName: PAGES_CACHE })) return;
  try {
    const response = await fetch(key);
    if (isSavablePage(response, key)) await savePage(key, response);
  } catch {
    // bez siete nevadí – stránka sa uloží pri ďalšej návšteve
  }
}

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

  // 3. Dáta JSON, ktoré stránky sťahujú za behu (geometria trasy po kliknutí na mapu)
  if (url.pathname.startsWith(`${BASE}/geo/`) && url.pathname.endsWith('.json')) {
    event.respondWith(networkFirst(event, DATA_CACHE, DATA_MAX_ENTRIES));
    return;
  }

  // 4. Statické súbory Next.js s hashom v názve
  if (url.pathname.startsWith(`${BASE}/_next/static/`)) {
    event.respondWith(cacheFirst(event, STATIC_CACHE));
    return;
  }

  // 4b. Písma a ikony podkladovej mapy (T4-02) – bez nich MapLibre offline nevykreslí popisy ani ikony
  if (url.pathname.startsWith(`${BASE}/map/`)) {
    event.respondWith(
      url.pathname.endsWith('.json')
        ? networkFirst(event, MAP_CACHE, MAP_MAX_ENTRIES)
        : cacheFirst(event, MAP_CACHE, MAP_MAX_ENTRIES),
    );
    return;
  }

  // 5. Ostatné súbory offline stránky (ikony)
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
 * Stratégia pre .pmtiles (T4-08): sieť a kópia prečítaného rozsahu do TILES_CACHE; bez siete uložená kópia.
 * Vráti Promise<Response>, alebo null, ak má požiadavka ísť priamo na sieť (bez Range – celý súbor).
 *
 * Prečo takto:
 *   - pmtiles.js číta súbor po kúskoch cez HTTP Range (hlavička 0–16383, adresáre, dlaždice) a dostáva 206.
 *     Cache API odpoveď 206 neuloží a kľúč berie len z URL (bez hlavičky Range, bez #), preto je rozsah
 *     v query kľúča (`?sw-range=start-end`) a ukladá sa ako 200 s pôvodnými Content-Range a ETag.
 *     Z cache sa vráti znova 206 s Content-Range – tak, ako by odpovedal server.
 *   - Sieť má prednosť: online je mapa vždy aktuálna a SW nič nemení; cache je len pre výpadok siete
 *     (vlak, hory). Uložené sú len kúsky, ktoré návštevník naozaj videl (rovnaký princíp ako T4-07).
 *   - pmtiles.js pri rovnakom súbore žiada stále tie isté rozsahy, preto ich offline nájde.
 *   - Nové nasadenie mení súbor (iný ETag). Keď sieť vráti iný ETag ako uložené kúsky, kúsky toho súboru
 *     sa zmažú – staré adresáre by k novým dlaždiciam nepasovali.
 *   - Strop TILES_MAX_ENTRIES platí len pre dlaždice; hlavička a adresáre idú do TILES_META_CACHE bez stropu,
 *     lebo pmtiles.js ich v rámci návštevy žiada len raz a bez nich offline nejde nič (T5-09).
 */
function handleTilesRequest(event) {
  const range = parseRange(event.request.headers.get('range'));
  if (!range) return null;
  return tilesNetworkFirst(event, range);
}

/** "bytes=0-16383" -> { start: 0, end: 16383 }; iný tvar (viac rozsahov, "bytes=100-") -> null. */
function parseRange(header) {
  const m = /^bytes=(\d+)-(\d+)$/.exec((header ?? '').trim());
  return m ? { start: Number(m[1]), end: Number(m[2]) } : null;
}

/** Kľúč kúska v cache: adresa súboru (bez query) + rozsah. */
function tilesKey(href, { start, end }) {
  const url = new URL(href);
  return `${url.origin}${url.pathname}?sw-range=${start}-${end}`;
}

async function tilesNetworkFirst(event, range) {
  const { request } = event;
  const key = tilesKey(request.url, range);
  let response;
  try {
    response = await fetch(request);
  } catch (err) {
    const saved =
      (await caches.match(key, { cacheName: TILES_META_CACHE })) ?? (await caches.match(key, { cacheName: TILES_CACHE }));
    if (!saved) throw err; // kúsok, ktorý návštevník ešte nevidel -> rovnaká chyba ako bez SW
    return new Response(saved.body, { status: 206, statusText: 'Partial Content', headers: saved.headers });
  }
  // ukladá sa len skutočná čiastočná odpoveď; 200 (server ignoroval Range) je celý súbor – ten nie
  if (response.status === 206) event.waitUntil(saveTilesChunk(request.url, key, range, response.clone()));
  return response;
}

async function saveTilesChunk(href, key, range, response) {
  const etag = response.headers.get('etag');
  const prefix = tilesKey(href, { start: 0, end: 0 }).split('?')[0];
  const [tiles, meta] = await Promise.all([caches.open(TILES_CACHE), caches.open(TILES_META_CACHE)]);
  if (etag) {
    // iný ETag = nový súbor po nasadení: kúsky starého súboru zmazať (dlaždice aj hlavičku a adresáre).
    // Stačí porovnať s uloženými kúskami v meta cache (je malá) – pri zhode sa veľká cache dlaždíc neprechádza.
    const sample = async (cache) => (await cache.keys()).find((k) => k.url.startsWith(`${prefix}?sw-range=`));
    const metaKey = await sample(meta);
    const tileKey = metaKey ? null : await sample(tiles);
    const known = metaKey || tileKey ? (await (metaKey ? meta : tiles).match(metaKey ?? tileKey))?.headers.get('etag') : etag;
    if (known !== etag) {
      tileDataOffsets.delete(prefix);
      for (const cache of [tiles, meta]) {
        const keys = (await cache.keys()).filter((k) => k.url.startsWith(`${prefix}?sw-range=`));
        await Promise.all(keys.map((k) => cache.delete(k)));
      }
    }
  }
  const body = await response.arrayBuffer();
  const headers = new Headers();
  for (const name of ['content-type', 'content-range', 'etag', 'last-modified', 'content-length']) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (range.start === 0) {
    const offset = tileDataOffset(body);
    if (offset !== null) tileDataOffsets.set(prefix, offset);
  }
  if (await isTilesMeta(prefix, range, meta)) {
    await meta.put(key, new Response(body, { status: 200, headers }));
  } else {
    await tiles.put(key, new Response(body, { status: 200, headers }));
    await trimCache(TILES_CACHE, TILES_MAX_ENTRIES);
  }
}

/** Začiatok dát dlaždíc podľa súboru (prefix adresy) – zistený z hlavičky, aby sa nečítala z cache stále. */
const tileDataOffsets = new Map();

/**
 * Hlavička PMTiles v3: "PMTiles" + verzia 3, na bajte 56 je začiatok dát dlaždíc (uint64, little-endian).
 * Všetko pred ním je hlavička, koreňový adresár, metadáta a listové adresáre. Iný formát -> null.
 */
function tileDataOffset(buffer) {
  if (buffer.byteLength < 127) return null;
  const bytes = new Uint8Array(buffer, 0, 8);
  if (String.fromCharCode(...bytes.subarray(0, 7)) !== 'PMTiles' || bytes[7] !== 3) return null;
  return Number(new DataView(buffer).getBigUint64(56, true));
}

/** Patrí kúsok k hlavičke alebo adresárom (nesmie vypadnúť), alebo je to dlaždica? */
async function isTilesMeta(prefix, range, meta) {
  if (range.start === 0) return true;
  if (!tileDataOffsets.has(prefix)) {
    // SW mohol medzitým zaspať a stratiť pamäť – začiatok dát prečítať z uloženej hlavičky
    const keys = await meta.keys();
    const header = keys.find((k) => k.url.startsWith(`${prefix}?sw-range=0-`));
    const offset = header ? tileDataOffset(await (await meta.match(header)).arrayBuffer()) : null;
    if (offset === null) return false;
    tileDataOffsets.set(prefix, offset);
  }
  return range.start < tileDataOffsets.get(prefix);
}

// ----------------------------------------------------------------------------- 2. Stránky (T4-06, T4-07)

/**
 * Sieť (vždy čerstvá stránka) a kópia do PAGES_CACHE. Bez siete uložená kópia, a keď stránku návštevník
 * ešte neotvoril, offline stránka. Chyba servera (404, 500) sa vráti tak, ako je, a neukladá sa.
 */
async function handleNavigation(event) {
  const key = pageKey(event.request.url);
  try {
    const response = (await event.preloadResponse) ?? (await fetch(event.request));
    if (isSavablePage(response, key)) event.waitUntil(savePage(key, response.clone()));
    return response;
  } catch {
    const saved = await caches.match(key, { cacheName: PAGES_CACHE });
    if (saved) return saved;
    const offline = await caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE });
    return offline ?? Response.error();
  }
}

/** Kľúč stránky v cache: bez query a #, aby /trasy/?x=1 a /trasy/ boli jedna stránka. */
function pageKey(href) {
  const url = new URL(href);
  return `${url.origin}${url.pathname}`;
}

/** Ukladá sa len úspešná HTML stránka webu – nie 404, presmerovanie ani samotná offline stránka. */
function isSavablePage(response, key) {
  return (
    response.ok &&
    !response.redirected &&
    (response.headers.get('content-type') ?? '').includes('text/html') &&
    new URL(key).pathname !== OFFLINE_URL
  );
}

/**
 * Uloží stránku a CSS/JS z _next/static, ktoré potrebuje. Bez nich by Next.js offline namiesto stránky
 * ukázal chybu – stáva sa to pri stránke, ktorej súbory sa načítali ešte pred zapnutím SW, alebo keď ich
 * medzitým vytlačil strop STATIC_MAX_ENTRIES. Súbory väčšinou prídu z HTTP cache prehliadača, nie zo siete.
 */
async function savePage(key, response) {
  const html = await response.clone().text();
  await saveAndTrim(PAGES_CACHE, key, response, PAGES_MAX_ENTRIES);
  const cache = await caches.open(STATIC_CACHE);
  await Promise.all(
    pageAssets(html).map(async (url) => {
      if (await caches.match(url)) return;
      const asset = await fetch(url).catch(() => null);
      if (asset?.ok) await cache.put(url, asset);
    }),
  );
  await trimCache(STATIC_CACHE, STATIC_MAX_ENTRIES);
}

/** CSS a JS z _next/static v HTML stránky (bez <script nomodule> – polyfilly moderný prehliadač nesťahuje). */
function pageAssets(html) {
  const urls = new Set();
  for (const [tag] of html.matchAll(/<(?:link|script)\b[^>]*>/gi)) {
    if (/\snomodule\b/i.test(tag)) continue;
    const url = tag.match(/\s(?:href|src)="([^"]+)"/)?.[1];
    if (url?.startsWith(`${BASE}/_next/static/`) && /\.(css|js)$/.test(url)) urls.add(url);
  }
  return [...urls];
}

// ----------------------------------------------------------------------------- 3. Dáta JSON (T4-07)

/** Sieť a kópia do cache; bez siete uložená kópia, inak rovnaká chyba ako bez SW. */
async function networkFirst(event, cacheName, max) {
  const { request } = event;
  try {
    const response = await fetch(request);
    if (response.ok) event.waitUntil(saveAndTrim(cacheName, request.url, response.clone(), max));
    return response;
  } catch (err) {
    const saved = await caches.match(request.url, { cacheName });
    if (saved) return saved;
    throw err;
  }
}

/** Uloží odpoveď a nechá v cache najviac `max` záznamov. */
async function saveAndTrim(cacheName, key, response, max) {
  const cache = await caches.open(cacheName);
  await cache.put(key, response);
  await trimCache(cacheName, max);
}

// ----------------------------------------------------------------------------- 4. Statické súbory

/** Cache-first: z cache, inak zo siete a uložiť (len úspešné odpovede; sem chodí len vlastný server). */
async function cacheFirst(event, cacheName, max) {
  const { request } = event;
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    // zápis do cache nebrzdí odpoveď; waitUntil drží SW nažive, kým sa nedokončí
    event.waitUntil(
      caches.open(cacheName).then(async (cache) => {
        await cache.put(request, copy);
        if (max) await trimCache(cacheName, max);
      }),
    );
  }
  return response;
}

/** Nechá v cache najviac `max` záznamov, najstaršie (prvé vložené) zmaže. */
async function trimCache(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}
