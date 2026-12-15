"""Add the optional photo of the chat messages (TG-949, ADR-0053).

A message has a text or a photo, so the CHECK that asked for a text now also lets a
message with a photo and an empty text through.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a949c3d5e7f1"
down_revision: str | None = "f8b4e2a1c9d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLES = (
    ("chat_messages", "text_length"),
    ("direct_messages", "text_not_empty"),
)
# Literal statements: the SQL safety test forbids building SQL from strings.
# A message that was only a photo gets this marker so the old CHECK holds.
_MARK_PHOTO_ONLY = {
    "chat_messages": (
        "UPDATE chat_messages SET text = '[foto]' WHERE length(text) < 1"
    ),
    "direct_messages": (
        "UPDATE direct_messages SET text = '[foto]' WHERE length(text) < 1"
    ),
}


def upgrade() -> None:
    for table, check in _TABLES:
        op.add_column(table, sa.Column("image_path", sa.String(255), nullable=True))
        op.drop_constraint(op.f(f"ck_{table}_{check}"), table, type_="check")
        op.create_check_constraint(
            check, table, "length(text) >= 1 OR image_path IS NOT NULL"
        )


def downgrade() -> None:
    # The files stay on the media volume. A message that was only a photo has no
    # text to keep, so it is removed to restore the old CHECK.
    for table, check in _TABLES:
        op.execute(_MARK_PHOTO_ONLY[table])
        op.drop_constraint(op.f(f"ck_{table}_{check}"), table, type_="check")
        op.create_check_constraint(check, table, "length(text) >= 1")
        op.drop_column(table, "image_path")
