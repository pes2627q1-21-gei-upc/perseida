"""The 409 ``STALE_WRITE`` of last-write-wins (TG-66) as the API sends it."""

from typing import Any

from pydantic import BaseModel

from app.domain.shared.errors import StaleWriteError
from app.domain.shared.last_write_wins import STALE_WRITE

STALE_WRITE_DESCRIPTION = (
    f"L'escriptura és més antiga que l'estat desat (`{STALE_WRITE}`): no s'ha "
    "aplicat. `current` porta el recurs tal com és ara, amb el mateix esquema que "
    "la resposta del GET."
)


def stale_write_problem(
    description: str, schema_name: str, model: type[BaseModel]
) -> dict[str, Any]:
    """The OpenAPI entry of a 409 whose ``current`` has the schema of ``model``."""
    return {
        "model": model,
        "description": description,
        "content": {
            "application/problem+json": {
                "schema": {"$ref": f"#/components/schemas/{schema_name}"}
            }
        },
    }


def with_current(error: StaleWriteError, current: BaseModel) -> StaleWriteError:
    """The same conflict with ``current`` serialized as the API shows it."""
    return StaleWriteError(
        error.code, error.message, current=current.model_dump(mode="json")
    )
