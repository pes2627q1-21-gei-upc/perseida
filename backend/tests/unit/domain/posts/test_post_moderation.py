"""Moderation status and pending revision of a community post.

TG-81 (task #707) and the human review of TG-812 (task #844).
"""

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
from app.domain.shared.errors import ConflictError, DomainError, ValidationError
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


@pytest.mark.parametrize("status", ["pending", "in_review", "rejected"])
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
@pytest.mark.parametrize("status", ["approved", "in_review", "rejected"])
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


# --- awaiting_verdict: espera un veredicte (TG-81 3/8, cua de moderació) ---


@pytest.mark.parametrize(
    ("post", "expected"),
    [
        pytest.param(_post(), True, id="nova"),
        pytest.param(_stored("pending"), True, id="pending"),
        pytest.param(_stored("approved"), False, id="approved"),
        pytest.param(_stored("in_review"), False, id="in_review"),
        pytest.param(_with_revision("pending"), True, id="revisio-pending"),
        pytest.param(_with_revision("in_review"), False, id="revisio-in_review"),
    ],
)
def test_tg81_awaiting_verdict_only_with_pending_content(
    post: models.Post, expected: bool
) -> None:
    assert post.awaiting_verdict is expected


def test_tg81_an_edit_of_an_approved_post_awaits_a_verdict() -> None:
    post = _stored("approved")

    assert post.submit_edit("Text nou").awaiting_verdict is True


def test_tg81_going_back_to_the_approved_text_awaits_no_verdict() -> None:
    post = _with_revision("pending")

    assert post.submit_edit(ORIGINAL).awaiting_verdict is False


@pytest.mark.parametrize("verdict", list(Verdict))
def test_tg81_a_resolved_post_awaits_no_verdict(verdict: Verdict) -> None:
    assert _post().apply_verdict(1, verdict, now=NOW).awaiting_verdict is False


def test_tg81_awaiting_verdict_is_never_serialised() -> None:
    post = _post()

    assert "awaiting_verdict" not in post.model_dump()
    assert "awaiting_verdict" not in post.model_dump(mode="json")


# --- awaiting_review: espera una moderadora (TG-812, cicle D) ---


@pytest.mark.parametrize(
    ("post", "expected"),
    [
        pytest.param(_post(), False, id="nova"),
        pytest.param(_stored("pending"), False, id="pending"),
        pytest.param(_stored("approved"), False, id="approved"),
        pytest.param(_stored("in_review"), True, id="in_review"),
        pytest.param(_stored("rejected"), False, id="rejected"),
        pytest.param(_with_revision("pending"), False, id="revisio-pending"),
        pytest.param(_with_revision("in_review"), True, id="revisio-in_review"),
        pytest.param(_with_revision("rejected"), False, id="revisio-rejected"),
    ],
)
def test_tg812_d_awaiting_review_only_with_content_in_review(
    post: models.Post, expected: bool
) -> None:
    assert post.awaiting_review is expected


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


# --- TG-812: revisió humana (criteris 4, 5 i 6) ---

REVISION = "Eren quatre meteors"


def _decision(value: str) -> moderation.ReviewDecision:
    return moderation.ReviewDecision(value)


def test_tg812_c4_a_stored_rejected_revision_is_restored() -> None:
    data = {
        **_post().model_dump(),
        "moderation_status": "approved",
        "version": 5,
        "pending_revision": {"text": "Un altre text", "status": "rejected"},
    }

    post = models.Post.model_validate(data)

    assert post.pending_revision == _revision("Un altre text", "rejected")


def test_tg812_c4_a_stored_rejected_post_is_restored() -> None:
    data = {**_post().model_dump(), "moderation_status": "rejected", "version": 5}

    post = models.Post.model_validate(data)

    assert post.moderation_status is _status("rejected")
    assert post.pending_revision is None


# --- resolve_review: publicació sense revisió ---


def test_tg812_c5_approving_a_post_in_review_publishes_it_as_it_is() -> None:
    post = _stored("in_review")

    result = post.resolve_review(3, _decision("approve"), now=NOW)

    assert result.moderation_status is _status("approved")
    assert result.text == ORIGINAL
    assert result.edited_at == EDITED_AT
    assert result.version == 3
    assert result.pending_revision is None
    assert post.moderation_status is _status("in_review")


def test_tg812_c4_rejecting_a_post_in_review_rejects_it() -> None:
    post = _stored("in_review")

    result = post.resolve_review(3, _decision("reject"), now=NOW)

    assert result.moderation_status is _status("rejected")
    assert result.text == ORIGINAL
    assert result.edited_at == EDITED_AT
    assert result.version == 3
    assert result.pending_revision is None
    assert post.moderation_status is _status("in_review")


# --- resolve_review: revisió d'una publicació aprovada ---


def test_tg812_c5_approving_a_revision_in_review_publishes_its_text() -> None:
    post = _with_revision("in_review")

    result = post.resolve_review(4, _decision("approve"), now=NOW)

    assert result.text == REVISION
    assert result.edited_at == NOW
    assert result.pending_revision is None
    assert result.moderation_status is _status("approved")
    assert result.version == 4
    assert post.text == ORIGINAL
    assert post.pending_revision == _revision(REVISION, "in_review")


def test_tg812_c4_rejecting_a_revision_in_review_keeps_the_approved_text() -> None:
    post = _with_revision("in_review")

    result = post.resolve_review(4, _decision("reject"), now=NOW)

    assert result.text == ORIGINAL
    assert result.pending_revision == _revision(REVISION, "rejected")
    assert result.moderation_status is _status("approved")
    assert result.edited_at == EDITED_AT
    assert result.version == 4
    assert post.pending_revision == _revision(REVISION, "in_review")


# --- resolve_review: conflictes (criteri 6) ---


@pytest.mark.parametrize("decision", ["approve", "reject"])
@pytest.mark.parametrize("offset", [-1, 1])
@pytest.mark.parametrize("revision", [False, True])
def test_tg812_c6_a_review_of_another_version_is_a_conflict(
    revision: bool, offset: int, decision: str
) -> None:
    post = _with_revision("in_review") if revision else _stored("in_review")

    with pytest.raises(ConflictError) as error:
        post.resolve_review(post.version + offset, _decision(decision), now=NOW)

    assert error.value.code == "MODERATION_REVIEW_CONFLICT"


@pytest.mark.parametrize("decision", ["approve", "reject"])
@pytest.mark.parametrize("status", ["pending", "approved", "rejected"])
def test_tg812_c6_a_post_not_in_review_cannot_be_reviewed(
    status: str, decision: str
) -> None:
    post = _stored(status)

    with pytest.raises(ConflictError) as error:
        post.resolve_review(3, _decision(decision), now=NOW)

    assert error.value.code == "MODERATION_REVIEW_CONFLICT"


@pytest.mark.parametrize("decision", ["approve", "reject"])
@pytest.mark.parametrize("status", ["pending", "rejected"])
def test_tg812_c6_a_revision_not_in_review_cannot_be_reviewed(
    status: str, decision: str
) -> None:
    post = _with_revision(status)

    with pytest.raises(ConflictError) as error:
        post.resolve_review(4, _decision(decision), now=NOW)

    assert error.value.code == "MODERATION_REVIEW_CONFLICT"


@pytest.mark.parametrize("second", ["approve", "reject"])
@pytest.mark.parametrize("first", ["approve", "reject"])
@pytest.mark.parametrize("revision", [False, True])
def test_tg812_c6_a_resolved_review_cannot_be_resolved_again(
    revision: bool, first: str, second: str
) -> None:
    post = _with_revision("in_review") if revision else _stored("in_review")
    resolved = post.resolve_review(post.version, _decision(first), now=NOW)

    with pytest.raises(ConflictError) as error:
        resolved.resolve_review(resolved.version, _decision(second), now=NOW)

    assert error.value.code == "MODERATION_REVIEW_CONFLICT"


# --- submit_edit: publicació rebutjada (criteri 4) ---


@pytest.mark.parametrize("text", ["Text nou", "a" * POST_MAX_LENGTH])
def test_tg812_c4_a_rejected_post_cannot_be_edited(text: str) -> None:
    post = _stored("rejected")

    with pytest.raises(ConflictError) as error:
        post.submit_edit(text)

    assert error.value.code == "POST_REJECTED"
    assert post.moderation_status is _status("rejected")
    assert post.text == ORIGINAL
    assert post.version == 3


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("", id="buit"),
        pytest.param(" \n\t ", id="nomes-espais"),
        pytest.param("a" * (POST_MAX_LENGTH + 1), id="1001-caracters"),
        pytest.param(ORIGINAL, id="mateix-text"),
        pytest.param(f"  {ORIGINAL}\n", id="mateix-text-amb-espais"),
    ],
)
def test_tg812_c4_a_rejected_post_refuses_any_edit_before_checking_the_text(
    text: str,
) -> None:
    post = _stored("rejected")

    with pytest.raises(ConflictError) as error:
        post.submit_edit(text)

    assert error.value.code == "POST_REJECTED"


def test_tg812_c4_a_post_rejected_in_review_cannot_be_edited() -> None:
    rejected = _stored("in_review").resolve_review(3, _decision("reject"), now=NOW)

    with pytest.raises(ConflictError) as error:
        rejected.submit_edit("Text nou")

    assert error.value.code == "POST_REJECTED"


# --- submit_edit: revisió rebutjada (criteri 4) ---


def test_tg812_c4_a_new_edit_replaces_a_rejected_revision() -> None:
    post = _with_revision("rejected")

    result = post.submit_edit("Eren cinc meteors")

    assert result.text == ORIGINAL
    assert result.pending_revision == _revision("Eren cinc meteors", "pending")
    assert result.moderation_status is _status("approved")
    assert result.version == 5
    assert result.edited_at == EDITED_AT
    assert post.pending_revision == _revision(REVISION, "rejected")


def test_tg812_c4_going_back_to_the_approved_text_drops_a_rejected_revision() -> None:
    post = _with_revision("rejected")

    result = post.submit_edit(f" {ORIGINAL} ")

    assert result.text == ORIGINAL
    assert result.pending_revision is None
    assert result.moderation_status is _status("approved")
    assert result.version == 5
    assert result.edited_at == EDITED_AT


def test_tg812_c4_resubmitting_the_rejected_revision_text_changes_nothing() -> None:
    post = _with_revision("rejected")

    result = post.submit_edit(f"  {REVISION}  ")

    assert result == post
    assert result.version == 4
    assert result.pending_revision == _revision(REVISION, "rejected")


# --- apply_verdict i awaiting_verdict amb contingut rebutjat ---


@pytest.mark.parametrize("verdict", list(Verdict))
def test_tg812_c4_a_verdict_on_a_rejected_revision_is_ignored(
    verdict: Verdict,
) -> None:
    post = _with_revision("rejected")

    result = post.apply_verdict(4, verdict, now=NOW)

    assert result == post


def test_tg812_c4_a_rejected_post_awaits_no_verdict() -> None:
    assert _stored("rejected").awaiting_verdict is False


def test_tg812_c4_a_rejected_revision_awaits_no_verdict() -> None:
    assert _with_revision("rejected").awaiting_verdict is False


@pytest.mark.parametrize("decision", ["approve", "reject"])
@pytest.mark.parametrize("revision", [False, True])
def test_tg812_c5_a_resolved_review_awaits_no_verdict(
    revision: bool, decision: str
) -> None:
    post = _with_revision("in_review") if revision else _stored("in_review")

    result = post.resolve_review(post.version, _decision(decision), now=NOW)

    assert result.awaiting_verdict is False


def test_tg812_the_review_data_is_never_serialised() -> None:
    post = _with_revision("in_review").resolve_review(4, _decision("reject"), now=NOW)

    assert "pending_revision" not in post.model_dump()
    assert REVISION not in post.model_dump_json()


# --- Propietat: seqüències d'edicions, veredictes i revisions (criteris 4, 5, 6) ---

# (how many versions behind the current one, decision); mostly the current one.
_reviews = st.tuples(
    st.just("review"),
    st.tuples(
        st.sampled_from([0, 0, 0, 1, -1]), st.sampled_from(["approve", "reject"])
    ),
)


def _waiting_for(post: models.Post, status: str) -> bool:
    """Whether the revision, or the post if it has none, is in ``status``."""
    revision = post.pending_revision
    current = revision.status if revision else post.moderation_status
    return current is _status(status)


class _Oracle:
    """What the author and the reviewers did, independently of the post."""

    def __init__(self) -> None:
        self.submitted = ORIGINAL  # last text sent by the author, cleaned
        self.approved: str | None = None  # last published text
        self.rejected = False  # the post itself was rejected by a person

    def submit(self, before: models.Post, text: str) -> models.Post:
        if self.rejected:
            with pytest.raises(ConflictError) as error:
                before.submit_edit(text)
            assert error.value.code == "POST_REJECTED"
            return before
        post = before.submit_edit(text)
        changed = text.strip() != self.submitted
        self.submitted = text.strip()
        assert post.version == before.version + int(changed)
        assert post.edited_at == before.edited_at
        return post

    def verdict(
        self, before: models.Post, behind: int, verdict: Verdict
    ) -> models.Post:
        version = before.version - behind
        post = before.apply_verdict(version, verdict, now=NOW)
        assert post.version == before.version
        if version != before.version:
            assert post == before
        elif verdict is Verdict.ALLOW and _waiting_for(before, "pending"):
            self.approved = self.submitted
        return post

    def review(self, before: models.Post, behind: int, decision: str) -> models.Post:
        version = before.version - behind
        if version != before.version or not _waiting_for(before, "in_review"):
            with pytest.raises(ConflictError) as error:
                before.resolve_review(version, _decision(decision), now=NOW)
            assert error.value.code == "MODERATION_REVIEW_CONFLICT"
            return before
        post = before.resolve_review(version, _decision(decision), now=NOW)
        assert post.version == before.version
        if decision == "approve":
            self.approved = self.submitted
        elif before.pending_revision is None:
            self.rejected = True
        else:
            assert post.pending_revision == _revision(self.submitted, "rejected")
        return post

    def check(self, post: models.Post) -> None:
        if self.rejected:
            assert post.moderation_status is _status("rejected")
            assert post.text == self.submitted
            assert post.pending_revision is None
        elif self.approved is None:
            assert post.moderation_status is not _status("approved")
            assert post.text == self.submitted
            assert post.pending_revision is None
        else:
            assert post.moderation_status is _status("approved")
            assert post.text == self.approved
            if self.submitted == self.approved:
                assert post.pending_revision is None
            else:
                assert post.pending_revision is not None
                assert post.pending_revision.text == self.submitted


@given(operations=st.lists(st.one_of(_submissions, _verdicts, _reviews), max_size=30))
def test_tg812_only_an_allow_or_an_approval_of_the_current_version_publishes(
    operations: list[tuple[str, object]],
) -> None:
    post = _post()
    oracle = _Oracle()

    for kind, argument in operations:
        if kind == "submit":
            assert isinstance(argument, str)
            post = oracle.submit(post, argument)
        elif kind == "verdict":
            assert isinstance(argument, tuple)
            post = oracle.verdict(post, *argument)
        else:
            assert isinstance(argument, tuple)
            post = oracle.review(post, *argument)
        oracle.check(post)
