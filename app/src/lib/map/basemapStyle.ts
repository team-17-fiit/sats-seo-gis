// Štýl vlastnej podkladovej mapy (T4-02, S4-1): vrstvy Protomaps basemap nad súborom basemap.pmtiles (T4-01),
// písma a ikony z nášho webu (/map/fonts, /map/sprites – stiahne ich scripts/fetch-map-assets.mjs).
// Bez maplibre-gl, aby sa dal testovať; MapLibreAdapter ho použije, keď je podkladová mapa nasadená.
import { layers, namedFlavor } from '@protomaps/basemaps';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { pmtilesSource } from './pmtilesSource';

/** Názov zdroja podkladovej mapy v štýle (vrstvy Protomaps naň odkazujú). */
export const BASEMAP_SOURCE = 'protomaps';
/** Písmo pre vlastné popisy nad podkladovou mapou (napr. počet v zhluku) – musí byť v /map/fonts. */
export const BASEMAP_FONT = 'Noto Sans Medium';
export const BASEMAP_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://protomaps.com">Protomaps</a>';

/** Farby zvýraznených ciest pre peších a cyklistov (Protomaps ich kreslí takmer neviditeľne). */
export const PATH_COLORS = { foot: '#8d6e63', cycle: '#1e88e5', track: '#a1887f' } as const;

type Options = {
  /** Adresa súboru podkladovej mapy, napr. /sats-seo-gis/tiles/basemap.pmtiles */
  basemapUrl: string;
  /** Absolútna adresa priečinka s písmami a ikonami, napr. https://…/sats-seo-gis/map/ */
  assetsUrl: string;
  /** Jazyk názvov (sk, en); kde chýba, použije sa miestny názov. */
  lang: 'sk' | 'en';
  /** Pre testy (mimo prehliadača); inak location.href. */
  base?: string;
};

/**
 * Chodníky a cyklotrasy: Protomaps má vrstvu `roads_other` (kind other/path) svetlosivú a od z14 tenkú.
 * Cesty pre peších a bicykle (kind=path) dostanú vlastnú vrstvu – farbu podľa druhu, prerušovanú čiaru, od z12.
 */
function highlightPaths(list: LayerSpecification[]): LayerSpecification[] {
  const i = list.findIndex((l) => l.id === 'roads_other');
  if (i === -1) return list;
  const other = list[i] as Extract<LayerSpecification, { type: 'line' }>;
  const onlyOther: LayerSpecification = {
    ...other,
    filter: ['all', ['!has', 'is_tunnel'], ['!has', 'is_bridge'], ['==', 'kind', 'other'], ['!=', 'kind_detail', 'pier']],
  };
  const paths: LayerSpecification = {
    id: 'roads_paths',
    type: 'line',
    source: other.source,
    'source-layer': other['source-layer'],
    minzoom: 12,
    filter: ['all', ['!has', 'is_tunnel'], ['==', 'kind', 'path']],
    paint: {
      'line-color': [
        'match', ['get', 'kind_detail'],
        'cycleway', PATH_COLORS.cycle,
        'track', PATH_COLORS.track,
        PATH_COLORS.foot,
      ],
      'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 15, 1.6, 18, 3],
      'line-dasharray': [3, 1.5],
    },
  };
  return [...list.slice(0, i), onlyOther, paths, ...list.slice(i + 1)];
}

/**
 * Písmo pre devanágari (hindčina…) v SR netreba a nesťahujeme ho (fetch-map-assets.mjs) – nahradí sa
 * bežným písmom, aby MapLibre nežiadal neexistujúce súbory.
 */
function onlyDownloadedFonts(list: LayerSpecification[]): LayerSpecification[] {
  return JSON.parse(JSON.stringify(list).replaceAll('Noto Sans Devanagari Regular v1', 'Noto Sans Regular'));
}

/** Celý štýl MapLibre pre podkladovú mapu; naše vrstvy (trasy, miesta) pridá adaptér nad ňu. */
export function basemapStyle({ basemapUrl, assetsUrl, lang, base }: Options): StyleSpecification {
  const assets = assetsUrl.endsWith('/') ? assetsUrl : `${assetsUrl}/`;
  return {
    version: 8,
    glyphs: `${assets}fonts/{fontstack}/{range}.pbf`,
    sprite: `${assets}sprites/light`,
    sources: {
      [BASEMAP_SOURCE]: {
        type: 'vector',
        url: pmtilesSource(basemapUrl, base),
        attribution: BASEMAP_ATTRIBUTION,
      },
    },
    layers: highlightPaths(onlyDownloadedFonts(layers(BASEMAP_SOURCE, namedFlavor('light'), { lang }) as LayerSpecification[])),
  };
}
