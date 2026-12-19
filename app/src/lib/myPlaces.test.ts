import { describe, expect, it } from 'vitest';
import {
  addPlace, cleanName, defaultName, encodePlace, formatCoords, hasSharedPlaces, isMyPlaceId, isValidLngLat, loadPlaces, MAX_PLACES,
  mergePlaces, NAME_MAX, nextId, parseSharedPlaces, parseStoredPlaces, placesSearch, placesShareUrl, placesToGeoJSON, removePlace,
  renamePlace, roundCoord, savePlaces, serializePlaces, STORAGE_KEY, viewForPlaces, type MyPlace, type PlacesStorage,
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

function memoryStorage(initial: Record<string, string> = {}): PlacesStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
    removeItem: (k) => {
      delete data[k];
    },
  };
}

const failing: PlacesStorage = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

describe('moje miesta – uloženie v prehliadači (T5-16)', () => {
  it('uloží a načíta miesta bez zmeny názvu a súradníc', () => {
    const storage = memoryStorage();
    const places = [place(1, 'Chata pod Kriváňom'), place(2, 'Studnička, „pod lesom“')];
    expect(savePlaces(places, storage)).toBe(true);
    expect(JSON.parse(storage.data[STORAGE_KEY])).toEqual({ v: 1, places: places.map(({ name, lon, lat }) => ({ name, lon, lat })) });
    expect(loadPlaces(TEMPLATE, storage)).toEqual(places);
  });

  it('prázdny zoznam záznam zmaže', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: serializePlaces([place(1)]) });
    expect(savePlaces([], storage)).toBe(true);
    expect(storage.data).toEqual({});
  });

  it('bez úložiska alebo pri chybe úložiska nespadne', () => {
    expect(savePlaces([place(1)], null)).toBe(false);
    expect(savePlaces([place(1)], failing)).toBe(false);
    expect(loadPlaces(TEMPLATE, failing)).toEqual([]);
    expect(loadPlaces(TEMPLATE, null)).toEqual([]);
  });

  it('poškodený alebo cudzí záznam ignoruje', () => {
    expect(parseStoredPlaces('{', TEMPLATE)).toEqual([]);
    expect(parseStoredPlaces('null', TEMPLATE)).toEqual([]);
    expect(parseStoredPlaces('[]', TEMPLATE)).toEqual([]);
    expect(parseStoredPlaces(JSON.stringify({ v: 2, places: [{ name: 'x', lon: 17, lat: 48 }] }), TEMPLATE)).toEqual([]);
  });

  it('z uloženého záznamu vezme len platné miesta, upraví ich a pridelí nové id', () => {
    const raw = JSON.stringify({
      v: 1,
      places: [
        { name: ' A\nB ', lon: 17.123456, lat: 48.1, id: 'nieco-ine' },
        { name: 'bez súradníc' },
        { name: 'mimo', lon: 500, lat: 48 },
        'text',
        null,
        { lon: 18, lat: 49 },
      ],
    });
    expect(parseStoredPlaces(raw, TEMPLATE)).toEqual([
      { id: 'miesto-1', name: 'A B', lon: 17.12346, lat: 48.1 },
      { id: 'miesto-2', name: 'Moje miesto 1', lon: 18, lat: 49 },
    ]);
  });

  it('načíta najviac MAX_PLACES miest', () => {
    const many = Array.from({ length: MAX_PLACES + 5 }, (_, i) => place(i + 1));
    expect(parseStoredPlaces(serializePlaces(many), TEMPLATE)).toHaveLength(MAX_PLACES);
  });
});

describe('moje miesta – zdieľanie odkazom (T5-16)', () => {
  const places = [place(1, 'Chata pod Kriváňom'), place(2, 'A, B & C #1 + 50 %')];

  it('miesto v odkaze je šírka, dĺžka a názov; čiarka a & v názve sú zakódované', () => {
    expect(encodePlace({ name: 'A, B & C', lon: 17.1, lat: 48.2 })).toBe('48.2,17.1,A%2C%20B%20%26%20C');
  });

  it('odkaz zachová ostatné parametre a starý zoznam miest nahradí', () => {
    expect(placesSearch(places.slice(0, 1), '?utm_source=x&m=1,2,stare')).toBe(
      '?utm_source=x&m=48,17.1,Chata%20pod%20Kriv%C3%A1%C5%88om',
    );
    expect(placesSearch([], '?m=1,2,x')).toBe('');
    expect(placesShareUrl('https://x.sk/sats/miesta/devin/?m=1,2,x#mapa', places.slice(0, 1))).toBe(
      'https://x.sk/sats/miesta/devin/?m=48,17.1,Chata%20pod%20Kriv%C3%A1%C5%88om',
    );
  });

  it('z odkazu prečíta rovnaké miesta, ako doň zapísal', () => {
    const search = placesSearch(places);
    expect(hasSharedPlaces(search)).toBe(true);
    expect(parseSharedPlaces(search)).toEqual({
      places: places.map(({ name, lon, lat }) => ({ name, lon, lat })),
      dropped: 0,
    });
  });

  it('chybné položky v odkaze vynechá a spočíta', () => {
    const r = parseSharedPlaces('?m=48.1,17.2,Dobre&m=95,17,Zla%20sirka&m=abc&m=48.1,17.2&m=48.123456,17.987654,%20%20Medzery%20%20');
    expect(r.places).toEqual([
      { name: 'Dobre', lon: 17.2, lat: 48.1 },
      { name: '', lon: 17.2, lat: 48.1 },
      { name: 'Medzery', lon: 17.98765, lat: 48.12346 },
    ]);
    expect(r.dropped).toBe(2);
    expect(hasSharedPlaces('?i=devin')).toBe(false);
    expect(parseSharedPlaces('')).toEqual({ places: [], dropped: 0 });
  });

  it('z odkazu prečíta najviac MAX_PLACES miest', () => {
    const many = Array.from({ length: MAX_PLACES + 3 }, (_, i) => place(i + 1));
    const r = parseSharedPlaces(placesSearch(many));
    expect(r.places).toHaveLength(MAX_PLACES);
    expect(r.dropped).toBe(3);
  });
});

describe('moje miesta – spojenie s miestami z odkazu (T5-16)', () => {
  it('pridá nové miesta na koniec a rovnaké vynechá', () => {
    const current = [place(1, 'Chata')];
    const r = mergePlaces(current, [
      { name: 'Chata', lon: 17.1, lat: 48 },
      { name: 'Studnička', lon: 17.5, lat: 48.5 },
      { name: '', lon: 17.1, lat: 48 },
      { name: '', lon: 18, lat: 49 },
    ], TEMPLATE);
    expect(r.places.map((p) => [p.id, p.name])).toEqual([
      ['miesto-1', 'Chata'],
      ['miesto-2', 'Studnička'],
      ['miesto-3', 'Moje miesto 1'],
    ]);
    expect(r).toMatchObject({ added: 2, known: 2, overLimit: 0 });
  });

  it('nad limit nepridá a spočíta, koľko sa nezmestilo', () => {
    const full = Array.from({ length: MAX_PLACES - 1 }, (_, i) => place(i + 1));
    const r = mergePlaces(full, [{ name: 'a', lon: 10, lat: 40 }, { name: 'b', lon: 11, lat: 41 }], TEMPLATE);
    expect(r.places).toHaveLength(MAX_PLACES);
    expect(r).toMatchObject({ added: 1, known: 0, overLimit: 1 });
  });
});

describe('moje miesta – výrez mapy pre miesta z odkazu (T5-16)', () => {
  it('jedno miesto: stred na mieste, najväčšie priblíženie', () => {
    expect(viewForPlaces([{ lon: 17.1, lat: 48.1 }], 800, 500)).toEqual({ center: [17.1, 48.1], zoom: 14 });
  });

  it('viac miest: stred medzi nimi a zoom, pri ktorom sa zmestia', () => {
    const v = viewForPlaces([{ lon: 17, lat: 48 }, { lon: 22, lat: 49 }], 800, 500);
    expect(v?.center[0]).toBe(19.5);
    expect(v?.center[1]).toBeGreaterThan(48.4);
    expect(v?.center[1]).toBeLessThan(48.6);
    const worldPx = 512 * 2 ** (v?.zoom ?? 0);
    expect((5 / 360) * worldPx).toBeLessThanOrEqual(800 * 0.8);
    expect(v?.zoom).toBeGreaterThan(6);
  });

  it('bez miest alebo bez rozmerov mapy nevráti nič', () => {
    expect(viewForPlaces([], 800, 500)).toBeNull();
    expect(viewForPlaces([{ lon: 17, lat: 48 }], 0, 500)).toBeNull();
  });
});
