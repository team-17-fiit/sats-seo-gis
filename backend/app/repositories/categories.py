"""Kategórie miest (T4-16): kód a názov SK/EN z data/seed/categories.json – spoločné pre obe úložiská.

Ako pri krajoch (regions.py): počty miest dáva úložisko, názvy sú pevné kurátorské dáta.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from ..models import Category

CATEGORIES = Path(__file__).resolve().parents[3] / "data" / "seed" / "categories.json"


@lru_cache
def category_names() -> dict[str, tuple[str, str]]:
    """{kód: (name_sk, name_en)}"""
    data = json.loads(CATEGORIES.read_text(encoding="utf-8"))["categories"]
    return {c["code"]: (c["name_sk"], c["name_en"]) for c in data}


def with_names(counts: dict[str, int]) -> list[Category]:
    """Počty podľa kategórie -> zoznam s názvami, najpočetnejšie prvé. Kategória bez názvu dostane svoj kód."""
    names = category_names()
    out = []
    for code, n in sorted(counts.items(), key=lambda x: (-x[1], x[0])):
        name_sk, name_en = names.get(code, (code, code))
        out.append(Category(code=code, name_sk=name_sk, name_en=name_en, count=n))
    return out
