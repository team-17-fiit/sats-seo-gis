// Moje miesta na mape (T5-15, S5-6): vlastné body návštevníka. Logika bez Reactu a bez mapovej knižnice,
// aby sa dala použiť v prehliadači aj testovať bez neho. Komponent je components/MyPlaces.tsx.
//   - miesto = názov + súradnice; id je len pre zoznam a mapu (miesto-1, miesto-2 …), nikam sa neposiela
//   - súradnice sa zaokrúhľujú na 5 desatinných miest (≈ 1 m) – presnejšie klik do mapy aj tak nie je
//     a odkaz na zdieľanie (T5-16) ostane krátky
//   - najviac MAX_PLACES miest, aby odkaz s miestami (T5-16) nebol neúmerne dlhý
// Uloženie v prehliadači (localStorage) a zdieľanie odkazom (?m=šírka,dĺžka,názov) je T5-16.
import type { FeatureCollection, LngLat, PointFeature } from './map/types';

export type MyPlace = { id: string; name: string; lon: number; lat: number };

/** Najviac miest – rovnako ako zastávok v itinerári (T4-18), odkaz v T5-16 tak ostane rozumne krátky. */
export const MAX_PLACES = 25;
/** Najdlhší názov miesta (znaky). */
export const NAME_MAX = 60;
/** Predpona id – odlíši klik na vlastné miesto od kliku na miesto z našich dát (slug) v onPoiClick. */
export const ID_PREFIX = 'miesto-';
/** Id vrstvy s vlastnými miestami na mape. */
export const MY_PLACES_LAYER = 'my-places';

/** Súradnica zaokrúhlená na 5 desatinných miest (≈ 1 m). */
export function roundCoord(n: number): number {
  return Math.round(n * 1e5) / 1e5;
}

/** Platné súradnice [lon, lat] (konečné čísla v rozsahu WGS 84). */
export function isValidLngLat(lngLat: readonly number[]): lngLat is LngLat {
  const [lon, lat] = lngLat;
  return (
    lngLat.length === 2 && Number.isFinite(lon) && Number.isFinite(lat) &&
    lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90
  );
}

/** Upravený názov: bez riadiacich znakov a nadbytočných medzier, najviac NAME_MAX znakov. */
export function cleanName(raw: string): string {
  // eslint-disable-next-line no-control-regex -- riadiace znaky (napr. nový riadok z vloženého textu) zámerne odstraňujeme
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, NAME_MAX).join('').trim();
}

/**
 * Predvolený názov pre miesto bez názvu: „Moje miesto 1“, „Moje miesto 2“ … – prvé číslo, ktoré ešte nemá
 * žiadne iné miesto. `template` je text so {n} v jazyku stránky.
 */
export function defaultName(places: readonly MyPlace[], template: string): string {
  const taken = new Set(places.map((p) => p.name));
  for (let n = 1; ; n++) {
    const name = template.replace('{n}', String(n));
    if (!taken.has(name)) return name;
  }
}

/** Ďalšie id (miesto-1, miesto-2 …): o 1 väčšie ako najväčšie v zozname, takže sa nikdy nezopakuje medzi živými miestami. */
export function nextId(places: readonly MyPlace[]): string {
  const max = places.reduce((m, p) => Math.max(m, Number(p.id.slice(ID_PREFIX.length)) || 0), 0);
  return `${ID_PREFIX}${max + 1}`;
}

export type AddPlaceResult =
  | { ok: true; places: MyPlace[]; place: MyPlace }
  | { ok: false; reason: 'full' | 'invalid' };

/** Pridá miesto na koniec zoznamu. Prázdny názov nahradí predvoleným (`template` so {n}). */
export function addPlace(places: readonly MyPlace[], lngLat: readonly number[], name: string, template: string): AddPlaceResult {
  if (places.length >= MAX_PLACES) return { ok: false, reason: 'full' };
  if (!isValidLngLat(lngLat)) return { ok: false, reason: 'invalid' };
  const place: MyPlace = {
    id: nextId(places),
    name: cleanName(name) || defaultName(places, template),
    lon: roundCoord(lngLat[0]),
    lat: roundCoord(lngLat[1]),
  };
  return { ok: true, places: [...places, place], place };
}

/** Premenuje miesto; prázdny názov nechá pôvodný (premenovanie nemá miesto „vymazať“). */
export function renamePlace(places: readonly MyPlace[], id: string, name: string): MyPlace[] {
  const clean = cleanName(name);
  if (!clean) return [...places];
  return places.map((p) => (p.id === id ? { ...p, name: clean } : p));
}

export function removePlace(places: readonly MyPlace[], id: string): MyPlace[] {
  return places.filter((p) => p.id !== id);
}

/** Je id z onPoiClick vlastné miesto? (miesta z našich dát majú ako id slug bez tejto predpony) */
export function isMyPlaceId(id: string): boolean {
  return id.startsWith(ID_PREFIX);
}

/** Vlastné miesta ako body pre MapAdapter (vrstva MY_PLACES_LAYER). */
export function placesToGeoJSON(places: readonly MyPlace[]): FeatureCollection<PointFeature> {
  return {
    type: 'FeatureCollection',
    features: places.map((p) => ({
      type: 'Feature',
      properties: { id: p.id, name: p.name },
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    })),
  };
}

/** Súradnice na zobrazenie: „48.14382, 17.10674“ (zemepisná šírka, dĺžka – poradie ako v mapových aplikáciách). */
export function formatCoords(p: Pick<MyPlace, 'lat' | 'lon'>): string {
  return `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
}

export const STORAGE_KEY = 'sats-seo-gis:my-places';
export const SHARE_PARAM = 'm';

export type StoredPlace = Pick<MyPlace, 'name' | 'lon' | 'lat'>;
export type PlacesStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function browserStorage(): PlacesStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function serializePlaces(places: readonly MyPlace[]): string {
  return JSON.stringify({ v: 1, places: places.map(({ name, lon, lat }) => ({ name, lon, lat })) });
}

export function parseStoredPlaces(raw: string | null | undefined, template: string): MyPlace[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  const items = (data as { v?: unknown; places?: unknown } | null)?.v === 1 ? (data as { places?: unknown }).places : null;
  if (!Array.isArray(items)) return [];
  let places: MyPlace[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const { name, lon, lat } = item as Record<string, unknown>;
    if (typeof lon !== 'number' || typeof lat !== 'number') continue;
    const r = addPlace(places, [lon, lat], typeof name === 'string' ? name : '', template);
    if (r.ok) places = r.places;
  }
  return places;
}

export function loadPlaces(template: string, storage: PlacesStorage | null = browserStorage()): MyPlace[] {
  try {
    return parseStoredPlaces(storage?.getItem(STORAGE_KEY), template);
  } catch {
    return [];
  }
}

export function savePlaces(places: readonly MyPlace[], storage: PlacesStorage | null = browserStorage()): boolean {
  if (!storage) return false;
  try {
    if (places.length) storage.setItem(STORAGE_KEY, serializePlaces(places));
    else storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function encodePlace(p: StoredPlace): string {
  return `${p.lat},${p.lon},${encodeURIComponent(p.name)}`;
}

export function placesSearch(places: readonly StoredPlace[], currentSearch = ''): string {
  const rest = new URLSearchParams(currentSearch);
  rest.delete(SHARE_PARAM);
  const parts = [rest.toString(), ...places.map((p) => `${SHARE_PARAM}=${encodePlace(p)}`)].filter(Boolean);
  return parts.length ? `?${parts.join('&')}` : '';
}

export function placesShareUrl(href: string, places: readonly StoredPlace[]): string {
  const url = new URL(href);
  return `${url.origin}${url.pathname}${placesSearch(places, url.search)}`;
}

export function hasSharedPlaces(search: string): boolean {
  return new URLSearchParams(search).has(SHARE_PARAM);
}

export type SharedPlaces = { places: StoredPlace[]; dropped: number };

const SHARED = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*(?:,([\s\S]*))?$/;

export function parseSharedPlaces(search: string): SharedPlaces {
  const values = new URLSearchParams(search).getAll(SHARE_PARAM);
  const places: StoredPlace[] = [];
  for (const value of values) {
    const m = SHARED.exec(value);
    if (!m || places.length >= MAX_PLACES) continue;
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (!isValidLngLat([lon, lat])) continue;
    places.push({ lat: roundCoord(lat), lon: roundCoord(lon), name: cleanName(m[3] ?? '') });
  }
  return { places, dropped: values.length - places.length };
}

export type MergeResult = { places: MyPlace[]; added: number; known: number; overLimit: number };

export function mergePlaces(current: readonly MyPlace[], incoming: readonly StoredPlace[], template: string): MergeResult {
  let places = [...current];
  let added = 0;
  let known = 0;
  let overLimit = 0;
  for (const p of incoming) {
    if (places.some((q) => q.lon === p.lon && q.lat === p.lat && (!p.name || q.name === p.name))) {
      known++;
      continue;
    }
    const r = addPlace(places, [p.lon, p.lat], p.name, template);
    if (!r.ok) {
      overLimit++;
      continue;
    }
    places = r.places;
    added++;
  }
  return { places, added, known, overLimit };
}

const TILE_SIZE = 512;
const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const latFromMercatorY = (y: number) => (Math.atan(Math.exp(y)) * 360) / Math.PI - 90;

export function viewForPlaces(
  places: readonly Pick<StoredPlace, 'lon' | 'lat'>[],
  width: number,
  height: number,
  maxZoom = 14,
): { center: LngLat; zoom: number } | null {
  if (!places.length || width <= 0 || height <= 0) return null;
  const lons = places.map((p) => p.lon);
  const ys = places.map((p) => mercatorY(p.lat));
  const [west, east] = [Math.min(...lons), Math.max(...lons)];
  const [south, north] = [Math.min(...ys), Math.max(...ys)];
  const fit = (span: number, px: number) => (span > 0 ? Math.log2((px * 0.8) / (TILE_SIZE * span)) : maxZoom);
  const zoom = Math.max(1, Math.min(maxZoom, fit((east - west) / 360, width), fit((north - south) / (2 * Math.PI), height)));
  return {
    center: [roundCoord((west + east) / 2), roundCoord(latFromMercatorY((south + north) / 2))],
    zoom: Math.floor(zoom * 10) / 10,
  };
}
