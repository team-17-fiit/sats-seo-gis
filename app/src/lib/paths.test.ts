import { describe, expect, it } from 'vitest';
import { getPaths, parsePaths, pathLineGeoJSON, PROFILES, stopsToGeoJSON, viewFor, type TrailPath } from './paths';
import { slugify } from './peaks';

const sample: TrailPath = {
  slug: 'test', name_sk: 'Test', name_en: 'Test', theme: 'wine', pilot_code: 'A', difficulty: 'easy',
  length_km: 10, colour: '#7b1fa2', mark: null, summary_sk: null, summary_en: null, licence: 'CC-BY-4.0',
  stops: [
    { slug: 'b', name_sk: 'B', name_en: null, category: 'town', unesco: false, seq: 2, lat: 48.3, lon: 17.3 },
    { slug: 'a', name_sk: 'A', name_en: null, category: 'town', unesco: false, seq: 1, lat: 48.1, lon: 17.1 },
  ],
};

describe('paths data', () => {
  it('exported paths.json contains the seven thematic paths with stops', () => {
    // vyžaduje app/public/data/paths.json (python -m pipelines.export_static --from-seed)
    const paths = getPaths();
    expect(paths).toHaveLength(7);
    expect(paths.every((p) => p.stops.length > 0)).toBe(true);
  });

  it('every path exported from the database has a variant for every profile (T5-13)', () => {
    // export zo seedu (--from-seed, bez DB) úseky ani varianty nemá
    for (const p of getPaths().filter((x) => x.segments?.length)) {
      expect(Object.keys(p.variants ?? {}), p.slug).toEqual([...PROFILES]);
      for (const profile of PROFILES) {
        const v = p.variants![profile];
        expect(v.length_km, `${p.slug}/${profile}`).toBeGreaterThan(0);
        expect(v.duration_min, `${p.slug}/${profile}`).toBeGreaterThan(0);
        expect(v.segments, `${p.slug}/${profile}`).toHaveLength(p.segments!.length);
      }
      expect(p.variants!.foot.segments).toEqual(p.segments);
    }
  });

  it('sorts stops by seq', () => {
    const [p] = parsePaths([sample]);
    expect(p.stops.map((s) => s.slug)).toEqual(['a', 'b']);
  });

  it('rejects non-array input', () => {
    expect(() => parsePaths({})).toThrow();
  });

  it('builds GeoJSON in lon,lat order', () => {
    const [p] = parsePaths([sample]);
    expect(stopsToGeoJSON(p).features[0].geometry.coordinates).toEqual([17.1, 48.1]);
    expect(pathLineGeoJSON(p).features[0].geometry.coordinates).toHaveLength(2);
  });

  it('marks UNESCO stops for the map (flag + ⋆ in the label)', () => {
    const [p] = parsePaths([{ ...sample, stops: [{ ...sample.stops[1], unesco: true }, sample.stops[0]] }]);
    const [a, b] = stopsToGeoJSON(p).features.map((f) => f.properties);
    expect(a).toMatchObject({ unesco: true, label: '1. ⋆ A' });
    expect(b).toMatchObject({ unesco: false, label: '2. B' });
  });

  it('draws segments from the database instead of the straight stop line', () => {
    const [p] = parsePaths([{ ...sample, segments: [[[17.1, 48.1], [17.2, 48.15], [17.3, 48.3]]] }]);
    const line = pathLineGeoJSON(p);
    expect(line.features).toHaveLength(1);
    expect(line.features[0].geometry.coordinates).toHaveLength(3);
  });

  it('centres the view between the stops', () => {
    const v = viewFor(parsePaths([sample])[0]);
    expect(v.center[0]).toBeCloseTo(17.2);
    expect(v.center[1]).toBeCloseTo(48.2);
    expect(v.zoom).toBeGreaterThanOrEqual(5.5);
  });
});

describe('helpers', () => {
  it('slugify removes diacritics', () => {
    expect(slugify('Gerlachovský štít')).toBe('gerlachovsky-stit');
  });
});
