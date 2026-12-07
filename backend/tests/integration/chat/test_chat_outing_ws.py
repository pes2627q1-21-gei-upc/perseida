"""Chat of an outing over the WebSocket ``/api/ws``, PostgreSQL and Redis for real
(TG-668, PR 4).

Same harness as ``test_chat_ws`` (real lifespan, fake Google, TCP proxy to Redis),
extended with outings. Contract fixed here, with the same protocol as the event
(ADR-0030; room ``chat:outing:<outing_id>``):

* The participants of an outing talk in real time: the sender gets the ack with
  the id and ``sent_at``; once the moderation worker approves the message (TG-81,
  #711; ``Harness.moderate()``) every socket of the room, the sender's too,
  receives the frame ``message`` (payload = the DTO, no ``client_message_id``).
* Who is not a participant cannot join (``FORBIDDEN``) nor send (``FORBIDDEN``).
* The rate limit (per user, shared with the events), idempotency of
  ``client_message_id``, validation errors and ``PUBSUB_UNAVAILABLE`` behave as in
  the event room; the history over REST shows what was sent.
* Leaving the outing (REST ``DELETE /api/outings/{id}/participation``) expels the
  open sockets of the user from the room right away: a frame ``unsubscribe`` for
  that room, no more messages, the others keep talking and the socket lives.
"""

# Fixtures imported from the sibling module are used as arguments by name.
# ruff: noqa: F811

import uuid
from collections.abc import Iterator
from contextlib import ExitStack
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import bindparam, text

from app.main import create_app
from tests.integration.chat.test_chat_ws import (  # noqa: F401
    MESSAGE_KEYS,
    RATE_LIMIT_MESSAGES,
    Harness,
    SteppedWorker,
    _environment,
    _preexisting_data_is_kept,
    _schema_at_head,
    assert_error,
    proxy,
    receive_within,
    sql,
    stepped,
)
from tests.integration.test_websocket_redis import TcpProxy

INSERT_OUTING = text(
    "INSERT INTO outings (id, author_id, title, description, starts_at, ends_at,"
    " latitude, longitude) VALUES (:id, :author_id, 'Perseides al Montsec', '',"
    " :starts_at, :ends_at, 42.0517, 0.7296)"
)
INSERT_PARTICIPANT = text(
    "INSERT INTO outing_participants (outing_id, user_id) VALUES (:outing, :user)"
)
DELETE_OUTINGS = text("DELETE FROM outings WHERE id IN :ids").bindparams(
    bindparam("ids", expanding=True)
)


class OutingHarness(Harness):
    """``Harness`` that can also seed outings and clean them up."""

    def __init__(
        self, client: TestClient, proxy: TcpProxy, stepped: SteppedWorker | None
    ) -> None:
        super().__init__(client, proxy, stepped)
        self.outings: list[uuid.UUID] = []

    def outing(self, author: str, *participants: str) -> uuid.UUID:
        """A new outing of ``author`` (a participant, as when created through the
        API) with the given (logged in) users as participants too."""
        outing_id = uuid.uuid7()
        starts_at = datetime.now(UTC) + timedelta(days=1)
        sql(
            INSERT_OUTING,
            {
                "id": outing_id,
                "author_id": self.users[author],
                "starts_at": starts_at,
                "ends_at": starts_at + timedelta(hours=3),
            },
        )
        self.outings.append(outing_id)
        for name in (author, *participants):
            sql(INSERT_PARTICIPANT, {"outing": outing_id, "user": self.users[name]})
        return outing_id

    def outing_history(
        self, name: str, outing_id: uuid.UUID
    ) -> list[dict[str, object]]:
        response = self.client.get(
            f"/api/outings/{outing_id}/chat/messages",
            headers={"Authorization": f"Bearer {self.tokens[name]}"},
        )
        assert response.status_code == 200
        messages: list[dict[str, object]] = response.json()["messages"]
        return messages

    def leave(self, name: str, outing_id: uuid.UUID) -> None:
        response = self.client.delete(
            f"/api/outings/{outing_id}/participation",
            headers={"Authorization": f"Bearer {self.tokens[name]}"},
        )
        assert response.status_code == 204

    def cleanup(self) -> None:
        # outings.author_id is RESTRICT: they go before the users; their rooms,
        # participants and messages cascade
        if self.outings:
            sql(DELETE_OUTINGS, {"ids": self.outings})
        super().cleanup()


@pytest.fixture
def harness(
    proxy: TcpProxy,  # noqa: F811
    stepped: SteppedWorker | None,  # noqa: F811
) -> Iterator[OutingHarness]:
    with TestClient(create_app()) as client:
        env = OutingHarness(client, proxy, stepped)
        try:
            yield env
        finally:
            env.cleanup()


def room_of(outing_id: uuid.UUID) -> str:
    return f"chat:outing:{outing_id}"


# --- messages between the participants -----------------------------------------


def test_tg668_w1_a_message_reaches_the_other_participant_and_the_sender_gets_an_ack(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        listener = harness.connect("bob", stack)
        harness.join(sender, room)
        harness.join(listener, room)

        ack = harness.send(sender, room, {"text": "Hola, sortida!"}, "m1")
        harness.assert_alive(listener)  # TG-81 (#711): pending, not broadcast yet
        harness.moderate()
        received = receive_within(listener)

        assert received["type"] == "message"
        assert received["room"] == room
        dto = received["payload"]
        assert set(dto) == MESSAGE_KEYS
        assert dto["text"] == "Hola, sortida!"
        assert dto["author"]["id"] == str(harness.users["ana"])
        assert uuid.UUID(dto["id"]).version == 7
        assert ack["type"] == "message"
        assert ack["id"] == "m1"
        assert ack["room"] == room
        assert ack["payload"] == {
            "id": dto["id"],
            "sent_at": dto["sent_at"],
            "moderation_status": "pending",
        }
        # TG-81 (#711): the worker's broadcast has no origin: the sender gets it too
        assert receive_within(sender) == received
        harness.assert_alive(sender)  # once
        harness.assert_alive(listener)  # and no duplicate


def test_tg668_w2_the_message_goes_only_to_the_room_of_that_outing(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    harness.login("eva")
    outing_id = harness.outing("ana", "bob")
    other_outing = harness.outing("eva")
    event_id = harness.event("eva")
    room = room_of(outing_id)
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        listener = harness.connect("bob", stack)
        elsewhere = harness.connect("eva", stack)
        harness.join(sender, room)
        harness.join(listener, room)
        harness.join(elsewhere, room_of(other_outing))
        harness.join(elsewhere, f"chat:event:{event_id}")

        harness.send(sender, room, {"text": "nomes per a la sortida"}, "m1")
        harness.moderate()

        assert receive_within(listener)["payload"]["text"] == "nomes per a la sortida"
        harness.assert_alive(elsewhere)  # a message for it would have arrived first


def test_tg668_w3_a_message_sent_over_the_websocket_appears_in_the_rest_history(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        harness.join(sender, room)

        ack = harness.send(sender, room, {"text": "per a l'historic"}, "m1")
        harness.moderate()  # TG-81 (#711): bob reads it once approved

        stored = harness.outing_history("bob", outing_id)  # bob was not connected
        assert [m["id"] for m in stored] == [ack["payload"]["id"]]
        assert stored[0]["text"] == "per a l'historic"
        assert stored[0]["sent_at"] == ack["payload"]["sent_at"]


# --- permissions ---------------------------------------------------------------


def test_tg668_w4_joining_the_room_without_participating_is_forbidden(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("mallory")
    outing_id = harness.outing("ana")
    room = room_of(outing_id)
    with ExitStack() as stack:
        intruder = harness.connect("mallory", stack)

        intruder.send_json({"type": "subscribe", "room": room, "id": "s1"})

        assert_error(intruder.receive_json(), "FORBIDDEN", "s1", room)
        harness.assert_alive(intruder)


def test_tg668_w5_a_forbidden_client_gets_no_messages_nor_can_it_send(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    harness.login("mallory")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        listener = harness.connect("bob", stack)
        intruder = harness.connect("mallory", stack)
        harness.join(sender, room)
        harness.join(listener, room)
        intruder.send_json({"type": "subscribe", "room": room, "id": "s1"})
        assert_error(intruder.receive_json(), "FORBIDDEN", "s1", room)

        harness.send(sender, room, {"text": "privat"}, "m1")
        refused = harness.send(intruder, room, {"text": "intrus"}, "m2")
        harness.moderate()

        assert receive_within(listener)["payload"]["text"] == "privat"
        assert_error(refused, "FORBIDDEN", "m2", room)
        assert [m["text"] for m in harness.outing_history("ana", outing_id)] == [
            "privat"
        ]


def test_tg668_w6_joining_the_room_of_an_unknown_outing_is_outing_not_found(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    room = room_of(uuid4())
    with ExitStack() as stack:
        ws = harness.connect("ana", stack)

        ws.send_json({"type": "subscribe", "room": room, "id": "s1"})

        assert_error(ws.receive_json(), "OUTING_NOT_FOUND", "s1", room)
        harness.assert_alive(ws)


def test_tg668_w7_a_participant_who_did_not_join_the_room_is_not_subscribed(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        listener = harness.connect("bob", stack)
        sender = harness.connect("ana", stack)  # participant, but did not join
        harness.join(listener, room)

        reply = harness.send(sender, room, {"text": "hola"}, "m1")

        assert_error(reply, "NOT_SUBSCRIBED", "m1", room)
        harness.assert_alive(listener)  # nothing was delivered


# --- same rules as the event ---------------------------------------------------


def test_tg668_w8_the_eleventh_message_in_the_window_is_rate_limited(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        listener = harness.connect("bob", stack)
        harness.join(sender, room)
        harness.join(listener, room)

        for index in range(RATE_LIMIT_MESSAGES):
            ack = harness.send(sender, room, {"text": f"m{index}"}, f"m{index}")
            assert ack["type"] == "message"
        limited = harness.send(sender, room, {"text": "una de massa"}, "m10")

        assert_error(limited, "RATE_LIMITED", "m10", room)
        harness.assert_alive(sender)
        # TG-81 (#711): broadcast when approved, in the order they were sent
        harness.moderate()
        for index in range(RATE_LIMIT_MESSAGES):
            assert receive_within(listener)["payload"]["text"] == f"m{index}"
        harness.assert_alive(listener)
        assert len(harness.outing_history("ana", outing_id)) == RATE_LIMIT_MESSAGES


@pytest.mark.parametrize(
    ("body", "code"),
    [
        ("   ", "CHAT_MESSAGE_EMPTY"),
        ("x" * 1001, "CHAT_MESSAGE_TOO_LONG"),
    ],
    ids=["blank", "too-long"],
)
def test_tg668_w9_an_empty_or_too_long_text_gets_the_domain_code(
    harness: OutingHarness, body: str, code: str
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        listener = harness.connect("bob", stack)
        harness.join(sender, room)
        harness.join(listener, room)

        reply = harness.send(sender, room, {"text": body}, "m1")

        assert_error(reply, code, "m1", room)
        harness.assert_alive(sender)
        harness.assert_alive(listener)
        assert harness.outing_history("ana", outing_id) == []


def test_tg668_w10_an_identical_retry_gets_the_same_ack_and_is_stored_once(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    key = str(uuid4())
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        listener = harness.connect("bob", stack)
        harness.join(sender, room)
        harness.join(listener, room)

        first = harness.send(
            sender, room, {"text": "Hola", "client_message_id": key}, "m1"
        )
        pending = harness.send(
            sender, room, {"text": " Hola ", "client_message_id": key}, "m2"
        )
        assert pending["payload"] == first["payload"]
        harness.assert_alive(listener)  # TG-81 (#711): pending, not published
        harness.moderate()
        original = receive_within(listener)
        assert receive_within(sender) == original
        # approved and never marked as published: the retry is published again
        retry = harness.send(
            sender, room, {"text": " Hola ", "client_message_id": key}, "m3"
        )
        assert receive_within(listener)["payload"] == original["payload"]
        again = harness.send(
            sender, room, {"text": "Hola", "client_message_id": key}, "m4"
        )

        assert retry["id"] == "m3"
        # TG-81 (#712): the retries ack the real status, approved by now
        assert (
            retry["payload"]
            == again["payload"]
            == {
                **first["payload"],
                "moderation_status": "approved",
            }
        )
        harness.assert_alive(listener)  # in the cooldown it is not published again
        assert [m["id"] for m in harness.outing_history("ana", outing_id)] == [
            first["payload"]["id"]
        ]


def test_tg668_w11_the_key_used_in_an_event_room_conflicts_in_the_outing_room(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    outing_id = harness.outing("ana")
    event_id = harness.event("ana")
    key = str(uuid4())
    with ExitStack() as stack:
        ws = harness.connect("ana", stack)
        harness.join(ws, f"chat:event:{event_id}")
        harness.join(ws, room_of(outing_id))
        first = harness.send(
            ws,
            f"chat:event:{event_id}",
            {"text": "Hola", "client_message_id": key},
            "m1",
        )
        assert first["type"] == "message"

        clash = harness.send(
            ws, room_of(outing_id), {"text": "Hola", "client_message_id": key}, "m2"
        )

        assert_error(clash, "CHAT_IDEMPOTENCY_CONFLICT", "m2", room_of(outing_id))


def test_tg668_w12_with_pubsub_down_the_error_is_controlled_and_the_message_is_stored(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        listener = harness.connect("bob", stack)
        harness.join(sender, room)
        harness.join(listener, room)

        key = str(uuid4())
        harness.proxy.drop_publish = True
        # TG-81 (#711): not published at send: acked and stored, pending
        reply = harness.send(
            sender, room, {"text": "es desa igualment", "client_message_id": key}, "m1"
        )

        assert reply["type"] == "message"
        harness.assert_alive(sender)
        harness.assert_alive(listener)
        harness.proxy.drop_publish = False
        harness.moderate()
        assert receive_within(listener)["payload"]["text"] == "es desa igualment"
        assert receive_within(sender)["payload"]["text"] == "es desa igualment"
        # the retry of the approved message is republished: that publish fails
        harness.proxy.drop_publish = True
        retry = harness.send(
            sender, room, {"text": "es desa igualment", "client_message_id": key}, "m2"
        )
        assert_error(retry, "PUBSUB_UNAVAILABLE", "m2", room)
        harness.assert_alive(sender)
        harness.proxy.drop_publish = False
        assert [m["text"] for m in harness.outing_history("ana", outing_id)] == [
            "es desa igualment"
        ]


# --- leaving the outing ----------------------------------------------------------


def test_tg668_w13_leaving_the_outing_drops_the_room_of_the_open_sockets(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    harness.login("carol")
    outing_id = harness.outing("ana", "bob", "carol")
    other_outing = harness.outing("bob")
    event_id = harness.event("carol")
    room, other_room = room_of(outing_id), room_of(other_outing)
    with ExitStack() as stack:
        leaver = harness.connect("carol", stack)
        sender = harness.connect("ana", stack)
        stayer = harness.connect("bob", stack)
        for ws in (leaver, sender, stayer):
            harness.join(ws, room)
        harness.join(stayer, other_room)
        harness.join(leaver, f"chat:event:{event_id}")
        sent = harness.send(sender, room, {"text": "abans"}, "m1")
        assert sent["type"] == "message"
        harness.moderate()
        assert receive_within(leaver)["payload"]["text"] == "abans"
        assert receive_within(stayer)["payload"]["text"] == "abans"
        assert receive_within(sender)["payload"]["text"] == "abans"  # no origin

        harness.leave("carol", outing_id)

        assert leaver.receive_json() == {
            "type": "unsubscribe",
            "room": room,
            "payload": {},
        }
        harness.send(sender, room, {"text": "despres"}, "m2")
        harness.moderate()
        assert receive_within(stayer)["payload"]["text"] == "despres"  # others: yes
        harness.assert_alive(leaver)  # the socket lives and got nothing else
        refused = harness.send(leaver, room, {"text": "intrus"}, "m3")
        assert_error(refused, "FORBIDDEN", "m3", room)
        # her room of the event is untouched
        kept = harness.send(
            leaver, f"chat:event:{event_id}", {"text": "segueixo"}, "m4"
        )
        assert kept["type"] == "message"
        assert [m["text"] for m in harness.outing_history("ana", outing_id)] == [
            "despres",
            "abans",
        ]


def test_tg668_w14_a_user_who_left_and_joins_again_can_talk_again(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        ws = harness.connect("bob", stack)
        harness.join(ws, room)
        harness.leave("bob", outing_id)
        assert ws.receive_json()["type"] == "unsubscribe"

        response = harness.client.put(
            f"/api/outings/{outing_id}/participation",
            headers={"Authorization": f"Bearer {harness.tokens['bob']}"},
        )
        assert response.status_code == 201
        harness.join(ws, room)
        ack = harness.send(ws, room, {"text": "tornat"}, "m1")

        assert ack["type"] == "message"


# --- TG-81 (#712): the moderation status in the ack and in the broadcast ----------


def test_tg81_ws_the_outing_ack_is_pending_and_the_broadcast_is_approved(
    harness: OutingHarness,
) -> None:
    harness.login("ana")
    harness.login("bob")
    outing_id = harness.outing("ana", "bob")
    room = room_of(outing_id)
    with ExitStack() as stack:
        sender = harness.connect("ana", stack)
        listener = harness.connect("bob", stack)
        harness.join(sender, room)
        harness.join(listener, room)

        ack = harness.send(sender, room, {"text": "Estat de sortida"}, "m1")
        assert ack["type"] == "message"
        assert ack["payload"]["moderation_status"] == "pending"

        harness.moderate()
        received = receive_within(listener)
        assert received["payload"]["id"] == ack["payload"]["id"]
        assert received["payload"]["moderation_status"] == "approved"
        assert receive_within(sender) == received
