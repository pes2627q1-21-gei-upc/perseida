"""Add the moderation state and the moderation queue (TG-81, ADR-0023).

``chat_messages``, ``direct_messages`` and ``posts`` gain ``moderation_status``
(VARCHAR + CHECK, never a PostgreSQL ENUM). The rows that exist before the
migration were published before moderation existed, so they stay ``approved``;
the definitive default is ``pending``. ``posts`` also gain ``version`` and the
pending revision of an edit (text and status, only while the post is approved).

``moderation_queue`` is generic (no foreign keys, no text): one row per
``(content_type, content_id, version)`` waiting to be moderated. The downgrade
drops the queue and the columns, and the moderation state in them: upgrading again
leaves every row ``approved`` (including the content that was pending or in review)
and without pending revisions. It is meant for development and rollbacks, not to be
undone in production.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a3f1c9d2b845"
down_revision: str | None = "f3c6a9d2e481"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CONTENT_TABLES = ("chat_messages", "direct_messages", "posts")
STATUS_CHECK = "moderation_status IN ('pending', 'approved', 'in_review')"
POST_CHECKS: tuple[tuple[str, str], ...] = (
    ("post_version_positive", "version >= 1"),
    (
        "post_pending_revision_pair",
        "(pending_revision_text IS NULL) = (pending_revision_status IS NULL)",
    ),
    (
        "post_pending_revision_status",
        "pending_revision_status IN ('pending', 'in_review')",
    ),
    (
        "post_pending_revision_needs_approved",
        "pending_revision_text IS NULL OR moderation_status = 'approved'",
    ),
    (
        "post_pending_revision_text_length",
        "length(pending_revision_text) BETWEEN 1 AND 1000",
    ),
)


def upgrade() -> None:
    for table in CONTENT_TABLES:
        # Existing rows become approved; new rows are pending.
        op.add_column(
            table,
            sa.Column(
                "moderation_status",
                sa.String(16),
                nullable=False,
                server_default=sa.text("'approved'"),
            ),
        )
        op.alter_column(table, "moderation_status", server_default=sa.text("'pending'"))
        op.create_check_constraint(
            op.f(f"ck_{table}_moderation_status"), table, STATUS_CHECK
        )
    op.add_column(
        "posts",
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
    )
    op.add_column(
        "posts", sa.Column("pending_revision_text", sa.String(1000), nullable=True)
    )
    op.add_column(
        "posts", sa.Column("pending_revision_status", sa.String(16), nullable=True)
    )
    for name, condition in POST_CHECKS:
        op.create_check_constraint(op.f(f"ck_posts_{name}"), "posts", condition)

    op.create_table(
        "moderation_queue",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("content_type", sa.String(32), nullable=False),
        sa.Column("content_id", sa.Uuid(), nullable=False),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column(
            "next_attempt_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "content_type IN ('chat_message', 'direct_message', 'post')",
            name=op.f("ck_moderation_queue_content_type"),
        ),
        sa.CheckConstraint("version >= 1", name=op.f("ck_moderation_queue_version")),
        sa.CheckConstraint("attempts >= 0", name=op.f("ck_moderation_queue_attempts")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_moderation_queue")),
        sa.UniqueConstraint(
            "content_type",
            "content_id",
            "version",
            name="uq_moderation_queue_content_type_content_id_version",
        ),
    )
    # No extra index: the queue is read as WHERE next_attempt_at <= now() ORDER BY
    # id LIMIT 1, which the primary key serves (an index starting with
    # next_attempt_at would not return the rows in that order).


def downgrade() -> None:
    op.drop_table("moderation_queue")
    for name, _ in reversed(POST_CHECKS):
        op.drop_constraint(op.f(f"ck_posts_{name}"), "posts", type_="check")
    op.drop_column("posts", "pending_revision_status")
    op.drop_column("posts", "pending_revision_text")
    op.drop_column("posts", "version")
    for table in reversed(CONTENT_TABLES):
        op.drop_constraint(op.f(f"ck_{table}_moderation_status"), table, type_="check")
        op.drop_column(table, "moderation_status")
