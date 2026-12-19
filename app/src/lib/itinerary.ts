// Itinerár uložený v odkaze (T4-18, UC-4 „Naplánovať a zdieľať itinerár“). Logika bez Reactu a bez fs,
// aby sa dala použiť v prehliadači aj testovať bez neho.
//   /itinerar/?i=devin,bojnicky-zamok,banska-stiavnica   (EN: /en/itinerary/?i=…)
// Odkaz je jediné úložisko: žiadny účet, žiadna databáza, žiadne cookies. Kto má odkaz, má itinerár.
// Slugy miest sú zároveň adresy ich stránok, takže sa nemenia a odkaz platí aj po aktualizácii dát.
// Čiarka je v query povolená bez kódovania (RFC 3986), odkaz tak ostane čitateľný aj v správe.

/** Názov parametra v adrese. */
export const ITINERARY_PARAM = 'i';
/** Najviac zastávok v jednom itinerári – drží odkaz krátky (≈ 25 × 20 znakov). */
export const MAX_STOPS = 25;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ParsedItinerary = {
  /** Známe miesta v poradí z odkazu, bez duplicít, najviac MAX_STOPS. */
  slugs: string[];
  /** Koľko položiek z odkazu sa vynechalo (neznáme miesto, duplicita, nad limit). */
  dropped: number;
};

/** Itinerár z query reťazca (`location.search`). Neznáme a chybné položky vynechá a spočíta. */
export function parseItinerary(search: string, known: ReadonlySet<string>): ParsedItinerary {
  const raw = new URLSearchParams(search).get(ITINERARY_PARAM);
  if (!raw) return { slugs: [], dropped: 0 };
  const tokens = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const slugs: string[] = [];
  for (const s of tokens) {
    if (slugs.length < MAX_STOPS && SLUG.test(s) && known.has(s) && !slugs.includes(s)) slugs.push(s);
  }
  return { slugs, dropped: tokens.length - slugs.length };
}

/**
 * Query reťazec s itinerárom; ostatné parametre adresy (napr. utm_*) zachová.
 * Prázdny itinerár parameter odstráni, aby sa vrátila čistá kanonická adresa.
 */
export function itinerarySearch(slugs: readonly string[], currentSearch = ''): string {
  const rest = new URLSearchParams(currentSearch);
  rest.delete(ITINERARY_PARAM);
  const parts = [rest.toString(), slugs.length ? `${ITINERARY_PARAM}=${slugs.join(',')}` : ''].filter(Boolean);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Odkaz na stránku itinerára s danými zastávkami, napr. pre „Naplánovať výlet z tejto trasy“. */
export function itineraryHref(pagePath: string, slugs: readonly string[]): string {
  return pagePath + itinerarySearch(slugs.slice(0, MAX_STOPS));
}

export type AddResult = { slugs: string[]; added: string[] };

/** Pridá miesta na koniec; tie, čo už v itinerári sú, a tie nad limit vynechá. */
export function addStops(current: readonly string[], add: readonly string[]): AddResult {
  const slugs = [...current];
  const added: string[] = [];
  for (const s of add) {
    if (slugs.length >= MAX_STOPS) break;
    if (!slugs.includes(s)) {
      slugs.push(s);
      added.push(s);
    }
  }
  return { slugs, added };
}

export function removeStop(current: readonly string[], slug: string): string[] {
  return current.filter((s) => s !== slug);
}

/** Posunie zastávku o `by` miest (−1 vyššie, +1 nižšie); na okraji zoznamu sa nič nezmení. */
export function moveStop(current: readonly string[], slug: string, by: -1 | 1): string[] {
  const from = current.indexOf(slug);
  const to = from + by;
  if (from < 0 || to < 0 || to >= current.length) return [...current];
  const next = [...current];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export function reverseStops(current: readonly string[]): string[] {
  return [...current].reverse();
}

type Point = { lat: number; lon: number };

/** Vzdialenosť dvoch bodov vzdušnou čiarou v km (haversine, polomer Zeme 6371 km). */
export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Súčet vzdialeností medzi po sebe idúcimi zastávkami vzdušnou čiarou (km, zaokrúhlené). */
export function straightLineKm(points: readonly Point[]): number {
  let km = 0;
  for (let i = 1; i < points.length; i++) km += distanceKm(points[i - 1], points[i]);
  return Math.round(km);
}
