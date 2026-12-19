// Zapínanie a vypínanie vrstiev mapy (T5-18, S5-7): ktoré vrstvy návštevník vypol. Voľba sa pamätá
// v prehliadači (localStorage) a dá sa poslať v odkaze (?skryt=nature,peaks). Odkaz má prednosť pred
// uloženou voľbou – kto ho otvorí, vidí mapu tak, ako ju odosielateľ poslal. Logika bez Reactu (testy).
import { browserStorage, type PlacesStorage } from './myPlaces';

export const STORAGE_KEY = 'sats-seo-gis:map-hidden';
export const HIDE_PARAM = 'skryt';

/** Vypnuté vrstvy z hodnoty (čiarkami oddelené id); neznáme id sa zahodia. */
function parseList(raw: string | null | undefined, allowed: readonly string[]): string[] {
  if (!raw) return [];
  const known = new Set(allowed);
  return [...new Set(raw.split(',').map((s) => s.trim()))].filter((id) => known.has(id));
}

/**
 * Vypnuté vrstvy pre mapu: z odkazu, ak parameter je (aj prázdny = všetko zapnuté), inak z prehliadača.
 * `allowed` = vrstvy, ktoré sa na tejto mape dajú prepínať.
 */
export function initialHidden(search: string, allowed: readonly string[], storage: PlacesStorage | null = browserStorage()): Set<string> {
  const params = new URLSearchParams(search);
  if (params.has(HIDE_PARAM)) return new Set(parseList(params.get(HIDE_PARAM), allowed));
  try {
    return new Set(parseList(storage?.getItem(STORAGE_KEY), allowed));
  } catch {
    return new Set();
  }
}

/** Uloží voľbu do prehliadača (bez úložiska – napr. súkromné okno – sa nič nestane). */
export function saveHidden(hidden: Iterable<string>, storage: PlacesStorage | null = browserStorage()): void {
  try {
    const list = [...hidden].sort().join(',');
    if (list) storage?.setItem(STORAGE_KEY, list);
    else storage?.removeItem(STORAGE_KEY);
  } catch {
    // úložisko môže byť plné alebo zakázané – voľba platí aspoň do zatvorenia stránky
  }
}

/**
 * Query reťazec adresy s voľbou vrstiev; ostatné parametre (itinerár, vlastné miesta) ostanú.
 * Keď je všetko zapnuté, parameter zmizne – čistá adresa.
 */
export function hiddenSearch(hidden: Iterable<string>, currentSearch = ''): string {
  const rest = new URLSearchParams(currentSearch);
  rest.delete(HIDE_PARAM);
  const list = [...hidden].sort().map(encodeURIComponent).join(',');
  const parts = [rest.toString(), list && `${HIDE_PARAM}=${list}`].filter(Boolean);
  return parts.length ? `?${parts.join('&')}` : '';
}
