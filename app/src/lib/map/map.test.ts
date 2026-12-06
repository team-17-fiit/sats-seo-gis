import { describe, expect, it } from 'vitest';
import { chooseAdapter } from './createMap';
import { FakeMapAdapter } from './fakeMapAdapter';
import { project, SK_BOUNDS, unproject } from './staticImageAdapter';

describe('chooseAdapter', () => {
  it('uses MapLibre when WebGL is available and data saver is off', () => {
    expect(chooseAdapter({ webgl: true, saveData: false })).toBe('maplibre');
  });
  it('falls back to the static map without WebGL', () => {
    expect(chooseAdapter({ webgl: false, saveData: false })).toBe('static');
  });
  it('respects the data saver even with WebGL', () => {
    expect(chooseAdapter({ webgl: true, saveData: true })).toBe('static');
  });
});

describe('FakeMapAdapter', () => {
  it('records mount, layers and view changes', async () => {
    const map = new FakeMapAdapter();
    await map.mount({} as HTMLElement, { center: [19.7, 48.7], zoom: 7 });
    map.addLayer({ id: 'x', kind: 'points', color: '#000', data: { type: 'FeatureCollection', features: [] } });
    map.setView([17.1, 48.1], 10);
    expect(map.mounted?.zoom).toBe(7);
    expect(map.layers.map((l) => l.id)).toEqual(['x']);
    expect(map.view).toEqual({ center: [17.1, 48.1], zoom: 10 });
  });

  it('passes the cluster option through to the adapter', () => {
    const map = new FakeMapAdapter();
    map.addLayer({ id: 'peaks', kind: 'points', color: '#000', data: { type: 'FeatureCollection', features: [] }, cluster: true });
    expect(map.layers[0]).toMatchObject({ id: 'peaks', cluster: true });
  });

  it('delivers POI clicks until unsubscribed', () => {
    const map = new FakeMapAdapter();
    const seen: string[] = [];
    const off = map.onPoiClick((id) => seen.push(id));
    map.click('devin');
    off();
    map.click('rysy');
    expect(seen).toEqual(['devin']);
  });

  it('delivers map clicks with coordinates until unsubscribed (T4-22)', () => {
    const map = new FakeMapAdapter();
    const seen: [number, number][] = [];
    const off = map.onMapClick((lngLat) => seen.push(lngLat));
    map.clickAt([19.15, 48.74]);
    off();
    map.clickAt([17.1, 48.1]);
    expect(seen).toEqual([[19.15, 48.74]]);
  });

  it('keeps POI clicks and map clicks separate', () => {
    const map = new FakeMapAdapter();
    const pois: string[] = [];
    const spots: [number, number][] = [];
    map.onPoiClick((id) => pois.push(id));
    map.onMapClick((lngLat) => spots.push(lngLat));
    map.click('devin');
    expect(spots).toEqual([]);
    map.clickAt([19.15, 48.74]);
    expect(pois).toEqual(['devin']);
  });

  it('drops map click handlers on destroy', () => {
    const map = new FakeMapAdapter();
    const seen: unknown[] = [];
    map.onMapClick((lngLat) => seen.push(lngLat));
    map.destroy();
    map.clickAt([19.15, 48.74]);
    expect(seen).toEqual([]);
  });
});

describe('static projection', () => {
  it('maps the bounds corners to the SVG corners (y grows downwards)', () => {
    expect(project(SK_BOUNDS[0], SK_BOUNDS, 1000, 600)).toEqual([0, 600]);
    expect(project(SK_BOUNDS[1], SK_BOUNDS, 1000, 600)).toEqual([1000, 0]);
  });
  it('unproject is the inverse of project (click on the static map -> lon/lat, T4-22)', () => {
    for (const ll of [[17.107, 48.148], [21.258, 48.716], [20.0, 49.17]] as [number, number][]) {
      const back = unproject(project(ll, SK_BOUNDS), SK_BOUNDS);
      expect(back[0]).toBeCloseTo(ll[0], 2);
      expect(back[1]).toBeCloseTo(ll[1], 2);
    }
    expect(unproject([0, 600], SK_BOUNDS)).toEqual(SK_BOUNDS[0]);
  });
  it('places Bratislava west of Košice', () => {
    const [xBa] = project([17.107, 48.148], SK_BOUNDS);
    const [xKe] = project([21.258, 48.716], SK_BOUNDS);
    expect(xBa).toBeLessThan(xKe);
  });
});

describe('vlastné dlaždice PMTiles (T3-09)', () => {
  it('robí z relatívnej cesty absolútnu adresu pmtiles:// aj s podcestou GitHub Pages', async () => {
    const { pmtilesSource } = await import('./pmtilesSource');
    expect(pmtilesSource('/sats-seo-gis/tiles/sats.pmtiles', 'https://team-17-fiit.github.io/sats-seo-gis/trasy/'))
      .toBe('pmtiles://https://team-17-fiit.github.io/sats-seo-gis/tiles/sats.pmtiles');
    expect(pmtilesSource('/tiles/sats.pmtiles', 'http://localhost:3000/')).toBe('pmtiles://http://localhost:3000/tiles/sats.pmtiles');
  });

  it('adaptér dostane vrstvu dlaždíc s URL súboru', () => {
    const map = new FakeMapAdapter();
    map.addLayer({ id: 'sats', kind: 'tiles', url: '/tiles/sats.pmtiles', color: '#1f4d3a' });
    expect(map.layers[0]).toMatchObject({ id: 'sats', kind: 'tiles', url: '/tiles/sats.pmtiles' });
  });
});
