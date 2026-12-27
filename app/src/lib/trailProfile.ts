// Prepínač profilu na stránke trasy (T5-14, S5-5): pešo, bicykel, auto po diaľnici, auto po okreskách.
// Voľba je v odkaze (?p=bike) – rovnaký parameter ako v plánovači výletu (itinerary.ts); pešo = bez parametra.
// Logika bez Reactu, aby sa dala testovať.
// len typ – paths.ts číta súbory (node:fs) a do prehliadača nepatrí
import type { Profile } from './paths';

/** Rovnaké poradie ako PROFILES v paths.ts (test to stráži). */
export const ALL_PROFILES: readonly Profile[] = ['foot', 'bike', 'car_fast', 'car_backroads'];

export const PROFILE_PARAM = 'p';
export const DEFAULT_PROFILE: Profile = 'foot';

/** Profil z odkazu, ak je platný a trasa ho má; inak pešo. */
export function profileFromSearch(search: string, available: readonly Profile[] = ALL_PROFILES): Profile {
  const value = new URLSearchParams(search).get(PROFILE_PARAM);
  return (available as readonly string[]).includes(value ?? '') ? (value as Profile) : DEFAULT_PROFILE;
}

/** Query reťazec s profilom; ostatné parametre (napr. ?skryt= z T5-18) ostanú, pešo parameter odstráni. */
export function profileSearch(profile: Profile, currentSearch = ''): string {
  const rest = new URLSearchParams(currentSearch);
  rest.delete(PROFILE_PARAM);
  const parts = [rest.toString(), profile !== DEFAULT_PROFILE ? `${PROFILE_PARAM}=${profile}` : ''].filter(Boolean);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Čas presunu: „45 min“, „2 h 10 min“, „183 h“ (nad 10 h bez minút – presnosť odhadu ich nedáva). */
export function formatDuration(minutes: number, locale: 'sk' | 'en'): string {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h >= 10) return `${new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'sk-SK').format(Math.round(m / 60))} h`;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** Dĺžka trasy v km na celé čísla (pod 10 km na desatiny), v miestnom formáte čísla. */
export function formatLength(km: number, locale: 'sk' | 'en'): string {
  const nf = new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'sk-SK', { maximumFractionDigits: km < 10 ? 1 : 0 });
  return `${nf.format(km)} km`;
}
