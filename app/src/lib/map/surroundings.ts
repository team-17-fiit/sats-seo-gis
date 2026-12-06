// Okolie na mapách stránok (T4-03): trasy a schválené miesta z vlastných dlaždíc sats.pmtiles (T4-04)
// pod vrstvami stránky. Bez dlaždíc (lokálny vývoj bez NEXT_PUBLIC_TILES) mapa ostane ako doteraz.
import type { TilesLayerSpec } from './types';

/** Farba čiary trasy z dlaždíc, keď nemá vlastnú `colour`. */
export const SURROUNDINGS_COLOR = '#1f4d3a';

/** Miesta v okolí sa na stránkach trás a miest kreslia až od tohto zoomu (približne okres a menej). */
export const SURROUNDINGS_MIN_ZOOM = 10;

export type SurroundingsOptions = {
  /** Slugy trás, ktoré sa majú z dlaždíc kresliť (TilesLayerSpec.paths); bez nich všetky. */
  paths?: readonly string[];
  /** Zoom, od ktorého sa kreslia miesta (TilesLayerSpec.poisMinZoom); bez neho od najmenšieho. */
  poisMinZoom?: number;
};

/** Vrstva okolia ako prvá v zozname vrstiev – kreslí sa pod trasou a bodmi stránky. */
export function surroundingsLayers(tilesUrl: string | null, opts: SurroundingsOptions = {}): TilesLayerSpec[] {
  if (!tilesUrl) return [];
  const { paths, poisMinZoom } = opts;
  return [
    {
      id: 'sats',
      kind: 'tiles',
      url: tilesUrl,
      color: SURROUNDINGS_COLOR,
      ...(paths && { paths }),
      ...(poisMinZoom !== undefined && { poisMinZoom }),
    },
  ];
}
