// Tematické trasy pre SSG. Zdroj: public/data/paths.json, ktorý vyrába `python -m pipelines.export_static`
// (z PostGIS, alebo s --from-seed bez databázy). Číta sa len pri builde.
import { poiGroupOf } from './map/style';
import fs from 'node:fs';
import path from 'node:path';
import { pick, type Locale } from './i18n';
import type { FeatureCollection, LineFeature, PointFeature } from './map/types';

export type Stop = {
  slug: string;
  name_sk: string;
  name_en: string | null;
  category: string;
  unesco: boolean;
  seq: number;
  lat: number;
  lon: number;
};

/** Profily trasy z pipeline (backend/pipelines/network.py, T5-12, T5-20). */
export const PROFILES = ['foot', 'bike', 'car_fast', 'car_backroads'] as const;
export type Profile = (typeof PROFILES)[number];

/** Trasa pre jeden profil: dĺžka, čas a čiary úsekov v rovnakom tvare ako `segments` (T5-13). */
export type TrailVariant = {
  length_km: number;
  duration_min: number;
  segments: [number, number][][];
};

export type TrailPath = {
  slug: string;
  name_sk: string;
  name_en: string;
  theme: string;
  pilot_code: 'A' | 'B' | 'C';
  difficulty: 'easy' | 'moderate' | 'hard' | 'mixed';
  length_km: number | null;
  colour: string;
  mark: string | null;
  summary_sk: string | null;
  summary_en: string | null;
  stops: Stop[];
  licence: string;
  /** Geometria úsekov medzi zastávkami z DB (OSM trasa alebo priamka). Bez DB chýba. */
  segments?: [number, number][][];
  /** Varianty podľa profilu z DB; `variants.foot.segments` = `segments`. Bez DB chýba. */
  variants?: Record<Profile, TrailVariant>;
};

export const DIFFICULTY_SK: Record<TrailPath['difficulty'], string> = {
  easy: 'ľahká',
  moderate: 'stredná',
  hard: 'náročná',
  mixed: 'zmiešaná',
};

export const DIFFICULTY_EN: Record<TrailPath['difficulty'], string> = {
  easy: 'easy',
  moderate: 'moderate',
  hard: 'hard',
  mixed: 'mixed',
};

export function difficultyLabel(d: TrailPath['difficulty'], locale: Locale = 'sk'): string {
  return (locale === 'en' ? DIFFICULTY_EN : DIFFICULTY_SK)[d];
}

/** Názov a zhrnutie trasy v jazyku stránky (náhrada za slovenčinu, ak preklad chýba). */
export function trailName(p: TrailPath, locale: Locale = 'sk'): string {
  return pick(locale, p.name_sk, p.name_en);
}

export function trailSummary(p: TrailPath, locale: Locale = 'sk'): string | null {
  return locale === 'en' ? (p.summary_en ?? p.summary_sk) : p.summary_sk;
}

/** Kópia trasy s názvami zastávok v jazyku stránky (pre mapu a JSON-LD). */
export function localizeStops(p: TrailPath, locale: Locale = 'sk'): TrailPath {
  if (locale === 'sk') return p;
  return { ...p, stops: p.stops.map((s) => ({ ...s, name_sk: pick(locale, s.name_sk, s.name_en) })) };
}

let cache: TrailPath[] | null = null;

export function parsePaths(json: unknown): TrailPath[] {
  if (!Array.isArray(json)) throw new Error('paths.json musí byť pole trás');
  return (json as TrailPath[]).map((p) => ({ ...p, stops: [...p.stops].sort((a, b) => a.seq - b.seq) }));
}

export function getPaths(): TrailPath[] {
  if (cache) return cache;
  const file = path.join(process.cwd(), 'public', 'data', 'paths.json');
  cache = parsePaths(JSON.parse(fs.readFileSync(file, 'utf8')));
  return cache;
}

export function getPath(slug: string): TrailPath | undefined {
  return getPaths().find((p) => p.slug === slug);
}

/** Zastávky trasy ako body mapy; UNESCO zastávky majú ⋆ v popise (kap. 4.6). */
export function stopsToGeoJSON(p: TrailPath): FeatureCollection<PointFeature> {
  return {
    type: 'FeatureCollection',
    features: p.stops.map((s) => ({
      type: 'Feature',
      properties: { id: s.slug, name: s.name_sk, label: `${s.seq}. ${s.unesco ? '⋆ ' : ''}${s.name_sk}`, unesco: s.unesco, color: poiGroupOf(s.category).color },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    })),
  };
}

/** Čiara trasy: úseky z DB (podľa OSM), inak spojnica zastávok. */
export function pathLineGeoJSON(p: TrailPath, profile: Profile = 'foot'): FeatureCollection<LineFeature> {
  // iný profil ako pešo (T5-14): čiary variantu z T5-13; bez variantu (dáta bez DB) čiara pešo
  const variant = profile === 'foot' ? undefined : p.variants?.[profile]?.segments;
  const lines = variant?.length ? variant : p.segments?.length ? p.segments : [p.stops.map((s): [number, number] => [s.lon, s.lat])];
  return {
    type: 'FeatureCollection',
    features: lines.map((coordinates, i) => ({
      type: 'Feature',
      properties: { id: `${p.slug}-${i + 1}`, name: p.name_sk },
      geometry: { type: 'LineString', coordinates },
    })),
  };
}

/** Profily, ktoré trasa naozaj má (dáta z DB majú všetky štyri; bez DB žiadny – prepínač sa nezobrazí). */
export function trailProfiles(p: TrailPath): Profile[] {
  return PROFILES.filter((profile) => p.variants?.[profile]?.segments?.length);
}

/** Súbor s čiarou trasy pre profil: pešo bez prípony (ako doteraz), ostatné `<slug>.<profil>.json` (T5-14). */
export function pathLineFile(slug: string, profile: Profile = 'foot'): string {
  return profile === 'foot' ? `${slug}.json` : `${slug}.${profile}.json`;
}

/** Stred a zoom, aby boli vidno všetky zastávky (hrubý odhad bez knižnice). */
export function viewFor(p: TrailPath): { center: [number, number]; zoom: number } {
  const lons = p.stops.map((s) => s.lon);
  const lats = p.stops.map((s) => s.lat);
  const span = Math.max(Math.max(...lons) - Math.min(...lons), (Math.max(...lats) - Math.min(...lats)) * 1.6, 0.05);
  const zoom = Math.max(5.5, Math.min(11, Math.log2(360 / span) - 1.2));
  return {
    center: [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2],
    zoom: Math.round(zoom * 10) / 10,
  };
}
