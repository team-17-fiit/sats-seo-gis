"""Graf ciest pre prepočet trasy na webe (T5-21): staging.osm_way -> app/public/data/graph/<profil>.json.

    python -m pipelines.export_graph                  # všetky profily z PostGIS
    python -m pipelines.export_graph --profile foot   # len jeden

Web nad grafom prepočíta trasu sám (pridanie zastávky, otočenie smeru), bez routovacieho servera.
Graf má cesty v pásme okolo našich trás v danom profile (BAND_M: pešo a bicykel 2 km, auto 15 km)
a rovnaké rýchlosti a penalizácie ako network.py, takže najlacnejšia cesta v grafe je tá istá, akú ráta pipeline.

Aby bol súbor čo najmenší:
- body cesty, kde sa nedá odbočiť, sa zlúčia; z tvaru cesty ostanú len body, bez ktorých by sa čiara
  odchýlila o viac ako TOLERANCE_M (úsek je teda rovná čiara medzi dvoma uzlami, dĺžka a čas sú skutočné),
- vjazdy, chodníky popri ulici a schody (SKIP), slepé odbočky kratšie ako STUB_M a kúsky siete odtrhnuté
  od zvyšku (menej ako ISLAND_M ciest) sa vynechajú; graf aj tak môže mať viac častí, ktoré pásmo nespája,
- súradnice sú zaokrúhlené na 5 desatinných miest (~1 m) a všetko sú celé čísla zapísané ako rozdiely.

Tvar súboru:
    origin, scale   uzol = (origin[0] + x / scale, origin[1] + y / scale) = (lon, lat)
    nodes           [dx0, dy0, dx1, dy1, …]  x, y uzla = súčet rozdielov po tento uzol
    edges           [da, db, m, s, p, …]     úsek medzi uzlami a a b, obojsmerný: a = predošlé a + da,
                                             b = a + db, m = dĺžka v m, s = čas v s, cena = s + p
`decode` nižšie robí presne toto čítanie.
"""

from __future__ import annotations

import argparse
import json
import math
from collections import Counter, defaultdict

from .common import APP_DATA_DIR, SK_BBOX, connect
from .network import PROFILES, Point, Profile, distance_m

GRAPH_DIR = APP_DATA_DIR / "graph"
VERSION = 1
# Pásmo okolo čiar našich trás. Trasy vedú cez väčšinu Slovenska, takže 15 km pre všetky profily je takmer
# celá sieť krajiny (pešo 25 MB). Autom je obchádzka 15 km bežná; pešo
# a na bicykli sa odbočuje k miestam do 2 km od trasy (rovnaká vzdialenosť ako odbočky v promote.link_detours).
BAND_M = {"foot": 2_000, "bike": 2_000, "car_fast": 15_000, "car_backroads": 15_000}
# Cesty „na posledné metre“ (vjazdy a parkoviská, chodníky popri ulici, schody, pešie zóny) v grafe nie sú:
# je ich viac ako polovica uzlov siete a trasu medzi zastávkami nemenia. Zastávku web napojí na najbližšiu
# cestu priamkou, rovnako ako pipeline (network.SNAP_M).
SKIP = frozenset({"service", "footway", "steps", "pedestrian"})
TOLERANCE_M = 30  # o koľko sa úsek grafu smie odchýliť od skutočnej cesty
STUB_M = 500  # kratšia slepá odbočka sa vynechá
ISLAND_M = 5_000  # kus siete odtrhnutý od zvyšku s menej ako toľkto metrami ciest sa vynechá
SCALE = 100_000  # 5 desatinných miest
ORIGIN = (SK_BBOX[0], SK_BBOX[1])
LICENCE = "ODbL-1.0"
ATTRIBUTION = "© OpenStreetMap contributors"

Edge = tuple[float, float, float]  # dĺžka v m, čas v s, cena


def _pieces(ways, profile: Profile) -> list[tuple[list[Point], list[Edge]]]:
    """Cesty profilu rozdelené v bodoch, ktoré patria viacerým cestám -> [(body, kroky medzi bodmi), …]."""
    usable = []
    uses: Counter = Counter()
    for highway, coords in ways:
        kmh = profile.speed_of(highway)
        if not kmh or highway in SKIP or len(coords) < 2:
            continue
        usable.append((kmh / 3.6, profile.penalty.get(highway, 1.0), coords))
        uses.update(coords)
    pieces = []
    for speed, factor, coords in usable:
        pts, steps = [coords[0]], []
        for u, v in zip(coords, coords[1:], strict=False):
            if u == v:
                continue
            m = distance_m(u, v)
            pts.append(v)
            steps.append((m, m / speed, m / speed * factor))
            if uses[v] > 1:
                pieces.append((pts, steps))
                pts, steps = [v], []
        if steps:
            pieces.append((pts, steps))
    return pieces


def _drop_stubs(pieces: list, max_m: float) -> list:
    """Vynechá slepé odbočky kratšie ako max_m (aj rozvetvené, ráta sa najdlhšia vetva)."""
    ends: dict[Point, list[int]] = defaultdict(list)
    for i, (pts, _) in enumerate(pieces):
        ends[pts[0]].append(i)
        ends[pts[-1]].append(i)
    degree = {node: len(idx) for node, idx in ends.items()}
    alive = [True] * len(pieces)
    depth: dict[Point, float] = defaultdict(float)
    queue = sorted(node for node, d in degree.items() if d == 1)
    while queue:
        node = queue.pop()
        if degree[node] != 1:
            continue
        i = next(i for i in ends[node] if alive[i])
        pts, steps = pieces[i]
        total = depth[node] + sum(m for m, _, _ in steps)
        if total >= max_m:
            continue
        alive[i] = False
        other = pts[-1] if pts[0] == node else pts[0]
        degree[node] = 0
        degree[other] -= 1
        depth[other] = max(depth[other], total)
        if degree[other] == 1:
            queue.append(other)
    return [p for p, a in zip(pieces, alive, strict=True) if a]


def _chains(pieces: list) -> list[tuple[list[Point], list[Edge]]]:
    """Spojí kusy, ktoré na seba nadväzujú v uzle bez odbočky (v OSM je cesta často rozdelená na viac úsekov)."""
    ends: dict[Point, list[int]] = defaultdict(list)
    for i, (pts, _) in enumerate(pieces):
        ends[pts[0]].append(i)
        ends[pts[-1]].append(i)
    used = [False] * len(pieces)
    chains = []
    for start in range(len(pieces)):
        if used[start]:
            continue
        used[start] = True
        pts, steps = list(pieces[start][0]), list(pieces[start][1])
        for _ in range(2):  # predĺži koniec, potom čiaru otočí a predĺži druhý koniec
            while len(ends[pts[-1]]) == 2:
                a, b = ends[pts[-1]]
                nxt = b if used[a] else a
                if used[nxt]:
                    break
                used[nxt] = True
                more_pts, more_steps = pieces[nxt]
                if more_pts[0] != pts[-1]:
                    more_pts, more_steps = more_pts[::-1], more_steps[::-1]
                pts += more_pts[1:]
                steps += more_steps
            pts.reverse()
            steps.reverse()
        chains.append((pts, steps))
    return chains


def _shape(pts: list[Point], tolerance_m: float) -> list[int]:
    """Indexy bodov, ktoré z čiary ostanú (Douglas–Peucker): bez nich by sa odchýlila o viac ako tolerance_m."""
    k = math.cos(math.radians(pts[0][1])) * 111_320
    xy = [(lon * k, lat * 111_320) for lon, lat in pts]
    keep = {0, len(pts) - 1}
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = xy[a]
        dx, dy = xy[b][0] - ax, xy[b][1] - ay
        seg2 = dx * dx + dy * dy
        worst, at = tolerance_m, None
        for i in range(a + 1, b):
            px, py = xy[i][0] - ax, xy[i][1] - ay
            t = max(0.0, min(1.0, (px * dx + py * dy) / seg2)) if seg2 else 0.0
            d = math.hypot(px - t * dx, py - t * dy)
            if d > worst:
                worst, at = d, i
        if at is not None:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return sorted(keep)


def _drop_islands(edges: dict[tuple[Point, Point], Edge], min_m: float) -> dict[tuple[Point, Point], Edge]:
    """Vynechá súvislé časti siete s menej ako min_m ciest: z odtrhnutého kúska by sa web nikam nedostal."""
    parent: dict[Point, Point] = {}

    def root(n: Point) -> Point:
        while parent.setdefault(n, n) != n:
            parent[n] = parent[parent[n]]
            n = parent[n]
        return n

    for a, b in edges:
        parent[root(a)] = root(b)
    length: Counter = Counter()
    for (a, _), (m, _, _) in edges.items():
        length[root(a)] += m
    return {key: e for key, e in edges.items() if length[root(key[0])] >= min_m}


def simplify(ways, profile: Profile, tolerance_m: float = TOLERANCE_M, stub_m: float = STUB_M) -> dict:
    """Cesty [(highway, [bod, …]), …] -> {(uzol a, uzol b): (dĺžka v m, čas v s, cena)} pre profil, a < b."""
    edges: dict[tuple[Point, Point], Edge] = {}
    for pts, steps in _chains(_drop_stubs(_pieces(ways, profile), stub_m)):
        kept = _shape(pts, tolerance_m)
        for i, j in zip(kept, kept[1:], strict=False):
            if pts[i] == pts[j]:
                continue  # slučka menšia ako tolerancia
            key = (pts[i], pts[j]) if pts[i] < pts[j] else (pts[j], pts[i])
            edge = tuple(map(sum, zip(*steps[i:j], strict=True)))
            if key not in edges or edge[2] < edges[key][2]:  # dve cesty medzi tými istými uzlami: lacnejšia
                edges[key] = edge
    return _drop_islands(edges, ISLAND_M)


def encode(edges: dict[tuple[Point, Point], Edge], profile: str) -> dict:
    """Obsah súboru. Uzly sú zoradené tak, ako sa sieťou prechádza, takže susedia majú blízke čísla
    a rozdiely súradníc aj čísel uzlov sú krátke."""
    neighbours: dict[Point, list[Point]] = defaultdict(list)
    for a, b in edges:
        neighbours[a].append(b)
        neighbours[b].append(a)
    index: dict[Point, int] = {}
    for start in sorted(neighbours):
        stack = [start]
        while stack:
            node = stack.pop()
            if node in index:
                continue
            index[node] = len(index)
            stack += sorted((n for n in neighbours[node] if n not in index), reverse=True)

    nodes, x0, y0 = [], 0, 0
    for lon, lat in index:  # dict drží poradie vkladania = čísla uzlov
        x, y = round((lon - ORIGIN[0]) * SCALE), round((lat - ORIGIN[1]) * SCALE)
        nodes += [x - x0, y - y0]
        x0, y0 = x, y
    rows = sorted((min(index[a], index[b]), max(index[a], index[b]), e) for (a, b), e in edges.items())
    flat, a0 = [], 0
    for a, b, (m, s, cost) in rows:
        seconds = round(s)
        flat += [a - a0, b - a, max(1, round(m)), seconds, max(0, round(cost) - seconds)]
        a0 = a
    return {
        "version": VERSION,
        "profile": profile,
        "licence": LICENCE,
        "attribution": ATTRIBUTION,
        "band_m": BAND_M[profile],
        "tolerance_m": TOLERANCE_M,
        "origin": list(ORIGIN),
        "scale": SCALE,
        "nodes": nodes,
        "edges": flat,
    }


def decode(data: dict) -> tuple[list[Point], list[tuple[int, int, int, int, int]]]:
    """Súbor -> (uzly [(lon, lat), …], úseky [(a, b, dĺžka v m, čas v s, cena), …])."""
    (lon0, lat0), scale = data["origin"], data["scale"]
    nodes, x, y = [], 0, 0
    for dx, dy in zip(data["nodes"][::2], data["nodes"][1::2], strict=True):
        x, y = x + dx, y + dy
        nodes.append((lon0 + x / scale, lat0 + y / scale))
    flat, edges, a = data["edges"], [], 0
    for i in range(0, len(flat), 5):
        a += flat[i]
        edges.append((a, a + flat[i + 1], flat[i + 2], flat[i + 3], flat[i + 3] + flat[i + 4]))
    return nodes, edges


def load_ways(cur, profile: str):
    """Cesty z OSM v pásme BAND_M okolo čiar našich trás v danom profile -> [(highway, [bod, …]), …]."""
    p = PROFILES[profile]
    only = "" if p.default_speed else "AND w.highway = ANY(%s)"
    allowed = sorted(set(p.speed) - p.forbidden - SKIP)
    cur.execute(
        f"""WITH band AS (  -- pásmo v metroch (UTM 34N), rozdelené na menšie kusy kvôli indexu
              SELECT ST_Subdivide(ST_Transform(ST_Buffer(ST_Union(ST_Simplify(
                         ST_Transform(geom, 32634), 100)), %s, 4), 4326), 128) AS g
              FROM canonical.path_variant WHERE profile = %s)
            SELECT w.highway, ST_AsGeoJSON(w.geom, 6) FROM staging.osm_way w
            WHERE EXISTS (SELECT 1 FROM band b WHERE ST_Intersects(w.geom, b.g))
              AND w.highway <> ALL(%s) {only}""",
        (BAND_M[profile], profile, sorted(SKIP), *([allowed] if only else [])),
    )
    for highway, geojson in cur:
        yield highway, [tuple(c) for c in json.loads(geojson)["coordinates"]]


def build(cur, profile: str) -> dict:
    return encode(simplify(load_ways(cur, profile), PROFILES[profile]), profile)


def dump(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", choices=sorted(PROFILES), action="append")
    args = parser.parse_args()
    GRAPH_DIR.mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        for profile in args.profile or PROFILES:
            with conn.cursor() as cur:
                data = build(cur, profile)
            target = GRAPH_DIR / f"{profile}.json"
            target.write_text(dump(data), encoding="utf-8", newline="\n")
            nodes, edges = len(data["nodes"]) // 2, len(data["edges"]) // 5
            km = sum(data["edges"][2::5]) / 1000
            size = target.stat().st_size / 1e6
            print(f"Graf {profile}: {nodes} uzlov, {edges} úsekov, {km:.0f} km ciest -> {target.name} ({size:.1f} MB)")


if __name__ == "__main__":
    main()
