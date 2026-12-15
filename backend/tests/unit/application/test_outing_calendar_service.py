"""Calendar export of an outing (TG-868)."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.outings.calendar_service import OutingCalendarService
from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.outings.models import Outing, OutingAuthor
from app.domain.shared.errors import NotFoundError
from app.domain.shared.location import Location
from tests.fakes.outings import FakeOutingRepository

NOW = datetime(2026, 12, 14, 10, 0, tzinfo=UTC)
AUTHOR = OutingAuthor(id=uuid.uuid4(), display_name="Ana", avatar_url=None)


class _Renderer:
    def render(self, outing: Outing) -> str:
        return f"calendar of {outing.title}"


def _service() -> tuple[OutingCalendarService, Outing]:
    outing = Outing.create(
        author_id=AUTHOR.id,
        title="Perseides",
        description="",
        starts_at=NOW + timedelta(hours=1),
        ends_at=NOW + timedelta(hours=3),
        location=Location(latitude=42.05, longitude=0.73),
        event_id=None,
        place=None,
        now=NOW,
    )
    repository = FakeOutingRepository([AUTHOR])
    repository.outings = {outing.id: outing}
    return OutingCalendarService(repository, _Renderer()), outing


async def test_tg868_exports_the_stored_outing() -> None:
    service, outing = _service()

    assert await service.export(outing.id) == "calendar of Perseides"


async def test_tg868_exporting_an_unknown_outing_is_not_found() -> None:
    service, _ = _service()

    with pytest.raises(NotFoundError) as error:
        await service.export(uuid.uuid4())

    assert error.value.code == OUTING_NOT_FOUND
