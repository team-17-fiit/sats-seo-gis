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
      put: async (req, res) => void c.set(keyOf(req), res),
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
function loadSw({ basePath = '', cachesInit = {}, network } = {}) {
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
    clients: { claim: vi.fn(async () => {}) },
    skipWaiting: vi.fn(async () => {}),
  };
  const caches = fakeCaches(cachesInit);
  const fetch = vi.fn(network ?? (async (req) => new Response(`network ${req.url}`, { status: 200 })));
  class Request {
    constructor(url, init = {}) {
      this.url = new URL(url, ORIGIN).href;
      this.cache = init.cache;
    }
  }
  vm.runInNewContext(code, { self, caches, fetch, Request, Response, URL, Promise, Set, Math, JSON, console });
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

  it('activate zmaže naše staré cache, nechá dlaždice (T4-08) a cudzie cache, zapne navigation preload', async () => {
    const sw = loadSw({ cachesInit: { 'sats-shell-old': [], 'sats-shell-test': [], 'sats-static': [], 'sats-tiles-v1': [], 'iny-web': [] } });
    await lifecycle(sw, 'activate');
    expect([...sw.caches.store.keys()].sort()).toEqual(['iny-web', 'sats-shell-test', 'sats-static', 'sats-tiles-v1']);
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
    ['dlaždice .pmtiles (T4-08)', '/tiles/sats.pmtiles', {}],
    ['dlaždice .pmtiles s Range', '/tiles/sats.pmtiles', { headers: { range: 'bytes=0-16383' } }],
    ['iná doména (OpenFreeMap)', 'https://tiles.openfreemap.org/styles/liberty', {}],
    ['POST', '/api/v1/x', { method: 'POST' }],
    ['iná požiadavka s Range', '/video.mp4', { headers: { range: 'bytes=0-' } }],
    ['dáta JSON (cache pridá T4-07)', '/data/paths.json', {}],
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

  it('podcesta GitHub Pages: dlaždice ani tam nespracuje, statické súbory áno', () => {
    const sw = loadSw({ basePath: '/sats-seo-gis' });
    const tiles = fetchEvent('/sats-seo-gis/tiles/sats.pmtiles', { headers: { range: 'bytes=0-1' } });
    const css = fetchEvent('/sats-seo-gis/_next/static/css/a1.css');
    sw.listeners.fetch(tiles);
    sw.listeners.fetch(css);
    expect(tiles.respondWith).not.toHaveBeenCalled();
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
