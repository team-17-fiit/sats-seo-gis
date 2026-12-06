// Štýl vlastnej podkladovej mapy (T4-02): build-map-style.mjs (pri nasadení) + lib/map/basemapStyle.ts (v prehliadači).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASEMAP_FONT, basemapStylePath, resolveBasemapStyle, SITE_PLACEHOLDER } from '../src/lib/map/basemapStyle';
import { BASEMAP_SOURCE, buildBasemapStyle, PATH_COLORS, SITE } from './build-map-style.mjs';

const SITE_URL = 'https://team-17-fiit.github.io/sats-seo-gis';
const style = resolveBasemapStyle(JSON.stringify(buildBasemapStyle('sk')), `${SITE_URL}/`);
const json = JSON.stringify(style);

/** Písma, ktoré sťahuje fetch-map-assets.mjs (zoznam FONTS). */
const downloaded = (() => {
  const src = readFileSync(path.join(process.cwd(), 'scripts', 'fetch-map-assets.mjs'), 'utf8');
  return JSON.parse(src.match(/const FONTS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
})();

describe('štýl vlastnej podkladovej mapy (T4-02)', () => {
  it('zástupný text adresy webu je rovnaký pri nasadení aj v prehliadači', () => {
    expect(SITE).toBe(SITE_PLACEHOLDER);
    expect(json).not.toContain(SITE_PLACEHOLDER);
  });

  it('podkladová mapa je náš basemap.pmtiles (pmtiles:// s podcestou GitHub Pages)', () => {
    expect(style.sources[BASEMAP_SOURCE]).toMatchObject({ type: 'vector', url: `pmtiles://${SITE_URL}/tiles/basemap.pmtiles` });
    expect(Object.keys(style.sources)).toEqual([BASEMAP_SOURCE]);
  });

  it('písma a ikony z nášho webu, žiadna adresa OpenFreeMap ani iného servera', () => {
    expect(style.glyphs).toBe(`${SITE_URL}/map/fonts/{fontstack}/{range}.pbf`);
    expect(style.sprite).toBe(`${SITE_URL}/map/sprites/light`);
    expect(json).not.toMatch(/openfreemap|protomaps\.github\.io|api\.protomaps/);
  });

  it('atribúcia ODbL: © OpenStreetMap contributors a Protomaps', () => {
    const { attribution } = style.sources[BASEMAP_SOURCE];
    expect(attribution).toContain('© OpenStreetMap contributors');
    expect(attribution).toContain('Protomaps');
  });

  it('každé písmo zo štýlu (aj pre počet v zhluku) sa naozaj sťahuje do /map/fonts', () => {
    const fonts = new Set([BASEMAP_FONT, ...[...json.matchAll(/"(Noto Sans[^"]*)"/g)].map((m) => m[1])]);
    expect(fonts.size).toBeGreaterThan(1);
    for (const f of fonts) expect(downloaded, f).toContain(f);
  });

  it('názvy po slovensky na SK stránkach, po anglicky na EN', () => {
    expect(json).toContain('name:sk');
    expect(JSON.stringify(buildBasemapStyle('en'))).toContain('name:en');
    expect(basemapStylePath('sk')).toBe('/map/style-sk.json');
    expect(basemapStylePath('en')).toBe('/map/style-en.json');
    expect(basemapStylePath('')).toBe('/map/style-sk.json');
  });

  it('chodníky a cyklotrasy majú vlastnú zvýraznenú vrstvu hneď nad ostatnými cestami', () => {
    const ids = style.layers.map((l) => l.id);
    const paths = style.layers.find((l) => l.id === 'roads_paths');
    expect(ids.indexOf('roads_paths')).toBe(ids.indexOf('roads_other') + 1);
    expect(paths.minzoom).toBe(12);
    expect(JSON.stringify(paths.paint['line-color'])).toContain(PATH_COLORS.cycle);
    // roads_other už cesty pre peších nekreslí (inak by ich prekryla svetlosivá čiara)
    expect(JSON.stringify(style.layers.find((l) => l.id === 'roads_other'))).not.toContain('"path"');
  });

  it('názvy vrstiev sú jedinečné', () => {
    const ids = style.layers.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
