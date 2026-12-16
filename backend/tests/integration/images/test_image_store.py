"""LocalImageStore with real files on disk (TG-96 criteria 2, 3 and 5; TG-68).

Pillow builds the uploads in memory; the store writes them under a temporary media
root, as nginx-proxy-manager would serve them from the `media_data` volume.
"""

import os
import uuid
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path

import pytest
from PIL import Image

from app.application.shared.error_codes import MEDIA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.posts.errors import INVALID_IMAGE, POST_IMAGE_MAX_SIDE
from app.domain.shared.errors import ValidationError
from app.infrastructure.images.image_store import LocalImageStore

GPS_INFO = 0x8825
ORIENTATION = 0x0112


def _encode(image: Image.Image, fmt: str, **options: object) -> bytes:
    buffer = BytesIO()
    image.save(buffer, format=fmt, **options)
    return buffer.getvalue()


def _photo_with_gps(size: tuple[int, int] = (64, 48)) -> bytes:
    exif = Image.Exif()
    exif[GPS_INFO] = {1: "N", 2: (41.0, 23.0, 0.0), 3: "E", 4: (2.0, 10.0, 0.0)}
    return _encode(Image.new("RGB", size, (20, 40, 90)), "JPEG", exif=exif)


def _open(root: Path, path: str) -> Image.Image:
    return Image.open(root / path)


@pytest.fixture
def store(tmp_path: Path) -> LocalImageStore:
    return LocalImageStore(tmp_path)


async def test_tg96_saves_a_jpeg_under_posts_and_returns_its_path(
    store: LocalImageStore, tmp_path: Path
) -> None:
    path = await store.save(_photo_with_gps())

    assert path.startswith("posts/")
    assert path.endswith(".jpg")
    with _open(tmp_path, path) as saved:
        assert saved.format == "JPEG"
        assert saved.size == (64, 48)


async def test_tg96_drops_the_exif_metadata_and_the_gps_location(
    store: LocalImageStore, tmp_path: Path
) -> None:
    path = await store.save(_photo_with_gps())

    with _open(tmp_path, path) as saved:
        assert GPS_INFO not in saved.getexif()
        assert "exif" not in saved.info


async def test_tg96_turns_the_photo_as_its_exif_said_before_dropping_it(
    store: LocalImageStore, tmp_path: Path
) -> None:
    # Orientation 6: the camera was turned; the pixels are stored sideways.
    exif = Image.Exif()
    exif[ORIENTATION] = 6
    upload = _encode(Image.new("RGB", (80, 40), "white"), "JPEG", exif=exif)

    path = await store.save(upload)

    with _open(tmp_path, path) as saved:
        assert saved.size == (40, 80)


async def test_tg96_shrinks_the_longest_side_to_2048_px_keeping_the_proportion(
    store: LocalImageStore, tmp_path: Path
) -> None:
    upload = _encode(Image.new("RGB", (4096, 1024), "navy"), "PNG")

    path = await store.save(upload)

    with _open(tmp_path, path) as saved:
        assert saved.size == (POST_IMAGE_MAX_SIDE, 512)


async def test_tg96_keeps_a_small_image_at_its_size(
    store: LocalImageStore, tmp_path: Path
) -> None:
    path = await store.save(_encode(Image.new("RGB", (300, 200), "navy"), "PNG"))

    with _open(tmp_path, path) as saved:
        assert saved.size == (300, 200)


async def test_tg96_keeps_a_transparent_image_as_png(
    store: LocalImageStore, tmp_path: Path
) -> None:
    upload = _encode(Image.new("RGBA", (32, 32), (255, 0, 0, 0)), "PNG")

    path = await store.save(upload)

    assert path.endswith(".png")
    with _open(tmp_path, path) as saved:
        assert saved.format == "PNG"
        assert saved.mode == "RGBA"


async def test_tg96_saves_an_opaque_png_and_a_webp_as_jpeg(
    store: LocalImageStore, tmp_path: Path
) -> None:
    opaque = _encode(Image.new("RGBA", (32, 32), (255, 0, 0, 255)), "PNG")
    webp = _encode(Image.new("RGB", (32, 32), "green"), "WEBP")

    for upload in (opaque, webp):
        path = await store.save(upload)
        assert path.endswith(".jpg")
        with _open(tmp_path, path) as saved:
            assert saved.format == "JPEG"


@pytest.mark.parametrize(
    "upload",
    [
        pytest.param(b"not an image at all", id="text"),
        pytest.param(b"", id="empty"),
        pytest.param(_encode(Image.new("RGB", (8, 8)), "GIF"), id="gif"),
        pytest.param(_encode(Image.new("RGB", (8, 8)), "BMP"), id="bmp"),
        pytest.param(_photo_with_gps()[:200], id="truncated-jpeg"),
    ],
)
async def test_tg96_refuses_anything_but_a_whole_jpeg_png_or_webp(
    store: LocalImageStore, tmp_path: Path, upload: bytes
) -> None:
    with pytest.raises(ValidationError) as caught:
        await store.save(upload)

    assert caught.value.code == INVALID_IMAGE
    assert not any(tmp_path.rglob("*.*"))


async def test_tg96_refuses_an_image_with_too_many_pixels_to_decode(
    store: LocalImageStore,
) -> None:
    # A few KB that would decode into hundreds of MB (decompression bomb). The
    # first one Pillow would still open; the second one it refuses itself.
    for size in ((9_000, 9_000), (20_000, 20_000)):
        upload = _encode(Image.new("1", size), "PNG")

        with pytest.raises(ValidationError) as caught:
            await store.save(upload)

        assert caught.value.code == INVALID_IMAGE


async def test_tg96_each_upload_gets_its_own_file(store: LocalImageStore) -> None:
    upload = _photo_with_gps()

    first = await store.save(upload)
    second = await store.save(upload)

    assert first != second


async def test_tg96_delete_removes_the_file(
    store: LocalImageStore, tmp_path: Path
) -> None:
    path = await store.save(_photo_with_gps())

    await store.delete(path)

    assert not (tmp_path / path).exists()


async def test_tg96_deleting_a_file_that_is_gone_is_not_an_error(
    store: LocalImageStore,
) -> None:
    await store.delete("posts/0190a000-0000-7000-8000-000000000000.jpg")


async def test_tg96_a_media_volume_that_cannot_be_written_is_unavailable(
    tmp_path: Path,
) -> None:
    # A file where the folder of the posts should be: nothing can be written there.
    (tmp_path / "posts").write_text("not a folder")
    store = LocalImageStore(tmp_path)

    with pytest.raises(ExternalServiceError) as caught:
        await store.save(_photo_with_gps())

    assert caught.value.code == MEDIA_UNAVAILABLE


async def test_tg96_a_file_that_cannot_be_removed_is_unavailable(
    store: LocalImageStore, tmp_path: Path
) -> None:
    # A folder at the path of the image: unlink refuses it.
    (tmp_path / "posts" / "stuck.jpg").mkdir(parents=True)

    with pytest.raises(ExternalServiceError) as caught:
        await store.delete("posts/stuck.jpg")

    assert caught.value.code == MEDIA_UNAVAILABLE


# --- Folder of the stories (TG-68, task TG-838) ---


def _stored_uuid(path: str, folder: str, extension: str) -> uuid.UUID:
    prefix, _, name = path.partition("/")
    stem, _, suffix = name.partition(".")
    assert (prefix, suffix) == (folder, extension)
    return uuid.UUID(stem)


async def test_tg68_saves_a_jpeg_under_the_folder_it_is_given(tmp_path: Path) -> None:
    store = LocalImageStore(tmp_path, folder="stories")

    path = await store.save(_photo_with_gps())

    assert _stored_uuid(path, "stories", "jpg").version == 7
    assert (tmp_path / path).is_file()
    assert (tmp_path / path).parent == tmp_path / "stories"
    assert not (tmp_path / "posts").exists()
    with _open(tmp_path, path) as saved:
        assert saved.format == "JPEG"


async def test_tg68_saves_a_transparent_png_under_the_folder_it_is_given(
    tmp_path: Path,
) -> None:
    store = LocalImageStore(tmp_path, folder="stories")
    upload = _encode(Image.new("RGBA", (32, 32), (255, 0, 0, 0)), "PNG")

    path = await store.save(upload)

    _stored_uuid(path, "stories", "png")
    assert (tmp_path / "stories" / path.removeprefix("stories/")).is_file()


async def test_tg68_delete_removes_a_file_of_the_folder_it_is_given(
    tmp_path: Path,
) -> None:
    store = LocalImageStore(tmp_path, folder="stories")
    path = await store.save(_photo_with_gps())

    await store.delete(path)

    assert not (tmp_path / path).exists()


# --- list_older_than (TG-843) ---

CUTOFF = datetime(2026, 12, 13, 21, 0, 0, tzinfo=UTC)


def _write_aged(path: Path, modified: datetime) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"image")
    stamp = modified.timestamp()
    os.utime(path, (stamp, stamp))


async def test_tg843_lists_the_files_of_its_folder_older_than_the_cutoff(
    tmp_path: Path,
) -> None:
    store = LocalImageStore(tmp_path, folder="stories")
    _write_aged(tmp_path / "stories" / "old.jpg", CUTOFF - timedelta(hours=3))
    _write_aged(tmp_path / "stories" / "older.png", CUTOFF - timedelta(days=2))
    _write_aged(tmp_path / "stories" / "new.jpg", CUTOFF + timedelta(minutes=1))

    listed = await store.list_older_than(CUTOFF)

    assert sorted(listed) == ["stories/old.jpg", "stories/older.png"]


async def test_tg843_the_cutoff_is_strict(tmp_path: Path) -> None:
    store = LocalImageStore(tmp_path, folder="stories")
    _write_aged(tmp_path / "stories" / "edge.jpg", CUTOFF)
    _write_aged(tmp_path / "stories" / "before.jpg", CUTOFF - timedelta(seconds=1))

    assert await store.list_older_than(CUTOFF) == ["stories/before.jpg"]


async def test_tg843_ignores_the_part_files_of_writes_in_progress(
    tmp_path: Path,
) -> None:
    store = LocalImageStore(tmp_path, folder="stories")
    _write_aged(tmp_path / "stories" / "half.jpg.part", CUTOFF - timedelta(days=2))
    _write_aged(tmp_path / "stories" / "done.jpg", CUTOFF - timedelta(days=2))

    assert await store.list_older_than(CUTOFF) == ["stories/done.jpg"]


async def test_tg843_ignores_subfolders_and_the_other_folders(tmp_path: Path) -> None:
    store = LocalImageStore(tmp_path, folder="stories")
    old = CUTOFF - timedelta(days=2)
    _write_aged(tmp_path / "stories" / "mine.jpg", old)
    _write_aged(tmp_path / "stories" / "nested" / "deep.jpg", old)
    _write_aged(tmp_path / "posts" / "other.jpg", old)
    _write_aged(tmp_path / "root.jpg", old)

    assert await store.list_older_than(CUTOFF) == ["stories/mine.jpg"]


async def test_tg843_a_missing_folder_is_an_empty_list(tmp_path: Path) -> None:
    store = LocalImageStore(tmp_path, folder="stories")

    assert await store.list_older_than(CUTOFF) == []


async def test_tg843_the_listed_paths_can_be_deleted_with_the_same_store(
    tmp_path: Path,
) -> None:
    store = LocalImageStore(tmp_path, folder="stories")
    _write_aged(tmp_path / "stories" / "old.jpg", CUTOFF - timedelta(days=2))

    [path] = await store.list_older_than(CUTOFF)
    await store.delete(path)

    assert not (tmp_path / path).exists()


async def test_tg843_a_folder_that_cannot_be_listed_is_unavailable(
    tmp_path: Path,
) -> None:
    # The folder is a plain file: listing it fails with something else than "missing".
    (tmp_path / "stories").write_bytes(b"not a folder")
    store = LocalImageStore(tmp_path, folder="stories")

    with pytest.raises(ExternalServiceError) as caught:
        await store.list_older_than(CUTOFF)

    assert caught.value.code == MEDIA_UNAVAILABLE


async def test_tg81_read_returns_the_exact_bytes_of_a_saved_image(
    store: LocalImageStore, tmp_path: Path
) -> None:
    # TG-81 criteri 5: the moderation worker reads the image of a post to evaluate it.
    path = await store.save(_photo_with_gps())

    data = await store.read(path)

    assert data is not None
    assert data == (tmp_path / path).read_bytes()


async def test_tg81_reading_a_file_that_is_gone_returns_none(
    store: LocalImageStore,
) -> None:
    # TG-81 criteri 5: a missing image goes to human review, not to a retry.
    data = await store.read("posts/0190a000-0000-7000-8000-000000000000.jpg")

    assert data is None


async def test_tg81_a_file_that_cannot_be_read_is_unavailable(
    store: LocalImageStore, tmp_path: Path
) -> None:
    # TG-81 criteri 6: a folder at the path of the image, so reading it fails with
    # an error other than "not found" (also as root): the worker retries later.
    (tmp_path / "posts" / "stuck.jpg").mkdir(parents=True)

    with pytest.raises(ExternalServiceError) as caught:
        await store.read("posts/stuck.jpg")

    assert caught.value.code == MEDIA_UNAVAILABLE


def _outside_the_root(tmp_path: Path, escape: str) -> tuple[LocalImageStore, Path, str]:
    """A store rooted at ``media`` and a file outside it, reachable by ``escape``."""
    root = tmp_path / "media"
    (root / "posts").mkdir(parents=True)
    outside = tmp_path / "other" / "outside.jpg"
    outside.parent.mkdir()
    outside.write_bytes(b"synthetic bytes outside the media root")
    paths = {
        "parent": "../other/outside.jpg",
        "nested-parent": "posts/../../other/outside.jpg",
        "absolute": str(outside),
    }
    return LocalImageStore(root), outside, paths[escape]


ESCAPES = ["parent", "nested-parent", "absolute"]


@pytest.mark.parametrize("escape", ESCAPES)
async def test_tg81_a_path_outside_the_media_root_is_read_as_missing(
    tmp_path: Path, escape: str
) -> None:
    # TG-81 criteri 11: defence in depth, only the media volume is ever read.
    store, _, path = _outside_the_root(tmp_path, escape)

    assert await store.read(path) is None


@pytest.mark.parametrize("escape", ESCAPES)
async def test_tg81_a_path_outside_the_media_root_is_never_deleted(
    tmp_path: Path, escape: str
) -> None:
    # TG-81 criteri 11: defence in depth, only the media volume is ever written.
    store, outside, path = _outside_the_root(tmp_path, escape)

    await store.delete(path)

    assert outside.read_bytes() == b"synthetic bytes outside the media root"
