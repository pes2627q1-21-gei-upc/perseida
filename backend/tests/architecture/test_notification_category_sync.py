"""NotificationCategory stays in sync with EventCategory (TG-74, tasca #673).

The notifications package does not import ``app.domain.events``; it keeps its own
enum. This test (which may import events) fails if the values drift apart.
"""

from app.domain.events.models import EventCategory
from app.domain.notifications.models import NotificationCategory


def test_notification_categories_match_event_categories() -> None:
    assert {c.value for c in NotificationCategory} == {c.value for c in EventCategory}
