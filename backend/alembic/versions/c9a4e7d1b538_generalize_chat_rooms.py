"""Generalise the chat rooms to outings (TG-668).

``event_chat_rooms`` becomes ``chat_rooms``: ``event_id`` turns nullable and
``outing_id`` is added, with a CHECK that exactly one of them is set. The rows
and the messages that hang from them are kept as they are. The downgrade drops
the rooms of outings (their messages go by the cascade).
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c9a4e7d1b538"
down_revision: str | None = "b7d3f1a9c205"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD = "event_chat_rooms"
_NEW = "chat_rooms"
_MESSAGE_FK_OLD = "fk_chat_messages_room_id_event_chat_rooms"
_MESSAGE_FK_NEW = "fk_chat_messages_room_id_chat_rooms"
# Constraints of the table that are only renamed (literal statements: the
# migrations build no SQL from strings).
_RENAME_UP = (
    "ALTER TABLE chat_rooms RENAME CONSTRAINT pk_event_chat_rooms TO pk_chat_rooms",
    "ALTER TABLE chat_rooms RENAME CONSTRAINT uq_event_chat_rooms_event_id"
    " TO uq_chat_rooms_event_id",
    "ALTER TABLE chat_rooms RENAME CONSTRAINT"
    " fk_event_chat_rooms_event_id_astronomical_events"
    " TO fk_chat_rooms_event_id_astronomical_events",
)
_RENAME_DOWN = (
    "ALTER TABLE chat_rooms RENAME CONSTRAINT pk_chat_rooms TO pk_event_chat_rooms",
    "ALTER TABLE chat_rooms RENAME CONSTRAINT uq_chat_rooms_event_id"
    " TO uq_event_chat_rooms_event_id",
    "ALTER TABLE chat_rooms RENAME CONSTRAINT"
    " fk_chat_rooms_event_id_astronomical_events"
    " TO fk_event_chat_rooms_event_id_astronomical_events",
)


def _message_fk(name: str, table: str) -> None:
    op.create_foreign_key(
        op.f(name), "chat_messages", table, ["room_id"], ["id"], ondelete="CASCADE"
    )


def upgrade() -> None:
    op.drop_constraint(_MESSAGE_FK_OLD, "chat_messages", type_="foreignkey")
    op.rename_table(_OLD, _NEW)
    for statement in _RENAME_UP:
        op.execute(statement)
    op.alter_column(_NEW, "event_id", existing_type=sa.Uuid(), nullable=True)
    op.add_column(_NEW, sa.Column("outing_id", sa.Uuid(), nullable=True))
    op.create_unique_constraint(op.f("uq_chat_rooms_outing_id"), _NEW, ["outing_id"])
    op.create_foreign_key(
        op.f("fk_chat_rooms_outing_id_outings"),
        _NEW,
        "outings",
        ["outing_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_check_constraint(
        op.f("ck_chat_rooms_exactly_one_target"),
        _NEW,
        "(event_id IS NOT NULL) <> (outing_id IS NOT NULL)",
    )
    _message_fk(_MESSAGE_FK_NEW, _NEW)


def downgrade() -> None:
    # Rooms of outings have no place in the old schema; their messages go with them.
    # Before the foreign key of the messages is dropped, so that its ON DELETE
    # CASCADE removes them: without it they would stay orphaned and the key could
    # not be created again.
    op.execute("DELETE FROM chat_rooms WHERE outing_id IS NOT NULL")
    op.drop_constraint(_MESSAGE_FK_NEW, "chat_messages", type_="foreignkey")
    op.drop_constraint(op.f("ck_chat_rooms_exactly_one_target"), _NEW, type_="check")
    op.drop_constraint("fk_chat_rooms_outing_id_outings", _NEW, type_="foreignkey")
    op.drop_constraint("uq_chat_rooms_outing_id", _NEW, type_="unique")
    op.drop_column(_NEW, "outing_id")
    for statement in _RENAME_DOWN:
        op.execute(statement)
    op.rename_table(_NEW, _OLD)
    # After the rename, so that PostgreSQL names the NOT NULL after the old table.
    op.alter_column(_OLD, "event_id", existing_type=sa.Uuid(), nullable=False)
    _message_fk(_MESSAGE_FK_OLD, _OLD)
