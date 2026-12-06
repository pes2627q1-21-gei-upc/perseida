"""Moderation status and pending revision of a community post, TG-81 (task #707)."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError as PydanticValidationError

# The modules are imported, not the missing names: while they are missing, each test
# fails on its own instead of breaking the collection.
from app.domain.posts import models
from app.domain.posts.errors import (
    POST_MAX_LENGTH,
    POST_TEXT_EMPTY,
    POST_TEXT_TOO_LONG,
)
from app.domain.shared import moderation
from app.domain.shared.errors import DomainError, ValidationError
from app.domain.shared.moderation import Verdict

CREATED_AT = datetime(2026, 8, 12, 21, 0, tzinfo=UTC)
EDITED_AT = CREATED_AT + timedelta(hours=1)
NOW = CREATED_AT + timedelta(hours=2)
ORIGINAL = "Hem vist tres meteors"


def _status(value: str) -> moderation.ModerationStatus:
    return moderation.ModerationStatus(value)


def _post(text: str = ORIGINAL) -> models.Post:
    return models.Post.create(
        event_id=uuid.uuid7(),
        author=models.PostAuthor(id=uuid.uuid7(), name="Ada"),
        text=text,
        now=CREATED_AT,
    )


def _stored(status: str, *, version: int = 3) -> models.Post:
    """A post without revision, previously edited, as a repository would restore it."""
    return _post().model_copy(
        update={
            "moderation_status": _status(status),
            "version": version,
            "edited_at": EDITED_AT,
        }
    )


def _with_revision(
    status: str, *, text: str = "Eren quatre meteors", version: int = 4
) -> models.Post:
    revision = models.PostRevision(text=text, status=_status(status))
    return _stored("approved", version=version).model_copy(
        update={"pending_revision": revision}
    )


def _revision(text: str, status: str) -> models.PostRevision:
    return models.PostRevision(text=text, status=_status(status))


# --- Estat inicial i serialització (criteris 3 i 4) ---


def test_tg81_a_new_post_is_pending_in_its_first_version() -> None:
    post = _post()

    assert post.moderation_status is _status("pending")
    assert post.version == 1
    assert post.pending_revision is None


@pytest.mark.parametrize("status", ["pending", "approved", "in_review"])
def test_tg81_stored_moderation_data_is_restored(status: str) -> None:
    data = {**_post().model_dump(), "moderation_status": status, "version": 5}

    post = models.Post.model_validate(data)

    assert post.moderation_status is _status(status)
    assert post.version == 5
    assert post.pending_revision is None


def test_tg81_a_stored_revision_of_an_approved_post_is_restored() -> None:
    data = {
        **_post().model_dump(),
        "moderation_status": "approved",
        "version": 5,
        "pending_revision": {"text": "Un altre text", "status": "in_review"},
    }

    post = models.Post.model_validate(data)

    assert post.pending_revision == _revision("Un altre text", "in_review")


# --- Invariants d'estat, versió i revisió (criteri 7) ---


@pytest.mark.parametrize("status", ["pending", "in_review"])
def test_tg81_only_an_approved_post_can_have_a_revision(status: str) -> None:
    data = {
        **_post().model_dump(),
        "moderation_status": status,
        "pending_revision": {"text": "Un altre text", "status": "pending"},
    }

    with pytest.raises(PydanticValidationError):
        models.Post.model_validate(data)


@pytest.mark.parametrize("version", [0, -1])
def test_tg81_a_version_starts_at_one(version: int) -> None:
    data = {**_post().model_dump(), "version": version}

    with pytest.raises(PydanticValidationError):
        models.Post.model_validate(data)


def test_tg81_moderation_data_is_never_serialised() -> None:
    post = _with_revision("pending")

    hidden = {"moderation_status", "version", "pending_revision"}
    assert hidden <= set(models.Post.model_fields)
    assert not hidden & set(post.model_dump())
    assert not hidden & set(post.model_dump(mode="json"))
    assert "Eren quatre meteors" not in post.model_dump_json()


@pytest.mark.parametrize("status", ["pending", "in_review"])
def test_tg81_a_revision_is_pending_or_in_review(status: str) -> None:
    revision = _revision("Un altre text", status)

    assert revision.text == "Un altre text"
    assert revision.status is _status(status)


def test_tg81_a_revision_cannot_be_approved() -> None:
    revision_class = models.PostRevision
    approved = _status("approved")

    with pytest.raises((PydanticValidationError, DomainError)):
        revision_class(text="Un altre text", status=approved)


def test_tg81_a_revision_is_immutable() -> None:
    revision = _revision("Un altre text", "pending")

    with pytest.raises(PydanticValidationError):
        revision.text = "Canviat"  # type: ignore[misc]


# --- submit_edit: validació del text (criteri 5) ---


@pytest.mark.parametrize("status", ["pending", "approved", "in_review"])
@pytest.mark.parametrize(
    ("text", "code"),
    [
        ("", POST_TEXT_EMPTY),
        (" \n\t ", POST_TEXT_EMPTY),
        ("\u200c\u2800", POST_TEXT_EMPTY),
        ("a" * (POST_MAX_LENGTH + 1), POST_TEXT_TOO_LONG),
    ],
)
def test_tg81_an_invalid_edit_is_refused_like_a_new_post(
    status: str, text: str, code: str
) -> None:
    post = _stored(status)

    with pytest.raises(ValidationError) as error:
        post.submit_edit(text)

    assert error.value.code == code


@pytest.mark.parametrize("status", ["pending", "approved"])
def test_tg81_an_edit_is_cleaned_before_it_is_stored(status: str) -> None:
    result = _stored(status).submit_edit("  Text\x00 nou \n")

    if status == "approved":
        assert result.pending_revision == _revision("Text nou", "pending")
    else:
        assert result.text == "Text nou"


def test_tg81_an_edit_of_exactly_the_maximum_length_is_accepted() -> None:
    text = "a" * POST_MAX_LENGTH

    result = _stored("approved").submit_edit(f"  {text}  ")

    assert result.pending_revision == _revision(text, "pending")


# --- submit_edit: sense canvis ---


@pytest.mark.parametrize("status", ["pending", "approved", "in_review"])
def test_tg81_resubmitting_the_same_text_changes_nothing(status: str) -> None:
    post = _stored(status)

    result = post.submit_edit(f"  {ORIGINAL}\n")

    assert result == post
    assert result.version == 3


@pytest.mark.parametrize("status", ["pending", "in_review"])
def test_tg81_resubmitting_the_revision_text_changes_nothing(status: str) -> None:
    post = _with_revision(status)

    result = post.submit_edit("  Eren quatre meteors  ")

    assert result == post
    assert result.version == 4
    assert result.pending_revision == _revision("Eren quatre meteors", status)


# --- submit_edit: publicació mai aprovada ---


@pytest.mark.parametrize("status", ["pending", "in_review"])
def test_tg81_editing_a_never_approved_post_replaces_its_text(status: str) -> None:
    post = _stored(status)

    result = post.submit_edit("Text nou")

    assert result.text == "Text nou"
    assert result.moderation_status is _status("pending")
    assert result.version == 4
    assert result.pending_revision is None
    assert result.edited_at == EDITED_AT
    assert post.text == ORIGINAL
    assert post.version == 3
    assert post.moderation_status is _status(status)


# --- submit_edit: publicació aprovada (criteri 7) ---


def test_tg81_editing_an_approved_post_keeps_the_approved_text() -> None:
    post = _stored("approved")

    result = post.submit_edit("Text nou")

    assert result.text == ORIGINAL
    assert result.pending_revision == _revision("Text nou", "pending")
    assert result.moderation_status is _status("approved")
    assert result.version == 4
    assert result.edited_at == EDITED_AT
    assert post.pending_revision is None
    assert post.version == 3


@pytest.mark.parametrize("status", ["pending", "in_review"])
def test_tg81_a_new_edit_replaces_the_revision(status: str) -> None:
    post = _with_revision(status)

    result = post.submit_edit("Eren cinc meteors")

    assert result.text == ORIGINAL
    assert result.pending_revision == _revision("Eren cinc meteors", "pending")
    assert result.moderation_status is _status("approved")
    assert result.version == 5
    assert result.edited_at == EDITED_AT


@pytest.mark.parametrize("status", ["pending", "in_review"])
def test_tg81_going_back_to_the_approved_text_drops_the_revision(status: str) -> None:
    post = _with_revision(status)

    result = post.submit_edit(f" {ORIGINAL} ")

    assert result.text == ORIGINAL
    assert result.pending_revision is None
    assert result.moderation_status is _status("approved")
    assert result.version == 5
    assert result.edited_at == EDITED_AT


# --- apply_verdict ---


@pytest.mark.parametrize("verdict", list(Verdict))
@pytest.mark.parametrize("version", [2, 4])
@pytest.mark.parametrize("revision", [False, True])
def test_tg81_a_verdict_of_another_version_is_ignored(
    revision: bool, version: int, verdict: Verdict
) -> None:
    post = (
        _with_revision("pending", version=3)
        if revision
        else _stored("pending", version=3)
    )

    result = post.apply_verdict(version, verdict, now=NOW)

    assert result == post


@pytest.mark.parametrize(
    ("verdict", "expected"),
    [(Verdict.ALLOW, "approved"), (Verdict.FLAGGED, "in_review")],
)
def test_tg81_a_verdict_resolves_a_pending_post(
    verdict: Verdict, expected: str
) -> None:
    post = _post()

    result = post.apply_verdict(1, verdict, now=NOW)

    assert result.moderation_status is _status(expected)
    assert result.text == ORIGINAL
    assert result.version == 1
    assert result.edited_at is None
    assert result.pending_revision is None
    assert post.moderation_status is _status("pending")


@pytest.mark.parametrize("verdict", list(Verdict))
@pytest.mark.parametrize("status", ["approved", "in_review"])
def test_tg81_a_repeated_verdict_on_a_resolved_post_is_ignored(
    status: str, verdict: Verdict
) -> None:
    post = _stored(status)

    result = post.apply_verdict(3, verdict, now=NOW)

    assert result == post


def test_tg81_an_allowed_revision_becomes_the_text() -> None:
    post = _with_revision("pending")

    result = post.apply_verdict(4, Verdict.ALLOW, now=NOW)

    assert result.text == "Eren quatre meteors"
    assert result.edited_at == NOW
    assert result.pending_revision is None
    assert result.moderation_status is _status("approved")
    assert result.version == 4
    assert post.text == ORIGINAL
    assert post.pending_revision == _revision("Eren quatre meteors", "pending")


def test_tg81_an_allowed_revision_without_a_date_is_edited_now_in_utc() -> None:
    before = datetime.now(UTC)

    result = _with_revision("pending").apply_verdict(4, Verdict.ALLOW)

    assert result.edited_at is not None
    assert before <= result.edited_at <= datetime.now(UTC)
    assert result.edited_at.utcoffset() == timedelta(0)


def test_tg81_a_flagged_revision_goes_to_review_and_the_text_stays() -> None:
    post = _with_revision("pending")

    result = post.apply_verdict(4, Verdict.FLAGGED, now=NOW)

    assert result.text == ORIGINAL
    assert result.pending_revision == _revision("Eren quatre meteors", "in_review")
    assert result.moderation_status is _status("approved")
    assert result.version == 4
    assert result.edited_at == EDITED_AT


@pytest.mark.parametrize("verdict", list(Verdict))
def test_tg81_a_verdict_on_a_revision_in_review_is_ignored(verdict: Verdict) -> None:
    post = _with_revision("in_review")

    result = post.apply_verdict(4, verdict, now=NOW)

    assert result == post


# --- Post.edit() no toca la moderació (TG-81 2/8) ---


def test_tg81_edit_keeps_the_status_and_version_of_an_approved_post() -> None:
    post = _stored("approved", version=3)

    result = post.edit("Text nou", edited_at=NOW)

    assert result.moderation_status is _status("approved")
    assert result.version == 3
    assert result.pending_revision is None


def test_tg81_edit_keeps_the_pending_revision_of_an_approved_post() -> None:
    post = _with_revision("pending", version=4)

    result = post.edit("Text nou", edited_at=NOW)

    assert result.moderation_status is _status("approved")
    assert result.version == 4
    assert result.pending_revision == post.pending_revision


@pytest.mark.parametrize("status", ["pending", "in_review"])
def test_tg81_edit_keeps_the_status_of_a_never_approved_post(status: str) -> None:
    post = _stored(status, version=2)

    result = post.edit("Text nou", edited_at=NOW)

    assert result.moderation_status is _status(status)
    assert result.version == 2
    assert result.pending_revision is None


@pytest.mark.parametrize("status", ["pending", "approved", "in_review"])
def test_tg81_edit_still_changes_the_text_and_the_edit_date(status: str) -> None:
    post = _stored(status)

    result = post.edit("Text nou", edited_at=NOW)

    assert result.text == "Text nou"
    assert result.edited_at == NOW
    assert (result.id, result.event_id, result.author, result.created_at) == (
        post.id,
        post.event_id,
        post.author,
        post.created_at,
    )


# --- Propietat: seqüències d'edicions i veredictes (criteris 3, 4, 5 i 7) ---

# Few texts, so that sequences often resubmit or go back to a previous one.
_submissions = st.tuples(
    st.just("submit"),
    st.sampled_from([ORIGINAL, f"  {ORIGINAL} ", "Text B", "Text C", " Text C\n"]),
)
# (how many versions behind the current one, verdict); mostly the current one.
_verdicts = st.tuples(
    st.just("verdict"),
    st.tuples(st.sampled_from([0, 0, 0, 1, 2, -1]), st.sampled_from(list(Verdict))),
)


@given(operations=st.lists(st.one_of(_submissions, _verdicts), max_size=30))
def test_tg81_the_approved_text_only_changes_with_an_allow_of_the_current_version(
    operations: list[tuple[str, object]],
) -> None:
    post = _post()
    submitted = ORIGINAL  # last text sent by the author, cleaned
    approved: str | None = None  # last text that got an ALLOW of its version

    for kind, argument in operations:
        before = post
        if kind == "submit":
            assert isinstance(argument, str)
            post = before.submit_edit(argument)
            changed = argument.strip() != submitted
            submitted = argument.strip()
            assert post.version == before.version + int(changed)
            assert post.edited_at == before.edited_at
        else:
            assert isinstance(argument, tuple)
            behind, verdict = argument
            version = before.version - behind
            post = before.apply_verdict(version, verdict, now=NOW)
            assert post.version == before.version
            if version != before.version:
                assert post == before
            elif verdict is Verdict.ALLOW and (
                before.pending_revision.status is _status("pending")
                if before.pending_revision
                else before.moderation_status is _status("pending")
            ):
                approved = submitted

        if approved is None:
            assert post.moderation_status is not _status("approved")
            assert post.text == submitted
            assert post.pending_revision is None
        else:
            assert post.moderation_status is _status("approved")
            assert post.text == approved
            if submitted == approved:
                assert post.pending_revision is None
            else:
                assert post.pending_revision is not None
                assert post.pending_revision.text == submitted
