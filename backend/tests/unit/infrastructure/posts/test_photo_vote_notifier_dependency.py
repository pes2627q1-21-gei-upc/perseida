"""get_photo_vote_notifier (TG-877): built from what the lifespan keeps."""

from unittest.mock import MagicMock

from app.infrastructure.posts.dependencies import get_photo_vote_notifier
from app.infrastructure.posts.push_notifier import FcmPhotoVoteNotifier


def test_tg877_the_notifier_uses_the_push_service_of_the_app() -> None:
    assert isinstance(get_photo_vote_notifier(MagicMock()), FcmPhotoVoteNotifier)


def test_tg877_without_push_service_there_is_no_notifier() -> None:
    conn = MagicMock()
    conn.app.state = MagicMock(spec=["session_factory"])

    assert get_photo_vote_notifier(conn) is None
