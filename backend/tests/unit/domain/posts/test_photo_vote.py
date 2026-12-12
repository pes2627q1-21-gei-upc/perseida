"""Vote for the best photo of an event (TG-67): the rules of a vote and of the best
photo."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from app.domain.posts.errors import (
    PHOTO_VOTE_NO_IMAGE,
    PHOTO_VOTE_OWN_POST,
    PHOTO_VOTE_WRONG_EVENT,
)
from app.domain.posts.models import Post, PostAuthor
from app.domain.posts.votes import PhotoTally, PhotoVote, best_photo
from app.domain.shared.errors import BusinessRuleViolation

NOW = datetime(2026, 12, 9, 20, 0, tzinfo=UTC)
EVENT_ID = uuid.uuid7()
AUTHOR = PostAuthor(id=uuid.uuid7(), name="Laia")
VOTER_ID = uuid.uuid7()


def _photo(
    image_path: str | None = "posts/a.jpg", event_id: uuid.UUID = EVENT_ID
) -> Post:
    return Post.create(
        event_id=event_id,
        author=AUTHOR,
        text="La Lluna",
        image_path=image_path,
        now=NOW,
    )


def test_tg67_a_vote_is_for_a_photo_of_the_event_by_someone_else() -> None:
    post = _photo()

    vote = PhotoVote.cast(event_id=EVENT_ID, voter_id=VOTER_ID, post=post, now=NOW)

    assert vote == PhotoVote(
        event_id=EVENT_ID, user_id=VOTER_ID, post_id=post.id, voted_at=NOW
    )


@pytest.mark.parametrize(
    ("post", "voter_id", "code"),
    [
        pytest.param(
            _photo(event_id=uuid.uuid7()),
            VOTER_ID,
            PHOTO_VOTE_WRONG_EVENT,
            id="other-event",
        ),
        pytest.param(
            _photo(image_path=None), VOTER_ID, PHOTO_VOTE_NO_IMAGE, id="no-photo"
        ),
        pytest.param(_photo(), AUTHOR.id, PHOTO_VOTE_OWN_POST, id="own-photo"),
    ],
)
def test_tg67_a_vote_breaking_a_rule_is_refused_with_its_code(
    post: Post, voter_id: uuid.UUID, code: str
) -> None:
    with pytest.raises(BusinessRuleViolation) as error:
        PhotoVote.cast(event_id=EVENT_ID, voter_id=voter_id, post=post)

    assert error.value.code == code


def test_tg67_a_vote_without_a_time_is_stamped_now() -> None:
    before = datetime.now(UTC)

    vote = PhotoVote.cast(event_id=EVENT_ID, voter_id=VOTER_ID, post=_photo())

    assert before <= vote.voted_at <= datetime.now(UTC)


def _tally(
    votes: int, minutes: int = 0, post_id: uuid.UUID | None = None
) -> PhotoTally:
    return PhotoTally(
        post_id=post_id or uuid.uuid7(),
        created_at=NOW + timedelta(minutes=minutes),
        votes=votes,
    )


def test_tg67_the_best_photo_is_the_most_voted() -> None:
    best = _tally(3, minutes=10)

    assert best_photo([_tally(1), best, _tally(2)]) == best


def test_tg67_on_a_tie_the_best_photo_is_the_oldest() -> None:
    oldest = _tally(2, minutes=0)

    assert best_photo([_tally(2, minutes=5), oldest]) == oldest


def test_tg67_on_a_tie_at_the_same_time_the_lowest_id_wins_whatever_the_order() -> None:
    low = _tally(2, post_id=uuid.UUID(int=1))
    high = _tally(2, post_id=uuid.UUID(int=2))

    assert best_photo([high, low]) == low
    assert best_photo([low, high]) == low


def test_tg67_there_is_no_best_photo_without_votes() -> None:
    assert best_photo([]) is None
    assert best_photo([_tally(0)]) is None


def test_tg67_the_best_photo_needs_only_one_vote() -> None:
    only = _tally(1)

    assert best_photo([only]) == only


def test_tg67_a_tally_is_not_mine_unless_said() -> None:
    assert _tally(1).voted_by_me is False


def test_tg67_votes_and_tallies_cannot_be_changed() -> None:
    vote = PhotoVote.cast(event_id=EVENT_ID, voter_id=VOTER_ID, post=_photo(), now=NOW)
    tally = _tally(1)

    with pytest.raises(ValidationError):
        vote.post_id = uuid.uuid7()  # type: ignore[misc]
    with pytest.raises(ValidationError):
        tally.votes = 2  # type: ignore[misc]
