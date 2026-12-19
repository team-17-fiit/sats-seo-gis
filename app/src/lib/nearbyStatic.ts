// Miesta v okolí vypočítané pri builde (T5-19) – bez databázy a bez API, aby fungovali aj na GitHub Pages.
// Zdroj: snapshot dlaždíc data/snapshot/tiles/pois.geojsonl.gz (export_tiles, T4-04) – všetky schválené
// miesta z OpenStreetMap (ODbL) a naše kurátorské zastávky. Zoznam je priamo v HTML stránky (SEO, offline).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { NearbyPoi } from './nearby';

export type SnapshotPlace = Omit<NearbyPoi, 'distance_m'> & { lat: number; lon: number };

export type NearbyQuery = {
  /** miesto, ktorého stránka to je – v okolí sa neopakuje */
  exclude?: string;
  /** polomer v metroch */
  radiusM?: number;
  limit?: number;
};

/** Názov, ktorý nič nehovorí (napr. „01“ pri číslovaných jaskyniach) – do zoznamu nepatrí. */
const MEANINGLESS = /^[\d\s\W]*$/u;

/** Vzdialenosť dvoch bodov v metroch (haversine). */
export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371008.8 * 2 * Math.asin(Math.sqrt(a));
}

/**
 * Najzaujímavejšie miesta v okolí bodu: najprv dôležitejšie (tier 1 naše zastávky, tier 2 miesta s Wikidata),
 * v rámci tieru bližšie; výsledok zoradený podľa vzdialenosti. Rovnaký názov a kategória sa neopakujú.
 */
export function pickNearby(places: SnapshotPlace[], lat: number, lon: number, { exclude, radiusM = 5000, limit = 8 }: NearbyQuery = {}): NearbyPoi[] {
  const seen = new Set<string>();
  return places
    .filter((p) => p.slug !== exclude && !MEANINGLESS.test(p.name_sk))
    .map(({ lat: plat, lon: plon, ...p }) => ({ ...p, distance_m: Math.round(distanceM(lat, lon, plat, plon)) }))
    .filter((p) => p.distance_m <= radiusM && p.distance_m > 0)
    .sort((a, b) => (a.tier ?? 3) - (b.tier ?? 3) || a.distance_m - b.distance_m)
    .filter((p) => {
      const key = `${p.name_sk.toLowerCase()}|${p.category}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .sort((a, b) => a.distance_m - b.distance_m);
}

/** Riadky snapshotu (GeoJSON lines) -> miesta. Chybný riadok build zastaví – snapshot vyrába náš export. */
export function parseSnapshot(text: string): SnapshotPlace[] {
  return text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const { geometry, properties: p } = JSON.parse(line);
      const [lon, lat] = geometry.coordinates;
      return { slug: p.slug, name_sk: p.name_sk ?? '', name_en: p.name_en ?? null, category: p.category, tier: p.tier, licence: p.licence, lat, lon };
    });
}

let cache: SnapshotPlace[] | null = null;

/** Miesta zo snapshotu (raz za build). Bez snapshotu (napr. čistý klon bez dát) prázdny zoznam – blok sa nezobrazí. */
export function snapshotPlaces(file = path.join(process.cwd(), '..', 'data', 'snapshot', 'tiles', 'pois.geojsonl.gz')): SnapshotPlace[] {
  if (cache) return cache;
  if (!fs.existsSync(file)) return (cache = []);
  cache = parseSnapshot(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  return cache;
}

/** Miesta v okolí bodu pre stránku (pri builde). */
export function nearbyPois(lat: number, lon: number, query?: NearbyQuery): NearbyPoi[] {
  return pickNearby(snapshotPlaces(), lat, lon, query);
}
