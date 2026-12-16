"""OpenAPI of the per-user report limit (TG-786)."""

from app.main import create_app


def test_tg786_the_report_limit_is_documented_with_retry_after() -> None:
    responses = create_app().openapi()["paths"]["/api/reports"]["post"]["responses"]

    too_many = responses["429"]
    assert set(too_many["content"]) == {"application/problem+json"}
    assert "Retry-After" in too_many["headers"]
    assert "REPORTS_WRITE_RATE_LIMIT" in too_many["description"]
