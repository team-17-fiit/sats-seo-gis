// Okolie na mapách stránok (T4-03): trasy a schválené miesta z vlastných dlaždíc sats.pmtiles (T4-04)
// pod vrstvami stránky. Bez dlaždíc (lokálny vývoj bez NEXT_PUBLIC_TILES) mapa ostane ako doteraz.
import type { TilesLayerSpec } from './types';

/** Farba čiary trasy z dlaždíc, keď nemá vlastnú `colour`. */
export const SURROUNDINGS_COLOR = '#1f4d3a';

/**
 * Vrstva okolia ako prvá v zozname vrstiev – kreslí sa pod trasou a bodmi stránky.
 * `paths` = slugy trás, ktoré sa majú z dlaždíc kresliť (pozri TilesLayerSpec.paths); bez nej všetky.
 */
export function surroundingsLayers(tilesUrl: string | null, paths?: readonly string[]): TilesLayerSpec[] {
  if (!tilesUrl) return [];
  return [{ id: 'sats', kind: 'tiles', url: tilesUrl, color: SURROUNDINGS_COLOR, ...(paths && { paths }) }];
}
