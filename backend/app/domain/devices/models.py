import uuid
from datetime import UTC, datetime
from enum import StrEnum

from pydantic import AwareDatetime, BaseModel, ConfigDict

from app.domain.devices.errors import TOKEN_MAX_LENGTH, VALIDATION_ERROR
from app.domain.shared.errors import ValidationError

_VISIBLE_TOKEN_CHARS = 6


class Platform(StrEnum):
    """Operating system of the device that receives the push notifications."""

    ANDROID = "android"
    IOS = "ios"


class PushResult(StrEnum):
    """Outcome of sending a push to one token."""

    SENT = "SENT"
    # The provider says the token is dead (unregistered, malformed): it must be purged.
    INVALID_TOKEN = "INVALID_TOKEN"
    # A temporary failure for this token: keep it and try again next time.
    TRANSIENT_ERROR = "TRANSIENT_ERROR"


class PushNotification(BaseModel):
    """What is shown on the device (title, body) plus a data payload for the app."""

    model_config = ConfigDict(frozen=True)

    title: str
    body: str
    data: dict[str, str] = {}
    # Android notification channel; None uses the app's default one.
    android_channel_id: str | None = None


class DeviceRegistration(BaseModel):
    """A device of a user that can receive push notifications.

    The token identifies the device: there is one registration per token, and it
    belongs to the last user that registered it.
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    user_id: uuid.UUID
    token: str
    platform: Platform
    created_at: AwareDatetime
    updated_at: AwareDatetime

    @classmethod
    def create(
        cls, user_id: uuid.UUID, token: str, platform: Platform | str
    ) -> DeviceRegistration:
        """Register a device token for a user.

        Raises:
            ValidationError: VALIDATION_ERROR if the token is empty or longer than
                ``TOKEN_MAX_LENGTH``, or the platform is unknown.
        """
        cleaned = token.strip()
        if not cleaned or len(cleaned) > TOKEN_MAX_LENGTH:
            raise ValidationError(
                VALIDATION_ERROR,
                f"The token must have 1 to {TOKEN_MAX_LENGTH} characters",
            )
        try:
            parsed = Platform(platform)
        except ValueError:
            raise ValidationError(VALIDATION_ERROR, "Unknown platform") from None
        now = datetime.now(UTC)
        return cls(
            id=uuid.uuid7(),
            user_id=user_id,
            token=cleaned,
            platform=parsed,
            created_at=now,
            updated_at=now,
        )

    @property
    def masked_token(self) -> str:
        """The token reduced to its last characters, safe for logs."""
        if len(self.token) <= _VISIBLE_TOKEN_CHARS:
            return "***"
        return "..." + self.token[-_VISIBLE_TOKEN_CHARS:]
