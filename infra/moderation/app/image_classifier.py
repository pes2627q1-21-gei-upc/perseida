"""Image classifier: Falconsai/nsfw_image_detection on CPU (TG-101)."""

import io
from typing import Any

from PIL import Image, ImageOps

from app.classifiers import InvalidScoreError, UnreadableImageError, is_valid_score

# Checked on the declared size, before decoding. Provisional values.
_MAX_JPEG_PIXELS = 50_000_000  # also MPO
_MAX_OTHER_PIXELS = 25_000_000  # PNG, WEBP and GIF
# The processor rescales to 224: there is no point in working on a larger image.
_WORKING_SIZE = (448, 448)
# Pillow reports phone MPO photos through its JPEG parser.
_OPENABLE = ("JPEG", "PNG", "WEBP", "GIF")
# What shows through a transparent image depends on the viewer's background.
_BACKGROUNDS = ("white", "black")


def nsfw_probability(
    model: Any, processor: Any, image: Image.Image, index: int
) -> float:
    import torch

    pixels = processor(images=image, return_tensors="pt")["pixel_values"]
    with torch.inference_mode():
        logits = model(pixels).logits
        return float(torch.softmax(logits, -1)[0, index])


def _check(image: Image.Image) -> None:
    """Reject, before decoding, what is not going to be evaluated."""
    jpeg = image.format in ("JPEG", "MPO")
    limit = _MAX_JPEG_PIXELS if jpeg else _MAX_OTHER_PIXELS
    if image.width * image.height > limit:
        raise UnreadableImageError
    # MPO (phone photos) holds extra pictures, not an animation: only the
    # first one is evaluated.
    if image.format != "MPO" and getattr(image, "n_frames", 1) > 1:
        raise UnreadableImageError
    # High depth modes (I, I;16..., F) are clipped by the conversion to RGB.
    if image.mode.startswith(("I", "F")):
        raise UnreadableImageError


def _decode(data: bytes) -> Image.Image:
    """Return a reduced and upright copy, RGBA if it has transparency."""
    with Image.open(io.BytesIO(data), formats=_OPENABLE) as image:
        _check(image)
        # Only has an effect on JPEG: decodes at a reduced scale.
        image.draft("RGB", _WORKING_SIZE)
        reduced = image.convert("RGBA" if image.has_transparency_data else "RGB")
    reduced.thumbnail(_WORKING_SIZE)
    # EXIF orientation, applied once the image is small.
    return ImageOps.exif_transpose(reduced)


def _views(image: Image.Image) -> list[Image.Image]:
    """The RGB images to evaluate: one per background if it has transparency."""
    if image.mode == "RGB":
        return [image]
    return [
        Image.alpha_composite(Image.new("RGBA", image.size, color), image).convert(
            "RGB"
        )
        for color in _BACKGROUNDS
    ]


def _checked(score: float) -> float:
    # Checked before ``max``, which could hide an invalid value of one view.
    if not is_valid_score(score):
        raise InvalidScoreError
    return score


class FalconsaiImageClassifier:
    def __init__(self, model: Any, processor: Any) -> None:
        self._model = model
        self._processor = processor
        # Raises ``StopIteration`` at load time if the model has no such label.
        self._nsfw_index = next(
            index
            for index, label in model.config.id2label.items()
            if label.lower() == "nsfw"
        )

    def classify(self, data: bytes) -> float:
        try:
            views = _views(_decode(data))
        # Running out of memory is a server failure, not an unreadable image.
        except MemoryError:
            raise
        # Pillow raises many types on corrupt data.
        except Exception:
            raise UnreadableImageError from None
        return max(
            _checked(
                nsfw_probability(self._model, self._processor, view, self._nsfw_index)
            )
            for view in views
        )
