import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASEMAP_FONT, BASEMAP_SOURCE, basemapStyle, PATH_COLORS } from './basemapStyle';

const opts = {
  basemapUrl: '/sats-seo-gis/tiles/basemap.pmtiles',
  assetsUrl: 'https://team-17-fiit.github.io/sats-seo-gis/map/',
  base: 'https://team-17-fiit.github.io/sats-seo-gis/trasy/hlavna-os/',
} as const;
const style = basemapStyle({ ...opts, lang: 'sk' });
const json = JSON.stringify(style);

/** Písma, ktoré sťahuje scripts/fetch-map-assets.mjs (zoznam FONTS). */
const downloaded = (() => {
  const src = readFileSync(path.join(process.cwd(), 'scripts', 'fetch-map-assets.mjs'), 'utf8');
  return JSON.parse(src.match(/const FONTS = (\[[^\]]*\])/)![1].replace(/'/g, '"')) as string[];
})();

describe('štýl vlastnej podkladovej mapy (T4-02)', () => {
  it('podkladová mapa je náš basemap.pmtiles (pmtiles:// s podcestou GitHub Pages)', () => {
    expect(style.sources[BASEMAP_SOURCE]).toMatchObject({
      type: 'vector',
      url: 'pmtiles://https://team-17-fiit.github.io/sats-seo-gis/tiles/basemap.pmtiles',
    });
    expect(Object.keys(style.sources)).toEqual([BASEMAP_SOURCE]);
  });

  it('písma a ikony z nášho webu, žiadna adresa OpenFreeMap ani iného servera', () => {
    expect(style.glyphs).toBe('https://team-17-fiit.github.io/sats-seo-gis/map/fonts/{fontstack}/{range}.pbf');
    expect(style.sprite).toBe('https://team-17-fiit.github.io/sats-seo-gis/map/sprites/light');
    expect(json).not.toMatch(/openfreemap|protomaps\.github\.io|api\.protomaps/);
  });

  it('atribúcia ODbL: © OpenStreetMap contributors a Protomaps', () => {
    const { attribution } = style.sources[BASEMAP_SOURCE] as { attribution: string };
    expect(attribution).toContain('© OpenStreetMap contributors');
    expect(attribution).toContain('Protomaps');
  });

  it('každé písmo zo štýlu (aj pre počet v zhluku) sa naozaj sťahuje do /map/fonts', () => {
    const fonts = new Set<string>([BASEMAP_FONT]);
    // text-font býva výraz (podľa písma názvu), preto všetky reťazce "Noto Sans …" v celom štýle
    for (const [, f] of json.matchAll(/"(Noto Sans[^"]*)"/g)) fonts.add(f);
    expect(fonts.size).toBeGreaterThan(1);
    for (const f of fonts) expect(downloaded, f).toContain(f);
  });

  it('názvy po slovensky na SK stránkach, po anglicky na EN', () => {
    expect(json).toContain('name:sk');
    expect(JSON.stringify(basemapStyle({ ...opts, lang: 'en' }))).toContain('name:en');
  });

  it('chodníky a cyklotrasy majú vlastnú zvýraznenú vrstvu hneď nad ostatnými cestami', () => {
    const ids = style.layers.map((l) => l.id);
    const paths = style.layers.find((l) => l.id === 'roads_paths') as { minzoom: number; paint: Record<string, unknown> };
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
