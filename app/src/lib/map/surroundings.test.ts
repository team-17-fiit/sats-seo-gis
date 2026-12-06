import { describe, expect, it } from 'vitest';
import { surroundingsLayers, SURROUNDINGS_COLOR } from './surroundings';

describe('okolie z dlaždíc na stránkach trás a miest (T4-03)', () => {
  it('bez dlaždíc nepridá žiadnu vrstvu', () => {
    expect(surroundingsLayers(null)).toEqual([]);
  });

  it('s dlaždicami pridá jednu vrstvu tiles s URL súboru', () => {
    expect(surroundingsLayers('/sats-seo-gis/tiles/sats.pmtiles')).toEqual([
      { id: 'sats', kind: 'tiles', url: '/sats-seo-gis/tiles/sats.pmtiles', color: SURROUNDINGS_COLOR },
    ]);
  });
});
