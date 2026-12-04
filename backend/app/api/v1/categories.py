from fastapi import APIRouter

from ...models import Category
from ...repositories import Repo

router = APIRouter(prefix="/categories", tags=["categories"])


@router.get("", response_model=list[Category], summary="Kategórie miest s počtom – hodnoty pre filter category v /pois")
def list_categories(repo: Repo) -> list[Category]:
    return repo.list_categories()
