import { describe, expect, it } from 'vitest';
import { hiddenSearch, initialHidden, saveHidden, STORAGE_KEY } from './layerToggle';

const memory = (init: Record<string, string> = {}) => {
  const data = new Map(Object.entries(init));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};
const ALLOWED = ['sats-pois-heritage', 'sats-pois-nature', 'peaks'];

describe('voľba vrstiev mapy (T5-18)', () => {
  it('odkaz má prednosť pred uloženou voľbou; neznáme id zahodí', () => {
    const storage = memory({ [STORAGE_KEY]: 'peaks' });
    expect([...initialHidden('?skryt=sats-pois-nature,ufo', ALLOWED, storage)]).toEqual(['sats-pois-nature']);
  });

  it('prázdny parameter v odkaze = všetko zapnuté, aj keď je niečo uložené', () => {
    expect(initialHidden('?skryt=', ALLOWED, memory({ [STORAGE_KEY]: 'peaks' })).size).toBe(0);
  });

  it('bez parametra uložená voľba; bez úložiska nič', () => {
    expect([...initialHidden('', ALLOWED, memory({ [STORAGE_KEY]: 'peaks,sats-pois-heritage' }))]).toEqual(['peaks', 'sats-pois-heritage']);
    expect(initialHidden('', ALLOWED, null).size).toBe(0);
  });

  it('úložisko, ktoré hádže chybu, mapu nezhodí', () => {
    const broken = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
    expect(initialHidden('', ALLOWED, broken).size).toBe(0);
    expect(() => saveHidden(['peaks'], broken)).not.toThrow();
  });

  it('saveHidden uloží zoradený zoznam, prázdny kľúč zmaže', () => {
    const storage = memory();
    saveHidden(new Set(['sats-pois-nature', 'peaks']), storage);
    expect(storage.data.get(STORAGE_KEY)).toBe('peaks,sats-pois-nature');
    saveHidden([], storage);
    expect(storage.data.has(STORAGE_KEY)).toBe(false);
  });

  it('hiddenSearch nechá ostatné parametre a pri všetkom zapnutom parameter odstráni', () => {
    const search = hiddenSearch(['sats-pois-nature', 'peaks'], '?i=devin,beckov&m=48.1,17.1,X');
    expect(search.endsWith('&skryt=peaks,sats-pois-nature')).toBe(true);
    const params = new URLSearchParams(search);
    expect(params.get('i')).toBe('devin,beckov');
    expect(params.get('m')).toBe('48.1,17.1,X');
    expect(hiddenSearch([], '?i=devin&skryt=peaks')).toBe('?i=devin');
    expect(hiddenSearch([], '')).toBe('');
  });
});
