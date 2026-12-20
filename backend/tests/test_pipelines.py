"""Unit testy ETL bez databázy: parsery, quality score, kontrakt seedu."""

import json

import pytest

from pipelines.common import FIXTURES_DIR, in_slovakia_bbox, slugify
from pipelines.export_static import dump, from_seed, pois_from_seed
from pipelines.load_geonames import parse as parse_geonames
from pipelines.load_natural_earth import slovak_features
from pipelines.load_rurallure import parse_ds1, parse_ds6
from pipelines.network import (
    MOTORWAYS,
    PROFILES,
    SNAP_NEAR_M,
    build_graph,
    distance_m,
    shortest_path,
    snap_lengths,
    travel_seconds,
)
from pipelines.quality import WEIGHTS, is_name, quality_score, tier_for
from pipelines.seed_paths import load_seed, validate_seed
from pipelines.stories import attach_stories, load_stories, validate_stories
from pipelines.validate import parse_checks


def test_slugify_strips_diacritics_like_frontend():
    assert slugify("Gerlachovský štít") == "gerlachovsky-stit"
    assert slugify("  Červený Kameň!! ") == "cerveny-kamen"


def test_bbox_rejects_missing_and_foreign_points():
    assert in_slovakia_bbox(17.1, 48.1)
    assert not in_slovakia_bbox(None, 48.1)
    assert not in_slovakia_bbox(12.45, 41.90)  # Rím


def test_quality_score_bounds_and_weights():
    assert abs(sum(WEIGHTS.values()) - 1) < 1e-9
    assert quality_score({}) == 0
    assert quality_score(dict.fromkeys(WEIGHTS, True)) == 100
    assert quality_score({"name_sk": "Devín", "licence_clear": True}) == 40


def test_quality_features_follow_section_5_2_2():
    # meno SK+EN, Wikidata, obrázok, otváracie hodiny, opis, licencia (T2-05)
    assert set(WEIGHTS) == {"name_sk", "name_en", "wikidata", "image", "opening_hours", "description", "licence_clear"}
    assert quality_score({"name_sk": "Devín", "image": "x.jpg", "opening_hours": "Tu-Su 10:00-17:00"}) == 30


def test_name_without_a_letter_is_not_a_place_name():
    assert is_name("Devín") and is_name("Kaplnka 3")
    assert not is_name("01") and not is_name("1914-1918") and not is_name(None)


def test_tier_rules():
    assert tier_for("castle", has_wikidata=False, unesco=True) == 1
    assert tier_for("peak", has_wikidata=True) == 2
    assert tier_for("shelter", has_wikidata=False) == 3


def test_seed_contract_is_valid():
    seed = load_seed()
    assert validate_seed(seed) == []
    assert len(seed["paths"]) == 7
    assert {p["pilot"] for p in seed["paths"]} == {"A", "B", "C"}


def test_seed_validation_detects_missing_stop():
    seed = load_seed()
    seed["paths"][0]["stops"].append("neexistuje")
    assert any("neexistuje" in e for e in validate_seed(seed))


def test_ds1_parser_keeps_bad_rows_for_quarantine():
    rows = parse_ds1(FIXTURES_DIR / "rurallure" / "ds1_sample.csv")
    assert len(rows) == 5
    by_id = {r["ext_id"]: r for r in rows}
    assert by_id["SK-DS1-001"]["lat"] == 48.249
    assert by_id["SK-DS1-004"]["lat"] is None


def test_ds6_parser_reads_gpx_and_geojson():
    tracks = parse_ds6(FIXTURES_DIR / "rurallure")
    assert len(tracks) == 2
    assert all(t["geometry"]["type"] == "MultiLineString" for t in tracks)
    gpx = next(t for t in tracks if t["file"].endswith(".gpx"))
    assert len(gpx["geometry"]["coordinates"][0]) == 3


def test_geonames_parser_filters_to_slovakia():
    lines = (FIXTURES_DIR / "geonames" / "SK.txt").read_text(encoding="utf-8").splitlines()
    rows = list(parse_geonames(lines))
    assert {r["name"] for r in rows} >= {"Bratislava", "Rysy"}
    rysy = next(r for r in rows if r["name"] == "Rysy")
    assert rysy["elevation"] == 2503 and rysy["population"] is None


def test_natural_earth_picks_only_slovakia():
    import json

    data = json.loads((FIXTURES_DIR / "naturalearth" / "admin_sample.geojson").read_text(encoding="utf-8"))
    feats = slovak_features(data, level=0)
    assert [f[0] for f in feats] == ["SK"]


def test_checks_sql_is_parsed():
    from pipelines.validate import CHECKS_FILE

    checks = parse_checks(CHECKS_FILE.read_text(encoding="utf-8"))
    names = [n for n, _, _ in checks]
    assert "poi_without_source_or_licence" in names
    assert "path_segment_gap_over_50m" in names
    assert len(names) == len(set(names))
    assert all(q.lower().startswith("select") for _, q, _ in checks)
    assert all("--" not in q for _, q, _ in checks)
    assert {lvl for _, _, lvl in checks} == {"check", "warn"}


def test_checks_sql_warn_level_is_parsed():
    sql = "-- check: a\nSELECT 1;\n\n-- section comment\n-- warn: b\nSELECT 2;\n"
    assert parse_checks(sql) == [("a", "SELECT 1", "check"), ("b", "SELECT 2", "warn")]


def test_poi_export_covers_every_stop_as_t1():
    pois = {p["slug"]: p for p in pois_from_seed()}
    for path in from_seed():
        for stop in path["stops"]:
            assert stop["slug"] in pois
            assert path["slug"] in pois[stop["slug"]]["paths"]
    assert all(p["tier"] == 1 for p in pois.values())
    assert all(p["licence"] and p["source"] for p in pois.values())  # licenčná brána (US-11)


def test_poi_export_has_enriched_fields_even_from_seed():
    # T3-11: rovnaký tvar pois.json z DB aj zo seedu; seed tieto údaje nemá -> null
    for p in pois_from_seed():
        assert p["image"] is None
        assert p["opening_hours"] is None
        assert p["protected_area"] is None
        assert p["heritage_area"] is None
        assert p["image_author"] is None
        assert p["image_licence"] is None
        assert p["image_licence_url"] is None


STORY = {
    "slug": "devin",
    "text_sk": "Hrad nad sútokom Moravy a Dunaja.\n\nDruhý odsek.",
    "sources": [{"title": "Wikipédia: Devín (hrad)", "url": "https://sk.wikipedia.org/wiki/Dev%C3%ADn_(hrad)"}],
    "licence": "CC BY-SA 4.0",
    "licence_url": "https://creativecommons.org/licenses/by-sa/4.0/",
}


def test_seed_stories_are_valid():
    # T4-09: kontrakt data/seed/stories.json voči miestam, ktoré majú stránku
    slugs = {p["slug"] for p in pois_from_seed()}
    assert validate_stories(load_stories(), slugs) == []


def test_story_validation_reports_problems():
    slugs = {"devin"}
    assert validate_stories([STORY], slugs) == []
    errors = validate_stories(
        [
            {**STORY, "licence": ""},
            {**STORY, "slug": "neexistuje"},
            {**STORY, "sources": [{"title": "X", "url": "ftp://x"}, {"title": ""}]},
            {**STORY, "sources": []},
            {**STORY, "text_sk": "x" * 1201, "extra": 1},
            STORY,
        ],
        slugs,
    )
    text = "\n".join(errors)
    for expected in (
        "chýba licence",
        "nie je v pois.json",
        "sources[0]: url nie je https",
        "sources[1]: chýba url",
        "chýba sources",
        "1200 znakov",
        "neznáme polia ['extra']",
        "duplicitná karta",
    ):
        assert expected in text


def test_attach_stories_gives_every_poi_the_same_shape():
    pois = attach_stories([{"slug": "devin"}, {"slug": "bardejov"}], [STORY])
    assert pois[1]["story"] is None
    story = pois[0]["story"]
    assert story["text_sk"].startswith("Hrad")
    assert story["text_en"] is None and story["image"] is None
    assert "slug" not in story


def _graph(*ways):
    graph = {}
    for cost, coords in ways:
        for u, v in zip(coords, coords[1:], strict=False):
            graph.setdefault(u, []).append((v, cost))
            graph.setdefault(v, []).append((u, cost))
    return graph


def test_shortest_path_goes_along_network_and_prefers_cheaper_way():
    a, b = (17.0, 48.0), (17.02, 48.0)
    graph = _graph(
        (5.0, [a, (17.01, 48.0), b]),  # priamo, ale drahá (hlavná cesta)
        (1.0, [a, (17.01, 48.005), b]),  # obchádzka po chodníku
    )
    assert shortest_path(graph, a, b) == [a, (17.01, 48.005), b]


def test_shortest_path_none_when_stops_are_far_from_network():
    graph = _graph((1.0, [(17.0, 48.0), (17.01, 48.0)]))
    assert shortest_path(graph, (18.0, 49.0), (18.1, 49.0)) is None


def test_shortest_path_prefers_near_snap_over_long_straight_connector():
    # Chyba z 26. 11.: zastávka a má 200 m od seba hlavnú cestu (cena ×2) a 1,1 km od seba lacnú poľnú cestu.
    # Bez penalizácie sa oplatilo napojiť 1,1 km vzduchom -> v mape dlhý rovný úsek pri zastávke.
    a, b = (17.0, 48.0), (17.05, 48.0)
    near, far, end = (17.0, 48.0018), (17.015, 48.0), (17.05, 48.0018)
    graph = _graph(
        (distance_m(near, end) * 2.0, [near, end]),  # hlavná cesta
        (distance_m(far, end), [far, end]),  # poľná cesta
    )
    line = shortest_path(graph, a, b)
    assert line == [near, end]
    assert distance_m(a, line[0]) <= SNAP_NEAR_M


def test_shortest_path_near_radius_falls_back_to_wider_one():
    # najbližšia cesta 600 m od zastávky: v okruhu 300 m nič, v širšom okruhu sa trasa nájde
    a, b = (17.0, 48.0), (17.05, 48.0)
    graph = _graph((1.0, [(17.0, 48.0054), (17.05, 48.0054)]))
    assert shortest_path(graph, a, b, SNAP_NEAR_M) is None
    assert shortest_path(graph, a, b) == [(17.0, 48.0054), (17.05, 48.0054)]


def test_snap_lengths_measure_straight_connectors():
    line = [(17.0, 48.0), (17.0, 48.0018), (17.05, 48.0018), (17.05, 48.0)]
    start, end = snap_lengths(line)
    assert 190 < start < 210 and 190 < end < 210


# --- profily ciest: pešo, bicykel, auto po diaľnici, auto po okreskách (T5-12, T5-20) ---

A, B = (17.0, 48.0), (17.2, 48.0)
ON_MOTORWAY, ON_PRIMARY, ON_SECONDARY, ON_TRACK = (17.1, 48.0), (17.1, 48.01), (17.1, 48.02), (17.1, 48.03)
# medzi A a B: diaľnica priamo, potom čoraz dlhšie cesta I. triedy, II. triedy a poľná cesta
WAYS = [
    ("motorway", [A, ON_MOTORWAY, B]),
    ("primary", [A, ON_PRIMARY, B]),
    ("secondary", [A, ON_SECONDARY, B]),
    ("track", [A, ON_TRACK, B]),
]


def _route(profile, ways=WAYS):
    graph = build_graph(ways, PROFILES[profile])
    return graph, shortest_path(graph, A, B)


def test_there_are_four_profiles():
    assert set(PROFILES) == {"foot", "bike", "car_fast", "car_backroads"}


def test_car_fast_takes_the_motorway():
    assert _route("car_fast")[1] == [A, ON_MOTORWAY, B]


def test_car_backroads_never_uses_motorway_or_trunk():
    graph, line = _route("car_backroads")
    assert line == [A, ON_SECONDARY, B]  # cestu II. triedy má radšej ako kratšiu cestu I. triedy
    # ani keď je diaľnica či rýchlostná cesta jediná cesta: v grafe profilu vôbec nie je
    for highway in MOTORWAYS:
        assert build_graph([(highway, [A, ON_MOTORWAY, B])], PROFILES["car_backroads"]) == {}
    assert ON_MOTORWAY not in graph


def test_car_backroads_uses_primary_when_it_is_much_shorter():
    detour = [A, (17.1, 48.2), B]  # cesta II. triedy s veľkou obchádzkou
    assert _route("car_backroads", [("primary", [A, ON_PRIMARY, B]), ("secondary", detour)])[1] == [A, ON_PRIMARY, B]


def test_foot_and_bike_stay_off_motorways_and_cars_off_tracks():
    assert _route("foot")[1] == [A, ON_TRACK, B]  # hlavným cestám sa peší vyhne, po diaľnici nesmie
    assert _route("bike")[1] == [A, ON_TRACK, B]
    for profile in ("foot", "bike"):
        assert ON_MOTORWAY not in _route(profile)[0]
    for profile in ("car_fast", "car_backroads"):
        assert ON_TRACK not in _route(profile)[0]
    assert build_graph([("steps", [A, B])], PROFILES["bike"]) == {}


def test_travel_time_follows_profile_speed_without_penalties():
    km = (distance_m(A, ON_MOTORWAY) + distance_m(ON_MOTORWAY, B)) / 1000
    graph, line = _route("car_fast")
    assert travel_seconds(graph, line) == pytest.approx(km / 110 * 3600)
    graph = build_graph([("primary", [A, ON_MOTORWAY, B])], PROFILES["foot"])  # cena ×2, čas nie
    assert travel_seconds(graph, [A, ON_MOTORWAY, B]) == pytest.approx(km / 4.5 * 3600)


def test_export_writes_a_line_on_one_row_and_keeps_the_data():
    # T5-13: s variantmi podľa profilu má paths.json statisíce bodov; text s hranatými zátvorkami sa nemení
    data = [
        {"slug": "a", "note": "pozri [1, 2]", "segments": [[[17.1, 48.1], [17.2, 48.15]], [[17.2, 48.15], [18, 49]]]}
    ]
    text = dump(data)
    assert json.loads(text) == data
    assert "[17.1,48.1],[17.2,48.15]\n" in text and "[17.2,48.15],[18,49]\n" in text
    assert '"pozri [1, 2]"' in text
