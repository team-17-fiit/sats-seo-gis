import { describe, expect, it } from 'vitest';
import { distanceM, nearbyPois, parseSnapshot, pickNearby, type SnapshotPlace } from './nearbyStatic';

const place = (slug: string, lat: number, lon: number, extra: Partial<SnapshotPlace> = {}): SnapshotPlace => ({
  slug, name_sk: slug, name_en: null, category: 'castle', tier: 3, licence: 'ODbL-1.0', lat, lon, ...extra,
});

// Devín ~ 48.1737, 16.9783; 0,01° zemepisnej šírky ≈ 1,1 km
const DEVIN = { lat: 48.1737, lon: 16.9783 };

describe('distanceM', () => {
  it('0,01° šírky je ~1,1 km', () => {
    expect(distanceM(48.17, 16.97, 48.18, 16.97)).toBeCloseTo(1112, -1);
  });
});

describe('pickNearby (T5-19)', () => {
  it('len do polomeru, bez samotného miesta, zoradené podľa vzdialenosti', () => {
    const places = [place('devin', DEVIN.lat, DEVIN.lon, { tier: 1 }), place('dalej', DEVIN.lat + 0.03, DEVIN.lon), place('blizko', DEVIN.lat + 0.01, DEVIN.lon), place('mimo', DEVIN.lat + 0.1, DEVIN.lon)];
    const res = pickNearby(places, DEVIN.lat, DEVIN.lon, { exclude: 'devin' });
    expect(res.map((p) => p.slug)).toEqual(['blizko', 'dalej']);
    expect(res[0].distance_m).toBeGreaterThan(1000);
    expect(res[0]).not.toHaveProperty('lat');
  });

  it('pri prebytku má prednosť dôležitejšie miesto (tier), aj keď je ďalej', () => {
    const near = Array.from({ length: 5 }, (_, i) => place(`pamatnik-${i}`, DEVIN.lat + 0.001 * (i + 1), DEVIN.lon, { category: 'memorial' }));
    const castle = place('hrad', DEVIN.lat + 0.03, DEVIN.lon, { tier: 2 });
    const res = pickNearby([...near, castle], DEVIN.lat, DEVIN.lon, { limit: 3 });
    expect(res.map((p) => p.slug)).toEqual(['pamatnik-0', 'pamatnik-1', 'hrad']);
  });

  it('vynechá názvy bez písmen (napr. „01“) a opakovaný názov s rovnakou kategóriou', () => {
    const res = pickNearby(
      [place('01', DEVIN.lat + 0.001, DEVIN.lon, { name_sk: '01' }), place('a', DEVIN.lat + 0.002, DEVIN.lon, { name_sk: 'Kríž', category: 'memorial' }), place('b', DEVIN.lat + 0.003, DEVIN.lon, { name_sk: 'kríž', category: 'memorial' })],
      DEVIN.lat, DEVIN.lon,
    );
    expect(res.map((p) => p.slug)).toEqual(['a']);
  });
});

describe('parseSnapshot', () => {
  it('riadok GeoJSON -> miesto so súradnicami', () => {
    const line = JSON.stringify({ type: 'Feature', geometry: { type: 'Point', coordinates: [17.1, 48.1] }, properties: { slug: 'x', name_sk: 'X', name_en: null, category: 'cave', tier: 3, licence: 'ODbL-1.0' } });
    expect(parseSnapshot(`${line}\n\n`)).toEqual([{ slug: 'x', name_sk: 'X', name_en: null, category: 'cave', tier: 3, licence: 'ODbL-1.0', lat: 48.1, lon: 17.1 }]);
  });
});

describe('nearbyPois nad skutočným snapshotom dlaždíc', () => {
  it('Devín má v okolí miesta, Devín sám medzi nimi nie je', () => {
    const res = nearbyPois(DEVIN.lat, DEVIN.lon, { exclude: 'devin' });
    expect(res.length).toBeGreaterThan(0);
    expect(res.length).toBeLessThanOrEqual(8);
    expect(res.every((p) => p.slug !== 'devin' && p.distance_m <= 5000)).toBe(true);
  });
});
