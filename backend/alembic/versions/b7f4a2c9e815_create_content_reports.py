"""Create the content_reports table (TG-80)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b7f4a2c9e815"
down_revision: str | None = "c4e8a1d7b392"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "content_reports",
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("reporter_id", sa.Uuid(), nullable=False),
        sa.Column("content_type", sa.String(length=20), nullable=False),
        sa.Column("content_id", sa.Uuid(), nullable=False),
        sa.Column("reason", sa.String(length=20), nullable=False),
        sa.Column("details", sa.String(length=500), nullable=True),
        sa.Column("content_excerpt", sa.String(length=500), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "content_type IN ('chat_message', 'direct_message', 'outing', 'post')",
            name=op.f("ck_content_reports_content_type"),
        ),
        sa.CheckConstraint(
            "reason IN ('spam', 'harassment', 'offensive', 'other')",
            name=op.f("ck_content_reports_reason"),
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'reviewed', 'dismissed')",
            name=op.f("ck_content_reports_status"),
        ),
        sa.ForeignKeyConstraint(
            ["reporter_id"],
            ["users.id"],
            name=op.f("fk_content_reports_reporter_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_content_reports")),
        sa.UniqueConstraint(
            "reporter_id",
            "content_type",
            "content_id",
            name="uq_content_reports_reporter_content",
        ),
    )
    # The queue: one status, oldest first (the keyset is created_at, id).
    op.create_index(
        "ix_content_reports_status_created_at_id",
        "content_reports",
        ["status", "created_at", "id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_content_reports_status_created_at_id", table_name="content_reports"
    )
    op.drop_table("content_reports")
