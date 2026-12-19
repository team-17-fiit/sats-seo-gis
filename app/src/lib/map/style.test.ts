import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { UNESCO_COLOR } from './types';
import { LEGEND_GROUPS, PEAK_COLOR, POI_GROUPS, poiColorExpression, poiGroupFilter, poiGroupOf } from './style';

const data = (file: string) => JSON.parse(readFileSync(path.join(process.cwd(), 'public', 'data', file), 'utf8'));
const trailColours: string[] = data('paths.json').map((p: { colour: string }) => p.colour.toLowerCase());

describe('štýl mapy (T3-10)', () => {
  it('každá kategória miest na webe má svoju skupinu (nepadá do „ostatné“ omylom)', () => {
    const categories = new Set<string>(data('pois.json').map((p: { category: string }) => p.category));
    const listed = new Set(POI_GROUPS.flatMap((g) => g.categories));
    for (const c of categories) expect(listed.has(c), c).toBe(true);
  });

  it('kategória patrí do jedinej skupiny', () => {
    const all = POI_GROUPS.flatMap((g) => g.categories);
    expect(new Set(all).size).toBe(all.length);
  });

  it('farby miest a vrcholov sa nebijú s farbami trás, s UNESCO ani medzi sebou', () => {
    const colours = [...POI_GROUPS.map((g) => g.color), PEAK_COLOR].map((c) => c.toLowerCase());
    expect(new Set(colours).size).toBe(colours.length);
    for (const c of colours) {
      expect(trailColours).not.toContain(c);
      expect(c).not.toBe(UNESCO_COLOR.toLowerCase());
    }
  });

  it('skupina „služby“ je pripravená, ale bez kategórií sa v legende neukáže (T4-02)', () => {
    expect(POI_GROUPS.map((g) => g.id)).toContain('services');
    expect(LEGEND_GROUPS.map((g) => g.id)).not.toContain('services');
    expect(LEGEND_GROUPS.every((g) => g.categories.length > 0)).toBe(true);
  });

  it('neznáma kategória patrí do „ostatné“', () => {
    expect(poiGroupOf('castle').id).toBe('heritage');
    expect(poiGroupOf('ufo').id).toBe('other');
    expect(poiGroupOf(null).id).toBe('other');
  });

  it('MapLibre výraz mapuje kategóriu na farbu skupiny a má predvolenú farbu', () => {
    const expr = poiColorExpression();
    expect(expr.slice(0, 2)).toEqual(['match', ['get', 'category']]);
    expect(expr[expr.indexOf('castle') + 1]).toBe(poiGroupOf('castle').color);
    expect(expr.at(-1)).toBe(poiGroupOf('ufo').color);
  });
});

describe('skupiny miest ako samostatné vrstvy (T5-18)', () => {
  /** Vyhodnotí náš filter (len výrazy, ktoré používa poiGroupFilter) pre kategóriu. */
  const matches = (filter: unknown[], category: string): boolean => {
    if (filter[0] === '!') return !matches(filter[1] as unknown[], category);
    const list = (filter[2] as unknown[])[1] as string[];
    return list.includes(category);
  };

  it('každé miesto patrí práve do jednej vrstvy – aj neznáma kategória (padne do „ostatné“)', () => {
    const groups = POI_GROUPS.filter((g) => g.id === 'other' || g.categories.length > 0);
    for (const c of [...POI_GROUPS.flatMap((g) => g.categories), 'ufo']) {
      const hits = groups.filter((g) => matches(poiGroupFilter(g.id), c));
      expect(hits.map((g) => g.id), c).toEqual([poiGroupOf(c).id]);
    }
  });

  it('kategórie miest z dlaždíc (OSM) majú skupinu podľa významu', () => {
    expect(poiGroupOf('memorial').id).toBe('heritage');
    expect(poiGroupOf('ruins').id).toBe('heritage');
    expect(poiGroupOf('spring').id).toBe('nature');
    expect(poiGroupOf('hut').id).toBe('other');
  });
});

describe('farby bodov na stránkach trás a miest (T3-10)', () => {
  it('zastávky trasy a bod miesta nesú farbu skupiny svojej kategórie', async () => {
    const { getPaths, stopsToGeoJSON } = await import('../paths');
    const { getPois, poiToGeoJSON } = await import('../pois');
    const [trail] = getPaths();
    for (const [i, f] of stopsToGeoJSON(trail).features.entries()) {
      expect(f.properties.color).toBe(poiGroupOf(trail.stops[i].category).color);
    }
    const [poi] = getPois();
    expect(poiToGeoJSON(poi).features[0].properties.color).toBe(poiGroupOf(poi.category).color);
  });
});
