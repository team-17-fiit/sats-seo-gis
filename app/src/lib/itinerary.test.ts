import { describe, expect, it } from 'vitest';
import {
  addStops,
  insertStop,
  distanceKm,
  itineraryHref,
  itinerarySearch,
  MAX_STOPS,
  moveStop,
  parseItinerary,
  parseProfile,
  pinFromToken,
  pinToken,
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

describe('zdieľanie upravenej trasy: vlastné body a profil (T5-25)', () => {
  const known = new Set(['devin', 'bojnicky-zamok', 'banska-stiavnica']);
  const chata = pinToken({ lat: 48.143822, lon: 17.106741, name: 'Chata, pod lesom: 50 % & spol.' });

  it('vlastný bod je @šírka:dĺžka:názov, názov zakódovaný, súradnice na 5 desatinných miest', () => {
    expect(chata).toBe('@48.14382:17.10674:Chata%2C%20pod%20lesom%3A%2050%20%25%20%26%20spol.');
    expect(pinToken({ lat: 48.1, lon: 17.2, name: '  ' })).toBe('@48.1:17.2');
    expect(pinFromToken(chata)).toEqual({ lat: 48.14382, lon: 17.10674, name: 'Chata, pod lesom: 50 % & spol.' });
    expect(pinFromToken('@48.1:17.2')).toEqual({ lat: 48.1, lon: 17.2, name: '' });
    expect(pinFromToken('@95:17')).toBeNull();
    expect(pinFromToken('@abc')).toBeNull();
  });

  it('odkaz s miestami, vlastnými bodmi a profilom sa prečíta v rovnakom poradí', () => {
    const slugs = ['devin', chata, 'bojnicky-zamok', '@48.5:19.1'];
    const search = itinerarySearch(slugs, '', 'bike');
    expect(search).toBe(`?i=devin,${chata},bojnicky-zamok,@48.5:19.1&p=bike`);
    expect(parseItinerary(search, known)).toEqual({ slugs, dropped: 0 });
    expect(parseProfile(search)).toBe('bike');
  });

  it('prečíta aj odkaz, v ktorom aplikácia zakódovala @ a dvojbodky', () => {
    const r = parseItinerary('?i=devin,%4048.14382%3A17.10674%3AChata,DEVIN', known);
    expect(r.slugs).toEqual(['devin', '@48.14382:17.10674:Chata']);
    expect(r.dropped).toBe(1);
  });

  it('chybné body, duplicity a neznáme miesta vynechá a spočíta', () => {
    const r = parseItinerary(`?i=@95:17:Zle,${chata},${chata},@x:y,neznáme,banska-stiavnica`, known);
    expect(r.slugs).toEqual([chata, 'banska-stiavnica']);
    expect(r.dropped).toBe(4);
  });

  it('profil: bez parametra alebo neznámy = pešo; pešo a prázdny itinerár sa do adresy nepíšu', () => {
    expect(parseProfile('')).toBe('foot');
    expect(parseProfile('?p=auto')).toBe('foot');
    expect(parseProfile('?i=devin&p=foot')).toBe('foot');
    expect(itinerarySearch([], '?i=devin&p=bike&utm=x', 'bike')).toBe('?utm=x');
    expect(itinerarySearch(['devin'], '?p=bike', 'foot')).toBe('?i=devin');
    expect(itinerarySearch(['devin'], '', 'bike')).toBe('?i=devin&p=bike');
    expect(itinerarySearch(['devin'], '?p=bike')).toBe('?i=devin');
  });

  it('starý odkaz z T4-18 (len slugy) funguje ďalej', () => {
    expect(parseItinerary('?i=devin,bojnicky-zamok', known)).toEqual({ slugs: ['devin', 'bojnicky-zamok'], dropped: 0 });
    expect(parseProfile('?i=devin,bojnicky-zamok')).toBe('foot');
  });

  it('otočenie smeru zachová vlastné body', () => {
    const slugs = ['devin', chata, 'bojnicky-zamok'];
    expect(parseItinerary(itinerarySearch(reverseStops(slugs), '', 'bike'), known).slugs).toEqual(['bojnicky-zamok', chata, 'devin']);
  });
});

describe('insertStop (T5-23: pin z mapy za zvolenú zastávku)', () => {
  it('vloží na začiatok, za n-tú zastávku aj na koniec', () => {
    expect(insertStop(['a', 'b', 'c'], '@1:2', 0).slugs).toEqual(['@1:2', 'a', 'b', 'c']);
    expect(insertStop(['a', 'b', 'c'], '@1:2', 1).slugs).toEqual(['a', '@1:2', 'b', 'c']);
    expect(insertStop(['a', 'b', 'c'], '@1:2', 3).slugs).toEqual(['a', 'b', 'c', '@1:2']);
  });

  it('pozíciu mimo zoznamu orezá; duplicitu a plný itinerár nepridá', () => {
    expect(insertStop(['a'], '@1:2', 99).slugs).toEqual(['a', '@1:2']);
    expect(insertStop(['a'], '@1:2', -5).slugs).toEqual(['@1:2', 'a']);
    expect(insertStop(['a', '@1:2'], '@1:2', 0)).toEqual({ slugs: ['a', '@1:2'], added: false });
    const full = Array.from({ length: MAX_STOPS }, (_, i) => `s${i}`);
    expect(insertStop(full, '@1:2', 0).added).toBe(false);
  });
});
