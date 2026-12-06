from fastapi import APIRouter

from ...models import Region
from ...repositories import Repo

router = APIRouter(prefix="/regions", tags=["regions"])


@router.get("", response_model=list[Region], summary="Kraje SR – hodnoty pre filter region v /pois")
def list_regions(repo: Repo) -> list[Region]:
    return repo.list_regions()
