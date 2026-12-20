// Výpočet trasy v prehliadači cez zoznam zastávok (T5-22, S5-8). Bez routovacieho servera a bez požiadaviek
// mimo našej domény (T5-11): graf ciest zvoleného profilu (T5-21) sa stiahne z nášho webu a trasa sa
// spočíta tu – pri pridaní zastávky, zmene poradia alebo otočení smeru.
//
// Pravidlá sú rovnaké ako pri výpočte trás v pipeline (backend/pipelines/network.py), aby trasa na webe
// zodpovedala trasám na stránkach:
// - zastávka sa napojí na sieť; meter mimo siete stojí ako `snapPenalty` metrov chôdze, takže sa vyberie
//   bližšia cesta, vzdialenejšia len keď z bližšej niet ďalej (nádvorie, parkovisko);
// - napojenie sa hľadá najprv do snapM[0], keď nič, do ďalšieho polomeru; keď ani tak, ostane priamka;
// - cena úseku = čas × penalizácia typu cesty (graf ju má spočítanú); čas trasy je bez penalizácií,
//   úsek mimo siete (napojenie zastávky) sa ráta chôdzou.
// Na rozdiel od pipeline sa zastávka napája na najbližší bod úseku, nie len na uzol: graf má zlúčené uzly
// bez odbočiek (T5-21), takže najbližší uzol môže byť ďaleko.
//
// Hľadanie: A* (Dijkstra s odhadom vzdialenosť / najvyššia rýchlosť profilu) z viacerých štartov do viacerých
// cieľov. Logika bez Reactu a bez fetch – dá sa spustiť aj vo web workeri a testovať v Node.

import type { LngLat } from './map/types';
import { withBasePath } from './site';

/** Parametre profilu (z grafu, T5-21 – rovnaké ako Profile v network.py). */
export type RoutingParams = {
  /** polomery napojenia zastávky na sieť v metroch, skúšajú sa postupne */
  snapM: number[];
  /** meter mimo siete stojí ako toľko metrov chôdze (network.SNAP_PENALTY) */
  snapPenalty: number;
  /** rýchlosť chôdze – napojenie zastávky na sieť (km/h) */
  walkKmh: number;
  /** rýchlosť po priamke, keď sa cesta nenašla (km/h) */
  straightKmh: number;
  /** najvyššia rýchlosť v profile (km/h) – odhad zvyšku cesty v A* */
  maxKmh: number;
};

/** Úsek grafu medzi dvoma uzlami (obojsmerný). */
export type GraphEdgeInput = {
  a: number;
  b: number;
  lengthM: number;
  timeS: number;
  /** cena = čas × penalizácia; predvolene čas */
  costS?: number;
  /** vnútorné body tvaru úseku v smere a -> b */
  shape?: LngLat[];
};

export type GraphInput = { profile: string; params: RoutingParams; nodes: LngLat[]; edges: GraphEdgeInput[] };

/** Graf pripravený na hľadanie: polia namiesto objektov, susedia (CSR) a mriežka úsekov na napojenie. */
export type RoutingGraph = {
  profile: string;
  params: RoutingParams;
  lon: Float64Array;
  lat: Float64Array;
  edgeA: Int32Array;
  edgeB: Int32Array;
  length: Float64Array;
  time: Float64Array;
  cost: Float64Array;
  /** celý tvar úseku a -> b vrátane koncových uzlov (lon, lat, lon, lat …) */
  shape: Float64Array[];
  /** susedia uzla n: adjEdge[adjStart[n] … adjStart[n + 1]) */
  adjStart: Int32Array;
  adjEdge: Int32Array;
  /** bunka mriežky -> úseky, ktoré ňou prechádzajú */
  grid: Map<number, number[]>;
};

export type Leg = {
  /** čiara od zastávky po zastávku (vrátane nich) */
  line: LngLat[];
  lengthM: number;
  durationS: number;
  /** false = cesta po sieti sa nenašla, čiara je priamka */
  onNetwork: boolean;
};

export type Route = { line: LngLat[]; lengthM: number; durationS: number; legs: Leg[] };

const CELL_DEG = 0.01; // ~1 km
const M_PER_DEG = 111_320;

function cellKey(ix: number, iy: number): number {
  return ix * 100_000 + iy;
}

/** Vzdialenosť v metroch – rovinná aproximácia ako v network.py (na desiatky km stačí). */
export function distanceM(a: LngLat, b: LngLat): number {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * k, a[1] - b[1]) * M_PER_DEG;
}

/** Dĺžka čiary v metroch. */
export function lineLengthM(line: readonly LngLat[]): number {
  let m = 0;
  for (let i = 1; i < line.length; i++) m += distanceM(line[i - 1], line[i]);
  return m;
}

export function createGraph(input: GraphInput): RoutingGraph {
  const n = input.nodes.length;
  const m = input.edges.length;
  const lon = new Float64Array(n);
  const lat = new Float64Array(n);
  input.nodes.forEach(([x, y], i) => {
    lon[i] = x;
    lat[i] = y;
  });
  const edgeA = new Int32Array(m);
  const edgeB = new Int32Array(m);
  const length = new Float64Array(m);
  const time = new Float64Array(m);
  const cost = new Float64Array(m);
  const shape: Float64Array[] = [];
  const degree = new Int32Array(n + 1);
  input.edges.forEach((e, i) => {
    if (e.a < 0 || e.a >= n || e.b < 0 || e.b >= n) throw new Error(`úsek ${i} odkazuje na neexistujúci uzol`);
    edgeA[i] = e.a;
    edgeB[i] = e.b;
    length[i] = e.lengthM;
    time[i] = e.timeS;
    cost[i] = e.costS ?? e.timeS;
    const pts: LngLat[] = [input.nodes[e.a], ...(e.shape ?? []), input.nodes[e.b]];
    shape.push(Float64Array.from(pts.flat()));
    degree[e.a + 1]++;
    if (e.b !== e.a) degree[e.b + 1]++;
  });
  const adjStart = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) adjStart[i + 1] = adjStart[i] + degree[i + 1];
  const fill = adjStart.slice(0, n);
  const adjEdge = new Int32Array(adjStart[n]);
  for (let i = 0; i < m; i++) {
    adjEdge[fill[edgeA[i]]++] = i;
    if (edgeB[i] !== edgeA[i]) adjEdge[fill[edgeB[i]]++] = i;
  }
  const grid = new Map<number, number[]>();
  shape.forEach((s, e) => {
    const seen = new Set<number>();
    for (let j = 0; j + 3 < s.length; j += 2) {
      const [x0, x1] = [Math.min(s[j], s[j + 2]), Math.max(s[j], s[j + 2])];
      const [y0, y1] = [Math.min(s[j + 1], s[j + 3]), Math.max(s[j + 1], s[j + 3])];
      for (let ix = Math.floor(x0 / CELL_DEG); ix <= Math.floor(x1 / CELL_DEG); ix++) {
        for (let iy = Math.floor(y0 / CELL_DEG); iy <= Math.floor(y1 / CELL_DEG); iy++) {
          const key = cellKey(ix, iy);
          if (seen.has(key)) continue;
          seen.add(key);
          const list = grid.get(key);
          if (list) list.push(e);
          else grid.set(key, [e]);
        }
      }
    }
  });
  return { profile: input.profile, params: input.params, lon, lat, edgeA, edgeB, length, time, cost, shape, adjStart, adjEdge, grid };
}

/** Napojenie bodu na úsek: najbližší bod úseku, vzdialenosť k nemu a podiel dĺžky úseku od uzla a. */
type Snap = { edge: number; point: LngLat; distM: number; frac: number; seg: number };

/** Najbližší bod úseku e k bodu p (rovinne, ako distanceM). */
function snapToEdge(g: RoutingGraph, e: number, p: LngLat): Snap {
  const s = g.shape[e];
  const k = Math.cos((p[1] * Math.PI) / 180);
  let best: Snap = { edge: e, point: [s[0], s[1]], distM: Infinity, frac: 0, seg: 0 };
  let along = 0;
  let bestAlong = 0;
  for (let j = 0; j + 3 < s.length; j += 2) {
    const ax = s[j] * k, ay = s[j + 1], bx = s[j + 2] * k, by = s[j + 3];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] * k - ax) * dx + (p[1] - ay) * dy) / len2));
    const q: LngLat = [s[j] + t * (s[j + 2] - s[j]), s[j + 1] + t * (s[j + 3] - s[j + 1])];
    const d = distanceM(p, q);
    const segM = distanceM([s[j], s[j + 1]], [s[j + 2], s[j + 3]]);
    if (d < best.distM) {
      best = { edge: e, point: q, distM: d, frac: 0, seg: j / 2 };
      bestAlong = along + t * segM;
    }
    along += segM;
  }
  best.frac = along > 0 ? bestAlong / along : 0;
  return best;
}

/** Úseky do vzdialenosti radiusM od bodu p, každý s najbližším bodom (z mriežky, potom presne). */
function snapsNear(g: RoutingGraph, p: LngLat, radiusM: number): Snap[] {
  const dy = radiusM / M_PER_DEG;
  const dx = dy / Math.max(0.1, Math.cos((p[1] * Math.PI) / 180));
  const seen = new Set<number>();
  const out: Snap[] = [];
  for (let ix = Math.floor((p[0] - dx) / CELL_DEG); ix <= Math.floor((p[0] + dx) / CELL_DEG); ix++) {
    for (let iy = Math.floor((p[1] - dy) / CELL_DEG); iy <= Math.floor((p[1] + dy) / CELL_DEG); iy++) {
      for (const e of g.grid.get(cellKey(ix, iy)) ?? []) {
        if (seen.has(e)) continue;
        seen.add(e);
        const s = snapToEdge(g, e, p);
        if (s.distM <= radiusM) out.push(s);
      }
    }
  }
  return out;
}

/** Binárna halda (kľúč, uzol) – min na vrchu. */
class Heap {
  private keys: number[] = [];
  private items: number[] = [];
  get size(): number {
    return this.items.length;
  }
  push(key: number, item: number): void {
    let i = this.items.length;
    this.keys.push(key);
    this.items.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= key) break;
      this.keys[i] = this.keys[parent];
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.keys[i] = key;
    this.items[i] = item;
  }
  peekKey(): number {
    return this.keys[0];
  }
  pop(): number {
    const top = this.items[0];
    const key = this.keys.pop()!;
    const item = this.items.pop()!;
    const n = this.items.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const c = l + 1 < n && this.keys[l + 1] < this.keys[l] ? l + 1 : l;
        if (this.keys[c] >= key) break;
        this.keys[i] = this.keys[c];
        this.items[i] = this.items[c];
        i = c;
      }
      this.keys[i] = key;
      this.items[i] = item;
    }
    return top;
  }
}

/** Časť tvaru úseku od napojenia po uzol a (toA) alebo b, ako zoznam bodov od napojenia. */
function partialShape(g: RoutingGraph, s: Snap, toA: boolean): LngLat[] {
  const sh = g.shape[s.edge];
  const pts: LngLat[] = [s.point];
  if (toA) for (let j = s.seg; j >= 0; j--) pts.push([sh[2 * j], sh[2 * j + 1]]);
  else for (let j = s.seg + 1; j < sh.length / 2; j++) pts.push([sh[2 * j], sh[2 * j + 1]]);
  return pts;
}

/** Tvar úseku e prejdeného z uzla `from` (bez prvého bodu). */
function edgeShapeFrom(g: RoutingGraph, e: number, from: number): LngLat[] {
  const sh = g.shape[e];
  const n = sh.length / 2;
  const pts: LngLat[] = [];
  if (g.edgeA[e] === from) for (let j = 1; j < n; j++) pts.push([sh[2 * j], sh[2 * j + 1]]);
  else for (let j = n - 2; j >= 0; j--) pts.push([sh[2 * j], sh[2 * j + 1]]);
  return pts;
}

function dedupe(line: LngLat[]): LngLat[] {
  return line.filter((p, i) => i === 0 || p[0] !== line[i - 1][0] || p[1] !== line[i - 1][1]);
}

/** Priamka medzi zastávkami, keď sa cesta po sieti nenašla. */
function straightLeg(g: RoutingGraph, a: LngLat, b: LngLat): Leg {
  const lengthM = distanceM(a, b);
  return { line: [a, b], lengthM, durationS: lengthM / (g.params.straightKmh / 3.6), onNetwork: false };
}

/** Cesta po sieti z a do b pri danom polomere napojenia, alebo null. */
function searchLeg(g: RoutingGraph, a: LngLat, b: LngLat, radiusM: number): Leg | null {
  const from = snapsNear(g, a, radiusM);
  const to = snapsNear(g, b, radiusM);
  if (!from.length || !to.length) return null;
  const walkMs = g.params.walkKmh / 3.6;
  const perM = g.params.snapPenalty / walkMs; // cena metra mimo siete (s)
  const maxMs = g.params.maxKmh / 3.6;

  const n = g.lon.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prevEdge = new Int32Array(n).fill(-1);
  const startSnap = new Int32Array(n).fill(-1); // uzol je štart: index napojenia vo `from`
  const startToA = new Uint8Array(n);
  const heap = new Heap();
  const h = (v: number) => Math.max(0, distanceM([g.lon[v], g.lat[v]], b) - radiusM) / maxMs;

  from.forEach((s, i) => {
    const e = s.edge;
    for (const [node, part, toA] of [[g.edgeA[e], s.frac, 1], [g.edgeB[e], 1 - s.frac, 0]] as const) {
      const c = s.distM * perM + g.cost[e] * part;
      if (c < dist[node]) {
        dist[node] = c;
        startSnap[node] = i;
        startToA[node] = toA;
        prevEdge[node] = -1;
      }
    }
  });
  for (let v = 0; v < n; v++) if (startSnap[v] >= 0) heap.push(dist[v] + h(v), v);

  // ciele: uzol -> (doplatok do cieľa, index napojenia v `to`, cez uzol a?)
  const target = new Map<number, { extra: number; snap: number; viaA: boolean }>();
  to.forEach((s, i) => {
    const e = s.edge;
    for (const [node, part, viaA] of [[g.edgeA[e], s.frac, true], [g.edgeB[e], 1 - s.frac, false]] as const) {
      const extra = s.distM * perM + g.cost[e] * part;
      const old = target.get(node);
      if (!old || extra < old.extra) target.set(node, { extra, snap: i, viaA });
    }
  });

  // priamo po tom istom úseku (obe zastávky pri jednom úseku)
  let best = Infinity;
  let bestDirect: { s: Snap; t: Snap } | null = null;
  for (const s of from) {
    for (const t of to) {
      if (s.edge !== t.edge) continue;
      const c = (s.distM + t.distM) * perM + g.cost[s.edge] * Math.abs(s.frac - t.frac);
      if (c < best) {
        best = c;
        bestDirect = { s, t };
      }
    }
  }
  let bestNode = -1;

  while (heap.size && heap.peekKey() < best) {
    const key = heap.peekKey();
    const u = heap.pop();
    const du = dist[u];
    if (key > du + h(u) + 1e-9) continue; // zastaraná položka – uzol už má lacnejšiu cestu
    const tgt = target.get(u);
    if (tgt && du + tgt.extra < best) {
      best = du + tgt.extra;
      bestNode = u;
      bestDirect = null;
    }
    for (let k = g.adjStart[u]; k < g.adjStart[u + 1]; k++) {
      const e = g.adjEdge[k];
      const v = g.edgeA[e] === u ? g.edgeB[e] : g.edgeA[e];
      const nd = du + g.cost[e];
      if (nd < dist[v]) {
        dist[v] = nd;
        prevEdge[v] = e;
        startSnap[v] = -1;
        heap.push(nd + h(v), v);
      }
    }
  }

  if (bestDirect) {
    const { s, t } = bestDirect;
    const sh = g.shape[s.edge];
    const forward = s.frac <= t.frac;
    const mid: LngLat[] = [];
    if (forward) for (let j = s.seg + 1; j <= t.seg; j++) mid.push([sh[2 * j], sh[2 * j + 1]]);
    else for (let j = s.seg; j > t.seg; j--) mid.push([sh[2 * j], sh[2 * j + 1]]);
    const line = dedupe([a, s.point, ...mid, t.point, b]);
    const timeS = g.time[s.edge] * Math.abs(s.frac - t.frac) + (s.distM + t.distM) / walkMs;
    return { line, lengthM: lineLengthM(line), durationS: timeS, onNetwork: true };
  }
  if (bestNode < 0) return null;

  // späť od cieľového uzla po štart
  const nodes: number[] = [bestNode];
  const edges: number[] = [];
  let v = bestNode;
  let timeS = 0;
  while (prevEdge[v] >= 0) {
    const e = prevEdge[v];
    edges.push(e);
    timeS += g.time[e];
    v = g.edgeA[e] === v ? g.edgeB[e] : g.edgeA[e];
    nodes.push(v);
  }
  nodes.reverse();
  edges.reverse();
  const sSnap = from[startSnap[v]];
  const tInfo = target.get(bestNode)!;
  const tSnap = to[tInfo.snap];

  const line: LngLat[] = [a, ...partialShape(g, sSnap, startToA[v] === 1)];
  edges.forEach((e, i) => line.push(...edgeShapeFrom(g, e, nodes[i])));
  line.push(...partialShape(g, tSnap, tInfo.viaA).reverse(), b);
  timeS += g.time[sSnap.edge] * (startToA[v] === 1 ? sSnap.frac : 1 - sSnap.frac);
  timeS += g.time[tSnap.edge] * (tInfo.viaA ? tSnap.frac : 1 - tSnap.frac);
  timeS += (sSnap.distM + tSnap.distM) / walkMs;
  const clean = dedupe(line);
  return { line: clean, lengthM: lineLengthM(clean), durationS: timeS, onNetwork: true };
}

/** Trasa medzi dvoma zastávkami: po sieti (polomery napojenia postupne), inak priamka. */
export function routeLeg(g: RoutingGraph, a: LngLat, b: LngLat): Leg {
  if (a[0] === b[0] && a[1] === b[1]) return { line: [a, b], lengthM: 0, durationS: 0, onNetwork: true };
  for (const r of g.params.snapM) {
    const leg = searchLeg(g, a, b, r);
    if (leg) return leg;
  }
  return straightLeg(g, a, b);
}

/** Trasa cez zastávky v danom poradí: jedna čiara, celková dĺžka a čas, a časti medzi zastávkami. */
export function routeStops(g: RoutingGraph, stops: readonly LngLat[]): Route {
  const legs: Leg[] = [];
  for (let i = 1; i < stops.length; i++) legs.push(routeLeg(g, stops[i - 1], stops[i]));
  const line: LngLat[] = stops.length ? [stops[0]] : [];
  for (const leg of legs) line.push(...leg.line.slice(1));
  return {
    line,
    lengthM: legs.reduce((s, l) => s + l.lengthM, 0),
    durationS: legs.reduce((s, l) => s + l.durationS, 0),
    legs,
  };
}

// ---------------------------------------------------------------------------------------------------
// Graf z pipeline (T5-21): app/public/data/graph/<profil>.json, zapisuje backend/pipelines/export_graph.py

export const ROUTING_PROFILES = ['foot', 'bike', 'car_fast', 'car_backroads'] as const;
export type RoutingProfile = (typeof ROUTING_PROFILES)[number];

/**
 * Parametre profilov – rovnaké ako PROFILES v backend/pipelines/network.py (súbor grafu ich nenesie).
 * maxKmh = najvyššia povolená rýchlosť profilu (auto po okreskách nesmie na diaľnice ani rýchlostné cesty).
 */
export const PROFILE_PARAMS: Record<RoutingProfile, RoutingParams> = {
  foot: { snapM: [300, 1500], snapPenalty: 20, walkKmh: 4.5, straightKmh: 4.5, maxKmh: 4.5 },
  bike: { snapM: [300, 1500], snapPenalty: 20, walkKmh: 4.5, straightKmh: 15, maxKmh: 15 },
  car_fast: { snapM: [300, 1500, 5000], snapPenalty: 20, walkKmh: 4.5, straightKmh: 50, maxKmh: 110 },
  car_backroads: { snapM: [300, 1500, 5000], snapPenalty: 20, walkKmh: 4.5, straightKmh: 50, maxKmh: 70 },
};

/** Súbor grafu (verzia 1). Celé čísla zapísané ako rozdiely – popis v export_graph.py. */
export type GraphFile = {
  version: number;
  profile: string;
  licence: string;
  attribution: string;
  origin: [number, number];
  scale: number;
  /** [dx0, dy0, dx1, dy1, …] – súradnice uzla sú súčet rozdielov po tento uzol */
  nodes: number[];
  /** [da, db, m, s, p, …] – a = predošlé a + da, b = a + db, dĺžka m, čas s, cena s + p */
  edges: number[];
};

/** Súbor grafu -> graf na hľadanie (rovnaké čítanie ako export_graph.decode). */
export function parseGraphFile(file: GraphFile): RoutingGraph {
  if (file.version !== 1) throw new Error(`nepodporovaná verzia grafu ${file.version}`);
  if (!(ROUTING_PROFILES as readonly string[]).includes(file.profile)) throw new Error(`neznámy profil ${file.profile}`);
  const [lon0, lat0] = file.origin;
  const nodes: LngLat[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < file.nodes.length; i += 2) {
    x += file.nodes[i];
    y += file.nodes[i + 1];
    nodes.push([lon0 + x / file.scale, lat0 + y / file.scale]);
  }
  const edges: GraphEdgeInput[] = [];
  let a = 0;
  for (let i = 0; i < file.edges.length; i += 5) {
    a += file.edges[i];
    const timeS = file.edges[i + 3];
    edges.push({ a, b: a + file.edges[i + 1], lengthM: file.edges[i + 2], timeS, costS: timeS + file.edges[i + 4] });
  }
  return createGraph({ profile: file.profile, params: PROFILE_PARAMS[file.profile as RoutingProfile], nodes, edges });
}

export function graphUrl(profile: RoutingProfile): string {
  return withBasePath(`/data/graph/${profile}.json`);
}

const cache = new Map<RoutingProfile, Promise<RoutingGraph>>();

/** Stiahne a pripraví graf profilu z nášho webu (raz za návštevu stránky; zlyhanie sa nepamätá). */
export function loadGraph(profile: RoutingProfile, fetcher: typeof fetch = fetch): Promise<RoutingGraph> {
  let pending = cache.get(profile);
  if (!pending) {
    pending = fetcher(graphUrl(profile))
      .then((res) => {
        if (!res.ok) throw new Error(`graf ${profile}: HTTP ${res.status}`);
        return res.json() as Promise<GraphFile>;
      })
      .then(parseGraphFile);
    pending.catch(() => cache.delete(profile));
    cache.set(profile, pending);
  }
  return pending;
}
