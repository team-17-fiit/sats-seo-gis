"""Licenčný register je úplný (T5-01): každý zdroj a licencia, ktoré idú na web alebo sú v DB, má riadok
v docs/planning/data-licence-register.md a zdroj aj v data/SOURCES.md.
"""

import json

import psycopg
import pytest

from pipelines.common import APP_DATA_DIR, DATA_DIR, REPO_ROOT

REGISTER = (REPO_ROOT / "docs" / "planning" / "data-licence-register.md").read_text(encoding="utf-8")
SOURCES = (DATA_DIR / "SOURCES.md").read_text(encoding="utf-8")


def _load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def _missing(codes, document: str) -> list[str]:
    return sorted(code for code in codes if f"`{code}`" not in document)


def test_sources_and_licences_of_the_web_data_are_in_the_register():
    pois = _load(APP_DATA_DIR / "pois.json")
    paths = _load(APP_DATA_DIR / "paths.json")
    tiles = _load(DATA_DIR / "snapshot" / "tiles" / "manifest.json")
    sources = {p["source"] for p in pois}
    licences = {p["licence"] for p in pois} | {p["licence"] for p in paths} | set(tiles["licences"])

    assert _missing(sources | licences, REGISTER) == []
    assert _missing(sources, SOURCES) == []


@pytest.mark.db
def test_every_source_and_licence_in_the_database_is_in_the_register(db_url):
    with psycopg.connect(db_url) as conn, conn.cursor() as cur:
        cur.execute("SELECT code FROM canonical.source")
        sources = {code for (code,) in cur.fetchall()}
        cur.execute("SELECT code FROM canonical.licence")
        licences = {code for (code,) in cur.fetchall()}

    assert _missing(sources | licences, REGISTER) == []
    assert _missing(sources, SOURCES) == []
