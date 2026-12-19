"""Export vrstiev pre dlaždice (T3-07, T4-04): tvar GeoJSON prvkov, snapshot pre nasadenie, obsah mart_tiles v DB."""

import gzip
import json

import psycopg
import pytest

from pipelines.export_tiles import (
    LAYERS,
    MANIFEST,
    MINZOOM,
    SNAPSHOT_DIR,
    TILE_LICENCES,
    SnapshotError,
    feature,
    read_snapshot,
    write_layers,
    write_snapshot,
)

POINT = {"type": "Point", "coordinates": [20.0883, 49.1795]}
LINE = {"type": "LineString", "coordinates": [[17.1, 48.1], [17.2, 48.2]]}


def test_poi_feature_carries_licence_and_minzoom_by_tier():
    f = feature({"slug": "rysy", "category": "peak", "tier": 2}, "ODbL-1.0", 2, POINT)
    assert f["type"] == "Feature"
    assert f["geometry"] == POINT
    assert f["properties"] == {"slug": "rysy", "category": "peak", "tier": 2, "licence": "ODbL-1.0"}
    assert f["tippecanoe"] == {"minzoom": 9}


def test_path_feature_has_no_minzoom():
    f = feature({"slug": "cesta-marie", "colour": "#1565c0"}, "CC-BY-4.0", None, LINE)
    assert "tippecanoe" not in f
    assert f["properties"]["licence"] == "CC-BY-4.0"


def test_minzoom_stays_within_z5_z15():
    assert set(MINZOOM) == {1, 2, 3}
    assert all(5 <= z <= 15 for z in MINZOOM.values())


def test_write_layers_one_geojson_line_per_feature(tmp_path):
    rows = [
        ("paths", {"slug": "cesta-marie"}, "CC-BY-4.0", None, json.dumps(LINE)),
        ("pois", {"slug": "rysy"}, "ODbL-1.0", 1, json.dumps(POINT)),
        ("pois", {"slug": "šariš"}, "ODbL-1.0", 3, json.dumps(POINT)),
    ]
    assert write_layers(rows, tmp_path) == {"paths": 1, "pois": 2}
    lines = (tmp_path / "pois.geojsonl").read_text(encoding="utf-8").splitlines()
    assert [json.loads(line)["properties"]["slug"] for line in lines] == ["rysy", "šariš"]
    assert sorted(p.name for p in tmp_path.iterdir()) == [f"{layer}.geojsonl" for layer in LAYERS]


@pytest.mark.db
def test_mart_tiles_holds_only_public_content(db_url):
    # beží po `make data-fixtures`; rurAllure kandidáti (licencia neoverená) nesmú ísť do dlaždíc
    with psycopg.connect(db_url) as conn, conn.cursor() as cur:
        cur.execute("SELECT layer, count(*) FROM marts.mart_tiles GROUP BY layer ORDER BY layer")
        counts = dict(cur.fetchall())
        assert counts["paths"] > 0 and counts["pois"] > 0
        cur.execute(
            """SELECT count(*) FROM marts.mart_tiles t JOIN canonical.poi p ON p.slug = t.feature_id
               WHERE t.layer = 'pois' AND p.status NOT IN ('approved', 'published')"""
        )
        assert cur.fetchone()[0] == 0
        cur.execute("SELECT count(*) FROM marts.mart_tiles WHERE licence = 'PROPRIETARY'")
        assert cur.fetchone()[0] == 0


# --- snapshot pre nasadenie (T4-04, T4-05) ---

ODBL = {"name": "Open Database License 1.0", "url": "https://opendatacommons.org/licenses/odbl/1-0/"}


@pytest.fixture
def layers_dir(tmp_path):
    rows = [
        ("paths", {"slug": "cesta-marie"}, "ODbL-1.0", None, json.dumps(LINE)),
        ("pois", {"slug": "devin"}, "CC-BY-4.0", 1, json.dumps(POINT)),
        ("pois", {"slug": "rysy"}, "ODbL-1.0", 2, json.dumps(POINT)),
    ]
    src = tmp_path / "layers"
    write_layers(rows, src)
    return src


def test_snapshot_round_trip_is_byte_identical(layers_dir, tmp_path):
    snap, out = tmp_path / "snapshot", tmp_path / "out"
    manifest = write_snapshot(layers_dir, snap, {"ODbL-1.0": ODBL}, "2026-12-04")
    assert manifest["layers"]["pois"]["features"] == 2 and manifest["layers"]["paths"]["features"] == 1
    assert manifest["licences"]["ODbL-1.0"] == {"features": 2, **ODBL}
    assert manifest["licences"]["CC-BY-4.0"] == {"features": 1}
    assert json.loads((snap / MANIFEST).read_text(encoding="utf-8")) == manifest
    read_snapshot(snap, out)
    for layer in LAYERS:
        assert (out / f"{layer}.geojsonl").read_bytes() == (layers_dir / f"{layer}.geojsonl").read_bytes()


def test_same_layers_give_the_same_snapshot_files(layers_dir, tmp_path):
    write_snapshot(layers_dir, tmp_path / "a", {}, "2026-12-04")
    write_snapshot(layers_dir, tmp_path / "b", {}, "2026-12-04")
    for name in ["paths.geojsonl.gz", "pois.geojsonl.gz", MANIFEST]:
        assert (tmp_path / "a" / name).read_bytes() == (tmp_path / "b" / name).read_bytes()


def test_changed_snapshot_file_fails_the_checksum(layers_dir, tmp_path):
    snap = tmp_path / "snapshot"
    write_snapshot(layers_dir, snap, {}, "2026-12-04")
    (snap / "pois.geojsonl.gz").write_bytes(gzip.compress(b"{}\n"))
    with pytest.raises(SnapshotError, match="SHA256"):
        read_snapshot(snap, tmp_path / "out")


def test_licence_outside_the_register_never_reaches_the_snapshot(tmp_path):
    src = tmp_path / "layers"
    write_layers([("pois", {"slug": "partner"}, "PROPRIETARY", 3, json.dumps(POINT))], src)
    with pytest.raises(SnapshotError, match="PROPRIETARY"):
        write_snapshot(src, tmp_path / "snapshot", {}, "2026-12-04")
    assert not (tmp_path / "snapshot").exists()


PROFILES = {"foot", "bike", "car_fast", "car_backroads"}


@pytest.mark.db
def test_mart_tiles_has_every_path_segment_once_per_profile(db_url):
    # T5-13: vrstva paths nesie varianty podľa profilu (atribút profile) s dĺžkou a časom úseku
    with psycopg.connect(db_url) as conn, conn.cursor() as cur:
        cur.execute(
            """SELECT props->>'profile', count(*), count(DISTINCT feature_id),
                      bool_and((props->>'length_km')::numeric > 0 AND (props->>'duration_min')::int > 0)
               FROM marts.mart_tiles WHERE layer = 'paths' GROUP BY 1"""
        )
        rows = {profile: rest for profile, *rest in cur.fetchall()}
        cur.execute("SELECT count(*) FROM canonical.path_segment")
        segments = cur.fetchone()[0]
    assert set(rows) == PROFILES
    assert all(rest == [segments, segments, True] for rest in rows.values())


def test_committed_snapshot_has_every_path_segment_once_per_profile(tmp_path):
    read_snapshot(SNAPSHOT_DIR, tmp_path)
    lines = (tmp_path / "paths.geojsonl").read_text(encoding="utf-8").splitlines()
    props = [json.loads(line)["properties"] for line in lines]
    per_profile = {profile: sum(p["profile"] == profile for p in props) for profile in PROFILES}
    assert len(set(per_profile.values())) == 1 and sum(per_profile.values()) == len(props)
    assert all(p["length_km"] > 0 and p["duration_min"] > 0 for p in props)


def test_committed_snapshot_matches_its_manifest(tmp_path):
    # snapshot v gite (make tiles-snapshot) je to, z čoho nasadenie robí dlaždice
    manifest = read_snapshot(SNAPSHOT_DIR, tmp_path)
    assert set(manifest["licences"]) <= TILE_LICENCES
    for layer in LAYERS:
        lines = (tmp_path / f"{layer}.geojsonl").read_text(encoding="utf-8").splitlines()
        assert len(lines) == manifest["layers"][layer]["features"] > 0
