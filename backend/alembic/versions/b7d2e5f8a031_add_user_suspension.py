"""Add the suspension fields to the users (TG-78).

The reason, the moment and the admin who suspended the account. The admin FK is
nulled if that admin is deleted, so the suspension itself is kept.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b7d2e5f8a031"
down_revision: str | None = "e5a2c8f1b7d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("suspension_reason", sa.Text(), nullable=True))
    op.add_column(
        "users", sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("users", sa.Column("suspended_by", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_users_suspended_by_users"),
        "users",
        "users",
        ["suspended_by"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_check_constraint(
        op.f("ck_users_suspension_reason_length"),
        "users",
        "suspension_reason IS NULL OR char_length(suspension_reason) BETWEEN 1 AND 500",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_users_suspension_reason_length"), "users", type_="check"
    )
    op.drop_constraint(op.f("fk_users_suspended_by_users"), "users", type_="foreignkey")
    op.drop_column("users", "suspended_by")
    op.drop_column("users", "suspended_at")
    op.drop_column("users", "suspension_reason")
