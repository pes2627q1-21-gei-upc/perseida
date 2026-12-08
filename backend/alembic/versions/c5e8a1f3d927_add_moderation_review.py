"""Add the rejected state and the human review of moderation (TG-812).

The moderation status of ``chat_messages``, ``direct_messages`` and ``posts`` and
the status of the pending revision of a post admit ``rejected``.

``moderation_review`` holds one row per ``(content_type, content_id, version)``
sent to review, open while ``decision`` is NULL: the decision and its date go
together (``resolved_at`` is NULL exactly when ``decision`` is) and the version
starts at 1, as in the queue. Like ``moderation_queue`` it has no
foreign key to the content; only ``resolved_by`` points at ``users``. The content
already ``in_review`` enters it with no category: a message with its version 1 and
``sent_at``, a post (or its revision in review) with the current version of the post
and its ``created_at``.

The downgrade drops the table and turns ``rejected`` back into ``in_review`` (still
hidden) before restoring the previous checks.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c5e8a1f3d927"
down_revision: str | None = "a3f1c9d2b845"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CONTENT_TABLES = ("chat_messages", "direct_messages", "posts")
STATUS_CHECK = "moderation_status IN ('pending', 'approved', 'in_review', 'rejected')"
PREVIOUS_STATUS_CHECK = "moderation_status IN ('pending', 'approved', 'in_review')"
REVISION_CHECK = "pending_revision_status IN ('pending', 'in_review', 'rejected')"
PREVIOUS_REVISION_CHECK = "pending_revision_status IN ('pending', 'in_review')"

BACKFILL = (
    "INSERT INTO moderation_review (content_type, content_id, version, flagged_at)"
    " SELECT 'chat_message', id, 1, sent_at FROM chat_messages"
    " WHERE moderation_status = 'in_review'"
    " UNION ALL SELECT 'direct_message', id, 1, sent_at FROM direct_messages"
    " WHERE moderation_status = 'in_review'"
    " UNION ALL SELECT 'post', id, version, created_at FROM posts"
    " WHERE moderation_status = 'in_review' OR pending_revision_status = 'in_review'"
)

# Literal statements per table: no SQL is built from strings.
UNREJECT = (
    "UPDATE chat_messages SET moderation_status = 'in_review'"
    " WHERE moderation_status = 'rejected'",
    "UPDATE direct_messages SET moderation_status = 'in_review'"
    " WHERE moderation_status = 'rejected'",
    "UPDATE posts SET moderation_status = 'in_review'"
    " WHERE moderation_status = 'rejected'",
    "UPDATE posts SET pending_revision_status = 'in_review'"
    " WHERE pending_revision_status = 'rejected'",
)


def _replace_status_checks(status_check: str, revision_check: str) -> None:
    for table in CONTENT_TABLES:
        name = op.f(f"ck_{table}_moderation_status")
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, status_check)
    name = op.f("ck_posts_post_pending_revision_status")
    op.drop_constraint(name, "posts", type_="check")
    op.create_check_constraint(name, "posts", revision_check)


def upgrade() -> None:
    _replace_status_checks(STATUS_CHECK, REVISION_CHECK)
    op.create_table(
        "moderation_review",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("content_type", sa.String(32), nullable=False),
        sa.Column("content_id", sa.Uuid(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(), nullable=True),
        sa.Column("flagged_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decision", sa.String(16), nullable=True),
        sa.Column("resolved_by", sa.Uuid(), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "content_type IN ('chat_message', 'direct_message', 'post')",
            name=op.f("ck_moderation_review_content_type"),
        ),
        sa.CheckConstraint(
            "decision IN ('approve', 'reject')",
            name=op.f("ck_moderation_review_decision"),
        ),
        sa.CheckConstraint(
            "(decision IS NULL) = (resolved_at IS NULL)",
            name=op.f("ck_moderation_review_decision_pair"),
        ),
        sa.CheckConstraint("version >= 1", name=op.f("ck_moderation_review_version")),
        sa.ForeignKeyConstraint(
            ["resolved_by"],
            ["users.id"],
            name=op.f("fk_moderation_review_resolved_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_moderation_review")),
        sa.UniqueConstraint(
            "content_type",
            "content_id",
            "version",
            name="uq_moderation_review_content_type_content_id_version",
        ),
    )
    # The open reviews, oldest first (keyset by flagged_at, id).
    op.create_index(
        "ix_moderation_review_open",
        "moderation_review",
        ["flagged_at", "id"],
        postgresql_where=sa.text("decision IS NULL"),
    )
    op.execute(BACKFILL)


def downgrade() -> None:
    op.drop_index("ix_moderation_review_open", table_name="moderation_review")
    op.drop_table("moderation_review")
    for statement in UNREJECT:
        op.execute(statement)
    _replace_status_checks(PREVIOUS_STATUS_CHECK, PREVIOUS_REVISION_CHECK)
