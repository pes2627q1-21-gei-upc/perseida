"""Let the moderation queue take the 24-hour stories (TG-68, task TG-839).

The downgrade first removes the queued stories, which the old CHECK would reject.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "fb3bfbf37a59"
down_revision: str | None = "a7c41e9b3d52"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CHECK = "ck_moderation_queue_content_type"
TABLE = "moderation_queue"


def upgrade() -> None:
    op.drop_constraint(op.f(CHECK), TABLE, type_="check")
    op.create_check_constraint(
        op.f(CHECK),
        TABLE,
        "content_type IN ('chat_message', 'direct_message', 'post', 'story')",
    )


def downgrade() -> None:
    op.execute("DELETE FROM moderation_queue WHERE content_type = 'story'")
    op.drop_constraint(op.f(CHECK), TABLE, type_="check")
    op.create_check_constraint(
        op.f(CHECK), TABLE, "content_type IN ('chat_message', 'direct_message', 'post')"
    )
