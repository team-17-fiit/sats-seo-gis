"""Obnoví materializované marty po načítaní dát (kap. 6.1 krok 7 – Publish).

marts.mart_search (T4-16): verejné miesta s krajom a textom na vyhľadávanie pre API.

    python -m pipelines.refresh_marts
"""

from __future__ import annotations

from .common import connect

MATERIALIZED = ("marts.mart_search",)


def main() -> None:
    with connect() as conn, conn.cursor() as cur:
        for view in MATERIALIZED:
            cur.execute(f"REFRESH MATERIALIZED VIEW {view}")
            cur.execute(f"SELECT count(*), count(region) FROM {view}")
            rows, with_region = cur.fetchone()
            print(f"  ✓ {view}: {rows} miest, {with_region} s krajom")
        conn.commit()


if __name__ == "__main__":
    main()
