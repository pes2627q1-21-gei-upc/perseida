"""Merge the two heads: the minigame migration (develop) and the LWW one (TG-66).

Both branch from ``e5a2c8f1b7d3``; without this merge Alembic refuses to run
``upgrade head`` ("Multiple head revisions"). No schema change.
"""

from collections.abc import Sequence

revision: str = "a7d3e9f2c061"
down_revision: str | Sequence[str] | None = ("c4e8b1f6a297", "f3c6a9d2e481")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
