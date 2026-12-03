"""TG-101: image classifier with real Pillow images and a simulated model."""

import contextlib
import io
import logging
import struct
import sys
import types
import zlib
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from PIL import Image, ImageFile, ImageOps
from PIL.JpegImagePlugin import JpegImageFile

from app import image_classifier
from app.classifiers import UnreadableImageError
from app.image_classifier import FalconsaiImageClassifier
from app.main import create_app
from tests.fakes import Service, assert_problem, wait_until_loaded

JPEG_PIXEL_LIMIT = 50_000_000  # also MPO
OTHER_PIXEL_LIMIT = 25_000_000  # PNG, WEBP and GIF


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
        # Returned one per evaluation; then 0.25.
        self.scores: list[float] = []

    def __call__(
        self, model: object, processor: object, image: Image.Image, index: int
    ) -> float:
        self.images.append(image.copy())
        self.indexes.append(index)
        if self.error is not None:
            raise self.error
        return self.scores.pop(0) if self.scores else 0.25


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


def _sized(format_: str, size: tuple[int, int]) -> bytes:
    if format_ == "MPO":
        return _encode(
            _image(size), format_, save_all=True, append_images=[_image(size)]
        )
    return _encode(_image(size, "L"), format_)


# 10000 x 5000 and 5000 x 5000 are the limits. The JPEG case also catches a check
# made after ``draft``, which shrinks the size.
@pytest.mark.parametrize(
    ("format_", "size"),
    [
        ("JPEG", (10_000, 5001)),
        ("MPO", (10_000, 5001)),
        ("PNG", (5000, 5001)),
        ("WEBP", (5000, 5001)),
        ("GIF", (5000, 5001)),
    ],
)
def test_tg101_too_many_pixels_is_unreadable_before_decoding(
    inference: Inference,
    decodes: list[str],
    format_: str,
    size: tuple[int, int],
) -> None:
    data = _sized(format_, size)
    decodes.clear()

    with pytest.raises(UnreadableImageError):
        _classify(data)

    assert decodes == []
    assert inference.images == []


@pytest.mark.parametrize(
    ("format_", "size", "limit"),
    [
        ("JPEG", (10_000, 5000), JPEG_PIXEL_LIMIT),
        ("MPO", (10_000, 5000), JPEG_PIXEL_LIMIT),
        ("PNG", (5000, 5000), OTHER_PIXEL_LIMIT),
        ("WEBP", (5000, 5000), OTHER_PIXEL_LIMIT),
        ("GIF", (5000, 5000), OTHER_PIXEL_LIMIT),
    ],
)
def test_tg101_exactly_the_pixel_limit_is_evaluated(
    inference: Inference, format_: str, size: tuple[int, int], limit: int
) -> None:
    assert size[0] * size[1] == limit
    data = _sized(format_, size)
    with Image.open(io.BytesIO(data)) as image:
        assert image.format == format_

    assert _classify(data) == 0.25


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


# Transparency normalisation: one evaluation over white and one over black.

WHITE, BLACK = (255, 255, 255), (0, 0, 0)
COLOR = (200, 0, 0)


def _half(
    mode: str, clear: Any, solid: Any, size: tuple[int, int] = (64, 48)
) -> Image.Image:
    """Left half ``clear``, right half ``solid``."""
    image = Image.new(mode, size, clear)
    image.paste(solid, (size[0] // 2, 0, size[0], size[1]))
    return image


def _palette_png(format_: str) -> bytes:
    image = _half("P", 0, 1)
    image.putpalette([0, 255, 0, *COLOR])
    return _encode(image, format_, transparency=0)


def _close(pixel: object, expected: tuple[int, ...], tolerance: int = 2) -> bool:
    assert isinstance(pixel, tuple)
    return all(abs(a - b) <= tolerance for a, b in zip(pixel, expected, strict=True))


def _backgrounds(
    images: list[Image.Image], solid: tuple[int, int, int], tolerance: int
) -> None:
    """Both backgrounds show through the left half; the right half is unchanged."""
    assert [(i.mode, i.size) for i in images] == [("RGB", (64, 48))] * 2
    left = sorted((i.getpixel((8, 24)) for i in images), key=str)
    assert _close(left[0], BLACK, tolerance)
    assert _close(left[1], WHITE, tolerance)
    for image in images:
        assert _close(image.getpixel((56, 24)), solid, tolerance)


@pytest.mark.parametrize(
    ("data", "solid", "tolerance"),
    [
        pytest.param(
            _encode(_half("RGBA", (0, 255, 0, 0), (*COLOR, 255)), "PNG"),
            COLOR,
            2,
            id="rgba-png",
        ),
        pytest.param(
            _encode(
                _half("RGBA", (0, 255, 0, 0), (*COLOR, 255)), "WEBP", lossless=True
            ),
            COLOR,
            2,
            id="rgba-webp",
        ),
        pytest.param(
            _encode(_half("LA", (40, 0), (90, 255)), "PNG"),
            (90, 90, 90),
            2,
            id="la-png",
        ),
        pytest.param(_palette_png("PNG"), COLOR, 2, id="p-trns-png"),
        pytest.param(_palette_png("GIF"), COLOR, 2, id="p-trns-gif"),
        pytest.param(
            _encode(_half("L", 40, 90), "PNG", transparency=40),
            (90, 90, 90),
            2,
            id="l-trns",
        ),
        pytest.param(
            _encode(_half("RGB", (0, 255, 0), COLOR), "PNG", transparency=(0, 255, 0)),
            COLOR,
            2,
            id="rgb-trns",
        ),
    ],
)
def test_tg101_transparency_is_evaluated_over_white_and_black(
    inference: Inference, data: bytes, solid: tuple[int, int, int], tolerance: int
) -> None:
    _classify(data)

    _backgrounds(inference.images, solid, tolerance)


def test_tg101_partial_transparency_is_blended_with_each_background(
    inference: Inference,
) -> None:
    _classify(_encode(_image(mode="RGBA", color=(*COLOR, 128)), "PNG"))

    pixels = sorted((i.getpixel((8, 8)) for i in inference.images), key=str)
    assert len(pixels) == 2
    assert _close(pixels[0], (100, 0, 0))
    assert _close(pixels[1], (227, 127, 127))


@pytest.mark.parametrize("scores", [[0.9, 0.2], [0.2, 0.9]])
def test_tg101_transparent_image_scores_the_maximum(
    inference: Inference, scores: list[float]
) -> None:
    inference.scores = list(scores)

    assert _classify(_palette_png("PNG")) == 0.9
    assert len(inference.images) == 2


def test_tg101_large_transparent_image_is_reduced_twice(
    inference: Inference,
) -> None:
    _classify(_encode(_image((2000, 1000), "RGBA"), "PNG"))

    assert [i.size for i in inference.images] == [(448, 224)] * 2


@pytest.mark.parametrize("format_", ["PNG", "GIF"])
def test_tg101_palette_without_transparency_is_evaluated_once(
    inference: Inference, format_: str
) -> None:
    _classify(_encode(_image(mode="P"), format_))

    assert len(inference.images) == 1


# Accepted modes and formats.


def test_tg101_16_bit_png_is_unreadable(inference: Inference) -> None:
    data = _encode(_image(mode="I;16", color=1000), "PNG")
    with Image.open(io.BytesIO(data)) as image:
        assert image.mode == "I;16"

    with pytest.raises(UnreadableImageError):
        _classify(data)

    assert inference.images == []


# No accepted format produces most of these modes, so the opening is simulated.
@pytest.mark.parametrize("mode", ["I", "F", "I;16", "I;16B", "I;16L", "I;16N"])
def test_tg101_high_depth_modes_are_unreadable(
    inference: Inference, monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    def opened(*_: object, **__: object) -> Image.Image:
        image = Image.new(mode, (8, 8))
        image.format = "PNG"
        return image

    monkeypatch.setattr(Image, "open", opened)

    with pytest.raises(UnreadableImageError):
        _classify(b"image")

    assert inference.images == []


@pytest.mark.parametrize("format_", ["BMP", "TIFF", "ICO", "PPM", "TGA"])
def test_tg101_other_formats_are_unreadable(inference: Inference, format_: str) -> None:
    data = _encode(_image(), format_)
    with Image.open(io.BytesIO(data)) as image:
        assert image.format == format_

    with pytest.raises(UnreadableImageError):
        _classify(data)

    assert inference.images == []


# EXIF orientation.

ORIENTATION = 0x0112
QUADRANTS = [(220, 0, 0), (0, 220, 0), (0, 0, 220), (220, 220, 0)]


def _quadrants(size: tuple[int, int], mode: str = "RGB") -> Image.Image:
    width, height = size[0] // 2, size[1] // 2
    image = Image.new(mode, size)
    for number, color in enumerate(QUADRANTS):
        left, top = (number % 2) * width, (number // 2) * height
        image.paste(Image.new("RGB", (width, height), color), (left, top))
    return image


def _oriented(image: Image.Image, format_: str, orientation: int) -> bytes:
    exif = Image.Exif()
    exif[ORIENTATION] = orientation
    return _encode(image, format_, exif=exif, quality=95)


def _corners(image: Image.Image) -> list[object]:
    width, height = image.size
    return [
        image.getpixel((x, y))
        for y in (height // 4, 3 * height // 4)
        for x in (width // 4, 3 * width // 4)
    ]


def _assert_same_picture(seen: Image.Image, data: bytes) -> None:
    with Image.open(io.BytesIO(data)) as original:
        expected = ImageOps.exif_transpose(original).convert("RGB")
    expected.thumbnail((448, 448))
    assert seen.size == expected.size
    for pixel, wanted in zip(_corners(seen), _corners(expected), strict=True):
        assert isinstance(wanted, tuple)
        assert _close(pixel, wanted, 12)


@pytest.mark.parametrize("orientation", range(2, 9))
@pytest.mark.parametrize("format_", ["JPEG", "PNG", "WEBP"])
def test_tg101_exif_orientation_is_applied(
    inference: Inference, format_: str, orientation: int
) -> None:
    data = _oriented(_quadrants((128, 96)), format_, orientation)

    _classify(data)

    [seen] = inference.images
    _assert_same_picture(seen, data)


def test_tg101_exif_orientation_is_applied_to_a_reduced_jpeg(
    inference: Inference,
) -> None:
    data = _oriented(_quadrants((2000, 1000)), "JPEG", 6)

    _classify(data)

    [seen] = inference.images
    assert seen.size == (224, 448)
    _assert_same_picture(seen, data)


def test_tg101_exif_orientation_is_applied_with_transparency(
    inference: Inference,
) -> None:
    data = _oriented(_quadrants((128, 96), "RGBA"), "PNG", 6)

    _classify(data)

    assert len(inference.images) == 2
    for seen in inference.images:
        _assert_same_picture(seen, data)


def test_tg101_rotated_image_over_the_limit_is_not_decoded(
    inference: Inference, decodes: list[str]
) -> None:
    data = _oriented(_image((10_000, 5001), "L"), "JPEG", 6)
    decodes.clear()

    with pytest.raises(UnreadableImageError):
        _classify(data)

    assert decodes == []


# Server failures: an invalid score or running out of memory.


def _assert_server_failure(data: bytes) -> None:
    with pytest.raises(Exception) as raised:  # noqa: B017  the type is not fixed
        _classify(data)

    assert not isinstance(raised.value, UnreadableImageError)


@contextlib.contextmanager
def _real_classifier_app(*, raise_server_exceptions: bool) -> Iterator[TestClient]:
    """The app with the real image classifier and a simulated model."""
    app = create_app(
        text_provider=Service().load_text,
        image_provider=lambda: FalconsaiImageClassifier(FakeModel(), object()),
    )
    with TestClient(app, raise_server_exceptions=raise_server_exceptions) as client:
        wait_until_loaded(client)
        yield client


def _post_image(data: bytes) -> Response:
    with _real_classifier_app(raise_server_exceptions=False) as client:
        response: Response = client.post("/evaluate/image", content=data)
    return response


INVALID_SCORES = [
    pytest.param(float("nan"), id="nan"),
    pytest.param(float("inf"), id="inf"),
    pytest.param(float("-inf"), id="minus-inf"),
    pytest.param(-0.01, id="negative"),
    pytest.param(1.01, id="above-one"),
    pytest.param(True, id="true"),
    pytest.param(False, id="false"),
    pytest.param(None, id="none"),
    pytest.param("0.5", id="text"),
]


@pytest.mark.parametrize("position", [0, 1], ids=["first-view", "second-view"])
@pytest.mark.parametrize("invalid", INVALID_SCORES)
def test_tg101_invalid_score_of_any_view_is_a_server_failure(
    inference: Inference, invalid: Any, position: int
) -> None:
    inference.scores = [0.1, 0.1]
    inference.scores[position] = invalid

    _assert_server_failure(_palette_png("PNG"))


@pytest.mark.parametrize("position", [0, 1], ids=["first-view", "second-view"])
@pytest.mark.parametrize("invalid", INVALID_SCORES)
def test_tg101_invalid_score_of_any_view_is_500(
    inference: Inference, invalid: Any, position: int
) -> None:
    inference.scores = [0.1, 0.1]
    inference.scores[position] = invalid

    response = _post_image(_palette_png("PNG"))

    assert_problem(response, 500, "INTERNAL_ERROR")
    assert "allow" not in response.text


@pytest.mark.parametrize(
    ("scores", "highest"),
    [([0.0, 0.0], 0.0), ([0.0, 1.0], 1.0), ([1.0, 0.0], 1.0)],
)
def test_tg101_scores_at_the_range_limits_are_valid(
    inference: Inference, scores: list[float], highest: float
) -> None:
    inference.scores = list(scores)

    assert _classify(_palette_png("PNG")) == highest


# One point of failure for each step of decoding and normalising.
MEMORY_FAILURE_POINTS = [
    pytest.param(Image, "open", id="open"),
    pytest.param(ImageFile.ImageFile, "load", id="load"),
    pytest.param(Image.Image, "convert", id="convert"),
    pytest.param(Image.Image, "thumbnail", id="thumbnail"),
    pytest.param(ImageOps, "exif_transpose", id="orientation"),
    pytest.param(Image, "alpha_composite", id="composite"),
]


def _out_of_memory(*_: object, **__: object) -> None:
    raise MemoryError("zzmarcador")


@pytest.mark.parametrize(("target", "name"), MEMORY_FAILURE_POINTS)
def test_tg101_memory_error_is_not_reported_as_unreadable(
    inference: Inference,
    monkeypatch: pytest.MonkeyPatch,
    target: object,
    name: str,
) -> None:
    data = _palette_png("PNG")
    monkeypatch.setattr(target, name, _out_of_memory)

    _assert_server_failure(data)

    assert inference.images == []


@pytest.mark.parametrize(("target", "name"), MEMORY_FAILURE_POINTS)
def test_tg101_memory_error_is_500_and_logs_only_its_type(
    inference: Inference,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    target: object,
    name: str,
) -> None:
    caplog.set_level(logging.DEBUG)
    data = _palette_png("PNG")

    # An exception that escapes the app would be logged by the server with its
    # message, so here the client re-raises it.
    with _real_classifier_app(raise_server_exceptions=True) as client:
        monkeypatch.setattr(target, name, _out_of_memory)
        response = client.post("/evaluate/image", content=data)

    assert_problem(response, 500, "INTERNAL_ERROR")
    errors = [r.getMessage() for r in caplog.records if r.levelno >= logging.ERROR]
    assert any("MemoryError" in message for message in errors)
    assert "zzmarcador" not in caplog.text
    assert all("zzmarcador" not in str(record.__dict__) for record in caplog.records)
