// =============================================================================
// Záťažový test API v k6 (T4-13, S4-5). Cieľ z dokumentácie (kap. 5.8, tab. 5.3): API p95 < 300 ms.
// -----------------------------------------------------------------------------
// Profily (PROFILE=…):
//   smoke   10 požiadaviek/s, 30 s      – každý PR v CI (ci.yml, job api-load), REPOSITORY=file
//   load    nábeh na 50 req/s, 3 min    – ručne / v noci proti PostGIS (load-test.yml)
//   stress  nábeh až na 300 req/s       – hľadanie hranice (ručne); prekročenie prahov sa čaká, make ho nezhodí
// Mix požiadaviek kopíruje, ako web API naozaj volá: najčastejšie „miesta v okolí“ (stránky miest a trás,
// NearbyPois), filtre na úvode (kategória, kraj, T4-17), vyhľadávanie (T4-16), detaily, zoznamy, health
// a aj chybové prípady (404, 422), ktoré musia byť rovnako rýchle a nesmú spadnúť na 500.
// Hodnoty (slugy, súradnice, kategórie, kraje) sú zo seedu data/seed/*.json – nič vymyslené.
//
// Brány (thresholds) – keď neprejdú, k6 skončí kódom 99 a CI je červené:
//   http_req_duration p(95) < P95_MS (300) – celkovo aj pre každý endpoint zvlášť
//   http_req_failed < 1 %  (404/422 v negatívnych prípadoch sú očakávané, nerátajú sa)
//   checks > 99 %          (stav, JSON, tvar odpovede)
//   dropped_iterations = 0 (API stíha plánovanú záťaž)
// Kontrola kontroly: P95_MS=1 musí beh zhodiť (CI to overuje v samostatnom kroku).
//
// Spustenie (k6 netreba inštalovať, stačí Docker):  make load-smoke | make load-test
//   docker run --rm -i --network host -v "$PWD:/w" -w /w grafana/k6 run -e BASE_URL=http://localhost:8000 backend/load/api.js
// Podrobnosti a namerané výsledky: docs/k6-testing.md
// =============================================================================
import http from 'k6/http';
import { check, group } from 'k6';
import { SharedArray } from 'k6/data';

const BASE = (__ENV.BASE_URL || 'http://localhost:8000').replace(/\/$/, '') + '/api/v1';
const PROFILE = __ENV.PROFILE || 'smoke';
const P95_MS = Number(__ENV.P95_MS || 300);
const SUMMARY_DIR = __ENV.SUMMARY_DIR || '';

// ---------------------------------------------------------------- dáta zo seedu (načítajú sa raz, zdieľane)
const seed = JSON.parse(open('../../data/seed/paths.json'));
const POIS = new SharedArray('pois', () => seed.pois.map((p) => ({ slug: p.slug, lat: p.lat, lon: p.lon, region: p.region })));
const PATHS = new SharedArray('paths', () => seed.paths.map((p) => p.slug));
const CATEGORIES = new SharedArray('categories', () => [...new Set(seed.pois.map((p) => p.category))]);
const REGIONS = new SharedArray('regions', () => JSON.parse(open('../../data/seed/regions.json')).regions.map((r) => r.code));
// hľadané výrazy: začiatky skutočných názvov, aj bez diakritiky (API to podporuje)
const QUERIES = ['hrad', 'zamok', 'bojn', 'devin', 'stiav', 'muze', 'kupele', 'jaskyna', 'tatry', 'levoc'];

// ---------------------------------------------------------------- profily záťaže
const PROFILES = {
  smoke: { executor: 'constant-arrival-rate', rate: 10, timeUnit: '1s', duration: __ENV.DURATION || '30s', preAllocatedVUs: 10, maxVUs: 30 },
  load: {
    executor: 'ramping-arrival-rate', startRate: 5, timeUnit: '1s', preAllocatedVUs: 30, maxVUs: 150,
    stages: [{ target: 50, duration: '1m' }, { target: 50, duration: '3m' }, { target: 0, duration: '30s' }],
  },
  stress: {
    executor: 'ramping-arrival-rate', startRate: 10, timeUnit: '1s', preAllocatedVUs: 50, maxVUs: 400,
    stages: [{ target: 100, duration: '1m' }, { target: 200, duration: '2m' }, { target: 300, duration: '1m' }, { target: 0, duration: '30s' }],
  },
};
if (!PROFILES[PROFILE]) throw new Error(`neznámy PROFILE=${PROFILE} (smoke | load | stress)`);

/** Endpointy a ich váha v mixe (súčet 100). Každý má vlastný tag `endpoint` a vlastnú bránu p95. */
const ENDPOINTS = [
  ['pois_near', 30],
  ['pois_filter', 15],
  ['pois_search', 15],
  ['poi_detail', 12],
  ['path_detail', 8],
  ['paths', 5],
  ['regions_categories', 5],
  ['health', 4],
  ['not_found', 3],
  ['bad_request', 3],
];

const thresholds = {
  http_req_duration: [`p(95)<${P95_MS}`],
  http_req_failed: ['rate<0.01'],
  checks: ['rate>0.99'],
  // k6 nestihol poslať požiadavku v plánovanom čase = API je preťažené (všetky VU čakajú na odpoveď)
  dropped_iterations: ['count<1'],
};
for (const [name] of ENDPOINTS) thresholds[`http_req_duration{endpoint:${name}}`] = [`p(95)<${P95_MS}`];

export const options = {
  scenarios: { api: PROFILES[PROFILE] },
  thresholds,
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  // 404 a 422 posielame zámerne – očakávaný stav sa do http_req_failed nezaráta (responseCallback pri požiadavke)
  userAgent: 'sats-seo-gis-k6/1.0',
};

// ---------------------------------------------------------------- pomocné
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const ok200 = http.expectedStatuses(200);

function weighted() {
  let r = Math.random() * 100;
  for (const [name, w] of ENDPOINTS) {
    if ((r -= w) < 0) return name;
  }
  return ENDPOINTS[0][0];
}

function get(endpoint, path, expected = ok200) {
  return http.get(BASE + path, { tags: { endpoint, name: endpoint }, responseCallback: expected });
}

const json = (r) => {
  try {
    return r.json();
  } catch {
    return undefined;
  }
};
const isList = (r) => Array.isArray(json(r));

// ---------------------------------------------------------------- jedna iterácia = jedna požiadavka z mixu
export default function () {
  const endpoint = weighted();
  group(endpoint, () => {
    switch (endpoint) {
      case 'pois_near': {
        // stránka miesta/trasy: okolie bodu, polomer ako NearbyPois (2–10 km), niekedy s kategóriou
        const p = pick(POIS);
        const cat = Math.random() < 0.3 ? `&category=${pick(CATEGORIES)}` : '';
        const r = get(endpoint, `/pois?near=${p.lat},${p.lon}&r=${pick([2000, 5000, 10000])}${cat}`);
        check(r, { 'near: 200': (x) => x.status === 200, 'near: zoznam': isList });
        break;
      }
      case 'pois_filter': {
        // filtre na úvode (T4-17): kategória, kraj alebo oboje
        const q = [Math.random() < 0.7 ? `category=${pick(CATEGORIES)}` : '', Math.random() < 0.6 ? `region=${pick(REGIONS)}` : '']
          .filter(Boolean).join('&') || `region=${pick(REGIONS)}`;
        const r = get(endpoint, `/pois?${q}&limit=100`);
        check(r, { 'filter: 200': (x) => x.status === 200, 'filter: zoznam': isList });
        break;
      }
      case 'pois_search': {
        const r = get(endpoint, `/pois?q=${pick(QUERIES)}&limit=20`);
        check(r, { 'search: 200': (x) => x.status === 200, 'search: zoznam': isList });
        break;
      }
      case 'poi_detail': {
        const p = pick(POIS);
        const r = get(endpoint, `/pois/${p.slug}`);
        check(r, { 'poi: 200': (x) => x.status === 200, 'poi: správny slug': (x) => json(x)?.slug === p.slug });
        break;
      }
      case 'path_detail': {
        const slug = pick(PATHS);
        const r = get(endpoint, `/paths/${slug}`);
        check(r, {
          'path: 200': (x) => x.status === 200,
          'path: zastávky': (x) => json(x)?.slug === slug && Array.isArray(json(x)?.stops) && json(x).stops.length > 0,
        });
        break;
      }
      case 'paths': {
        const r = get(endpoint, '/paths');
        check(r, { 'paths: 200': (x) => x.status === 200, 'paths: všetky trasy': (x) => json(x)?.length === PATHS.length });
        break;
      }
      case 'regions_categories': {
        const regions = get(endpoint, '/regions');
        const categories = get(endpoint, '/categories');
        check(regions, { 'regions: 8 krajov': (x) => x.status === 200 && json(x)?.length === 8 });
        check(categories, { 'categories: 200': (x) => x.status === 200 && isList(x) });
        break;
      }
      case 'health': {
        const r = get(endpoint, '/health');
        check(r, { 'health: ok': (x) => x.status === 200 && json(x)?.status === 'ok' });
        break;
      }
      case 'not_found': {
        const r = Math.random() < 0.5
          ? get(endpoint, '/pois/neexistujuce-miesto', http.expectedStatuses(404))
          : get(endpoint, '/paths/neexistujuca-trasa', http.expectedStatuses(404));
        check(r, { '404: neznámy slug': (x) => x.status === 404 });
        break;
      }
      case 'bad_request': {
        const bad = pick(['/pois?near=abc', '/pois?near=48.1,17.1&q=hrad', '/pois?region=XX', '/pois?q=a', '/pois?near=48.1,17.1&r=999999']);
        const r = get(endpoint, bad, http.expectedStatuses(422));
        check(r, { '422: chybný vstup, nie 500': (x) => x.status === 422 });
        break;
      }
    }
  });
}

// ---------------------------------------------------------------- overenie pred behom a súhrn
export function setup() {
  const r = http.get(`${BASE}/health`);
  if (r.status !== 200) throw new Error(`API na ${BASE} neodpovedá (health ${r.status}) – spusti ho najprv`);
  const h = r.json();
  console.log(`API ${BASE}: repository=${h.repository}, database=${h.database}, version=${h.version}; profil ${PROFILE}, brána p95 < ${P95_MS} ms`);
  return { repository: h.repository };
}

export function handleSummary(data) {
  const m = data.metrics;
  const p95 = (key) => m[key]?.values?.['p(95)'];
  const rows = ENDPOINTS.map(([name]) => {
    const v = p95(`http_req_duration{endpoint:${name}}`);
    return `  ${name.padEnd(20)} p95 ${v === undefined ? '–' : v.toFixed(1).padStart(7)} ms`;
  });
  const failedThresholds = Object.entries(m).filter(([, v]) => v.thresholds && Object.values(v.thresholds).some((t) => !t.ok)).map(([k]) => k);
  const text = [
    '',
    `k6 – API ${BASE} · profil ${PROFILE} · brána p95 < ${P95_MS} ms`,
    `  požiadavky          ${m.http_reqs?.values?.count ?? 0} (${(m.http_reqs?.values?.rate ?? 0).toFixed(1)}/s)`,
    `  p95 celkovo         ${(p95('http_req_duration') ?? 0).toFixed(1)} ms (p99 ${(m.http_req_duration?.values?.['p(99)'] ?? 0).toFixed(1)} ms, max ${(m.http_req_duration?.values?.max ?? 0).toFixed(1)} ms)`,
    `  chybovosť           ${((m.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2)} %`,
    `  checks              ${((m.checks?.values?.rate ?? 0) * 100).toFixed(2)} %`,
    `  vypadnuté iterácie  ${m.dropped_iterations?.values?.count ?? 0} (max VU ${m.vus_max?.values?.max ?? '–'})`,
    ...rows,
    failedThresholds.length ? `  NEPREŠLO: ${failedThresholds.join(', ')}` : '  všetky brány prešli',
    '',
  ].join('\n');
  const out = { stdout: text };
  if (SUMMARY_DIR) {
    out[`${SUMMARY_DIR}/k6-${PROFILE}.json`] = JSON.stringify(data, null, 2);
    out[`${SUMMARY_DIR}/k6-${PROFILE}.txt`] = text;
  }
  return out;
}
