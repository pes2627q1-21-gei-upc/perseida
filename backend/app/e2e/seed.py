"""E2E fixture seed."""

from datetime import date

from sqlalchemy.ext.asyncio import AsyncEngine


async def seed_data(engine: AsyncEngine, day: date) -> None:
    pass
