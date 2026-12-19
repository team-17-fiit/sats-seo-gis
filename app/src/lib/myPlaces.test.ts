import { describe, expect, it } from 'vitest';
import {
  addPlace, cleanName, defaultName, formatCoords, isMyPlaceId, isValidLngLat, MAX_PLACES, NAME_MAX, nextId, placesToGeoJSON,
  removePlace, renamePlace, roundCoord, type MyPlace,
} from './myPlaces';

const TEMPLATE = 'Moje miesto {n}';
const place = (id: number, name = `Miesto ${id}`): MyPlace => ({ id: `miesto-${id}`, name, lon: 17 + id / 10, lat: 48 });

describe('moje miesta – pridanie (T5-15)', () => {
  it('pridá miesto na koniec so zaokrúhlenými súradnicami a vlastným názvom', () => {
    const r = addPlace([place(1)], [17.1067412, 48.1438234], '  Chata pod  Kriváňom ', TEMPLATE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.place).toEqual({ id: 'miesto-2', name: 'Chata pod Kriváňom', lon: 17.10674, lat: 48.14382 });
    expect(r.places.map((p) => p.id)).toEqual(['miesto-1', 'miesto-2']);
  });

  it('miesto bez názvu dostane prvé voľné „Moje miesto N“', () => {
    const r = addPlace([place(1, 'Moje miesto 1'), place(2, 'Moje miesto 3')], [17, 48], '   ', TEMPLATE);
    expect(r.ok && r.place.name).toBe('Moje miesto 2');
  });

  it('nad limitom a s neplatnými súradnicami nepridá nič', () => {
    const full = Array.from({ length: MAX_PLACES }, (_, i) => place(i + 1));
    expect(addPlace(full, [17, 48], 'x', TEMPLATE)).toEqual({ ok: false, reason: 'full' });
    expect(addPlace([], [200, 48], 'x', TEMPLATE)).toEqual({ ok: false, reason: 'invalid' });
    expect(addPlace([], [Number.NaN, 48], 'x', TEMPLATE)).toEqual({ ok: false, reason: 'invalid' });
    expect(addPlace([], [17], 'x', TEMPLATE)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('pôvodný zoznam nemení', () => {
    const list = [place(1)];
    addPlace(list, [17, 48], 'x', TEMPLATE);
    expect(list).toHaveLength(1);
  });
});

describe('moje miesta – premenovanie a zmazanie (T5-15)', () => {
  it('premenuje len zvolené miesto', () => {
    const next = renamePlace([place(1), place(2)], 'miesto-2', ' Vyhliadka ');
    expect(next.map((p) => p.name)).toEqual(['Miesto 1', 'Vyhliadka']);
  });

  it('prázdny nový názov nechá pôvodný', () => {
    expect(renamePlace([place(1)], 'miesto-1', '  ')[0].name).toBe('Miesto 1');
  });

  it('zmaže miesto podľa id', () => {
    expect(removePlace([place(1), place(2)], 'miesto-1').map((p) => p.id)).toEqual(['miesto-2']);
  });

  it('id sa po zmazaní neopakuje so živými miestami', () => {
    expect(nextId([place(3), place(1)])).toBe('miesto-4');
    expect(nextId([])).toBe('miesto-1');
  });
});

describe('moje miesta – pomocné funkcie', () => {
  it('cleanName odstráni riadiace znaky, zlúči medzery a skráti na NAME_MAX znakov', () => {
    expect(cleanName('a\nb\t\tc')).toBe('a b c');
    expect(Array.from(cleanName('ž'.repeat(NAME_MAX + 10)))).toHaveLength(NAME_MAX);
    expect(cleanName('😀'.repeat(NAME_MAX + 1))).toBe('😀'.repeat(NAME_MAX)); // emoji sa nerozsekne na polovicu
  });

  it('defaultName vynechá obsadené čísla', () => {
    expect(defaultName([], TEMPLATE)).toBe('Moje miesto 1');
    expect(defaultName([place(1, 'Moje miesto 1')], 'My place {n}')).toBe('My place 1');
  });

  it('roundCoord a isValidLngLat', () => {
    expect(roundCoord(17.123456789)).toBe(17.12346);
    expect(isValidLngLat([17, 48])).toBe(true);
    expect(isValidLngLat([17, 91])).toBe(false);
    expect(isValidLngLat([-181, 0])).toBe(false);
  });

  it('isMyPlaceId odlíši vlastné miesto od slugu', () => {
    expect(isMyPlaceId('miesto-1')).toBe(true);
    expect(isMyPlaceId('devin')).toBe(false);
  });

  it('placesToGeoJSON a formatCoords', () => {
    expect(placesToGeoJSON([{ id: 'miesto-1', name: 'A', lon: 17.1, lat: 48.2 }])).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { id: 'miesto-1', name: 'A' }, geometry: { type: 'Point', coordinates: [17.1, 48.2] } }],
    });
    expect(formatCoords({ lat: 48.2, lon: 17.1 })).toBe('48.20000, 17.10000');
  });
});
