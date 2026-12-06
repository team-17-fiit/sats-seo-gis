// Štýl vlastnej podkladovej mapy (T4-02, S4-1) v prehliadači. Samotný štýl vygeneruje pri nasadení
// scripts/build-map-style.mjs do /map/style-{sk,en}.json (adresy so zástupným __SITE__); tu sa len
// doplní adresa webu. Bez maplibre-gl, aby sa dal testovať.
import type { StyleSpecification } from 'maplibre-gl';

/** Zástupný text v style-*.json pre adresu webu (pôvod + podcesta), pozri build-map-style.mjs. */
export const SITE_PLACEHOLDER = '__SITE__';
/** Písmo pre vlastné popisy nad podkladovou mapou (počet v zhluku) – musí byť v /map/fonts. */
export const BASEMAP_FONT = 'Noto Sans Medium';

/** Cesta k štýlu pre jazyk stránky (bez podcesty – pridá ju volajúci). */
export function basemapStylePath(lang: string): string {
  return `/map/style-${lang === 'en' ? 'en' : 'sk'}.json`;
}

/** Text style-*.json -> štýl s absolútnymi adresami nášho webu (napr. https://…/sats-seo-gis). */
export function resolveBasemapStyle(json: string, siteUrl: string): StyleSpecification {
  return JSON.parse(json.replaceAll(SITE_PLACEHOLDER, siteUrl.replace(/\/$/, ''))) as StyleSpecification;
}
