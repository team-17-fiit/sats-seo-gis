#!/usr/bin/env node
// =============================================================================
// Service worker po builde (T4-06): sw/sw.template.js -> out/sw.js
// -----------------------------------------------------------------------------
// Spúšťa sa automaticky v `npm run build` hneď po `next build` (statický export do out/).
//   - precache = offline stránka + CSS/JS z _next/static a ikony, ktoré offline stránka načítava
//     (zistí sa z vygenerovaného out/offline/index.html, nie ručným zoznamom),
//   - verzia = hash obsahu precache a šablóny -> prehliadač SW preinštaluje, len keď sa niečo zmenilo,
//   - podcesta z NEXT_PUBLIC_BASE_PATH (rovnako ako next.config.mjs).
// Ručne: node scripts/build-sw.mjs [--out out]
// =============================================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATE = path.join(HERE, '..', 'sw', 'sw.template.js');
export const OFFLINE_PAGE = 'offline/index.html';

/**
 * Súbory, ktoré offline stránka potrebuje, aby vyzerala a fungovala ako zvyšok webu:
 *   - CSS a JS z /_next/static/ (<link>, <script>),
 *   - ikony (<link rel="icon">) – inak by prehliadač bez siete hlásil chybu pri favicone.
 * Vynechá <script nomodule> (polyfilly pre staré prehliadače – moderný prehliadač ich nesťahuje,
 * v precache by boli zbytočných ~40 kB) a všetko mimo webu.
 */
export function staticAssets(html, basePath = '') {
  const prefix = `${basePath}/_next/static/`;
  const found = new Set();
  for (const [tag] of html.matchAll(/<(?:link|script)\b[^>]*>/gi)) {
    if (/\snomodule\b/i.test(tag)) continue;
    const url = tag.match(/\s(?:href|src)="([^"]+)"/)?.[1].split('#')[0];
    if (!url) continue;
    const isIcon = /^<link\b/i.test(tag) && /\srel="[^"]*\bicon\b[^"]*"/i.test(tag) && !/apple-touch-icon/i.test(tag);
    if (url.startsWith(prefix) && /\.(css|js)(\?|$)/.test(url)) found.add(url);
    else if (isIcon && url.startsWith(`${basePath}/`) && !url.startsWith('//')) found.add(url);
  }
  return [...found].sort();
}

/** Text out/sw.js zo šablóny: doplní verziu, podcestu a zoznam precache. */
export function renderServiceWorker(template, { version, basePath, precache }) {
  for (const marker of ["'__SW_VERSION__'", "'__BASE_PATH__'", '/* __PRECACHE__ */ []']) {
    if (!template.includes(marker)) throw new Error(`šablóna service workera neobsahuje ${marker}`);
  }
  return template
    .replace("'__SW_VERSION__'", JSON.stringify(version))
    .replace("'__BASE_PATH__'", JSON.stringify(basePath))
    .replace('/* __PRECACHE__ */ []', JSON.stringify(precache));
}

/** Vyrobí out/sw.js. Vracia { version, precache } (pre výpis a testy). */
export function buildServiceWorker({ outDir, basePath = '' }) {
  const base = basePath.replace(/\/$/, '');
  const offlineFile = path.join(outDir, OFFLINE_PAGE);
  if (!fs.existsSync(offlineFile)) {
    throw new Error(`chýba ${path.relative(process.cwd(), offlineFile)} – offline stránka (src/app/(sk)/offline/page.tsx) sa nevygenerovala`);
  }
  const offlineHtml = fs.readFileSync(offlineFile, 'utf8');
  const assets = staticAssets(offlineHtml, base);
  const precache = [`${base}/offline/`, ...assets];

  // Verzia z obsahu: šablóna + offline HTML + súbory, ktoré sa ukladajú do cache.
  const template = fs.readFileSync(TEMPLATE, 'utf8');
  const hash = crypto.createHash('sha256').update(template).update(offlineHtml);
  for (const url of assets) {
    const file = path.join(outDir, decodeURIComponent(url.slice(base.length).split('?')[0]));
    if (!fs.existsSync(file)) throw new Error(`offline stránka načítava ${url}, ale súbor ${file} v builde nie je`);
    hash.update(fs.readFileSync(file));
  }
  const version = hash.digest('hex').slice(0, 12);

  fs.writeFileSync(path.join(outDir, 'sw.js'), renderServiceWorker(template, { version, basePath: base, precache }));
  return { version, precache };
}

// spustené priamo (npm run build), nie importované z testu
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const outDir = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : 'out');
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
  try {
    const { version, precache } = buildServiceWorker({ outDir, basePath });
    console.log(`service worker: out/sw.js (verzia ${version}, precache ${precache.length} súborov)`);
  } catch (err) {
    console.error(`service worker: ${err.message}`);
    process.exit(1);
  }
}
