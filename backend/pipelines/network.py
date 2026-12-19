"""Cesta po sieti ciest a chodníkov z OSM (staging.osm_way) medzi dvoma zastávkami, pre zvolený profil.

Profily (T5-12, T5-20): pešo, bicykel, auto po diaľnici a auto po okreskách. Profil určuje, po ktorých
typoch ciest (OSM highway) sa smie ísť, akou rýchlosťou a ktorým sa trasa radšej vyhne.

Bez ďalších knižníc: sieť sa načíta len v koridore okolo spojnice zastávok a prejde Dijkstrovým
algoritmom (heapq). Uzly siete sú spoločné body ciest (rovnaké súradnice = rovnaký OSM uzol).
"""

from __future__ import annotations

import heapq
import json
import math
from dataclasses import dataclass, field

# Napojenie zastávky (stred obce, hrad…) na sieť. Úsek mimo siete sa kreslí priamkou, preto má byť krátky:
# najprv sa hľadá do SNAP_NEAR_M, až keď tam cesta nie je, do SNAP_M (napr. hrad na kopci bez ciest v OSM).
SNAP_NEAR_M = 300
SNAP_M = 1500
# Meter mimo siete stojí ako SNAP_PENALTY metrov po ceste. Bez toho sa napojenie 1,5 km vzduchom „oplatilo“
# viac ako obísť to po ceste (hlavné cesty majú cenu ×2) a pri zastávkach vznikali dlhé rovné úseky.
SNAP_PENALTY = 20.0
WALK_KMH = 4.5  # chôdza; touto rýchlosťou sa ráta aj priame napojenie zastávky na sieť (od auta sa ide pešo)

MOTORWAYS = frozenset({"motorway", "motorway_link", "trunk", "trunk_link"})  # diaľnice a rýchlostné cesty


@dataclass(frozen=True)
class Profile:
    """Cena úseku = čas (dĺžka / rýchlosť) × penalizácia typu cesty. Čas trasy sa ráta bez penalizácií."""

    speed: dict[str, float]  # km/h podľa OSM highway
    default_speed: float | None = None  # rýchlosť ostatných typov; None = ostatné typy sú zakázané
    forbidden: frozenset[str] = frozenset()
    penalty: dict[str, float] = field(default_factory=dict)  # > 1 = trasa sa typu radšej vyhne
    corridors: tuple[float, ...] = (0.3, 0.7)  # šírka koridoru ako podiel vzdialenosti zastávok; pri neúspechu širší
    min_corridor_m: float = 3000
    snap_m: tuple[float, ...] = (SNAP_NEAR_M, SNAP_M)
    straight_kmh: float = WALK_KMH  # rýchlosť na úseku, kde sa cesta nenašla (priamka)

    def speed_of(self, highway: str) -> float | None:
        """Rýchlosť v km/h, alebo None, keď sa po tomto type cesty nesmie."""
        if highway in self.forbidden:
            return None
        return self.speed.get(highway, self.default_speed)


def _with_links(table: dict[str, float]) -> dict[str, float]:
    """Pripojovacie vetvy (primary_link…) dostanú hodnotu svojej cesty, ak nemajú vlastnú."""
    links = {f"{k}_link": v for k, v in table.items() if k in {"primary", "secondary", "tertiary"}}
    return {**links, **table}


# Hlavným cestám sa peší a cyklista radšej vyhnú (autá).
_BUSY = _with_links({"primary": 2.0, "secondary": 1.5})
_BIKE_KMH = 15.0
_BIKE_WAYS = (
    "cycleway", "residential", "living_street", "unclassified", "road", "service", "track", "path", "footway",
    "pedestrian", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link",
)  # fmt: skip
_CAR_KMH = {
    "motorway": 110, "motorway_link": 60, "trunk": 90, "trunk_link": 50, "primary": 70, "primary_link": 40,
    "secondary": 60, "secondary_link": 40, "tertiary": 50, "tertiary_link": 30, "unclassified": 40,
    "residential": 30, "living_street": 10, "service": 15,
}  # fmt: skip
# Auto: koridor širší (diaľnica býva ďalej od spojnice zastávok) a napojenie až do 5 km (vrchol, chata bez cesty).
_CAR = {"corridors": (0.5, 1.0), "min_corridor_m": 10_000, "snap_m": (SNAP_NEAR_M, SNAP_M, 5000), "straight_kmh": 50.0}

PROFILES: dict[str, Profile] = {
    # všetky cesty a chodníky okrem diaľnic, rovnakou rýchlosťou
    "foot": Profile(speed={}, default_speed=WALK_KMH, forbidden=MOTORWAYS, penalty=_BUSY),
    # cesty, cyklocesty a poľné cesty; po chodníkoch a turistických chodníkoch len keď inej cesty niet
    "bike": Profile(
        speed=dict.fromkeys(_BIKE_WAYS, _BIKE_KMH),
        penalty={**_BUSY, "track": 1.2, "path": 2.0, "pedestrian": 2.0, "footway": 3.0},
        straight_kmh=_BIKE_KMH,
    ),
    # najrýchlejšia cesta -> diaľnice, rýchlostné cesty a cesty I. triedy
    "car_fast": Profile(speed=_CAR_KMH, **_CAR),
    # bez diaľnic a rýchlostných ciest; cestám I. triedy sa radšej vyhne -> cesty II. a III. triedy
    "car_backroads": Profile(speed=_CAR_KMH, forbidden=MOTORWAYS, penalty=_with_links({"primary": 1.5}), **_CAR),
}

Point = tuple[float, float]  # (lon, lat)


def distance_m(a: Point, b: Point) -> float:
    """Vzdialenosť v metroch (rovinná aproximácia, na desiatky km stačí)."""
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * k, a[1] - b[1]) * 111_320


def build_graph(ways, profile: Profile) -> dict[Point, list[tuple[Point, float, float]]]:
    """Cesty [(highway, [bod, …]), …] -> graf {uzol: [(sused, cena, čas v s), …]} pre profil."""
    graph: dict[Point, list[tuple[Point, float, float]]] = {}
    for highway, coords in ways:
        kmh = profile.speed_of(highway)
        if not kmh:
            continue
        factor = profile.penalty.get(highway, 1.0)
        for u, v in zip(coords, coords[1:], strict=False):
            seconds = distance_m(u, v) / (kmh / 3.6)
            graph.setdefault(u, []).append((v, seconds * factor, seconds))
            graph.setdefault(v, []).append((u, seconds * factor, seconds))
    return graph


def load_graph(cur, a: Point, b: Point, width_m: float, profile: Profile) -> dict:
    """Cesty v koridore okolo spojnice a-b -> graf pre profil (build_graph)."""
    width_deg = width_m / 74_000  # 1° dĺžky ≈ 74 km na Slovensku -> koridor skôr širší ako užší
    # profil so zoznamom povolených ciest (bicykel, auto) si z DB vezme len tie – koridor auta je široký
    only = "" if profile.default_speed else "AND highway = ANY(%s)"
    cur.execute(
        f"""SELECT highway, ST_AsGeoJSON(geom, 6) FROM staging.osm_way
           WHERE ST_DWithin(geom, ST_MakeLine(ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                                              ST_SetSRID(ST_MakePoint(%s, %s), 4326)), %s) {only}""",
        (a[0], a[1], b[0], b[1], width_deg, *([sorted(set(profile.speed) - profile.forbidden)] if only else [])),
    )
    ways = ((highway, [tuple(c) for c in json.loads(geojson)["coordinates"]]) for highway, geojson in cur.fetchall())
    return build_graph(ways, profile)


def shortest_path(
    graph: dict[Point, list[tuple]],
    a: Point,
    b: Point,
    snap_m: float = SNAP_M,
    penalty: float = SNAP_PENALTY,
) -> list[Point] | None:
    """Dijkstra zo všetkých uzlov pri zastávke a do ktoréhokoľvek uzla pri zastávke b.

    Viac štartov aj cieľov (do snap_m) rieši aj to, že najbližší uzol môže byť na odtrhnutom kúsku
    cesty (nádvorie hradu, parkovisko). Cena napojenia = vzdialenosť k zastávke × penalty, takže
    vzdialenejší uzol sa vyberie, len keď sa z bližšieho nedá dostať ďalej."""
    targets = {n: distance_m(n, b) * penalty for n in graph if distance_m(n, b) <= snap_m}
    if not targets:
        return None
    dist: dict[Point, float] = {}
    prev: dict[Point, Point] = {}
    heap = [(distance_m(n, a) * penalty, n) for n in graph if distance_m(n, a) <= snap_m]
    for d, n in heap:
        dist[n] = d
    heapq.heapify(heap)
    best, best_node = math.inf, None
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist.get(u, math.inf):
            continue
        if d >= best:
            break
        if u in targets and d + targets[u] < best:
            best, best_node = d + targets[u], u
        for v, cost, *_ in graph[u]:
            nd = d + cost
            if nd < dist.get(v, math.inf):
                dist[v], prev[v] = nd, u
                heapq.heappush(heap, (nd, v))
    if best_node is None:
        return None
    line = [best_node]
    while line[-1] in prev:
        line.append(prev[line[-1]])
    line.reverse()
    return line if len(line) >= 2 else None


def snap_lengths(line: list[Point]) -> tuple[float, float]:
    """Dĺžka priameho napojenia na začiatku a na konci čiary z route_between (m)."""
    return distance_m(line[0], line[1]), distance_m(line[-2], line[-1])


def travel_seconds(graph: dict[Point, list[tuple]], line: list[Point]) -> float:
    """Čas po čiare zo shortest_path (súčet časov úsekov, bez penalizácií)."""
    return sum(min(e for e in graph[u] if e[0] == v)[2] for u, v in zip(line, line[1:], strict=False))


def route_between(cur, a: Point, b: Point, profile: str = "foot") -> tuple[list[Point], float] | None:
    """(čiara po OSM sieti z a do b, čas v sekundách) pre profil, alebo None (vtedy ostane priamka)."""
    p = PROFILES[profile]
    walk_ms = WALK_KMH / 3.6
    straight = distance_m(a, b)
    for share in p.corridors:
        graph = load_graph(cur, a, b, max(p.min_corridor_m, straight * share), p)
        for snap_m in p.snap_m:
            line = shortest_path(graph, a, b, snap_m, SNAP_PENALTY / walk_ms)
            if line:
                seconds = travel_seconds(graph, line) + (distance_m(a, line[0]) + distance_m(line[-1], b)) / walk_ms
                return [a, *line, b], seconds  # napojenie na zastávky, aby na seba úseky nadväzovali
    return None


def straight_seconds(a: Point, b: Point, profile: str) -> float:
    """Čas po priamke, keď sa cesta po sieti nenašla."""
    return distance_m(a, b) / (PROFILES[profile].straight_kmh / 3.6)
