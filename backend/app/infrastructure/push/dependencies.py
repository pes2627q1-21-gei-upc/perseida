import json
import logging
from typing import Any

import firebase_admin
from firebase_admin import credentials

from app.domain.devices.ports import PushSender
from app.infrastructure.push.config import PushSettings
from app.infrastructure.push.disabled_sender import DisabledPushSender
from app.infrastructure.push.firebase_sender import FirebasePushSender

logger = logging.getLogger(__name__)

_APP_NAME = "perseida-fcm"


def _initialize_app(credentials_info: dict[str, Any]) -> firebase_admin.App:
    """Create (or reuse) the Firebase app from the service account.

    The only place where the credentials are used. Raises ValueError if they are
    not a usable service account.
    """
    try:
        return firebase_admin.get_app(_APP_NAME)
    except ValueError:
        pass
    return firebase_admin.initialize_app(
        credentials.Certificate(credentials_info), name=_APP_NAME
    )


def close_push_sender() -> None:
    """Delete the Firebase app at shutdown, if it exists. Never raises."""
    try:
        app = firebase_admin.get_app(_APP_NAME)
    except ValueError:
        return
    try:
        firebase_admin.delete_app(app)
    except Exception as exc:
        logger.warning("Firebase app not closed (%s)", type(exc).__name__)


def build_push_sender(settings: PushSettings) -> PushSender:
    """Build the FCM sender, or a disabled one if there is no usable configuration.

    Never raises and never logs the credentials: the API starts without push
    (criteri 10) and the single warning only names the cause by its class.
    """
    secret = settings.fcm_credentials_json
    if secret is None:
        return DisabledPushSender()
    try:
        info = json.loads(secret.get_secret_value())
    except ValueError:
        return DisabledPushSender("FCM credentials are not valid JSON")
    if not isinstance(info, dict):
        return DisabledPushSender("FCM credentials are not a JSON object")
    try:
        app = _initialize_app(info)
    except Exception as exc:
        return DisabledPushSender(
            f"FCM credentials were rejected ({type(exc).__name__})"
        )
    return FirebasePushSender(app, timeout_seconds=settings.fcm_timeout_seconds)
