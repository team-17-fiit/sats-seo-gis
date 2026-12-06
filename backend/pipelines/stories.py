"""Príbehové karty miest (S4-4, US-3): data/seed/stories.json -> pole `story` v pois.json (T4-09).

Texty píše tím ručne z overených zdrojov (T4-10, T4-11); tu sa len overia a pripoja k miestam.
"""

from __future__ import annotations

import json
from pathlib import Path

from .common import DATA_DIR

SEED_STORIES = DATA_DIR / "seed" / "stories.json"
TEXT_MAX = 1200
REQUIRED = ("slug", "text_sk", "sources", "licence", "licence_url")
OPTIONAL = ("text_en", "author", "image", "image_author", "image_licence", "image_licence_url")
URL_FIELDS = ("licence_url", "image", "image_licence_url")
# licencia (napr. CC BY-SA) vyžaduje uviesť a odkázať každé dielo, z ktorého je text zložený
SOURCE_KEYS = ("title", "url")


def load_stories(path: Path = SEED_STORIES) -> list[dict]:
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8")).get("stories", [])


def validate_stories(stories: list[dict], slugs: set[str]) -> list[str]:
    """Zoznam chýb; prázdny = karty sa môžu exportovať."""
    errors = []
    seen = set()
    for i, s in enumerate(stories):
        where = f"stories[{i}] ({s.get('slug', '?')})"
        for key in REQUIRED:
            if not str(s.get(key) or "").strip():
                errors.append(f"{where}: chýba {key}")
        unknown = set(s) - set(REQUIRED) - set(OPTIONAL)
        if unknown:
            errors.append(f"{where}: neznáme polia {sorted(unknown)}")
        slug = s.get("slug")
        if slug in seen:
            errors.append(f"{where}: duplicitná karta")
        seen.add(slug)
        if slug and slug not in slugs:
            errors.append(f"{where}: miesto nie je v pois.json (len zastávky trás, tier T1)")
        for key in ("text_sk", "text_en"):
            if len(s.get(key) or "") > TEXT_MAX:
                errors.append(f"{where}: {key} má viac ako {TEXT_MAX} znakov")
        errors.extend(_source_errors(where, s.get("sources")))
        for key in URL_FIELDS:
            value = s.get(key)
            if value and not str(value).startswith(("https://", "http://commons.wikimedia.org/")):
                errors.append(f"{where}: {key} nie je https odkaz")
    return errors


def _source_errors(where: str, sources) -> list[str]:
    if sources in (None, "", []):
        return []  # chýbajúce sources hlási kontrola REQUIRED
    if not isinstance(sources, list):
        return [f"{where}: sources musí byť zoznam {{title, url}}"]
    errors = []
    for j, src in enumerate(sources):
        at = f"{where}: sources[{j}]"
        if not isinstance(src, dict):
            errors.append(f"{at} musí byť objekt {{title, url}}")
            continue
        for key in SOURCE_KEYS:
            if not str(src.get(key) or "").strip():
                errors.append(f"{at}: chýba {key}")
        if set(src) - set(SOURCE_KEYS):
            errors.append(f"{at}: neznáme polia {sorted(set(src) - set(SOURCE_KEYS))}")
        if src.get("url") and not str(src["url"]).startswith("https://"):
            errors.append(f"{at}: url nie je https odkaz")
    return errors


def attach_stories(pois: list[dict], stories: list[dict]) -> list[dict]:
    """Každé miesto dostane `story` (dict alebo None), aby mal pois.json vždy rovnaký tvar."""
    by_slug = {s["slug"]: s for s in stories}
    for p in pois:
        s = by_slug.get(p["slug"])
        p["story"] = {key: s.get(key) for key in (*REQUIRED, *OPTIONAL) if key != "slug"} if s else None
    return pois
