"""Settings read from the environment (TG-101).

An invalid value raises ``ValueError`` so that the service does not start.
"""

import os
from dataclasses import dataclass

DEFAULT_IMAGE_THRESHOLD = 0.5
DEFAULT_IMAGE_MAX_BYTES = 10 * 1024 * 1024


@dataclass(frozen=True)
class Settings:
    image_threshold: float
    image_max_bytes: int


def load_settings() -> Settings:
    threshold = float(
        os.environ.get("MODERATION_IMAGE_THRESHOLD", DEFAULT_IMAGE_THRESHOLD)
    )
    # Written as a positive range check so that NaN is rejected too.
    if not 0.0 <= threshold <= 1.0:
        raise ValueError("MODERATION_IMAGE_THRESHOLD must be between 0 and 1")
    max_bytes = int(
        os.environ.get("MODERATION_IMAGE_MAX_BYTES", DEFAULT_IMAGE_MAX_BYTES)
    )
    if max_bytes <= 0:
        raise ValueError("MODERATION_IMAGE_MAX_BYTES must be a positive integer")
    return Settings(image_threshold=threshold, image_max_bytes=max_bytes)
