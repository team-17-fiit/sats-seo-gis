def test_health_reports_repository(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["repository"] == "file"


def test_lists_all_seven_paths(client):
    r = client.get("/api/v1/paths")
    assert r.status_code == 200
    slugs = [p["slug"] for p in r.json()]
    assert len(slugs) == 7
    assert "cesta-marie" in slugs


def test_path_detail_has_ordered_stops(client):
    r = client.get("/api/v1/paths/malokarpatska-vinna-cesta")
    assert r.status_code == 200
    path = r.json()
    assert path["pilot_code"] == "A"
    assert [s["seq"] for s in path["stops"]] == list(range(1, len(path["stops"]) + 1))
    assert path["stops"][0]["slug"] == "bratislava-start"
    assert path["stop_count"] == 8


def test_unknown_path_returns_404(client):
    assert client.get("/api/v1/paths/neexistuje").status_code == 404


def test_pois_near_point_are_sorted_by_distance(client):
    # Devín: v okruhu 3 km je len hrad Devín
    r = client.get("/api/v1/pois", params={"near": "48.1737,16.9783", "r": 3000})
    assert r.status_code == 200
    hits = r.json()
    assert hits[0]["slug"] == "devin"
    assert hits[0]["distance_m"] < 1
    assert all(a["distance_m"] <= b["distance_m"] for a, b in zip(hits, hits[1:], strict=False))


def test_pois_near_rejects_bad_coordinates(client):
    assert client.get("/api/v1/pois", params={"near": "abc"}).status_code == 422
    assert client.get("/api/v1/pois", params={"near": "120,17"}).status_code == 422


def test_poi_detail_lists_its_paths(client):
    r = client.get("/api/v1/pois/piestany-kupele")
    assert r.status_code == 200
    poi = r.json()
    assert poi["licence"] == "CC-BY-4.0"
    assert {"hlavna-os", "malokarpatska-vinna-cesta", "povazska-hradna-cesta"} <= set(poi["paths"])


def test_openapi_documents_v1_endpoints(client):
    spec = client.get("/openapi.json").json()
    assert {"/api/v1/health", "/api/v1/paths", "/api/v1/paths/{slug}", "/api/v1/pois", "/api/v1/regions"} <= set(
        spec["paths"]
    )


# --- vyhľadávanie miest: názov, kategória, kraj (T4-16) ---


def slugs(r):
    assert r.status_code == 200
    return [p["slug"] for p in r.json()]


def test_search_by_name_ignores_diacritics_and_case(client):
    assert "cerveny-kamen" in slugs(client.get("/api/v1/pois", params={"q": "CERVENY"}))
    assert "cerveny-kamen" in slugs(client.get("/api/v1/pois", params={"q": "Červený"}))
    # aj podľa anglického názvu
    assert "oravsky-hrad" in slugs(client.get("/api/v1/pois", params={"q": "orava castle"}))
    assert slugs(client.get("/api/v1/pois", params={"q": "neexistuje"})) == []


def test_search_by_region_and_category(client):
    zilina = client.get("/api/v1/pois", params={"region": "SK-ZI"}).json()
    assert zilina and all(p["region"] == "SK-ZI" for p in zilina)
    assert "oravsky-hrad" in [p["slug"] for p in zilina]
    castles = slugs(client.get("/api/v1/pois", params={"region": "SK-ZI", "category": "castle"}))
    assert castles == ["oravsky-hrad"]


def test_filters_combine(client):
    assert slugs(client.get("/api/v1/pois", params={"q": "hrad", "region": "SK-TC"})) == ["beckov", "trenciansky-hrad"]


def test_search_rejects_bad_parameters(client):
    assert client.get("/api/v1/pois", params={"region": "Žilina"}).status_code == 422
    assert client.get("/api/v1/pois", params={"q": "a"}).status_code == 422
    assert client.get("/api/v1/pois", params={"near": "48.17,16.98", "q": "devin"}).status_code == 422


def test_near_filters_category_before_limit(client):
    # Bratislava: najbližšie je štart trás (trailhead); hrad Devín je ďalej, ale s category=castle musí prísť
    hits = slugs(
        client.get("/api/v1/pois", params={"near": "48.1439,17.1077", "r": 20000, "category": "castle", "limit": 1})
    )
    assert hits == ["devin"]


def test_regions_lists_eight_kraje_with_names(client):
    r = client.get("/api/v1/regions")
    assert r.status_code == 200
    regions = {x["code"]: x for x in r.json()}
    assert len(regions) == 8
    assert regions["SK-PV"]["name_sk"] == "Prešovský kraj"
    assert regions["SK-TC"]["name_en"] == "Trenčín Region"


def test_categories_have_names_and_counts(client):
    r = client.get("/api/v1/categories")
    assert r.status_code == 200
    cats = {c["code"]: c for c in r.json()}
    assert sum(c["count"] for c in cats.values()) == 38  # všetky miesta seedu
    assert cats["castle"]["name_sk"] == "hrad" and cats["castle"]["name_en"] == "castle"
    counts = [c["count"] for c in r.json()]
    assert counts == sorted(counts, reverse=True)
    # každý kód z /categories funguje ako filter v /pois
    assert len(slugs(client.get("/api/v1/pois", params={"category": "castle"}))) == cats["castle"]["count"]


def test_every_category_the_pipeline_can_produce_has_a_name():
    # kódy z mapovania OSM tagov (flex.lua) a zo seedu musia mať názov v data/seed/categories.json
    import json
    import re

    from app.repositories.categories import category_names
    from pipelines.common import REPO_ROOT

    lua = (REPO_ROOT / "data" / "osm" / "flex.lua").read_text(encoding="utf-8")
    table = lua.split("local CATEGORY = {", 1)[1].split("\n}", 1)[0]
    osm = set(re.findall(r"= '([a-z_]+)'", table))
    seed = json.loads((REPO_ROOT / "data" / "seed" / "paths.json").read_text(encoding="utf-8"))
    codes = osm | {p["category"] for p in seed["pois"]} | {"attraction"}  # attraction: rurAllure bez kategórie
    assert codes - set(category_names()) == set()


def test_every_place_in_the_seed_has_a_known_region(file_repo):
    codes = {r.code for r in file_repo.list_regions()}
    assert all(p.region in codes for p in file_repo.list_pois(None, 500))
