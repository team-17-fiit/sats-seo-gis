"""Model trasa > podtrasa > úsek (T2-06). Beží v CI jobe data-contract po `make data-fixtures`.

Lokálne: TEST_DATABASE_URL=postgresql://satsgis:satsgis@localhost:5432/satsgis pytest -m db
"""

import psycopg
import pytest

pytestmark = pytest.mark.db


@pytest.fixture
def cur(db_url):
    with psycopg.connect(db_url) as conn, conn.cursor() as c:
        yield c


def test_sub_routes_point_to_parent(cur):
    cur.execute(
        """SELECT c.osm_relation_id FROM canonical.route c
           JOIN canonical.route p ON p.id = c.parent_id
           WHERE p.osm_relation_id = 6100 ORDER BY c.osm_relation_id"""
    )
    assert [r[0] for r in cur.fetchall()] == [6001, 6002]


def test_parent_route_without_own_ways_has_no_geometry(cur):
    cur.execute("SELECT geom IS NULL, parent_id FROM canonical.route WHERE osm_relation_id = 6100")
    assert cur.fetchone() == (True, None)


def test_connected_ways_merge_into_one_segment(cur):
    # relácia 6001 = dve na seba nadväzujúce cesty -> jeden súvislý úsek
    cur.execute(
        """SELECT s.seq, ST_NPoints(s.geom) FROM canonical.route_segment s
           JOIN canonical.route r ON r.id = s.route_id WHERE r.osm_relation_id = 6001"""
    )
    assert cur.fetchall() == [(1, 3)]


def test_every_route_with_geometry_has_valid_segments(cur):
    cur.execute(
        """SELECT count(*) FROM canonical.route r
           WHERE r.geom IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM canonical.route_segment s WHERE s.route_id = r.id)"""
    )
    assert cur.fetchone()[0] == 0
    cur.execute("SELECT count(*) FROM canonical.route_segment WHERE NOT ST_IsValid(geom)")
    assert cur.fetchone()[0] == 0


def test_path_segment_follows_osm_network_between_stops(cur):
    # Svätý Jur (seq 2) -> Pezinok (seq 3): vo fixtures ich spája cesta 8001 (highway=track)
    cur.execute(
        """SELECT ps.surface, ST_NPoints(ps.geom) FROM canonical.path_segment ps
           JOIN canonical.path p ON p.id = ps.path_id
           WHERE p.slug = 'malokarpatska-vinna-cesta' AND ps.seq = 2"""
    )
    surface, points = cur.fetchone()
    assert surface == "osm"
    assert points > 2  # nie priamka


def test_osm_segments_connect_stops_to_network_within_300_m(cur):
    # T4-03: priame napojenie zastávky na sieť (prvý a posledný kúsok úseku) najviac 300 m – žiadne dlhé rovné úseky
    cur.execute(
        """SELECT count(*) FROM canonical.path_segment
           WHERE surface = 'osm'
             AND greatest(ST_Distance(ST_PointN(geom, 1)::geography, ST_PointN(geom, 2)::geography),
                          ST_Distance(ST_PointN(geom, -2)::geography, ST_PointN(geom, -1)::geography)) > 300"""
    )
    assert cur.fetchone()[0] == 0


def test_segments_without_osm_network_stay_straight(cur):
    cur.execute(
        """SELECT count(*) FROM canonical.path_segment
           WHERE surface = 'placeholder' AND ST_NPoints(geom) <> 2"""
    )
    assert cur.fetchone()[0] == 0


def test_route_path_records_share_of_path(cur):
    # cesta 8001 je zároveň v cyklotrase 6003 -> časť Malokarpatskej vínnej cesty ide po nej
    cur.execute(
        """SELECT rp.share_pct FROM canonical.route_path rp
           JOIN canonical.route r ON r.id = rp.route_id
           JOIN canonical.path p ON p.id = rp.path_id
           WHERE r.osm_relation_id = 6003 AND p.slug = 'malokarpatska-vinna-cesta'"""
    )
    share = cur.fetchone()[0]
    assert 0 < share < 100


# --- varianty úsekov podľa profilu (T5-12, T5-20) ---

PROFILES = {"foot", "bike", "car_fast", "car_backroads"}


def test_every_segment_has_a_variant_for_every_profile(cur):
    cur.execute(
        """SELECT s.path_id, s.seq, array_agg(v.profile) FROM canonical.path_segment s
           LEFT JOIN canonical.path_variant v ON v.path_id = s.path_id AND v.seq = s.seq
           GROUP BY s.path_id, s.seq"""
    )
    rows = cur.fetchall()
    assert rows
    assert all(set(profiles) == PROFILES for _, _, profiles in rows)


def _variant(cur, profile):
    # Svätý Jur (seq 2) -> Pezinok: vo fixtures poľná cesta 8001, diaľnica 8002 a cesta II. triedy 8003
    cur.execute(
        """SELECT v.surface, v.length_m, v.duration_s,
                  ST_DWithin(v.geom::geography, ST_SetSRID(ST_MakePoint(17.2440, 48.2690), 4326)::geography, 5),
                  ST_DWithin(v.geom::geography, ST_SetSRID(ST_MakePoint(17.2100, 48.2650), 4326)::geography, 5),
                  ST_Equals(v.geom, s.geom)
           FROM canonical.path_variant v
           JOIN canonical.path p ON p.id = v.path_id
           JOIN canonical.path_segment s ON s.path_id = v.path_id AND s.seq = v.seq
           WHERE p.slug = 'malokarpatska-vinna-cesta' AND v.seq = 2 AND v.profile = %s""",
        (profile,),
    )
    keys = ("surface", "length_m", "duration_s", "motorway", "secondary", "same_as_segment")
    return dict(zip(keys, cur.fetchone(), strict=True))


def test_car_fast_variant_takes_the_motorway(cur):
    v = _variant(cur, "car_fast")
    assert v["surface"] == "osm" and v["motorway"] and not v["secondary"]


def test_car_backroads_variant_avoids_the_motorway(cur):
    v = _variant(cur, "car_backroads")
    assert v["surface"] == "osm" and v["secondary"] and not v["motorway"]
    fast = _variant(cur, "car_fast")
    assert v["length_m"] > fast["length_m"] and v["duration_s"] > fast["duration_s"]


def test_foot_variant_is_the_segment_line_and_slower_than_bike(cur):
    foot, bike = _variant(cur, "foot"), _variant(cur, "bike")
    assert foot["same_as_segment"] and not foot["motorway"] and not bike["motorway"]
    assert foot["duration_s"] > bike["duration_s"] > _variant(cur, "car_backroads")["duration_s"]
