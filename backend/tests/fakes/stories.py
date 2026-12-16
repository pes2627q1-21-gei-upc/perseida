"""In-memory fakes of the ports of the 24-hour stories (TG-68).

Every fake can share a ``journal`` with the others: each call that changes something
appends a line, so a test can check the order in which the service called them.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime

from app.application.shared.error_codes import MEDIA_UNAVAILABLE, PUBSUB_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.shared.errors import ValidationError
from app.domain.shared.images import INVALID_IMAGE
from app.domain.stories.models import EventStory


class FakeStoryRepository:
    """StoryRepository in memory; ``create_error`` makes ``create`` fail with it."""

    def __init__(
        self,
        stories: list[EventStory] | None = None,
        *,
        journal: list[str] | None = None,
    ) -> None:
        self.stories: dict[uuid.UUID, EventStory] = {s.id: s for s in (stories or [])}
        self.journal = journal if journal is not None else []
        self.create_error: Exception | None = None
        self.list_visible_calls: list[tuple[uuid.UUID, uuid.UUID, datetime]] = []
        self.list_expired_calls: list[tuple[datetime, int, uuid.UUID | None]] = []
        self.existing_image_paths_calls: list[list[str]] = []

    async def create(self, story: EventStory) -> EventStory:
        self.journal.append(f"story.create:{story.id}")
        if self.create_error is not None:
            raise self.create_error
        self.stories[story.id] = story
        return story

    async def get_by_id(self, story_id: uuid.UUID) -> EventStory | None:
        return self.stories.get(story_id)

    async def list_visible(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID, now: datetime
    ) -> list[EventStory]:
        self.list_visible_calls.append((event_id, viewer_id, now))
        visible = [
            s
            for s in self.stories.values()
            if s.event_id == event_id and s.is_visible_to(viewer_id, now)
        ]
        return sorted(visible, key=lambda s: (s.created_at, s.id), reverse=True)

    async def delete(self, story_id: uuid.UUID) -> None:
        self.journal.append(f"story.delete:{story_id}")
        self.stories.pop(story_id, None)

    async def list_expired(
        self, now: datetime, limit: int, after: uuid.UUID | None = None
    ) -> list[EventStory]:
        self.list_expired_calls.append((now, limit, after))
        expired = [
            s
            for s in self.stories.values()
            if s.is_expired(now) and (after is None or s.id > after)
        ]
        return sorted(expired, key=lambda s: s.id)[:limit]

    async def existing_image_paths(self, paths: Sequence[str]) -> set[str]:
        self.existing_image_paths_calls.append(list(paths))
        wanted = set(paths)
        return {s.image_path for s in self.stories.values() if s.image_path in wanted}


class FakeEventLookup:
    """EventLookup that knows a fixed set of events and records every question."""

    def __init__(self, existing: set[uuid.UUID] | None = None) -> None:
        self.existing = existing or set()
        self.calls: list[uuid.UUID] = []

    async def exists(self, event_id: uuid.UUID) -> bool:
        self.calls.append(event_id)
        return event_id in self.existing


class FakeStoryRateLimiter:
    """StoryCreateRateLimiter: allows, denies or fails, and records every hit."""

    def __init__(self, *, allowed: bool = True, fails: bool = False) -> None:
        self.allowed = allowed
        self.fails = fails
        self.hits: list[uuid.UUID] = []

    async def hit(self, user_id: uuid.UUID) -> bool:
        self.hits.append(user_id)
        if self.fails:
            raise ExternalServiceError(PUBSUB_UNAVAILABLE)
        return self.allowed


class FakeStoryImageStore:
    """StoryImageStore: the files it would have on disk, by path.

    ``fails_delete`` makes every ``delete`` fail; ``fails_delete_for`` only the
    deletes of those paths. ``fails_list`` makes ``list_older_than`` fail.
    ``files`` holds the contents and ``modified`` the mtime of each file (a file
    without mtime is taken as brand new, so it is never older than a cutoff).
    """

    def __init__(
        self,
        *,
        invalid: bool = False,
        fails_delete: bool = False,
        fails_delete_for: set[str] | None = None,
        fails_list: bool = False,
        journal: list[str] | None = None,
    ) -> None:
        self.invalid = invalid
        self.fails_delete = fails_delete
        self.fails_delete_for = fails_delete_for or set()
        self.fails_list = fails_list
        self.journal = journal if journal is not None else []
        self.files: dict[str, bytes] = {}
        self.modified: dict[str, datetime] = {}
        self.list_older_than_calls: list[datetime] = []
        self.saved: list[str] = []
        self.deleted: list[str] = []

    async def save(self, data: bytes) -> str:
        if self.invalid:
            raise ValidationError(INVALID_IMAGE, "not an image")
        path = f"stories/{uuid.uuid7()}.jpg"
        self.journal.append(f"image.save:{path}")
        self.files[path] = data
        self.saved.append(path)
        return path

    async def delete(self, path: str) -> None:
        self.journal.append(f"image.delete:{path}")
        if self.fails_delete or path in self.fails_delete_for:
            raise ExternalServiceError(MEDIA_UNAVAILABLE)
        self.deleted.append(path)
        self.files.pop(path, None)

    def add_file(self, path: str, modified: datetime) -> None:
        """Put a file on the fake disk, as if it had been written at ``modified``."""
        self.files[path] = b"image"
        self.modified[path] = modified

    async def list_older_than(self, cutoff: datetime) -> list[str]:
        self.list_older_than_calls.append(cutoff)
        if self.fails_list:
            raise ExternalServiceError(MEDIA_UNAVAILABLE)
        return sorted(
            path
            for path, modified in self.modified.items()
            if path in self.files and modified < cutoff
        )
