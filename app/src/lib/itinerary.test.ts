import { describe, expect, it } from 'vitest';
import {
  addStops,
  distanceKm,
  itineraryHref,
  itinerarySearch,
  MAX_STOPS,
  moveStop,
  parseItinerary,
  removeStop,
  reverseStops,
  straightLineKm,
} from './itinerary';
import { getPaths } from './paths';
import { getPois } from './pois';

const KNOWN = new Set(['devin', 'bojnicky-zamok', 'banska-stiavnica', 'spissky-hrad']);
const many = (n: number) => Array.from({ length: n }, (_, i) => `miesto-${i + 1}`);

describe('parseItinerary (T4-18)', () => {
  it('vráti známe miesta v poradí z odkazu', () => {
    expect(parseItinerary('?i=bojnicky-zamok,devin', KNOWN)).toEqual({ slugs: ['bojnicky-zamok', 'devin'], dropped: 0 });
  });

  it('bez parametra alebo s prázdnym parametrom je itinerár prázdny', () => {
    expect(parseItinerary('', KNOWN)).toEqual({ slugs: [], dropped: 0 });
    expect(parseItinerary('?i=', KNOWN)).toEqual({ slugs: [], dropped: 0 });
    expect(parseItinerary('?utm_source=x', KNOWN)).toEqual({ slugs: [], dropped: 0 });
  });

  it('prečíta aj zakódované čiarky (%2C) a toleruje medzery a veľké písmená', () => {
    expect(parseItinerary('?i=devin%2C%20Bojnicky-Zamok', KNOWN).slugs).toEqual(['devin', 'bojnicky-zamok']);
  });

  it('neznáme miesto, duplicitu a chybný slug vynechá a spočíta', () => {
    expect(parseItinerary('?i=devin,neexistuje,devin,<script>,,spissky-hrad', KNOWN)).toEqual({
      slugs: ['devin', 'spissky-hrad'],
      dropped: 3,
    });
  });

  it(`zoberie najviac ${MAX_STOPS} zastávok, zvyšok spočíta ako vynechaný`, () => {
    const known = new Set(many(MAX_STOPS + 5));
    const r = parseItinerary(`?i=${many(MAX_STOPS + 5).join(',')}`, known);
    expect(r.slugs).toHaveLength(MAX_STOPS);
    expect(r.dropped).toBe(5);
  });
});

describe('itinerarySearch / itineraryHref', () => {
  it('zapíše slugy oddelené čiarkou bez kódovania', () => {
    expect(itinerarySearch(['devin', 'bojnicky-zamok'])).toBe('?i=devin,bojnicky-zamok');
  });

  it('prázdny itinerár parameter odstráni', () => {
    expect(itinerarySearch([], '?i=devin')).toBe('');
  });

  it('ostatné parametre adresy zachová', () => {
    expect(itinerarySearch(['devin'], '?utm_source=fb&i=spissky-hrad')).toBe('?utm_source=fb&i=devin');
    expect(itinerarySearch([], '?utm_source=fb&i=spissky-hrad')).toBe('?utm_source=fb');
  });

  it('zápis a čítanie sú navzájom inverzné', () => {
    const slugs = ['spissky-hrad', 'devin', 'banska-stiavnica'];
    expect(parseItinerary(itinerarySearch(slugs), KNOWN).slugs).toEqual(slugs);
  });

  it('odkaz z trasy obsahuje najviac MAX_STOPS zastávok', () => {
    expect(itineraryHref('/itinerar/', ['devin'])).toBe('/itinerar/?i=devin');
    expect(itineraryHref('/itinerar/', many(MAX_STOPS + 1)).split(',')).toHaveLength(MAX_STOPS);
  });
});

describe('úpravy itinerára', () => {
  it('addStops pridá na koniec, už pridané a nad limit vynechá', () => {
    expect(addStops(['devin'], ['spissky-hrad', 'devin'])).toEqual({ slugs: ['devin', 'spissky-hrad'], added: ['spissky-hrad'] });
    const full = addStops(many(MAX_STOPS), ['navyse']);
    expect(full.slugs).toHaveLength(MAX_STOPS);
    expect(full.added).toEqual([]);
  });

  it('removeStop odoberie len dané miesto', () => {
    expect(removeStop(['devin', 'spissky-hrad'], 'devin')).toEqual(['spissky-hrad']);
    expect(removeStop(['devin'], 'neexistuje')).toEqual(['devin']);
  });

  it('moveStop posunie o jedno miesto, na okraji nič nezmení', () => {
    const s = ['a', 'b', 'c'];
    expect(moveStop(s, 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveStop(s, 'b', 1)).toEqual(['a', 'c', 'b']);
    expect(moveStop(s, 'a', -1)).toEqual(s);
    expect(moveStop(s, 'c', 1)).toEqual(s);
    expect(moveStop(s, 'x', 1)).toEqual(s);
  });
});

describe('otočenie smeru (T5-24)', () => {
  it('reverseStops obráti poradie a pôvodný zoznam nezmení', () => {
    const s = ['devin', 'bojnicky-zamok', 'banska-stiavnica'];
    expect(reverseStops(s)).toEqual(['banska-stiavnica', 'bojnicky-zamok', 'devin']);
    expect(s).toEqual(['devin', 'bojnicky-zamok', 'banska-stiavnica']);
    expect(reverseStops(reverseStops(s))).toEqual(s);
    expect(reverseStops(['devin'])).toEqual(['devin']);
    expect(reverseStops([])).toEqual([]);
  });

  it('dĺžka sa po otočení prepočíta z nového poradia a je rovnaká', () => {
    const points = { a: { lat: 48.14, lon: 17.1 }, b: { lat: 48.79, lon: 18.58 }, c: { lat: 48.46, lon: 18.9 } };
    const km = (order: string[]) => straightLineKm(order.map((k) => points[k as keyof typeof points]));
    expect(km(reverseStops(['a', 'b', 'c']))).toBe(km(['a', 'b', 'c']));
    expect(itinerarySearch(reverseStops(['a', 'b', 'c']), '?utm=x')).toBe('?utm=x&i=c,b,a');
  });
});

describe('vzdialenosť vzdušnou čiarou', () => {
  it('Bratislava – Košice ≈ 313 km', () => {
    expect(distanceKm({ lat: 48.1486, lon: 17.1077 }, { lat: 48.7164, lon: 21.2611 })).toBeCloseTo(313, -1);
  });

  it('súčet úsekov; jedna alebo žiadna zastávka = 0 km', () => {
    const ba = { lat: 48.1486, lon: 17.1077 };
    const ke = { lat: 48.7164, lon: 21.2611 };
    expect(straightLineKm([ba, ke, ba])).toBe(Math.round(2 * distanceKm(ba, ke)));
    expect(straightLineKm([ba])).toBe(0);
    expect(straightLineKm([])).toBe(0);
  });
});

describe('dáta webu', () => {
  it('každá zastávka každej trasy je miesto so stránkou – „pridať trasu“ nič nestratí', () => {
    const known = new Set(getPois().map((p) => p.slug));
    for (const t of getPaths()) {
      const href = itineraryHref('/itinerar/', t.stops.map((s) => s.slug));
      expect(parseItinerary(href.slice(href.indexOf('?')), known).dropped, t.slug).toBe(0);
    }
  });
});
