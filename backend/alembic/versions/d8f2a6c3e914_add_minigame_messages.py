"""Minigame messages in the direct chat: kind and minigame_challenge_id (TG-97).

Every existing message is a text one (``kind = 'text'``, no challenge). The
downgrade deletes the minigame messages first (they cannot exist without their
kind), then drops the two columns.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d8f2a6c3e914"
down_revision: str | None = "fb3bfbf37a59"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "direct_messages",
        sa.Column(
            "kind",
            sa.String(length=30),
            server_default=sa.text("'text'"),
            nullable=False,
        ),
    )
    op.add_column(
        "direct_messages", sa.Column("minigame_challenge_id", sa.Uuid(), nullable=True)
    )
    op.create_check_constraint(
        op.f("ck_direct_messages_kind"),
        "direct_messages",
        "kind IN ('text', 'minigame_challenge', 'minigame_result')",
    )
    op.create_check_constraint(
        op.f("ck_direct_messages_minigame_challenge"),
        "direct_messages",
        "(kind = 'text') = (minigame_challenge_id IS NULL)",
    )
    op.create_index(
        "ix_direct_messages_minigame",
        "direct_messages",
        ["minigame_challenge_id", "kind"],
        unique=True,
        postgresql_where=sa.text("kind <> 'text'"),
    )


def downgrade() -> None:
    # Their outbox rows go first (they point to the messages).
    op.execute(
        "DELETE FROM direct_message_outbox WHERE message_id IN"
        " (SELECT id FROM direct_messages WHERE kind <> 'text')"
    )
    op.execute("DELETE FROM direct_messages WHERE kind <> 'text'")
    op.drop_index("ix_direct_messages_minigame", table_name="direct_messages")
    op.drop_constraint(
        op.f("ck_direct_messages_minigame_challenge"), "direct_messages", type_="check"
    )
    op.drop_constraint(
        op.f("ck_direct_messages_kind"), "direct_messages", type_="check"
    )
    op.drop_column("direct_messages", "minigame_challenge_id")
    op.drop_column("direct_messages", "kind")
