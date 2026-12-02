"""TG-101: image classifier with real Pillow images and a simulated model."""

import contextlib
import io
import struct
import sys
import types
import zlib
from collections.abc import Iterator
from typing import Any

import pytest
from PIL import Image, ImageFile
from PIL.JpegImagePlugin import JpegImageFile

from app import image_classifier
from app.classifiers import UnreadableImageError
from app.image_classifier import FalconsaiImageClassifier

PIXEL_LIMIT = 50_000_000


class FakeModel:
    def __init__(self, id2label: dict[int, str] | None = None) -> None:
        self.config = types.SimpleNamespace(
            id2label=id2label or {0: "normal", 1: "nsfw"}
        )


class Inference:
    """Stands in for ``nsfw_probability``, the only part that needs torch."""

    def __init__(self) -> None:
        self.images: list[Image.Image] = []
        self.indexes: list[int] = []
        self.error: Exception | None = None

    def __call__(
        self, model: object, processor: object, image: Image.Image, index: int
    ) -> float:
        self.images.append(image.copy())
        self.indexes.append(index)
        if self.error is not None:
            raise self.error
        return 0.25


@pytest.fixture
def inference(monkeypatch: pytest.MonkeyPatch) -> Inference:
    fake = Inference()
    monkeypatch.setattr(image_classifier, "nsfw_probability", fake)
    return fake


def _classify(data: bytes, id2label: dict[int, str] | None = None) -> float:
    return FalconsaiImageClassifier(FakeModel(id2label), object()).classify(data)


def _encode(image: Image.Image, format_: str, **options: Any) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format=format_, **options)
    return buffer.getvalue()


def _image(
    size: tuple[int, int] = (64, 48), mode: str = "RGB", color: Any = 0
) -> Image.Image:
    return Image.new(mode, size, color)


def _frames(format_: str) -> bytes:
    return _encode(
        _image(color="red"),
        format_,
        save_all=True,
        append_images=[_image(color="blue")],
    )


@pytest.mark.parametrize(
    ("format_", "mode"),
    [
        ("JPEG", "RGB"),
        ("JPEG", "L"),
        ("JPEG", "CMYK"),
        ("PNG", "RGBA"),
        ("PNG", "P"),
        ("PNG", "L"),
        ("GIF", "P"),
        ("WEBP", "RGB"),
    ],
)
def test_tg101_still_image_is_evaluated_as_rgb(
    inference: Inference, format_: str, mode: str
) -> None:
    score = _classify(_encode(_image(mode=mode), format_))

    assert score == 0.25
    [seen] = inference.images
    assert (seen.mode, seen.size) == ("RGB", (64, 48))


@pytest.mark.parametrize("format_", ["JPEG", "PNG"])
def test_tg101_large_image_is_reduced_keeping_its_proportions(
    inference: Inference, format_: str
) -> None:
    _classify(_encode(_image((2000, 1000)), format_))

    assert inference.images[0].size == (448, 224)


def test_tg101_jpeg_is_decoded_in_draft_mode(
    inference: Inference, monkeypatch: pytest.MonkeyPatch
) -> None:
    drafts: list[tuple[str | None, tuple[int, int] | None]] = []
    original = JpegImageFile.draft

    def draft(self: JpegImageFile, mode: str | None, size: tuple[int, int]) -> Any:
        drafts.append((mode, size))
        return original(self, mode, size)

    monkeypatch.setattr(JpegImageFile, "draft", draft)

    _classify(_encode(_image((2000, 1600)), "JPEG"))

    # ``thumbnail`` may call ``draft`` again; the explicit one comes first.
    assert drafts[0] == ("RGB", (448, 448))


@pytest.mark.parametrize(
    ("id2label", "index"),
    [
        ({0: "normal", 1: "nsfw"}, 1),
        ({0: "NSFW", 1: "normal"}, 0),
    ],
)
def test_tg101_nsfw_index_comes_from_the_model_labels(
    inference: Inference, id2label: dict[int, str], index: int
) -> None:
    _classify(_encode(_image(), "PNG"), id2label)

    assert inference.indexes == [index]


def test_tg101_model_without_nsfw_label_is_rejected() -> None:
    with pytest.raises(Exception):  # noqa: B017  any error at load time
        FalconsaiImageClassifier(FakeModel({0: "cat", 1: "dog"}), object())


def test_tg101_mpo_photo_is_evaluated_by_its_first_image(
    inference: Inference,
) -> None:
    data = _frames("MPO")
    with Image.open(io.BytesIO(data)) as photo:
        assert (photo.format, getattr(photo, "n_frames", 1)) == ("MPO", 2)

    assert _classify(data) == 0.25

    pixel = inference.images[0].getpixel((0, 0))
    assert isinstance(pixel, tuple)
    assert pixel[0] > 200 and pixel[2] < 50  # red, not blue


@pytest.mark.parametrize("format_", ["GIF", "WEBP", "PNG"])
def test_tg101_animated_image_is_unreadable(inference: Inference, format_: str) -> None:
    data = _frames(format_)
    with Image.open(io.BytesIO(data)) as animation:
        assert getattr(animation, "n_frames", 1) == 2

    with pytest.raises(UnreadableImageError):
        _classify(data)

    assert inference.images == []


def _truncated(format_: str) -> bytes:
    noise = Image.effect_noise((300, 300), 80).convert("RGB")
    data = _encode(noise, format_)
    return data[: len(data) // 2]


def _png_header(width: int, height: int) -> bytes:
    """A PNG declaring a size, with next to no pixel data."""

    def chunk(kind: bytes, body: bytes) -> bytes:
        crc = struct.pack(">I", zlib.crc32(kind + body))
        return struct.pack(">I", len(body)) + kind + body + crc

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(b"\x00"))
        + chunk(b"IEND", b"")
    )


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(b"", id="empty"),
        pytest.param(b"not an image", id="not-an-image"),
        pytest.param(b"\x89PNG\r\n\x1a\n", id="signature-only"),
        pytest.param(_truncated("JPEG"), id="truncated-jpeg"),
        pytest.param(_truncated("PNG"), id="truncated-png"),
        pytest.param(_truncated("WEBP"), id="truncated-webp"),
        pytest.param(_png_header(20_000, 20_000), id="decompression-bomb"),
    ],
)
def test_tg101_unreadable_bytes(inference: Inference, data: bytes) -> None:
    with pytest.raises(UnreadableImageError):
        _classify(data)

    assert inference.images == []


@pytest.fixture
def decodes(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    """Records every pixel decoding."""
    calls: list[str] = []
    original = ImageFile.ImageFile.load

    def load(self: ImageFile.ImageFile) -> Any:
        calls.append(type(self).__name__)
        return original(self)

    monkeypatch.setattr(ImageFile.ImageFile, "load", load)
    yield calls


# The JPEG case also catches a check made after ``draft``, which shrinks the size.
@pytest.mark.parametrize(("format_", "mode"), [("PNG", "1"), ("JPEG", "L")])
def test_tg101_too_many_pixels_is_unreadable_before_decoding(
    inference: Inference, decodes: list[str], format_: str, mode: str
) -> None:
    data = _encode(_image((10_000, 5001), mode), format_)
    decodes.clear()

    with pytest.raises(UnreadableImageError):
        _classify(data)

    assert decodes == []
    assert inference.images == []


def test_tg101_exactly_the_pixel_limit_is_evaluated(inference: Inference) -> None:
    width, height = 10_000, 5000
    assert width * height == PIXEL_LIMIT

    assert _classify(_encode(_image((width, height), "1"), "PNG")) == 0.25


def test_tg101_model_failure_is_not_reported_as_unreadable(
    inference: Inference,
) -> None:
    inference.error = RuntimeError("model failed")

    with pytest.raises(RuntimeError):
        _classify(_encode(_image(), "PNG"))


class FakeScalar:
    def __init__(self, value: float) -> None:
        self.value = value

    def __float__(self) -> float:
        return self.value


class FakeTensor:
    def __init__(self, rows: list[list[float]]) -> None:
        self.rows = rows

    def __getitem__(self, key: tuple[int, int]) -> FakeScalar:
        return FakeScalar(self.rows[key[0]][key[1]])


def test_tg101_probability_is_the_softmax_of_the_label_as_a_native_float(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    pixels, logits = object(), object()
    seen: dict[str, object] = {}
    inside_inference_mode = False

    @contextlib.contextmanager
    def inference_mode() -> Iterator[None]:
        nonlocal inside_inference_mode
        inside_inference_mode = True
        yield
        inside_inference_mode = False

    def softmax(values: object, dim: int) -> FakeTensor:
        seen["softmax"] = (values, dim)
        return FakeTensor([[0.25, 0.75]])

    torch = types.ModuleType("torch")
    torch.__dict__.update(inference_mode=inference_mode, softmax=softmax)
    monkeypatch.setitem(sys.modules, "torch", torch)

    def processor(*, images: Image.Image, return_tensors: str) -> dict[str, object]:
        seen["processor"] = (images.size, return_tensors)
        return {"pixel_values": pixels}

    class Model(FakeModel):
        def __call__(self, pixel_values: object) -> types.SimpleNamespace:
            seen["model"] = (pixel_values, inside_inference_mode)
            return types.SimpleNamespace(logits=logits)

    score = FalconsaiImageClassifier(Model(), processor).classify(
        _encode(_image(), "PNG")
    )

    assert type(score) is float
    assert score == 0.75
    assert seen == {
        "processor": ((64, 48), "pt"),
        "model": (pixels, True),
        "softmax": (logits, -1),
    }
