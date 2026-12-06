// =============================================================================
// Štýl vlastnej podkladovej mapy (T4-02) -> app/public/map/style-sk.json, style-en.json
// -----------------------------------------------------------------------------
// Vrstvy @protomaps/basemaps (svetlý štýl) nad basemap.pmtiles (T4-01), písma a ikony z /map/ (fetch-map-assets.mjs).
// Generuje sa pri `npm run map-assets` (Deploy), nie v prehliadači – mapa si stiahne len JSON (~10 kB gzip),
// knižnica štýlu nepridá nič do JavaScriptu mapy (rozpočet MapLibre 215 kB, docs/methodology/performance-budgets.md).
// Adresy obsahujú zástupný text __SITE__ (napr. https://team-17-fiit.github.io/sats-seo-gis), ktorý
// v prehliadači nahradí lib/map/basemapStyle.ts – ten istý súbor tak funguje lokálne aj na GitHub Pages.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { layers, namedFlavor } from '@protomaps/basemaps';

export const SITE = '__SITE__';
export const BASEMAP_SOURCE = 'protomaps';
export const BASEMAP_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://protomaps.com">Protomaps</a>';
/** Farby zvýraznených ciest pre peších a cyklistov (Protomaps ich kreslí takmer neviditeľne). */
export const PATH_COLORS = { foot: '#8d6e63', cycle: '#1e88e5', track: '#a1887f' };

/**
 * Chodníky a cyklotrasy: Protomaps má vrstvu `roads_other` (kind other/path) svetlosivú a od z14 tenkú.
 * Cesty pre peších a bicykle (kind=path) dostanú vlastnú vrstvu – farbu podľa druhu, prerušovanú čiaru, od z12.
 */
function highlightPaths(list) {
  const i = list.findIndex((l) => l.id === 'roads_other');
  if (i === -1) return list;
  const other = list[i];
  const onlyOther = {
    ...other,
    filter: ['all', ['!has', 'is_tunnel'], ['!has', 'is_bridge'], ['==', 'kind', 'other'], ['!=', 'kind_detail', 'pier']],
  };
  const paths = {
    id: 'roads_paths',
    type: 'line',
    source: other.source,
    'source-layer': other['source-layer'],
    minzoom: 12,
    filter: ['all', ['!has', 'is_tunnel'], ['==', 'kind', 'path']],
    paint: {
      'line-color': ['match', ['get', 'kind_detail'], 'cycleway', PATH_COLORS.cycle, 'track', PATH_COLORS.track, PATH_COLORS.foot],
      'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 15, 1.6, 18, 3],
      'line-dasharray': [3, 1.5],
    },
  };
  return [...list.slice(0, i), onlyOther, paths, ...list.slice(i + 1)];
}

/** Písmo pre devanágari (hindčina…) v SR netreba a nesťahujeme ho – nahradí sa bežným písmom. */
function onlyDownloadedFonts(list) {
  return JSON.parse(JSON.stringify(list).replaceAll('Noto Sans Devanagari Regular v1', 'Noto Sans Regular'));
}

/** Celý štýl MapLibre pre podkladovú mapu (jazyk názvov sk/en); naše vrstvy pridá adaptér nad ňu. */
export function buildBasemapStyle(lang) {
  return {
    version: 8,
    glyphs: `${SITE}/map/fonts/{fontstack}/{range}.pbf`,
    sprite: `${SITE}/map/sprites/light`,
    sources: {
      [BASEMAP_SOURCE]: { type: 'vector', url: `pmtiles://${SITE}/tiles/basemap.pmtiles`, attribution: BASEMAP_ATTRIBUTION },
    },
    layers: highlightPaths(onlyDownloadedFonts(layers(BASEMAP_SOURCE, namedFlavor('light'), { lang }))),
  };
}

/** Zapíše style-sk.json a style-en.json do priečinka `outDir`. */
export function writeBasemapStyles(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const lang of ['sk', 'en']) {
    fs.writeFileSync(path.join(outDir, `style-${lang}.json`), JSON.stringify(buildBasemapStyle(lang)));
  }
}
