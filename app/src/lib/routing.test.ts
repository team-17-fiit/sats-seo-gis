// T5-22: výpočet trasy v prehliadači – malé grafy, na ktorých sa dá správna trasa overiť ručne.
import { describe, expect, it } from 'vitest';
import type { LngLat } from './map/types';
import { createGraph, distanceM, lineLengthM, routeLeg, routeStops, type GraphEdgeInput, type RoutingParams } from './routing';

const D = 0.001; // ~74 m na dĺžke, ~111 m na šírke
const P = (x: number, y: number): LngLat => [17 + x * D, 48.1 + y * D];
const FOOT: RoutingParams = { snapM: [300, 1500], snapPenalty: 20, walkKmh: 4.5, straightKmh: 4.5, maxKmh: 4.5 };
const WALK = 4.5 / 3.6;

/** Úsek z uzla a do b s dĺžkou podľa tvaru a časom chôdze; penalty = cena / čas. */
function edge(nodes: LngLat[], a: number, b: number, shape: LngLat[] = [], penalty = 1): GraphEdgeInput {
  const lengthM = lineLengthM([nodes[a], ...shape, nodes[b]]);
  return { a, b, lengthM, timeS: lengthM / WALK, costS: (lengthM / WALK) * penalty, shape };
}

function graph(nodes: LngLat[], edges: GraphEdgeInput[], params = FOOT) {
  return createGraph({ profile: 'foot', params, nodes, edges });
}

const close = (a: LngLat, b: LngLat) => distanceM(a, b) < 0.5;

describe('routeLeg', () => {
  // 0 —— 1 —— 2 po osi x, zastávky tesne nad uzlami 0 a 2
  const nodes = [P(0, 0), P(4, 0), P(8, 0)];
  const g = graph(nodes, [edge(nodes, 0, 1), edge(nodes, 1, 2)]);

  it('ide po sieti a napojí zastávky na najbližší bod', () => {
    const a = P(0, 0.2);
    const b = P(8, 0.2);
    const leg = routeLeg(g, a, b);
    expect(leg.onNetwork).toBe(true);
    expect(leg.line[0]).toEqual(a);
    expect(leg.line.at(-1)).toEqual(b);
    expect(leg.line.some((p) => close(p, nodes[1]))).toBe(true);
    const snap = distanceM(a, nodes[0]);
    expect(leg.lengthM).toBeCloseTo(distanceM(nodes[0], nodes[2]) + 2 * snap, 0);
    expect(leg.durationS).toBeCloseTo(leg.lengthM / WALK, 0);
  });

  it('je rovnako dlhá oboma smermi a čiara je obrátená', () => {
    const there = routeLeg(g, P(0, 0.2), P(8, 0.2));
    const back = routeLeg(g, P(8, 0.2), P(0, 0.2));
    expect(back.lengthM).toBeCloseTo(there.lengthM, 6);
    expect(back.line).toEqual([...there.line].reverse());
  });

  it('obe zastávky pri jednom úseku: priamo po ňom, bez obchádzky cez uzly', () => {
    const leg = routeLeg(g, P(1, 0.5), P(3, 0.5));
    expect(leg.line.some((p) => close(p, nodes[0]) || close(p, nodes[1]))).toBe(false);
    expect(leg.lengthM).toBeCloseTo(distanceM(P(1, 0), P(3, 0)) + 2 * distanceM(P(1, 0), P(1, 0.5)), 0);
  });

  it('rovnaká zastávka = nulová trasa', () => {
    expect(routeLeg(g, P(1, 1), P(1, 1))).toMatchObject({ lengthM: 0, durationS: 0 });
  });
});

describe('cena a čas', () => {
  // dve cesty z 0 do 3: rovno cez hlavnú cestu (penalizácia 2) alebo oblúkom (o tretinu dlhšia, bez penalizácie)
  const nodes = [P(0, 0), P(12, 0), P(6, 4), P(18, 0)];
  const busy = [edge(nodes, 0, 1, [], 2), edge(nodes, 1, 3, [], 2)];
  const quiet = [edge(nodes, 0, 2), edge(nodes, 2, 3)];

  it('vyberie lacnejšiu cestu, nie kratšiu; čas je bez penalizácie', () => {
    const leg = routeLeg(graph(nodes, [...busy, ...quiet]), P(0, 0), P(18, 0));
    expect(leg.line.some((p) => close(p, nodes[2]))).toBe(true);
    expect(leg.durationS).toBeCloseTo(lineLengthM(leg.line) / WALK, 0);
  });

  it('bez penalizácie ide kratšou cestou', () => {
    const flat = [edge(nodes, 0, 1), edge(nodes, 1, 3), ...quiet];
    const leg = routeLeg(graph(nodes, flat), P(0, 0), P(18, 0));
    expect(leg.line.some((p) => close(p, nodes[1]))).toBe(true);
  });
});

describe('napojenie zastávky', () => {
  it('na stred dlhého úseku so zlúčenými uzlami, nie na jeho vzdialený koniec', () => {
    // jeden úsek 0 -> 1 s tvarom do L (zlúčené uzly bez odbočiek, T5-21)
    const nodes = [P(0, 0), P(10, 10)];
    const g = graph(nodes, [edge(nodes, 0, 1, [P(10, 0)])]);
    const leg = routeLeg(g, P(10.1, 3), P(10.1, 7)); // obe pri zvislej časti tvaru
    expect(leg.line.some((p) => close(p, nodes[0]) || close(p, nodes[1]))).toBe(false);
    expect(leg.lengthM).toBeLessThan(500);
  });

  it('zastávka ďalej od siete sa napojí až väčším polomerom', () => {
    const nodes = [P(0, 0), P(20, 0)];
    const g = graph(nodes, [edge(nodes, 0, 1)]);
    const leg = routeLeg(g, P(0, 7), P(20, 7)); // ~780 m od cesty: nie do 300 m, áno do 1500 m
    expect(leg.onNetwork).toBe(true);
    expect(leg.line).toHaveLength(4);
  });

  it('bez cesty v dosahu ostane priamka rýchlosťou profilu', () => {
    const nodes = [P(0, 0), P(5, 0)];
    const g = graph(nodes, [edge(nodes, 0, 1)], { ...FOOT, straightKmh: 15 });
    const a = P(0, 30);
    const b = P(40, 30);
    const leg = routeLeg(g, a, b);
    expect(leg).toMatchObject({ line: [a, b], onNetwork: false });
    expect(leg.durationS).toBeCloseTo(distanceM(a, b) / (15 / 3.6), 6);
  });

  it('odtrhnutý kúsok siete pri zastávke (nádvorie) obíde – napojí sa na cestu, ktorá niekam vedie', () => {
    // nádvorie 4-5 tesne pri zastávke a, cesta 0-1-2 o kúsok ďalej
    const nodes = [P(0, -2), P(10, -2), P(20, -2), P(0, 0), P(0.1, 0.4), P(0.6, 0.4)];
    const g = graph(nodes, [edge(nodes, 0, 1), edge(nodes, 1, 2), edge(nodes, 4, 5)]);
    const leg = routeLeg(g, P(0.3, 0.5), P(20, -1.8));
    expect(leg.onNetwork).toBe(true);
    expect(leg.line.some((p) => close(p, nodes[1]))).toBe(true);
  });
});

describe('routeStops', () => {
  const nodes = [P(0, 0), P(10, 0), P(10, 10), P(0, 10)];
  const g = graph(nodes, [edge(nodes, 0, 1), edge(nodes, 1, 2), edge(nodes, 2, 3)]);
  const stops = [P(0, 0.1), P(10.1, 5), P(0, 9.9)];

  it('spojí zastávky v poradí: jedna súvislá čiara, súčet dĺžok a časov', () => {
    const route = routeStops(g, stops);
    expect(route.legs).toHaveLength(2);
    expect(route.line[0]).toEqual(stops[0]);
    expect(route.line.at(-1)).toEqual(stops[2]);
    expect(route.line).toContainEqual(stops[1]);
    expect(route.lengthM).toBeCloseTo(route.legs[0].lengthM + route.legs[1].lengthM, 6);
    expect(route.durationS).toBeCloseTo(route.legs[0].durationS + route.legs[1].durationS, 6);
    expect(route.lengthM).toBeCloseTo(lineLengthM(route.line), 3);
  });

  it('otočené poradie (T5-24) dá rovnako dlhú trasu', () => {
    expect(routeStops(g, [...stops].reverse()).lengthM).toBeCloseTo(routeStops(g, stops).lengthM, 6);
  });

  it('menej ako dve zastávky = žiadna trasa', () => {
    expect(routeStops(g, [P(0, 0)])).toMatchObject({ line: [P(0, 0)], lengthM: 0, legs: [] });
    expect(routeStops(g, [])).toMatchObject({ line: [], lengthM: 0, legs: [] });
  });
});

describe('A* nájde najlacnejšiu cestu', () => {
  // náhodná mriežka 12 × 12 s náhodnými penalizáciami; porovnanie s obyčajnou Dijkstrou bez odhadu
  function random(seed: number) {
    return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  }

  it('cena trasy = cena z Dijkstry pre 50 dvojíc uzlov', () => {
    const rnd = random(42);
    const N = 12;
    const nodes: LngLat[] = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) nodes.push(P(x * 3, y * 3));
    const edges: GraphEdgeInput[] = [];
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        if (x + 1 < N && rnd() < 0.85) edges.push(edge(nodes, i, i + 1, [], 1 + rnd() * 2));
        if (y + 1 < N && rnd() < 0.85) edges.push(edge(nodes, i, i + N, [], 1 + rnd() * 2));
      }
    }
    const g = graph(nodes, edges, { ...FOOT, snapM: [1] });

    const dijkstra = (s: number, t: number) => {
      const dist = new Array(nodes.length).fill(Infinity);
      const done = new Array(nodes.length).fill(false);
      dist[s] = 0;
      for (;;) {
        let u = -1;
        for (let v = 0; v < nodes.length; v++) if (!done[v] && dist[v] < Infinity && (u < 0 || dist[v] < dist[u])) u = v;
        if (u < 0 || u === t) return dist[t];
        done[u] = true;
        for (const e of edges) {
          const v = e.a === u ? e.b : e.b === u ? e.a : -1;
          if (v >= 0 && dist[u] + e.costS! < dist[v]) dist[v] = dist[u] + e.costS!;
        }
      }
    };
    const legCost = (line: LngLat[]) => {
      // cena čiary: súčet cien úsekov, ktorých oba konce na čiare idú za sebou
      let c = 0;
      for (let i = 1; i < line.length; i++) {
        const a = nodes.findIndex((n) => close(n, line[i - 1]));
        const b = nodes.findIndex((n) => close(n, line[i]));
        const e = edges.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
        if (e) c += e.costS!;
      }
      return c;
    };

    let compared = 0;
    for (let k = 0; k < 50; k++) {
      const s = Math.floor(rnd() * nodes.length);
      const t = Math.floor(rnd() * nodes.length);
      const expected = dijkstra(s, t);
      const leg = routeLeg(g, nodes[s], nodes[t]);
      if (expected === Infinity) {
        expect(leg.onNetwork).toBe(s === t);
        continue;
      }
      expect(legCost(leg.line)).toBeCloseTo(expected, 6);
      compared++;
    }
    expect(compared).toBeGreaterThan(30);
  });
});

describe('createGraph', () => {
  it('odmietne úsek k neexistujúcemu uzlu', () => {
    expect(() => graph([P(0, 0)], [{ a: 0, b: 1, lengthM: 1, timeS: 1 }])).toThrow(/neexistujúci uzol/);
  });
});
