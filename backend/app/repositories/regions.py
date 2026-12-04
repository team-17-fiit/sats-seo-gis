"""Kraje SR (T4-16): kód ISO 3166-2 a názov SK/EN z data/seed/regions.json – spoločné pre obe úložiská.

Hranice krajov sú v DB (canonical.admin_area, Natural Earth); názvy sú pevné kurátorské dáta, preto ich
netreba po stiahnutí repa nikam načítavať.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from ..models import Region

REGIONS = Path(__file__).resolve().parents[3] / "data" / "seed" / "regions.json"


@lru_cache
def load_regions() -> list[Region]:
    return [Region(**r) for r in json.loads(REGIONS.read_text(encoding="utf-8"))["regions"]]
