"""Export pois.json a paths.json z DB (T3-11, T5-13). Beží v CI jobe data-contract po `make data-fixtures`.

Lokálne: TEST_DATABASE_URL=… DATABASE_URL=… pytest -m db
"""

import pytest

from pipelines.export_static import from_db, pois_from_db

pytestmark = pytest.mark.db


@pytest.fixture
def pois(db_url, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", db_url)
    return {p["slug"]: p for p in pois_from_db()}


def test_export_has_enriched_fields(pois):
    fields = {"image", "opening_hours", "protected_area", "heritage_area"}
    fields |= {"image_author", "image_licence", "image_licence_url"}  # T3-12
    assert pois and all(fields <= p.keys() for p in pois.values())


def test_export_carries_values_from_the_fixtures(pois):
    # vzorky: Devín má otváracie hodiny z OSM, Štrbské pleso leží v TANAP-e (ŠOP),
    # Banská Štiavnica v pamiatkovej rezervácii (PÚSR)
    assert pois["devin"]["opening_hours"] == "Tu-Su 10:00-17:00"
    assert pois["strbske-pleso"]["protected_area"] == "NP Tatranský národný park"
    assert pois["banska-stiavnica"]["heritage_area"] == "Pamiatková rezervácia Banská Štiavnica"


def test_paths_export_has_a_variant_for_every_profile(db_url, monkeypatch):
    # T5-13: každá trasa má pre každý profil dĺžku, čas a čiaru každého úseku; pešo = čiara trasy
    monkeypatch.setenv("DATABASE_URL", db_url)
    paths = from_db()
    assert paths
    for p in paths:
        assert list(p["variants"]) == ["foot", "bike", "car_fast", "car_backroads"], p["slug"]
        for v in p["variants"].values():
            assert v["length_km"] > 0 and v["duration_min"] > 0
            assert len(v["segments"]) == len(p["segments"])
        assert p["variants"]["foot"]["segments"] == p["segments"]
