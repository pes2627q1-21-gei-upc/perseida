"""OpenAPI contract of last-write-wins and client_id on /api/outings (TG-66,
tasca 787)."""

from typing import Any

import pytest

from app.main import create_app


def _operation(path: str, method: str) -> dict[str, Any]:
    operation: dict[str, Any] = create_app().openapi()["paths"][path][method]
    return operation


@pytest.mark.parametrize("method", ["patch", "delete"])
def test_tg66_the_stale_write_conflict_is_documented(method: str) -> None:
    responses = _operation("/api/outings/{outing_id}", method)["responses"]

    assert set(responses["409"]["content"]) == {"application/problem+json"}
    assert "STALE_WRITE" in responses["409"]["description"]


def test_tg66_the_client_updated_at_of_delete_is_an_optional_query_parameter() -> None:
    operation = _operation("/api/outings/{outing_id}", "delete")

    parameters = {p["name"]: p for p in operation["parameters"]}
    assert parameters["client_updated_at"]["in"] == "query"
    assert parameters["client_updated_at"]["required"] is False


@pytest.mark.parametrize(
    ("schema", "field"),
    [("OutingUpdate", "client_updated_at"), ("OutingCreate", "client_id")],
)
def test_tg66_the_new_body_fields_are_optional(schema: str, field: str) -> None:
    component = create_app().openapi()["components"]["schemas"][schema]

    assert field in component["properties"]
    assert field not in component.get("required", [])
