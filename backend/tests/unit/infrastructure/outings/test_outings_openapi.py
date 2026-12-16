"""OpenAPI contract of the paginated GET /api/outings (TG-644)."""

from typing import Any

from app.main import create_app


def _list_operation() -> dict[str, Any]:
    operation: dict[str, Any] = create_app().openapi()["paths"]["/api/outings"]["get"]
    return operation


def test_list_outings_answers_an_outing_page() -> None:
    schema = _list_operation()["responses"]["200"]["content"]["application/json"][
        "schema"
    ]

    assert schema == {"$ref": "#/components/schemas/OutingPageResponse"}


def test_outing_page_has_the_outings_and_a_nullable_next_cursor() -> None:
    page = create_app().openapi()["components"]["schemas"]["OutingPageResponse"]

    assert set(page["required"]) == {"outings", "next_cursor"}
    assert page["properties"]["outings"]["items"] == {
        "$ref": "#/components/schemas/OutingResponse"
    }
    assert {"type": "null"} in page["properties"]["next_cursor"]["anyOf"]


def test_list_outings_documents_limit_and_cursor() -> None:
    params = {p["name"]: p for p in _list_operation()["parameters"]}

    limit = params["limit"]["schema"]
    assert (limit["default"], limit["minimum"], limit["maximum"]) == (20, 1, 50)
    assert "cursor" in params
    assert params["cursor"]["required"] is False
