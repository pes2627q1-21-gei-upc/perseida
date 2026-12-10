"""Images of the posts on the local media volume (TG-96, ADR-0009).

nginx-proxy-manager serves the volume at ``/media/``; the API only writes to it.
Every upload is decoded and encoded again, so what is stored is always a plain
JPEG or PNG made here: no metadata (EXIF, GPS) and no bytes of the original.
"""

import asyncio
import os
import uuid
from io import BytesIO
from pathlib import Path
from typing import cast

from PIL import Image, ImageOps

from app.application.shared.error_codes import MEDIA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.posts.errors import INVALID_IMAGE, POST_IMAGE_MAX_SIDE
from app.domain.shared.errors import ValidationError

_FORMATS = ("JPEG", "PNG", "WEBP")
# Far above any photo of a phone (50 MP); refuses decompression bombs before decoding.
_MAX_PIXELS = 60_000_000
_JPEG_QUALITY = 85
_FOLDER = "posts"
_OPAQUE = 255


def _invalid() -> ValidationError:
    return ValidationError(INVALID_IMAGE, "The image is not a valid JPEG, PNG or WebP")


def _is_transparent(image: Image.Image) -> bool:
    if "transparency" not in image.info and "A" not in image.getbands():
        return False
    alpha = image.convert("RGBA").getchannel("A")
    # One band: (lowest, highest).
    lowest, _ = cast("tuple[int, int]", alpha.getextrema())
    return lowest < _OPAQUE


def _reencode(data: bytes) -> tuple[bytes, str]:
    """Return the image encoded again, and its extension."""
    try:
        with Image.open(BytesIO(data), formats=_FORMATS) as upload:
            width, height = upload.size
            if width * height > _MAX_PIXELS:
                raise _invalid()
            upload.load()
            # The photo is turned as the camera said before its EXIF is dropped.
            image = ImageOps.exif_transpose(upload)
            image.thumbnail((POST_IMAGE_MAX_SIDE, POST_IMAGE_MAX_SIDE))
            out = BytesIO()
            if _is_transparent(image):
                image.convert("RGBA").save(out, format="PNG", optimize=True)
                return out.getvalue(), "png"
            image.convert("RGB").save(out, format="JPEG", quality=_JPEG_QUALITY)
            return out.getvalue(), "jpg"
    except ValidationError:
        raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        # Pillow says "not an image", "truncated" or "bomb" with these.
        raise _invalid() from exc


def _write(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    partial.write_bytes(data)
    # Never a half-written file at the final path: nginx may serve it at once.
    os.replace(partial, target)


class LocalImageStore:
    """PostImageStore on a folder of the server: the ``media_data`` volume."""

    def __init__(self, root: Path) -> None:
        self._root = root

    async def save(self, data: bytes) -> str:
        encoded, extension = await asyncio.to_thread(_reencode, data)
        path = f"{_FOLDER}/{uuid.uuid7()}.{extension}"
        try:
            await asyncio.to_thread(_write, self._root / path, encoded)
        except OSError as exc:
            raise ExternalServiceError(MEDIA_UNAVAILABLE) from exc
        return path

    def _inside(self, path: str) -> Path | None:
        target = (self._root / path).resolve()
        return target if target.is_relative_to(self._root.resolve()) else None

    async def delete(self, path: str) -> None:
        target = self._inside(path)
        if target is None:
            return
        try:
            await asyncio.to_thread(target.unlink, missing_ok=True)
        except OSError as exc:
            raise ExternalServiceError(MEDIA_UNAVAILABLE) from exc

    async def read(self, path: str) -> bytes | None:
        target = self._inside(path)
        if target is None:
            return None
        try:
            return await asyncio.to_thread(target.read_bytes)
        except FileNotFoundError:
            return None
        except OSError as exc:
            raise ExternalServiceError(MEDIA_UNAVAILABLE) from exc
