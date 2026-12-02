"""Image classifier: Falconsai/nsfw_image_detection on CPU (TG-101)."""

import io
from typing import Any

from PIL import Image

from app.classifiers import UnreadableImageError

# Checked on the declared size, before decoding. Provisional value.
MAX_PIXELS = 50_000_000
# The processor rescales to 224: there is no point in working on a larger image.
_WORKING_SIZE = (448, 448)


def nsfw_probability(
    model: Any, processor: Any, image: Image.Image, index: int
) -> float:
    import torch

    pixels = processor(images=image, return_tensors="pt")["pixel_values"]
    with torch.inference_mode():
        logits = model(pixels).logits
        return float(torch.softmax(logits, -1)[0, index])


def _decode(data: bytes) -> Image.Image:
    with Image.open(io.BytesIO(data)) as image:
        if image.width * image.height > MAX_PIXELS:
            raise UnreadableImageError
        # MPO (phone photos) holds extra pictures, not an animation: only the
        # first one is evaluated.
        if image.format != "MPO" and getattr(image, "n_frames", 1) > 1:
            raise UnreadableImageError
        # Only has an effect on JPEG: decodes at a reduced scale.
        image.draft("RGB", _WORKING_SIZE)
        rgb = image.convert("RGB")
    rgb.thumbnail(_WORKING_SIZE)
    return rgb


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
            image = _decode(data)
        # Pillow raises many types on corrupt data.
        except Exception:
            raise UnreadableImageError from None
        return nsfw_probability(self._model, self._processor, image, self._nsfw_index)
