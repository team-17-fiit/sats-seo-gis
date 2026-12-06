import { describe, expect, it } from 'vitest';
import { SURROUNDINGS_COLOR, SURROUNDINGS_MIN_ZOOM, surroundingsLayers } from './surroundings';

describe('okolie z dlaždíc na stránkach trás a miest (T4-03)', () => {
  it('bez dlaždíc nepridá žiadnu vrstvu', () => {
    expect(surroundingsLayers(null)).toEqual([]);
  });

  it('s dlaždicami pridá jednu vrstvu tiles s URL súboru', () => {
    expect(surroundingsLayers('/sats-seo-gis/tiles/sats.pmtiles')).toEqual([
      { id: 'sats', kind: 'tiles', url: '/sats-seo-gis/tiles/sats.pmtiles', color: SURROUNDINGS_COLOR },
    ]);
  });

  it('obmedzí trasy z dlaždíc na zadané slugy; prázdny zoznam = žiadna trasa', () => {
    expect(surroundingsLayers('/t.pmtiles', { paths: ['cesta-marie'] })[0].paths).toEqual(['cesta-marie']);
    expect(surroundingsLayers('/t.pmtiles', { paths: [] })[0].paths).toEqual([]);
    expect(surroundingsLayers('/t.pmtiles')[0]).not.toHaveProperty('paths');
  });

  it('miesta v okolí až od zadaného zoomu; úvodná mapa bez obmedzenia', () => {
    expect(surroundingsLayers('/t.pmtiles', { poisMinZoom: SURROUNDINGS_MIN_ZOOM })[0].poisMinZoom).toBe(SURROUNDINGS_MIN_ZOOM);
    expect(surroundingsLayers('/t.pmtiles')[0]).not.toHaveProperty('poisMinZoom');
  });
});
