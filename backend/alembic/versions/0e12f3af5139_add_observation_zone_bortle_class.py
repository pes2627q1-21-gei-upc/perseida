"""Add the Bortle class to the observation zones (TG-69).

It fills the 9 zones that existed when it was written (TG-69 criterion) and then
makes the column NOT NULL: a database with any other zone fails the upgrade
there, rather than leaving a zone without a class.
"""

import uuid
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0e12f3af5139"
down_revision: str | None = "c3e7a1d94b62"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# The classes of zones.json when this migration was written, read on
# lightpollutionmap.info (World Atlas 2015) on 30/11/2026. They fill the zones
# already stored; the loader keeps them up to date afterwards (ADR-0037).
BORTLE_CLASSES = {
    "01a216f3-9aea-7637-a7ce-849f35f0c0b8": 3,  # Observatori del Montsec
    "01a216f3-9aea-7637-a7ce-84a0525e2af0": 3,  # Parc Astronòmic Montsec
    "01a216f3-9aea-7637-a7ce-84a11c237acb": 3,  # Aigüestortes i Sant Maurici
    "01a216f3-9aea-7637-a7ce-84a2d27736a0": 4,  # Saldes (Pedraforca)
    "01a216f3-9aea-7637-a7ce-84a33f72aee2": 4,  # Observatori de Castelltallat
    "01a216f3-9aea-7637-a7ce-84a422a12c32": 4,  # Observatori de Pujalt
    "01a216f3-9aea-7637-a7ce-84a51236164d": 4,  # Prades
    "01a216f3-9aea-7637-a7ce-84a69b00a0ce": 4,  # La Morera de Montsant
    "01a216f3-9aea-7637-a7ce-84a7ac2a4392": 5,  # Observatori del Garraf
}


def upgrade() -> None:
    op.add_column(
        "observation_zones", sa.Column("bortle_class", sa.SmallInteger(), nullable=True)
    )
    zones = sa.table(
        "observation_zones",
        sa.column("id", sa.Uuid()),
        sa.column("bortle_class", sa.SmallInteger()),
    )
    for zone_id, bortle_class in BORTLE_CLASSES.items():
        op.execute(
            zones.update()
            .where(zones.c.id == sa.literal(uuid.UUID(zone_id), sa.Uuid()))
            .values(bortle_class=bortle_class)
        )
    op.alter_column("observation_zones", "bortle_class", nullable=False)
    op.create_check_constraint(
        op.f("ck_observation_zones_bortle_class_range"),
        "observation_zones",
        "bortle_class BETWEEN 1 AND 9",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_observation_zones_bortle_class_range"),
        "observation_zones",
        type_="check",
    )
    op.drop_column("observation_zones", "bortle_class")
