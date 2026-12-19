import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILE, SURROUNDINGS_COLOR, SURROUNDINGS_MIN_ZOOM, surroundingsLayers, tilesPathsFilter } from './surroundings';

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

describe('varianty trás v dlaždiciach (T5-13)', () => {
  /** Vyhodnotí náš filter (len výrazy, ktoré používa tilesPathsFilter) pre vlastnosti prvku. */
  const matches = (f: unknown[], props: Record<string, string>): boolean => {
    if (f[0] === 'all') return (f.slice(1) as unknown[][]).every((x) => matches(x, props));
    if (f[0] === 'in') return ((f[2] as unknown[])[1] as string[]).includes(props.slug);
    return (props.profile ?? ((f[1] as unknown[])[2] as string)) === f[2];
  };

  it('z úseku v štyroch profiloch mapa kreslí len predvolený (pešo)', () => {
    const drawn = ['foot', 'bike', 'car_fast', 'car_backroads'].filter((profile) =>
      matches(tilesPathsFilter(), { slug: 'hlavna-os', profile }));
    expect(drawn).toEqual([DEFAULT_PROFILE]);
  });

  it('staršie dlaždice bez atribútu profile sa kreslia ďalej', () => {
    expect(matches(tilesPathsFilter(), { slug: 'hlavna-os' })).toBe(true);
  });

  it('výber trás platí spolu s profilom; dá sa vybrať aj iný profil', () => {
    const only = tilesPathsFilter(['cesta-marie']);
    expect(matches(only, { slug: 'cesta-marie', profile: 'foot' })).toBe(true);
    expect(matches(only, { slug: 'cesta-marie', profile: 'bike' })).toBe(false);
    expect(matches(only, { slug: 'hlavna-os', profile: 'foot' })).toBe(false);
    expect(matches(tilesPathsFilter(undefined, 'car_fast'), { slug: 'hlavna-os', profile: 'car_fast' })).toBe(true);
  });
});
