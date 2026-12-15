from collections.abc import Sequence
from datetime import date
from typing import Protocol

from app.domain.apod.models import Apod
from app.domain.shared.language import Language


class ApodProvider(Protocol):
    """Source of Astronomy Pictures of the Day.

    How the data is obtained (NASA API, Redis cache, PostgreSQL) is the
    adapter's business, not part of this contract. Both methods are async.
    """

    async def get_today(self) -> Apod:
        """Return the APOD of the current day.

        Raises:
            ExternalServiceError: if the provider is unavailable and no cached
                data can be served (``app.application.shared.errors``).
        """
        ...

    async def get_by_date(self, day: date) -> Apod:
        """Return the APOD published on ``day``.

        The caller has already checked that ``day`` is within the valid range
        (see ``app.domain.apod.rules.ensure_requestable``).

        Raises:
            ExternalServiceError: if the provider is unavailable and no cached
                data can be served (``app.application.shared.errors``).
        """
        ...


class ApodRepository(Protocol):
    """Durable storage of the APODs already obtained, one per date."""

    async def get(self, day: date) -> Apod | None:
        """Return the stored APOD of ``day``, or None."""
        ...

    async def latest(self, until: date) -> Apod | None:
        """Return the most recent stored APOD up to ``until``, or None."""
        ...

    async def save(self, apod: Apod) -> None:
        """Store ``apod``; if its date is already stored, keep the first one."""
        ...


class DailyActivityRegistrar(Protocol):
    """Records that a signed-in user opened the APOD today.

    Who owns that record (the streak, through the user's account) is the
    adapter's business: ``apod`` does not know the other features.
    """

    async def register(self, subject: str) -> None:
        """Register the day activity of the user with Google subject ``subject``."""
        ...


class ApodTranslator(Protocol):
    """Translates the texts of an APOD, which the NASA writes in English (TG-869).

    Which service does it is the adapter's business.
    """

    async def translate(self, texts: Sequence[str], target: Language) -> list[str]:
        """Return ``texts`` translated from English into ``target``, in order.

        Raises:
            ExternalServiceError: if the service fails or its answer is unusable
                (``app.application.shared.errors``).
        """
        ...
