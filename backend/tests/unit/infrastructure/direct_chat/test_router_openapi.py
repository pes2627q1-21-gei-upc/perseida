from app.main import create_app


def test_marking_a_conversation_read_documents_the_unreadable_body_400() -> None:
    # The body is JSON: one that cannot be decoded answers 400 (HTTP_400), like the other
    # direct-chat route with a body. Schemathesis found it undocumented in the CI.
    paths = create_app().openapi()["paths"]
    responses = paths["/api/direct-conversations/{conversation_id}/read"]["post"][
        "responses"
    ]

    assert "400" in responses
