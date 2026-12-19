// Unit testy service workera (T4-06): skript build-sw.mjs (precache, verzia) a správanie
// vygenerovaného sw.js v napodobenom ServiceWorkerGlobalScope (bez prehliadača, ~10 ms).
// Kontrakt pre T4-07 a T4-08 je tu: čo SW spracúva a čo necháva prehliadaču.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildServiceWorker, renderServiceWorker, staticAssets, TEMPLATE } from './build-sw.mjs';

const ORIGIN = 'http://localhost:4173';
const template = fs.readFileSync(TEMPLATE, 'utf8');

// ----------------------------------------------------------------------------- build-sw.mjs

const dirs = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});

/** Miniatúrny out/ s offline stránkou, ktorá načítava jeden CSS a dva JS súbory. */
function makeOut(base = '', css = 'body{}') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-sw-'));
  dirs.push(dir);
  const files = {
    'offline/index.html': `<!DOCTYPE html><html><head><link rel="stylesheet" href="${base}/_next/static/css/a1.css"/>
<link rel="icon" href="${base}/icon.svg?v=1"/><link rel="apple-touch-icon" href="${base}/apple-icon.png"/>
<link rel="icon" href="https://cdn.example/x.ico"/><script src="${base}/_next/static/chunks/main-1.js" async=""></script>
<script src="${base}/_next/static/chunks/polyfills-9.js" noModule=""></script></head>
<body><script src="${base}/_next/static/chunks/page-2.js" async=""></script><a href="./">x</a><img src="/og/x.png"/></body></html>`,
    '_next/static/css/a1.css': css,
    '_next/static/chunks/main-1.js': 'console.log(1)',
    '_next/static/chunks/page-2.js': 'console.log(2)',
    'icon.svg': '<svg/>',
  };
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

describe('build-sw.mjs', () => {
  it('z HTML vyberie CSS a JS z _next/static a ikony (bez obrázkov, apple ikony, cudzích adries a nomodule polyfillov)', () => {
    const html = fs.readFileSync(path.join(makeOut('/sats-seo-gis'), 'offline/index.html'), 'utf8');
    expect(staticAssets(html, '/sats-seo-gis')).toEqual([
      '/sats-seo-gis/_next/static/chunks/main-1.js',
      '/sats-seo-gis/_next/static/chunks/page-2.js',
      '/sats-seo-gis/_next/static/css/a1.css',
      '/sats-seo-gis/icon.svg?v=1',
    ]);
  });

  it('vyrobí out/sw.js s offline stránkou, jej súbormi a podcestou', () => {
    const dir = makeOut('/sats-seo-gis');
    const { precache } = buildServiceWorker({ outDir: dir, basePath: '/sats-seo-gis/' });
    expect(precache[0]).toBe('/sats-seo-gis/offline/');
    expect(precache).toHaveLength(5);
    const sw = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
    expect(sw).toContain('const BASE = "/sats-seo-gis";');
    expect(sw).not.toMatch(/__SW_VERSION__'|'__BASE_PATH__'|\/\* __PRECACHE__ \*\/ \[\]/);
    expect(() => new vm.Script(sw)).not.toThrow(); // výsledok je platný JavaScript
  });

  it('verzia sa mení len so zmenou obsahu (zbytočné preinštalovanie SW = zbytočné sťahovanie)', () => {
    const v1 = buildServiceWorker({ outDir: makeOut() }).version;
    const v2 = buildServiceWorker({ outDir: makeOut() }).version;
    const v3 = buildServiceWorker({ outDir: makeOut('', 'body{color:red}') }).version;
    expect(v1).toBe(v2);
    expect(v3).not.toBe(v1);
  });

  it('bez offline stránky alebo s chýbajúcim súborom build zlyhá (nie tichý SW bez offline stránky)', () => {
    const noPage = makeOut();
    fs.rmSync(path.join(noPage, 'offline'), { recursive: true });
    expect(() => buildServiceWorker({ outDir: noPage })).toThrow(/offline stránka/);
    const noCss = makeOut();
    fs.rmSync(path.join(noCss, '_next/static/css/a1.css'));
    expect(() => buildServiceWorker({ outDir: noCss })).toThrow(/a1\.css/);
  });

  it('šablóna bez značky na doplnenie je chyba', () => {
    expect(() => renderServiceWorker('const x = 1;', { version: 'v', basePath: '', precache: [] })).toThrow(/__SW_VERSION__/);
  });
});

// ----------------------------------------------------------------------------- správanie sw.js

/** Napodobená Cache API: názov -> Map(url -> Response). */
function fakeCaches(initial = {}) {
  const store = new Map(Object.entries(initial).map(([name, entries]) => [name, new Map(entries)]));
  const keyOf = (r) => (typeof r === 'string' ? new URL(r, ORIGIN).href : r.url);
  const open = async (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const c = store.get(name);
    return {
      addAll: async (reqs) => reqs.forEach((r) => c.set(keyOf(r), new Response(`cached ${keyOf(r)}`))),
      // ako v prehliadači: put existujúceho kľúča ho presunie na koniec (najnovší)
      put: async (req, res) => { c.delete(keyOf(req)); c.set(keyOf(req), res); },
      match: async (req) => c.get(keyOf(req))?.clone(),
      keys: async () => [...c.keys()].map((url) => ({ url })),
      delete: async (req) => c.delete(keyOf(req)),
    };
  };
  return {
    store,
    open,
    keys: async () => [...store.keys()],
    delete: async (name) => store.delete(name),
    match: async (req, opts = {}) => {
      for (const [name, c] of store) {
        if (opts.cacheName && name !== opts.cacheName) continue;
        const hit = c.get(keyOf(req));
        if (hit) return hit.clone();
      }
      return undefined;
    },
  };
}

/** Spustí vygenerovaný sw.js v izolovanom kontexte a vráti jeho poslucháčov udalostí. */
function loadSw({ basePath = '', cachesInit = {}, network, openWindows = [] } = {}) {
  const code = renderServiceWorker(template, {
    version: 'test',
    basePath,
    precache: [`${basePath}/offline/`, `${basePath}/_next/static/css/a1.css`, `${basePath}/icon.svg?v=1`],
  });
  const listeners = {};
  const self = {
    location: new URL(`${ORIGIN}${basePath}/sw.js`),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    registration: { navigationPreload: { enable: vi.fn(async () => {}) } },
    clients: { claim: vi.fn(async () => {}), matchAll: vi.fn(async () => openWindows.map((url) => ({ url: new URL(url, ORIGIN).href }))) },
    skipWaiting: vi.fn(async () => {}),
  };
  const caches = fakeCaches(cachesInit);
  // SW volá fetch(Request) aj fetch('/relatívna/adresa') – test vždy dostane objekt s absolútnym url
  const fetch = vi.fn(async (req) => (network ?? (async (r) => new Response(`network ${r.url}`, { status: 200 })))(
    typeof req === 'string' ? { url: new URL(req, ORIGIN).href } : req,
  ));
  class Request {
    constructor(url, init = {}) {
      this.url = new URL(url, ORIGIN).href;
      this.cache = init.cache;
    }
  }
  vm.runInNewContext(code, { self, caches, fetch, Request, Response, Headers, URL, Promise, Set, Math, JSON, Number, console });
  return { listeners, self, caches, fetch };
}

function fetchEvent(url, { method = 'GET', mode = 'cors', headers = {}, preload } = {}) {
  const pending = [];
  const event = {
    request: { url: new URL(url, ORIGIN).href, method, mode, headers: new Headers(headers) },
    preloadResponse: Promise.resolve(preload),
    respondWith: vi.fn(),
    waitUntil: (p) => pending.push(p),
  };
  event.settled = async () => {
    const res = await event.respondWith.mock.calls[0]?.[0];
    await Promise.all(pending);
    return res;
  };
  return event;
}

async function lifecycle(sw, type) {
  let done;
  sw.listeners[type]({ waitUntil: (p) => { done = p; } });
  await done;
}

describe('sw.js – inštalácia a aktivácia', () => {
  it('install uloží offline stránku (HTML vždy čerstvé) a jej súbory, hneď sa aktivuje', async () => {
    const sw = loadSw();
    await lifecycle(sw, 'install');
    const shell = sw.caches.store.get('sats-shell-test');
    expect([...shell.keys()]).toEqual([`${ORIGIN}/offline/`, `${ORIGIN}/_next/static/css/a1.css`, `${ORIGIN}/icon.svg?v=1`]);
    expect(sw.self.skipWaiting).toHaveBeenCalled();
  });

  it('activate zmaže naše staré cache, nechá uložené stránky a dáta, dlaždice (T4-08) a cudzie cache, zapne navigation preload', async () => {
    const keep = ['iny-web', 'sats-data', 'sats-map-v1', 'sats-pages', 'sats-shell-test', 'sats-static', 'sats-tiles-meta-v1', 'sats-tiles-v1'];
    const sw = loadSw({ cachesInit: Object.fromEntries(['sats-shell-old', ...keep].map((n) => [n, []])) });
    await lifecycle(sw, 'activate');
    expect([...sw.caches.store.keys()].sort()).toEqual(keep);
    expect(sw.self.registration.navigationPreload.enable).toHaveBeenCalled();
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });

  it('activate obmedzí cache statických súborov na 120 záznamov (najstaršie preč)', async () => {
    const entries = Array.from({ length: 130 }, (_, i) => [`${ORIGIN}/_next/static/chunks/${i}.js`, new Response('x')]);
    const sw = loadSw({ cachesInit: { 'sats-static': entries } });
    await lifecycle(sw, 'activate');
    const keys = [...sw.caches.store.get('sats-static').keys()];
    expect(keys).toHaveLength(120);
    expect(keys[0]).toBe(`${ORIGIN}/_next/static/chunks/10.js`);
  });
});

describe('sw.js – čo SW spracúva a čo nechá prehliadaču', () => {
  it.each([
    ['dlaždice .pmtiles bez Range (celý súbor, T4-08)', '/tiles/sats.pmtiles', {}],
    ['dlaždice .pmtiles s otvoreným rozsahom', '/tiles/sats.pmtiles', { headers: { range: 'bytes=100-' } }],
    ['iná doména (OpenFreeMap)', 'https://tiles.openfreemap.org/styles/liberty', {}],
    ['POST', '/api/v1/x', { method: 'POST' }],
    ['iná požiadavka s Range', '/video.mp4', { headers: { range: 'bytes=0-' } }],
    ['JSON mimo /geo/ (pri builde, nie za behu)', '/data/paths.json', {}],
    ['RSC dáta stránky cez fetch', '/trasy/index.txt?_rsc=abc', {}],
  ])('%s -> nespracuje', (_name, url, opts) => {
    const sw = loadSw();
    const e = fetchEvent(url, opts);
    sw.listeners.fetch(e);
    expect(e.respondWith).not.toHaveBeenCalled();
  });

  it('ikona offline stránky z precache áno, iný súbor z public/ nie', async () => {
    const sw = loadSw();
    const icon = fetchEvent('/icon.svg?v=1');
    const other = fetchEvent('/icon.svg');
    sw.listeners.fetch(icon);
    sw.listeners.fetch(other);
    expect(icon.respondWith).toHaveBeenCalled();
    expect(other.respondWith).not.toHaveBeenCalled();
  });

  it('podcesta GitHub Pages: dlaždice s Range aj statické súbory spracuje', () => {
    const sw = loadSw({ basePath: '/sats-seo-gis' });
    const tiles = fetchEvent('/sats-seo-gis/tiles/sats.pmtiles', { headers: { range: 'bytes=0-1' } });
    const css = fetchEvent('/sats-seo-gis/_next/static/css/a1.css');
    sw.listeners.fetch(tiles);
    sw.listeners.fetch(css);
    expect(tiles.respondWith).toHaveBeenCalled();
    expect(css.respondWith).toHaveBeenCalled();
  });
});

describe('sw.js – stránky (navigácia)', () => {
  it('online: odpoveď zo siete (navigation preload, bez druhej požiadavky)', async () => {
    const sw = loadSw();
    const e = fetchEvent('/trasy/', { mode: 'navigate', preload: new Response('preloaded') });
    sw.listeners.fetch(e);
    expect(await (await e.settled()).text()).toBe('preloaded');
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it('online bez preload: sieť; chyba servera (404) sa vráti tak, ako je', async () => {
    const sw = loadSw({ network: async () => new Response('nenájdené', { status: 404 }) });
    const e = fetchEvent('/neexistuje/', { mode: 'navigate' });
    sw.listeners.fetch(e);
    expect((await e.settled()).status).toBe(404);
  });

  it.each([
    ['/sats-seo-gis/trasy/index.txt', `${ORIGIN}/sats-seo-gis/trasy/`],
    ['/sats-seo-gis/index.txt?_rsc=1x2y', `${ORIGIN}/sats-seo-gis/`],
  ])('navigácia Next.js na RSC dáta %s presmeruje na stránku', async (url, location) => {
    const sw = loadSw({ basePath: '/sats-seo-gis' });
    const e = fetchEvent(url, { mode: 'navigate' });
    sw.listeners.fetch(e);
    const res = await e.settled();
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(location);
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it('RSC dáta stiahnuté cez fetch (nie navigácia) SW nespracúva', () => {
    const sw = loadSw();
    const e = fetchEvent('/trasy/index.txt?_rsc=1x2y');
    sw.listeners.fetch(e);
    expect(e.respondWith).not.toHaveBeenCalled();
  });

  it('offline: vráti offline stránku z cache', async () => {
    const sw = loadSw({ network: async () => { throw new TypeError('Failed to fetch'); } });
    await lifecycle(sw, 'install');
    const e = fetchEvent('/trasy/cesta-marie/', { mode: 'navigate' });
    sw.listeners.fetch(e);
    expect(await (await e.settled()).text()).toBe(`cached ${ORIGIN}/offline/`);
  });
});

const html = (body = 'stránka', init = {}) =>
  new Response(body, { status: 200, ...init, headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers } });
const offlineNetwork = async () => { throw new TypeError('Failed to fetch'); };

describe('sw.js – navštívené stránky (T4-07)', () => {
  it('online: stránku vráti zo siete a uloží kópiu (bez query)', async () => {
    const sw = loadSw({ network: async () => html('trasa online') });
    const e = fetchEvent('/trasy/cesta-marie/?utm_source=x', { mode: 'navigate' });
    sw.listeners.fetch(e);
    expect(await (await e.settled()).text()).toBe('trasa online');
    const saved = sw.caches.store.get('sats-pages');
    expect([...saved.keys()]).toEqual([`${ORIGIN}/trasy/cesta-marie/`]);
  });

  it('uloží aj odpoveď z navigation preload', async () => {
    const sw = loadSw();
    const e = fetchEvent('/trasy/', { mode: 'navigate', preload: html('preload') });
    sw.listeners.fetch(e);
    await e.settled();
    expect(sw.caches.store.get('sats-pages').has(`${ORIGIN}/trasy/`)).toBe(true);
  });

  it.each([
    ['404', async () => html('nenájdené', { status: 404 })],
    ['iný typ ako HTML', async () => new Response('{}', { headers: { 'content-type': 'application/json' } })],
    ['presmerovanie', async () => Object.defineProperty(html('x'), 'redirected', { value: true })],
  ])('neuloží: %s', async (_name, network) => {
    const sw = loadSw({ network });
    const e = fetchEvent('/trasy/x/', { mode: 'navigate' });
    sw.listeners.fetch(e);
    await e.settled();
    expect(sw.caches.store.get('sats-pages')?.size ?? 0).toBe(0);
  });

  it('s uloženou stránkou uloží aj jej CSS/JS z _next/static (bez nomodule a už uložených)', async () => {
    const page = `<html><head><link rel="stylesheet" href="/_next/static/css/a.css"/>
<script src="/_next/static/chunks/app/(sk)/trasy/%5Bslug%5D/page-1.js" async=""></script>
<script src="/_next/static/chunks/polyfills-9.js" noModule=""></script><link rel="icon" href="/icon.svg"/></head></html>`;
    const sw = loadSw({
      network: async (req) => (req.url.endsWith('/trasy/x/') ? html(page) : new Response('asset')),
      cachesInit: { 'sats-static': [[`${ORIGIN}/_next/static/css/a.css`, new Response('css')]] },
    });
    const e = fetchEvent('/trasy/x/', { mode: 'navigate' });
    sw.listeners.fetch(e);
    await e.settled();
    expect([...sw.caches.store.get('sats-static').keys()]).toEqual([
      `${ORIGIN}/_next/static/css/a.css`,
      `${ORIGIN}/_next/static/chunks/app/(sk)/trasy/%5Bslug%5D/page-1.js`,
    ]);
    expect(sw.fetch).toHaveBeenCalledTimes(2); // stránka + chýbajúci JS, nie CSS ani polyfilly
  });

  it('neuloží samotnú offline stránku (tá je v precache)', async () => {
    const sw = loadSw({ network: async () => html('offline') });
    const e = fetchEvent('/offline/', { mode: 'navigate' });
    sw.listeners.fetch(e);
    await e.settled();
    expect(sw.caches.store.get('sats-pages')?.size ?? 0).toBe(0);
  });

  it('bez siete: navštívená stránka z cache, nenavštívená -> offline stránka', async () => {
    const sw = loadSw({
      network: offlineNetwork,
      cachesInit: { 'sats-pages': [[`${ORIGIN}/trasy/cesta-marie/`, html('uložená trasa')]] },
    });
    await lifecycle(sw, 'install');
    const visited = fetchEvent('/trasy/cesta-marie/', { mode: 'navigate' });
    const other = fetchEvent('/trasy/hlavna-os/', { mode: 'navigate' });
    sw.listeners.fetch(visited);
    sw.listeners.fetch(other);
    expect(await (await visited.settled()).text()).toBe('uložená trasa');
    expect(await (await other.settled()).text()).toBe(`cached ${ORIGIN}/offline/`);
  });

  it('najviac 60 stránok; znovu otvorená stránka sa posunie medzi najnovšie', async () => {
    const pages = Array.from({ length: 60 }, (_, i) => [`${ORIGIN}/p/${i}/`, html(String(i))]);
    const sw = loadSw({ network: async () => html('nová'), cachesInit: { 'sats-pages': pages } });
    for (const url of ['/p/0/', '/p/new/']) {
      const e = fetchEvent(url, { mode: 'navigate' });
      sw.listeners.fetch(e);
      await e.settled();
    }
    const keys = [...sw.caches.store.get('sats-pages').keys()];
    expect(keys).toHaveLength(60);
    expect(keys).toContain(`${ORIGIN}/p/0/`); // otvorená znova -> ostala
    expect(keys).not.toContain(`${ORIGIN}/p/1/`); // najstaršia -> zmazaná
    expect(keys.at(-1)).toBe(`${ORIGIN}/p/new/`);
  });
});

describe('sw.js – stránka, na ktorej sa SW zaregistroval (T4-07)', () => {
  it('po aktivácii uloží otvorené stránky webu, ktoré ešte nemá (nie cudzie ani už uložené)', async () => {
    const sw = loadSw({
      network: async () => html('vstupná trasa'),
      openWindows: ['/trasy/cesta-marie/?from=google', '/trasy/', 'https://iny-web.sk/'],
      cachesInit: { 'sats-pages': [[`${ORIGIN}/trasy/`, html('už uložená')]] },
    });
    await lifecycle(sw, 'activate');
    expect(sw.fetch).toHaveBeenCalledTimes(1);
    expect(await sw.caches.store.get('sats-pages').get(`${ORIGIN}/trasy/cesta-marie/`).text()).toBe('vstupná trasa');
  });

  it('bez siete aktivácia nezlyhá', async () => {
    const sw = loadSw({ network: offlineNetwork, openWindows: ['/trasy/'] });
    await expect(lifecycle(sw, 'activate')).resolves.toBeUndefined();
  });
});

describe('sw.js – stránka otvorená kliknutím na odkaz (T5-08)', () => {
  const message = async (sw, data) => {
    let done = Promise.resolve();
    sw.listeners.message({ data, waitUntil: (p) => { done = p; } });
    await done;
  };

  it('správa save-page uloží stránku, ktorú ešte nemá (bez query), aj s jej CSS/JS', async () => {
    const sw = loadSw({
      network: async (r) =>
        r.url.endsWith('.js') ? new Response('js') : html('<script src="/_next/static/chunks/p.js"></script>trasa'),
    });
    await message(sw, { type: 'save-page', url: `${ORIGIN}/trasy/cesta-marie/?z=1#mapa` });
    expect(await sw.caches.store.get('sats-pages').get(`${ORIGIN}/trasy/cesta-marie/`).text()).toContain('trasa');
    expect(sw.caches.store.get('sats-static').has(`${ORIGIN}/_next/static/chunks/p.js`)).toBe(true);
  });

  it('už uloženú stránku znova nesťahuje; cudzí web a iné správy ignoruje', async () => {
    const sw = loadSw({ cachesInit: { 'sats-pages': [[`${ORIGIN}/trasy/`, html('uložená')]] } });
    await message(sw, { type: 'save-page', url: `${ORIGIN}/trasy/` });
    await message(sw, { type: 'save-page', url: 'https://iny-web.sk/' });
    await message(sw, { type: 'nieco-ine', url: `${ORIGIN}/miesta/` });
    await message(sw, null);
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it('bez siete nezlyhá a nič neuloží', async () => {
    const sw = loadSw({ network: offlineNetwork });
    await expect(message(sw, { type: 'save-page', url: `${ORIGIN}/miesta/devin/` })).resolves.toBeUndefined();
    expect(sw.caches.store.get('sats-pages')?.size ?? 0).toBe(0);
  });
});

describe('sw.js – dáta JSON /geo/ (T4-07)', () => {
  const GEO = '/geo/trasy/cesta-marie.json';

  it('online: zo siete a uloží; bez siete z uloženej kópie', async () => {
    let online = true;
    const sw = loadSw({ network: async () => { if (!online) throw new TypeError('Failed to fetch'); return new Response('{"type":"Feature"}'); } });
    const first = fetchEvent(GEO);
    sw.listeners.fetch(first);
    expect(await (await first.settled()).text()).toBe('{"type":"Feature"}');
    online = false;
    const second = fetchEvent(GEO);
    sw.listeners.fetch(second);
    expect(await (await second.settled()).text()).toBe('{"type":"Feature"}');
  });

  it('bez siete a bez kópie: rovnaká chyba ako bez SW (mapa ukáže svoju chybu)', async () => {
    const sw = loadSw({ network: offlineNetwork });
    const e = fetchEvent(GEO);
    sw.listeners.fetch(e);
    await expect(e.settled()).rejects.toThrow('Failed to fetch');
  });

  it('chybu servera (404) vráti, ale neuloží', async () => {
    const sw = loadSw({ network: async () => new Response('x', { status: 404 }) });
    const e = fetchEvent(GEO);
    sw.listeners.fetch(e);
    expect((await e.settled()).status).toBe(404);
    expect(sw.caches.store.get('sats-data')?.size ?? 0).toBe(0);
  });
});

describe('sw.js – statické súbory (cache-first)', () => {
  it('prvý raz zo siete a uloží, druhý raz z cache bez siete', async () => {
    const sw = loadSw();
    const first = fetchEvent('/_next/static/chunks/main-1.js');
    sw.listeners.fetch(first);
    expect(await (await first.settled()).text()).toBe(`network ${ORIGIN}/_next/static/chunks/main-1.js`);
    const second = fetchEvent('/_next/static/chunks/main-1.js');
    sw.listeners.fetch(second);
    expect(await (await second.settled()).text()).toBe(`network ${ORIGIN}/_next/static/chunks/main-1.js`);
    expect(sw.fetch).toHaveBeenCalledTimes(1);
  });

  it('neúspešnú odpoveď (404) neuloží', async () => {
    const sw = loadSw({ network: async () => new Response('x', { status: 404 }) });
    const e = fetchEvent('/_next/static/chunks/zly.js');
    sw.listeners.fetch(e);
    await e.settled();
    expect(sw.caches.store.get('sats-static')?.size ?? 0).toBe(0);
  });
});

describe('sw.js – dlaždice PMTiles (T4-08)', () => {
  const TILES = '/tiles/sats.pmtiles';
  const KEY = (r) => `${ORIGIN}${TILES}?sw-range=${r}`;
  /** Server s Range: vráti 206 s Content-Range a ETag (ako GitHub Pages). */
  const rangeServer = (etag = '"v1"') => async (req) => {
    const range = req.headers?.get('range') ?? '';
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(range) ?? [];
    return new Response(`data ${a}-${b} ${etag}`, {
      status: 206,
      headers: { 'content-range': `bytes ${a}-${b}/1000000`, etag, 'content-type': 'application/octet-stream' },
    });
  };
  const get = (sw, range) => {
    const e = fetchEvent(TILES, { headers: { range: `bytes=${range}` } });
    sw.listeners.fetch(e);
    return e;
  };

  it('online: odpoveď 206 zo siete bez zmeny a kópia rozsahu v cache', async () => {
    const sw = loadSw({ network: rangeServer() });
    const res = await get(sw, '0-16383').settled();
    expect(res.status).toBe(206);
    expect(await res.text()).toBe('data 0-16383 "v1"');
    const saved = sw.caches.store.get('sats-tiles-meta-v1').get(KEY('0-16383')); // hlavička -> meta cache
    expect(saved.status).toBe(200); // Cache API 206 neprijme
    expect(saved.headers.get('content-range')).toBe('bytes 0-16383/1000000');
  });

  it('bez siete: uložený rozsah ako 206 s pôvodným Content-Range a ETag', async () => {
    let online = true;
    const server = rangeServer();
    const sw = loadSw({ network: async (r) => { if (!online) throw new TypeError('Failed to fetch'); return server(r); } });
    await get(sw, '16384-20000').settled();
    online = false;
    const res = await get(sw, '16384-20000').settled();
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 16384-20000/1000000');
    expect(res.headers.get('etag')).toBe('"v1"');
    expect(await res.text()).toBe('data 16384-20000 "v1"');
  });

  it('bez siete a bez uloženého rozsahu: rovnaká chyba ako bez SW', async () => {
    const sw = loadSw({ network: offlineNetwork });
    await expect(get(sw, '0-16383').settled()).rejects.toThrow('Failed to fetch');
  });

  it('nové nasadenie (iný ETag) zmaže kúsky starého súboru', async () => {
    let etag = '"v1"';
    const sw = loadSw({ network: async (r) => rangeServer(etag)(r) });
    await get(sw, '0-16383').settled();
    await get(sw, '16384-20000').settled();
    etag = '"v2"';
    await get(sw, '0-16383').settled();
    expect([...sw.caches.store.get('sats-tiles-v1').keys()]).toEqual([]);
    const meta = sw.caches.store.get('sats-tiles-meta-v1');
    expect([...meta.keys()]).toEqual([KEY('0-16383')]);
    expect(meta.get(KEY('0-16383')).headers.get('etag')).toBe('"v2"');
  });

  it('server bez podpory Range (200, celý súbor) – vráti sa, ale neuloží', async () => {
    const sw = loadSw({ network: async () => new Response('cely subor', { status: 200 }) });
    const res = await get(sw, '0-16383').settled();
    expect(res.status).toBe(200);
    expect(sw.caches.store.get('sats-tiles-v1')?.size ?? 0).toBe(0);
  });

  it('najviac 1000 dlaždíc; najstaršie sa zmažú', async () => {
    const entries = Array.from({ length: 1000 }, (_, i) => [KEY(`${(i + 1) * 10}-${(i + 1) * 10 + 9}`), new Response('x', { headers: { etag: '"v1"' } })]);
    const sw = loadSw({ network: rangeServer(), cachesInit: { 'sats-tiles-v1': entries } });
    await get(sw, '999000-999999').settled();
    const keys = [...sw.caches.store.get('sats-tiles-v1').keys()];
    expect(keys).toHaveLength(1000);
    expect(keys[0]).toBe(KEY('20-29'));
    expect(keys.at(-1)).toBe(KEY('999000-999999'));
  });

  /** Hlavička PMTiles v3 so začiatkom dát dlaždíc na `tileData` (bajt 56). */
  const pmtilesServer = (tileData) => async (req) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(req.headers?.get('range') ?? '') ?? [];
    let body = `data ${a}-${b}`;
    if (Number(a) === 0) {
      const buf = new Uint8Array(16384);
      buf.set([...'PMTiles'].map((c) => c.charCodeAt(0)));
      buf[7] = 3;
      new DataView(buf.buffer).setBigUint64(56, BigInt(tileData), true);
      body = buf;
    }
    return new Response(body, { status: 206, headers: { 'content-range': `bytes ${a}-${b}/1000000`, etag: '"v1"' } });
  };

  it('hlavička a adresáre (pred dátami dlaždíc) idú do meta cache, dlaždice do sats-tiles-v1 (T5-09)', async () => {
    const sw = loadSw({ network: pmtilesServer(50000) });
    await get(sw, '0-16383').settled();
    await get(sw, '20000-29999').settled(); // listový adresár
    await get(sw, '60000-60999').settled(); // dlaždica
    expect([...sw.caches.store.get('sats-tiles-meta-v1').keys()]).toEqual([KEY('0-16383'), KEY('20000-29999')]);
    expect([...sw.caches.store.get('sats-tiles-v1').keys()]).toEqual([KEY('60000-60999')]);
  });

  it('hlavička nevypadne ani pri plnej cache dlaždíc a bez siete sa vráti (T5-09)', async () => {
    let online = true;
    const server = pmtilesServer(50000);
    const tiles = Array.from({ length: 1000 }, (_, i) => [KEY(`${100000 + i * 10}-${100000 + i * 10 + 9}`), new Response('x', { headers: { etag: '"v1"' } })]);
    const sw = loadSw({ network: async (r) => { if (!online) throw new TypeError('Failed to fetch'); return server(r); }, cachesInit: { 'sats-tiles-v1': tiles } });
    await get(sw, '0-16383').settled();
    for (let i = 0; i < 5; i++) await get(sw, `${900000 + i * 10}-${900000 + i * 10 + 9}`).settled();
    expect(sw.caches.store.get('sats-tiles-v1').size).toBe(1000);
    online = false;
    const res = await get(sw, '0-16383').settled();
    expect(res.status).toBe(206);
  });
});

describe('sw.js – písma a ikony podkladovej mapy /map/ (T4-02)', () => {
  const FONT = '/map/fonts/Noto%20Sans%20Regular/0-255.pbf';

  it('prvý raz zo siete a uloží, potom z cache aj bez siete', async () => {
    let online = true;
    const sw = loadSw({ network: async (r) => { if (!online) throw new TypeError('Failed to fetch'); return new Response(`glyphs ${r.url}`); } });
    const first = fetchEvent(FONT);
    sw.listeners.fetch(first);
    await first.settled();
    online = false;
    const second = fetchEvent(FONT);
    sw.listeners.fetch(second);
    expect(await (await second.settled()).text()).toBe(`glyphs ${ORIGIN}${FONT}`);
    expect([...sw.caches.store.get('sats-map-v1').keys()]).toEqual([`${ORIGIN}${FONT}`]);
  });

  it('najviac 80 súborov; najstaršie sa zmažú', async () => {
    const entries = Array.from({ length: 80 }, (_, i) => [`${ORIGIN}/map/fonts/x/${i}.pbf`, new Response('x')]);
    const sw = loadSw({ cachesInit: { 'sats-map-v1': entries } });
    const e = fetchEvent('/map/sprites/light.png');
    sw.listeners.fetch(e);
    await e.settled();
    const keys = [...sw.caches.store.get('sats-map-v1').keys()];
    expect(keys).toHaveLength(80);
    expect(keys.at(-1)).toBe(`${ORIGIN}/map/sprites/light.png`);
  });

  it('štýl mapy (.json) zo siete a uloží – po novom nasadení nový štýl; bez siete uložený', async () => {
    let version = 1;
    let online = true;
    const sw = loadSw({ network: async () => { if (!online) throw new TypeError('Failed to fetch'); return new Response(`style v${version}`); } });
    const get = async () => { const e = fetchEvent('/map/style-sk.json'); sw.listeners.fetch(e); return (await e.settled()).text(); };
    expect(await get()).toBe('style v1');
    version = 2;
    expect(await get()).toBe('style v2');
    online = false;
    expect(await get()).toBe('style v2');
  });

  it('podcesta GitHub Pages: /sats-seo-gis/map/ spracuje', () => {
    const sw = loadSw({ basePath: '/sats-seo-gis' });
    const e = fetchEvent('/sats-seo-gis/map/sprites/light.json');
    sw.listeners.fetch(e);
    expect(e.respondWith).toHaveBeenCalled();
  });
});
