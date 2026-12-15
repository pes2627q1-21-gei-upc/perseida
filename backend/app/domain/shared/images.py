import re

# Uploaded images of the community: posts (TG-96) and 24-hour stories (TG-68).
IMAGE_MAX_BYTES = 5 * 1024 * 1024
IMAGE_MAX_SIDE = 2048
INVALID_IMAGE = "INVALID_IMAGE"
IMAGE_TOO_LARGE = "IMAGE_TOO_LARGE"

# The photos of the chats (TG-949, ADR-0053) have a folder of their own on the media
# volume. A message points to one by its relative path.
CHAT_IMAGE_FOLDER = "chat"
_CHAT_IMAGE_PATH = re.compile(
    rf"^{CHAT_IMAGE_FOLDER}/[0-9a-f]{{8}}-[0-9a-f]{{4}}-[0-9a-f]{{4}}-[0-9a-f]{{4}}-"
    r"[0-9a-f]{12}\.(?:jpg|png)$"
)
MEDIA_URL_PREFIX = "/media/"
# A message may only carry a photo that its sender uploaded (ADR-0053).
CHAT_IMAGE_NOT_UPLOADED = "CHAT_IMAGE_NOT_UPLOADED"


def is_chat_image_path(value: str) -> bool:
    """Whether ``value`` is the path of a photo stored by the chat uploads."""
    return _CHAT_IMAGE_PATH.fullmatch(value) is not None


def media_url(path: str | None) -> str | None:
    """The public address of a stored image (served by nginx-proxy-manager)."""
    return None if path is None else f"{MEDIA_URL_PREFIX}{path}"
