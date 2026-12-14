"""get_follower_notifier (TG-876): built from what the lifespan keeps."""

from unittest.mock import MagicMock

from app.infrastructure.follows.dependencies import get_follower_notifier
from app.infrastructure.follows.push_notifier import FcmFollowerNotifier


def test_tg876_the_notifier_uses_the_push_service_of_the_app() -> None:
    conn = MagicMock()

    assert isinstance(get_follower_notifier(conn), FcmFollowerNotifier)


def test_tg876_without_push_service_there_is_no_notifier() -> None:
    conn = MagicMock()
    conn.app.state = MagicMock(spec=["session_factory"])

    assert get_follower_notifier(conn) is None
