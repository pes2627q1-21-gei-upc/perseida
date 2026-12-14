"""The author hears the verdict of her content over the WebSocket (TG-81, 6/8, #712).

When the moderation worker of the app resolves a content, its author receives on
each of her open sockets the frame ``moderation.status`` (``{content_type,
content_id, moderation_status}``), through her internal channel ``direct-user``:
the frame reaches her wherever she is, and nobody else receives it.

The app runs with its real lifespan, PostgreSQL and Redis, with the harness of
``test_chat_ws.py``: the worker of the lifespan only takes a step on
``Harness.moderate()``. Moderation is off (``MODERATION_ENABLED`` false, the
default), so each step approves. The sockets are opened here, not with
``Harness.connect``, so that every frame they get is seen.
"""

# Fixtures imported from the sibling module are used as arguments by name.
# ruff: noqa: F811

from contextlib import ExitStack
from typing import Any

from starlette.testclient import WebSocketTestSession

from tests.integration.chat.test_chat_ws import (  # noqa: F401
    URL,
    Harness,
    _environment,
    _preexisting_data_is_kept,
    _schema_at_head,
    harness,
    proxy,
    receive_within,
    room_of,
    stepped,
)


def _connect(harness: Harness, name: str, stack: ExitStack) -> WebSocketTestSession:
    """A socket of ``name`` that receives every frame as it comes."""
    ws = stack.enter_context(harness.client.websocket_connect(URL))
    ws.send_json({"type": "auth", "token": harness.tokens[name]})
    assert ws.receive_json() == {"type": "auth", "payload": {}}
    return ws


def _frames(ws: WebSocketTestSession, count: int) -> dict[str, dict[str, Any]]:
    """The next ``count`` frames of ``ws``, by type (their order is not fixed:
    they come from different channels)."""
    frames: dict[str, dict[str, Any]] = {}
    for _ in range(count):
        frame = receive_within(ws)
        assert frame["type"] not in frames, f"two frames {frame['type']}"
        frames[frame["type"]] = frame
    return frames


def test_tg81_status_the_author_hears_the_verdict_and_the_other_does_not(
    harness: Harness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    event_id = harness.event("ana", "bob")
    room = room_of(event_id)
    with ExitStack() as stack:
        author = _connect(harness, "ana", stack)
        other = _connect(harness, "bob", stack)
        harness.join(author, room)
        harness.join(other, room)
        ack = harness.send(author, room, {"text": "Pluja d'estels"}, "m1")
        assert ack["payload"]["moderation_status"] == "pending"

        harness.moderate()  # one step of the worker of the app: it approves it

        # the author: the broadcast of her message, the activity of the room (TG-865)
        # and the verdict, once each
        frames = _frames(author, 3)
        assert set(frames) == {"message", "chat.activity", "moderation.status"}
        verdict = frames["moderation.status"]
        assert {key: value for key, value in verdict.items() if value is not None} == {
            "type": "moderation.status",
            "payload": {
                "content_type": "chat_message",
                "content_id": ack["payload"]["id"],
                "moderation_status": "approved",
            },
        }
        # the other person: the same but never the verdict of another
        assert set(_frames(other, 2)) == {"message", "chat.activity"}
        harness.assert_alive(other)
        harness.assert_alive(author)


def test_tg865_a_member_out_of_the_room_hears_its_activity_and_nobody_else_does(
    harness: Harness,
) -> None:
    """The chat list is not in any room: the private channel tells it."""
    for name in ("ana", "bob", "eve"):
        harness.login(name)
    event_id = harness.event("ana", "bob")
    room = room_of(event_id)
    with ExitStack() as stack:
        author = _connect(harness, "ana", stack)
        member = _connect(harness, "bob", stack)
        outsider = _connect(harness, "eve", stack)
        harness.join(author, room)
        harness.send(author, room, {"text": "Pluja d'estels"}, "m1")

        harness.moderate()

        assert receive_within(member) == {
            "type": "chat.activity",
            "payload": {"room": room},
        }
        harness.assert_alive(member)
        harness.assert_alive(outsider)
