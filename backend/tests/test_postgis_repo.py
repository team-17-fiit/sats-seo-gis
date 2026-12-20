"""Integračné testy nad PostGIS (spúšťajú sa v CI jobe data-contract po `make data-fixtures`).

Lokálne: TEST_DATABASE_URL=postgresql://satsgis:satsgis@localhost:5432/satsgis pytest -m db
"""

import psycopg
import pytest

from app.repositories.postgis_repo import PostgisPoiRepository

pytestmark = pytest.mark.db


@pytest.fixture
def repo(db_url):
    return PostgisPoiRepository(db_url)


def test_ping(repo):
    assert repo.ping() == "ok"


def test_seven_paths_with_stops(repo):
    paths = repo.list_paths()
    assert len(paths) == 7
    assert all(p.stop_count > 0 for p in paths)


def test_path_detail_matches_file_repository(repo, file_repo):
    db = repo.get_path("cesta-marie")
    fs = file_repo.get_path("cesta-marie")
    assert [s.slug for s in db.stops] == [s.slug for s in fs.stops]


def test_pois_near_uses_geography_distance(repo):
    hits = repo.pois_near(48.1737, 16.9783, 3000, 10)
    assert hits[0].slug == "devin"
    assert hits[0].distance_m < 1


def test_candidates_are_not_public(repo):
    slugs = {p.slug for p in repo.list_pois(None, 500)}
    assert "sastin-bazilika-sedembolestnej-panny-marie" not in slugs


def test_place_with_a_name_without_letters_is_not_public(repo, db_url):
    # vzorka OSM: pomník „1914-1918“ má Wikidata, takže skóre by stačilo – promote ho aj tak neschváli (T5-01)
    with psycopg.connect(db_url) as conn:
        status = conn.execute("SELECT status FROM canonical.poi WHERE name_sk = '1914-1918'").fetchone()
    assert status == ("candidate",)
    assert "1914-1918" not in {p.name_sk for p in repo.list_pois(None, 500)}


# --- vyhľadávanie (T4-16): marts.mart_search, beží po refresh_marts ---


def test_search_by_name_without_diacritics(repo):
    hits = repo.list_pois(None, 10, q="cerveny kamen")
    assert hits[0].slug == "cerveny-kamen"
    assert hits[0].region == "SK-BL"


def test_search_by_region_and_category(repo):
    castles = repo.list_pois("castle", 500, region="SK-ZI")
    assert "oravsky-hrad" in {p.slug for p in castles}
    assert all(p.category == "castle" and p.region == "SK-ZI" for p in castles)


def test_like_wildcards_in_the_query_are_literal(repo):
    assert repo.list_pois(None, 10, q="%%") == []


def test_seed_regions_match_the_kraje_in_the_database(repo, file_repo):
    # kraj v data/seed/paths.json (pre FilePoiRepository) = kraj z hraníc Natural Earth v mart_search
    for p in file_repo.list_pois(None, 500):
        assert repo.get_poi(p.slug).region == p.region, p.slug


def test_place_near_the_border_gets_the_nearest_kraj(repo):
    # prístav Komárno leží na Dunaji pri hranici – zjednodušená hranica 1:10m ho necháva mimo polygónu kraja
    assert repo.get_poi("komarno-pristav").region == "SK-NI"


def test_regions_have_slovak_and_english_names(repo):
    regions = {r.code: r for r in repo.list_regions()}
    assert len(regions) == 8
    assert regions["SK-TC"].name_sk == "Trenčiansky kraj"


def test_every_kraj_in_the_database_has_a_name(repo, db_url):
    # kódy krajov v DB (hranice Natural Earth) a v mart_search musia mať názov v data/seed/regions.json
    named = {r.code for r in repo.list_regions()}
    with psycopg.connect(db_url) as conn:
        in_db = {r[0] for r in conn.execute("SELECT code FROM canonical.admin_area WHERE level = 1")}
        in_mart = {r[0] for r in conn.execute("SELECT DISTINCT region FROM marts.mart_search WHERE region IS NOT NULL")}
    assert in_db and in_db <= named
    assert in_mart <= named


def test_every_category_in_the_database_has_a_name(repo, db_url):
    from app.repositories.categories import category_names

    cats = repo.list_categories()
    assert {c.code for c in cats} <= set(category_names())
    with psycopg.connect(db_url) as conn:
        total = conn.execute("SELECT count(*) FROM marts.mart_search").fetchone()[0]
    assert sum(c.count for c in cats) == total


def test_near_filters_category_before_limit(repo):
    hits = repo.pois_near(48.1439, 17.1077, 20000, 1, category="castle")
    assert len(hits) == 1 and hits[0].category == "castle"
