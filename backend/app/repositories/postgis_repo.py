"""PostgisPoiRepository – produkčné úložisko nad marts.* a canonical.* (PostGIS)."""

from __future__ import annotations

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from ..models import Category, PathDetail, PathSummary, Poi, PoiNear, Region, Stop
from .categories import with_names
from .regions import load_regions

# Miesta z marts.mart_search (migrácia 012): len verejné schválené miesta, s krajom a textom na vyhľadávanie.
_POI_COLUMNS = "slug, name_sk, name_en, category, tier, unesco, lat, lon, source, licence, paths, region"


def _like(q: str | None) -> str | None:
    """Časť názvu pre LIKE: %, _ a \\ z dopytu sa berú doslova, nie ako zástupné znaky."""
    if not q:
        return None
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class PostgisPoiRepository:
    name = "postgis"

    def __init__(self, dsn: str):
        self._pool = ConnectionPool(dsn, min_size=1, max_size=5, open=False, kwargs={"row_factory": dict_row})

    def _query(self, sql: str, params: dict | tuple = ()) -> list[dict]:
        if self._pool.closed:
            self._pool.open(wait=True, timeout=5)
        with self._pool.connection() as conn:
            return conn.execute(sql, params).fetchall()

    def ping(self) -> str:
        try:
            self._query("SELECT 1")
            return "ok"
        except Exception as exc:  # noqa: BLE001 – health má vrátiť dôvod, nie spadnúť
            return f"error: {exc.__class__.__name__}"

    def list_paths(self) -> list[PathSummary]:
        rows = self._query(
            """SELECT slug, name_sk, name_en, theme, pilot_code, difficulty, length_km, colour,
                      json_array_length(stops) AS stop_count
               FROM marts.mart_path_pages ORDER BY slug"""
        )
        return [PathSummary(**r) for r in rows]

    def get_path(self, slug: str) -> PathDetail | None:
        rows = self._query(
            """SELECT slug, name_sk, name_en, theme, pilot_code, difficulty, length_km, colour, mark,
                      summary_sk, summary_en, licence, stops, json_array_length(stops) AS stop_count
               FROM marts.mart_path_pages WHERE slug = %s""",
            (slug,),
        )
        if not rows:
            return None
        row = rows[0]
        row["stops"] = [Stop(**s) for s in row["stops"]]
        return PathDetail(**row)

    def list_pois(self, category: str | None, limit: int, q: str | None = None, region: str | None = None) -> list[Poi]:
        # q sa porovnáva bez diakritiky (rovnako ako search_text); najprv vlajkové miesta, potom najpodobnejšie
        rows = self._query(
            f"""WITH n AS (SELECT lower(canonical.f_unaccent(%(q)s)) AS q)
                SELECT {_POI_COLUMNS} FROM marts.mart_search, n
                WHERE (%(cat)s::text IS NULL OR category = %(cat)s)
                  AND (%(region)s::text IS NULL OR region = %(region)s)
                  AND (n.q IS NULL OR search_text LIKE '%%' || n.q || '%%')
                ORDER BY tier, CASE WHEN n.q IS NULL THEN 0 ELSE -similarity(search_text, n.q) END, slug
                LIMIT %(limit)s""",
            {"cat": category, "region": region, "q": _like(q), "limit": limit},
        )
        return [Poi(**r) for r in rows]

    def get_poi(self, slug: str) -> Poi | None:
        rows = self._query(f"SELECT {_POI_COLUMNS} FROM marts.mart_search WHERE slug = %s", (slug,))
        return Poi(**rows[0]) if rows else None

    def pois_near(
        self, lat: float, lon: float, radius_m: float, limit: int, category: str | None = None
    ) -> list[PoiNear]:
        # kategória sa filtruje v SQL pred LIMIT (inak by blízke miesta inej kategórie zabrali miesto vo výsledku)
        rows = self._query(
            f"""SELECT {_POI_COLUMNS}, round(ST_Distance(geog, pt.g)::numeric, 1)::float AS distance_m
                FROM marts.mart_search,
                     (SELECT ST_SetSRID(ST_MakePoint(%(lon)s, %(lat)s), 4326)::geography AS g) pt
                WHERE ST_DWithin(geog, pt.g, %(r)s) AND (%(cat)s::text IS NULL OR category = %(cat)s)
                ORDER BY distance_m LIMIT %(limit)s""",
            {"lat": lat, "lon": lon, "r": radius_m, "cat": category, "limit": limit},
        )
        return [PoiNear(**r) for r in rows]

    def list_regions(self) -> list[Region]:
        # názvy krajov sú pevné kurátorské dáta (data/seed/regions.json), DB drží len hranice
        return load_regions()

    def list_categories(self) -> list[Category]:
        rows = self._query("SELECT category, count(*) AS n FROM marts.mart_search GROUP BY category")
        return with_names({r["category"]: r["n"] for r in rows})
