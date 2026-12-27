import { describe, expect, it } from 'vitest';
import { PROFILES } from './paths';
import { ALL_PROFILES, formatDuration, formatLength, profileFromSearch, profileSearch } from './trailProfile';

describe('profil trasy v odkaze (T5-14)', () => {
  it('zoznam profilov je rovnaký ako v paths.ts', () => {
    expect(ALL_PROFILES).toEqual(PROFILES);
  });

  it('platný profil z ?p=, neplatný alebo chýbajúci = pešo', () => {
    expect(profileFromSearch('?p=bike')).toBe('bike');
    expect(profileFromSearch('?p=car_backroads&skryt=peaks')).toBe('car_backroads');
    expect(profileFromSearch('?p=lietadlo')).toBe('foot');
    expect(profileFromSearch('')).toBe('foot');
  });

  it('profil, ktorý trasa nemá, sa neprijme', () => {
    expect(profileFromSearch('?p=car_fast', ['foot', 'bike'])).toBe('foot');
  });

  it('profileSearch nechá ostatné parametre, pešo parameter odstráni', () => {
    expect(profileSearch('car_fast', '?skryt=peaks')).toBe('?skryt=peaks&p=car_fast');
    expect(profileSearch('foot', '?skryt=peaks&p=bike')).toBe('?skryt=peaks');
    expect(profileSearch('foot', '')).toBe('');
  });
});

describe('dĺžka a čas (T5-14)', () => {
  it('čas v minútach, hodinách a minútach, nad 10 h len hodiny', () => {
    expect(formatDuration(45, 'sk')).toBe('45 min');
    expect(formatDuration(130, 'sk')).toBe('2 h 10 min');
    expect(formatDuration(120, 'en')).toBe('2 h');
    expect(formatDuration(10957, 'sk')).toBe('183 h');
    expect(formatDuration(0.2, 'sk')).toBe('1 min');
  });

  it('dĺžka v miestnom formáte čísla', () => {
    expect(formatLength(822.3, 'sk')).toBe('822 km');
    expect(formatLength(1099.6, 'en')).toBe('1,100 km');
    expect(formatLength(1099.6, 'sk')).toMatch(/^1\s100 km$/);
    expect(formatLength(7.25, 'sk')).toBe('7,3 km');
  });
});
