#!/usr/bin/env node
// =============================================================================
// Písma, ikony a štýl podkladovej mapy (T4-02) -> app/public/map/{fonts,sprites,style-*.json}
// -----------------------------------------------------------------------------
// Štýl z basemapStyle.ts ich načítava z nášho webu (nie z cudzieho servera – aj kvôli offline, T4-08).
// Zdroj: github.com/protomaps/basemaps-assets na pevnom commite (písma Noto Sans – SIL OFL 1.1, ikony
// z MIT tangrams/icons; licencia písma OFL.txt a licencia ikon map-licences/sprites-LICENSE.md sa kopírujú
// vedľa). Archív sa pred rozbalením overí podľa SHA256 (aj zadaný cez MAP_ASSETS_ARCHIVE). Do gitu nejdú (~14 MB), sťahuje ich Deploy a lokálne:
//   npm run map-assets
// Štýl (style-sk.json, style-en.json) vždy znova vygeneruje build-map-style.mjs; písma a ikony stiahne
// len vtedy, keď ešte nie sú (súbor VERSION sedí).
// =============================================================================
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeBasemapStyles } from './build-map-style.mjs';

const COMMIT = '028c18f713baecad011301ff7a69acc39bcc2ae7';
// SHA256 archívu codeload.github.com pre COMMIT; pri zmene commitu ho treba prepočítať:
//   curl -sSL <URL_TGZ> | sha256sum
const SHA256 = '57e40e8c512bd8042d0a3a251f19d0d1c8523ad963c666c3c6643bada4dc92d0';
const URL_TGZ = `https://codeload.github.com/protomaps/basemaps-assets/tar.gz/${COMMIT}`;
// písma vrstiev @protomaps/basemaps a BASEMAP_FONT (Devanagari štýl nahrádza za Regular – v SR ho netreba
// a v repozitári je zložené zo symlinkov, ktoré tar na Windows nevie vytvoriť)
const FONTS = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic'];
// ikony pre svetlý štýl (@protomaps/basemaps v5 -> sprity v4), 1× a 2× hustota
const SPRITES = ['light.json', 'light.png', 'light@2x.json', 'light@2x.png'];

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'map');
const versionFile = path.join(OUT, 'VERSION');
// licencia ikon (MIT vyžaduje priložiť copyright notice) – archív ju neobsahuje, je v repozitári
const SPRITES_LICENSE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'map-licences', 'sprites-LICENSE.md');

if (fs.existsSync(versionFile) && fs.readFileSync(versionFile, 'utf8').trim() === COMMIT) {
  console.log(`Písma a ikony mapy sú aktuálne (${OUT})`);
  copySpritesLicense();
  writeStyles();
  process.exit(0);
}

function copySpritesLicense() {
  fs.copyFileSync(SPRITES_LICENSE, path.join(OUT, 'sprites', 'LICENSE.md'));
}

function writeStyles() {
  writeBasemapStyles(OUT);
  console.log(`✓ štýl podkladovej mapy -> ${path.join(OUT, 'style-{sk,en}.json')}`);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'map-assets-'));
try {
  // MAP_ASSETS_ARCHIVE = už stiahnutý archív (napr. bez prístupu na GitHub); inak sa stiahne
  let archive = process.env.MAP_ASSETS_ARCHIVE;
  if (!archive) {
    console.log(`↓ ${URL_TGZ}`);
    const res = await fetch(URL_TGZ);
    if (!res.ok) throw new Error(`sťahovanie zlyhalo: HTTP ${res.status}`);
    archive = path.join(tmp, 'assets.tgz');
    fs.writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
  }
  const digest = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
  if (digest !== SHA256) throw new Error(`archív nesedí: SHA256 ${digest}, čakaný ${SHA256}`);
  // rozbaliť len to, čo treba (bez symlinkov iných písiem)
  const prefix = `basemaps-assets-${COMMIT}`;
  const members = [...FONTS.map((f) => `${prefix}/fonts/${f}`), `${prefix}/fonts/OFL.txt`, `${prefix}/sprites/v4`];
  execFileSync('tar', ['-xzf', archive, '-C', tmp, ...members]);
  const src = path.join(tmp, prefix);

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'fonts'), { recursive: true });
  fs.mkdirSync(path.join(OUT, 'sprites'), { recursive: true });
  for (const font of FONTS) fs.cpSync(path.join(src, 'fonts', font), path.join(OUT, 'fonts', font), { recursive: true });
  fs.copyFileSync(path.join(src, 'fonts', 'OFL.txt'), path.join(OUT, 'fonts', 'OFL.txt'));
  for (const file of SPRITES) fs.copyFileSync(path.join(src, 'sprites', 'v4', file), path.join(OUT, 'sprites', file));
  copySpritesLicense();
  fs.writeFileSync(versionFile, `${COMMIT}\n`);
  const count = FONTS.reduce((n, f) => n + fs.readdirSync(path.join(OUT, 'fonts', f)).length, 0);
  console.log(`✓ ${FONTS.length} písma (${count} súborov) a ${SPRITES.length} súbory ikon -> ${OUT}`);
  writeStyles();
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
