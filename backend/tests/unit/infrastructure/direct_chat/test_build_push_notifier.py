from unittest.mock import MagicMock

from app.application.devices.device_service import PushService
from app.infrastructure.direct_chat.fcm_push_notifier import (
    FcmPushNotifier,
    build_push_notifier,
)
from app.infrastructure.direct_chat.user_directory import SqlSenderNameLookup
from app.infrastructure.notifications.repository import (
    SqlNotificationPreferenceRepository,
)


def test_the_notifier_is_the_fcm_one_over_the_push_service_and_the_names() -> None:
    # TG-73: the lifespan and the direct chat dependency build it the same way
    push_service = MagicMock(spec=PushService)

    notifier = build_push_notifier(push_service, MagicMock())

    assert isinstance(notifier, FcmPushNotifier)
    assert notifier._push is push_service
    assert isinstance(notifier._names, SqlSenderNameLookup)
    assert isinstance(notifier._preferences, SqlNotificationPreferenceRepository)
