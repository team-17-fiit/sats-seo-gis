// Moje miesta na mape (T5-15, S5-6): vlastné body návštevníka. Logika bez Reactu a bez mapovej knižnice,
// aby sa dala použiť v prehliadači aj testovať bez neho. Komponent je components/MyPlaces.tsx.
//   - miesto = názov + súradnice; id je len pre zoznam a mapu (miesto-1, miesto-2 …), nikam sa neposiela
//   - súradnice sa zaokrúhľujú na 5 desatinných miest (≈ 1 m) – presnejšie klik do mapy aj tak nie je
//     a odkaz na zdieľanie (T5-16) ostane krátky
//   - najviac MAX_PLACES miest, aby odkaz s miestami (T5-16) nebol neúmerne dlhý
// Uloženie v prehliadači a zdieľanie odkazom pridá T5-16 nad týmto istým modelom.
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
