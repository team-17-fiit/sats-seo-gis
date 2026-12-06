// Stavový riadok filtrov miest (PlaceFilters, T4-14) – čo čítačka ohlási po zmene filtra.
import { fill, plural, type PluralForms } from './plural';

/** Text stavového riadku filtra; prázdny, kým nie je vybraný žiadny filter. */
export function filterStatus(locale: string, texts: { found: string; none: string; loading: string; places: PluralForms }, state: { active: boolean; loading: boolean; count: number | null }): string {
  if (!state.active) return '';
  if (state.loading || state.count === null) return texts.loading;
  return state.count === 0 ? texts.none : fill(texts.found, { count: plural(locale, state.count, texts.places) });
}
