"""Graf ciest pre prepočet trasy na webe (T5-21): pipelines.export_graph a jeho kontrola v geocheck."""

import heapq

import pytest

from pipelines import geocheck
from pipelines.common import APP_DATA_DIR
from pipelines.export_graph import GRAPH_DIR, build, decode, encode, simplify
from pipelines.network import PROFILES, build_graph, distance_m, shortest_path, travel_seconds

P0, P1, P2, P3, P4 = [(17.0 + i * 0.01, 48.0) for i in range(5)]  # 740 m od seba
Q, CORNER, S = (17.02, 48.01), (17.04, 48.01), (17.08, 48.0)
WAYS = [
    ("secondary", [P0, P1, P2, P3, P4]),  # rovná cesta, P1 a P3 sú len body tvaru
    ("tertiary", [P2, (17.02, 48.005), Q]),
    ("residential", [Q, CORNER, P4]),  # zákruta v CORNER musí ostať
    ("residential", [P1, (17.01, 48.001)]),  # slepá odbočka 111 m
    ("service", [P3, (17.03, 48.02)]),  # vjazd: v grafe nie je
    ("secondary", [P4, (17.06, 48.0)]),  # v OSM rozdelená cesta: dva kusy, medzi nimi sa nedá odbočiť
    ("secondary", [(17.06, 48.0), S]),
    ("residential", [(17.2, 48.1), (17.21, 48.1)]),  # kus siete odtrhnutý od zvyšku
]
MOTORWAY = ("motorway", [P0, (17.04, 47.999), S])


def fastest(data: dict, start, goal) -> tuple[float, float, float]:
    """Najlacnejšia cesta v exportovanom grafe medzi uzlami pri bodoch start a goal -> (cena, čas v s, dĺžka v m)."""
    nodes, edges = decode(data)
    at = {(round(lon, 5), round(lat, 5)): i for i, (lon, lat) in enumerate(nodes)}
    a, b = at[start], at[goal]
    out: dict[int, list] = {}
    for u, v, m, s, cost in edges:
        out.setdefault(u, []).append((v, m, s, cost))
        out.setdefault(v, []).append((u, m, s, cost))
    best = {a: (0, 0, 0)}
    heap = [(0, 0, 0, a)]
    while heap:
        cost, s, m, u = heapq.heappop(heap)
        if u == b:
            return cost, s, m
        if cost > best[u][0]:
            continue
        for v, dm, ds, dc in out[u]:
            if v not in best or cost + dc < best[v][0]:
                best[v] = (cost + dc, s + ds, m + dm)
                heapq.heappush(heap, (*best[v], v))
    raise AssertionError("uzly nie sú prepojené")


def test_points_without_a_turn_are_merged_and_the_shape_is_kept():
    edges = simplify(WAYS, PROFILES["car_fast"])
    assert set(edges) == {(P0, P2), (P2, P4), (P2, Q), (Q, CORNER), (P4, CORNER), (P4, S)}
    # dĺžka úseku je skutočná dĺžka cesty, nie priamka medzi uzlami
    assert edges[(P4, S)][0] == pytest.approx(distance_m(P4, S), rel=1e-6)
    assert edges[(P0, P2)][0] == pytest.approx(distance_m(P0, P1) + distance_m(P1, P2))


def test_a_bend_larger_than_the_tolerance_stays_a_node():
    bend = (17.04, 48.0003)  # ~33 m od priamky
    ways = [("tertiary", [P0, bend, S])]
    assert set(simplify(ways, PROFILES["foot"], tolerance_m=20, stub_m=0)) == {(P0, bend), (bend, S)}
    straight = simplify(ways, PROFILES["foot"], tolerance_m=50, stub_m=0)
    assert set(straight) == {(P0, S)}
    assert straight[(P0, S)][0] == pytest.approx(distance_m(P0, bend) + distance_m(bend, S))  # dĺžka ostáva


def test_graph_respects_the_profile():
    ways = [*WAYS, MOTORWAY]
    fast, back = (
        encode(simplify(ways, PROFILES["car_fast"]), "car_fast"),
        encode(simplify(ways, PROFILES["car_backroads"]), "car_backroads"),
    )
    assert fastest(fast, P0, S)[1] < fastest(back, P0, S)[1]  # diaľnica je rýchlejšia
    assert fastest(back, P0, S)[2] == pytest.approx(distance_m(P0, S), abs=3)  # okresky: po ceste II. triedy


@pytest.mark.parametrize("profile", list(PROFILES))
def test_cheapest_route_in_the_graph_is_the_route_of_the_pipeline(profile):
    # ten istý čas a tá istá cena, ako dá network.py nad všetkými bodmi ciest (± zaokrúhlenie na sekundy)
    ways = [*WAYS, MOTORWAY]
    data = encode(simplify(ways, PROFILES[profile]), profile)
    full = build_graph(ways, PROFILES[profile])
    line = shortest_path(full, Q, S, snap_m=1, penalty=1.0)
    cost, seconds, metres = fastest(data, Q, S)
    assert seconds == pytest.approx(travel_seconds(full, line), abs=3)
    assert metres == pytest.approx(sum(distance_m(u, v) for u, v in zip(line, line[1:], strict=False)), abs=3)
    assert cost >= seconds


def test_file_holds_whole_numbers_and_reads_back():
    edges = simplify(WAYS, PROFILES["bike"])
    data = encode(edges, "bike")
    assert all(isinstance(n, int) for n in data["nodes"] + data["edges"])
    nodes, read = decode(data)
    assert {(round(lon, 5), round(lat, 5)) for lon, lat in nodes} == {n for key in edges for n in key}
    assert len(read) == len(edges)
    assert sum(m for _, _, m, _, _ in read) == pytest.approx(sum(e[0] for e in edges.values()), abs=len(edges))
    assert data == encode(simplify(WAYS[::-1], PROFILES["bike"]), "bike")  # rovnaký súbor pri inom poradí ciest
    assert geocheck.check_graph(data, "bike") == []


def test_graph_check_finds_a_broken_file():
    data = encode(simplify(WAYS, PROFILES["foot"]), "foot")
    codes = lambda d, **kw: {i.code for i in geocheck.check_graph(d, "foot", **kw)}  # noqa: E731
    assert codes({**data, "profile": "bike"}) == {"graph_invalid_header"}
    assert codes({**data, "edges": data["edges"][:-1]}) == {"graph_invalid_shape"}
    assert codes({**data, "edges": [*data["edges"][:1], 99, *data["edges"][2:]]}) == {"graph_edge_invalid"}
    assert codes({**data, "origin": [10.0, 48.0]}) == {"graph_node_outside_slovakia"}
    assert "graph_island" in codes({**data, "nodes": [*data["nodes"], 5, 5]})  # uzol bez úseku
    assert "graph_edge_shorter_than_line" in codes({**data, "edges": [*data["edges"][:2], 1, *data["edges"][3:]]})
    far, near = {"slug": "x", "lon": 17.5, "lat": 48.5}, {"slug": "y", "lon": P2[0], "lat": P2[1]}
    assert codes(data, paths=[{"slug": "p", "stops": [far]}]) == {"graph_path_off_network"}
    assert codes(data, paths=[{"slug": "p", "stops": [far, near, near]}]) == {"graph_stop_off_network"}  # varovanie
    assert codes(data, paths=[{"slug": "p", "stops": [near]}]) == set()


def test_committed_graphs_pass_the_check():
    # data-contract: graf každého profilu je v repozitári, je platný, siaha k zastávkam trás a nie je priveľký
    if not GRAPH_DIR.exists():
        pytest.skip("app/public/data/graph ešte nie je vygenerovaný")
    paths = geocheck._load(APP_DATA_DIR / "paths.json")
    assert [str(i) for i in geocheck.check_graphs(APP_DATA_DIR, paths) if i.level == "error"] == []


@pytest.mark.db
def test_graph_from_the_database(db_url):
    # vzorka OSM: Svätý Jur – Pezinok po poľnej ceste, po diaľnici a po ceste II. triedy
    import psycopg

    jur, pezinok = (17.2148, 48.2522), (17.2692, 48.2882)
    seconds = {}
    with psycopg.connect(db_url) as conn, conn.cursor() as cur:
        for profile in PROFILES:
            data = build(cur, profile)
            assert geocheck.check_graph(data, profile) == [], profile
            seconds[profile] = fastest(data, jur, pezinok)[1]
    assert seconds["car_fast"] < seconds["car_backroads"] < seconds["bike"] < seconds["foot"]
