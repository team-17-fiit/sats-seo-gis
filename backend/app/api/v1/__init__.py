"""Verzia 1 REST API. Zmena kontraktu = nová verzia (/api/v2), nie úprava tejto."""

from fastapi import APIRouter

from . import categories, health, paths, pois, regions

router = APIRouter(prefix="/api/v1")
router.include_router(health.router)
router.include_router(paths.router)
router.include_router(pois.router)
router.include_router(regions.router)
router.include_router(categories.router)
