"""Common fixture of the direct chat integration tests: the moderation queue (TG-81).

Saving a direct message queues it for moderation in the same transaction (TG-81,
task 3/8); the fixture removes, after each test, the ``direct_message`` rows queued
since it started (see ``tests/integration/moderation_queue_cleanup.py``).
"""

from collections.abc import AsyncIterator

import pytest

from tests.integration.moderation_queue_cleanup import queued_rows_removed


@pytest.fixture(autouse=True)
async def _queued_direct_messages_are_removed() -> AsyncIterator[None]:
    async with queued_rows_removed("direct_message"):
        yield
