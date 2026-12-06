"""Rozhranie úložiska POI a trás."""

from __future__ import annotations

from typing import Protocol

from ..models import Category, PathDetail, PathSummary, Poi, PoiNear, Region


class PoiRepository(Protocol):
    name: str

    def ping(self) -> str:
        """'ok' alebo popis chyby – pre /health."""
        ...

    def list_paths(self) -> list[PathSummary]: ...

    def get_path(self, slug: str) -> PathDetail | None: ...

    def list_pois(self, category: str | None, limit: int, q: str | None = None, region: str | None = None) -> list[Poi]:
        """Miesta podľa kategórie, kraja a názvu (q bez diakritiky, časť názvu SK alebo EN)."""
        ...

    def get_poi(self, slug: str) -> Poi | None: ...

    def pois_near(
        self, lat: float, lon: float, radius_m: float, limit: int, category: str | None = None
    ) -> list[PoiNear]: ...

    def list_regions(self) -> list[Region]: ...

    def list_categories(self) -> list[Category]:
        """Kategórie, ktoré majú verejné miesta, s počtom miest (najpočetnejšie prvé)."""
        ...
