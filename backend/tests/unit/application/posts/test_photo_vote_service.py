"""PhotoVoteService (TG-67): voting, moving and withdrawing the vote, and the best
photo of an event."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.posts.photo_vote_service import BestPhoto, PhotoVoteService
from app.domain.posts.errors import PHOTO_VOTE_OWN_POST, POST_NOT_FOUND
from app.domain.posts.models import Post, PostAuthor
from app.domain.posts.votes import PhotoTally, PhotoVote
from app.domain.shared.errors import BusinessRuleViolation, NotFoundError
from app.domain.shared.moderation import ModerationStatus
from tests.factories.events import make_event
from tests.fakes.events import FakeEventRepository
from tests.fakes.posts import FakePhotoVoteRepository, FakePostRepository

NOW = datetime(2026, 12, 9, 20, 0, tzinfo=UTC)
EVENT = make_event(NOW)
LAIA = PostAuthor(id=uuid.uuid7(), name="Laia")
PAU = PostAuthor(id=uuid.uuid7(), name="Pau")
ME = uuid.uuid7()
OTHER = uuid.uuid7()


def _photo(
    author: PostAuthor,
    minutes: int = 0,
    status: ModerationStatus = ModerationStatus.APPROVED,
) -> Post:
    return Post.create(
        event_id=EVENT.id,
        author=author,
        text="Perseids",
        image_path=f"posts/{uuid.uuid7()}.jpg",
        now=NOW + timedelta(minutes=minutes),
    ).model_copy(update={"moderation_status": status})


FIRST = _photo(LAIA)
SECOND = _photo(PAU, minutes=5)
# The posts on the page the tallies are asked for (review of PR #286).
PAGE = [FIRST.id, SECOND.id]


def _service(
    hidden: set[uuid.UUID] | None = None,
) -> tuple[PhotoVoteService, FakePostRepository, FakePhotoVoteRepository]:
    posts = FakePostRepository([FIRST, SECOND])
    votes = FakePhotoVoteRepository(posts, hidden)
    return PhotoVoteService(posts, FakeEventRepository([EVENT]), votes), posts, votes


async def test_tg67_a_vote_counts_for_its_photo_and_marks_mine() -> None:
    service, _, _ = _service()

    await service.vote(EVENT.id, ME, FIRST.id)

    tallies = await service.tallies(EVENT.id, ME, PAGE)
    assert tallies == {
        FIRST.id: PhotoTally(
            post_id=FIRST.id, created_at=FIRST.created_at, votes=1, voted_by_me=True
        )
    }
    assert (await service.tallies(EVENT.id, OTHER, PAGE))[FIRST.id].voted_by_me is False


async def test_tg67_voting_another_photo_moves_the_vote() -> None:
    service, _, _ = _service()

    await service.vote(EVENT.id, ME, FIRST.id)
    await service.vote(EVENT.id, ME, SECOND.id)

    tallies = await service.tallies(EVENT.id, ME, PAGE)
    assert set(tallies) == {SECOND.id}
    assert tallies[SECOND.id].votes == 1


async def test_tg67_voting_the_same_photo_twice_counts_once() -> None:
    service, _, _ = _service()

    await service.vote(EVENT.id, ME, FIRST.id)
    await service.vote(EVENT.id, ME, FIRST.id)

    assert (await service.tallies(EVENT.id, ME, PAGE))[FIRST.id].votes == 1


async def test_tg67_a_withdrawn_vote_no_longer_counts_even_withdrawn_twice() -> None:
    service, _, _ = _service()
    await service.vote(EVENT.id, ME, FIRST.id)

    await service.withdraw(EVENT.id, ME)
    await service.withdraw(EVENT.id, ME)

    assert await service.tallies(EVENT.id, ME, PAGE) == {}


async def test_tg67_nobody_can_vote_their_own_photo() -> None:
    service, _, votes = _service()

    with pytest.raises(BusinessRuleViolation) as error:
        await service.vote(EVENT.id, LAIA.id, FIRST.id)

    assert error.value.code == PHOTO_VOTE_OWN_POST
    assert votes.votes == {}


async def test_tg67_voting_a_post_that_does_not_exist_is_404() -> None:
    service, _, _ = _service()

    with pytest.raises(NotFoundError) as error:
        await service.vote(EVENT.id, ME, uuid.uuid7())

    assert error.value.code == POST_NOT_FOUND


@pytest.mark.parametrize("action", ["vote", "withdraw", "best"])
async def test_tg67_an_event_that_does_not_exist_is_404(action: str) -> None:
    service, _, _ = _service()
    unknown = uuid.uuid7()

    with pytest.raises(NotFoundError) as error:
        if action == "vote":
            await service.vote(unknown, ME, FIRST.id)
        elif action == "withdraw":
            await service.withdraw(unknown, ME)
        else:
            await service.best_photo(unknown, ME)

    assert error.value.code == "EVENT_NOT_FOUND"


async def test_tg67_the_best_photo_is_the_most_voted_with_its_votes() -> None:
    service, _, _ = _service()
    await service.vote(EVENT.id, ME, SECOND.id)
    await service.vote(EVENT.id, OTHER, SECOND.id)
    await service.vote(EVENT.id, LAIA.id, SECOND.id)
    await service.vote(EVENT.id, PAU.id, FIRST.id)

    best = await service.best_photo(EVENT.id, ME)

    assert best == BestPhoto(
        post=SECOND,
        tally=PhotoTally(
            post_id=SECOND.id, created_at=SECOND.created_at, votes=3, voted_by_me=True
        ),
    )


async def test_tg67_on_a_tie_the_best_photo_is_the_oldest() -> None:
    service, _, _ = _service()
    await service.vote(EVENT.id, ME, SECOND.id)
    await service.vote(EVENT.id, OTHER, FIRST.id)

    best = await service.best_photo(EVENT.id, ME)

    assert best is not None
    assert best.post == FIRST


async def test_tg67_there_is_no_best_photo_without_votes() -> None:
    service, _, _ = _service()

    assert await service.best_photo(EVENT.id, ME) is None


async def test_tg67_a_hidden_photo_does_not_count() -> None:
    service, _, _ = _service(hidden={SECOND.id})
    await service.vote(EVENT.id, ME, SECOND.id)
    await service.vote(EVENT.id, OTHER, SECOND.id)
    await service.vote(EVENT.id, PAU.id, FIRST.id)

    best = await service.best_photo(EVENT.id, ME)

    assert best is not None
    assert best.post == FIRST
    assert SECOND.id not in await service.tallies(EVENT.id, ME, PAGE)


async def test_tg67_a_best_photo_deleted_between_the_two_reads_gives_none() -> None:
    service, posts, votes = _service()
    await service.vote(EVENT.id, ME, FIRST.id)

    class GonePosts(FakePostRepository):
        async def get_by_id(
            self, post_id: uuid.UUID, *, reader_id: uuid.UUID | None = None
        ) -> Post | None:
            return None

    racing = PhotoVoteService(GonePosts([FIRST]), FakeEventRepository([EVENT]), votes)

    assert await racing.best_photo(EVENT.id, ME) is None
    assert posts.posts  # the votes still point to a post the other read found


@pytest.mark.parametrize(
    "status", [ModerationStatus.PENDING, ModerationStatus.IN_REVIEW]
)
async def test_tg67_a_photo_moderation_has_not_approved_cannot_be_voted_nor_counts(
    status: ModerationStatus,
) -> None:
    unapproved = _photo(PAU, minutes=9, status=status)
    posts = FakePostRepository([FIRST, unapproved])
    votes = FakePhotoVoteRepository(posts)
    service = PhotoVoteService(posts, FakeEventRepository([EVENT]), votes)
    await votes.cast(
        PhotoVote(event_id=EVENT.id, user_id=OTHER, post_id=unapproved.id, voted_at=NOW)
    )

    with pytest.raises(NotFoundError) as error:
        await service.vote(EVENT.id, ME, unapproved.id)

    assert error.value.code == POST_NOT_FOUND
    assert await service.tallies(EVENT.id, ME, [FIRST.id, unapproved.id]) == {}
    assert await service.best_photo(EVENT.id, ME) is None


async def test_tg67_only_the_posts_asked_for_are_tallied() -> None:
    # Review of PR #286: a page, or a single post, does not count the whole event.
    service, _, _ = _service()
    await service.vote(EVENT.id, ME, FIRST.id)
    await service.vote(EVENT.id, OTHER, SECOND.id)

    tallies = await service.tallies(EVENT.id, ME, [SECOND.id])

    assert list(tallies) == [SECOND.id]
    assert await service.tallies(EVENT.id, ME, []) == {}


# --- who to notify (TG-877) --------------------------------------------------------


async def test_tg877_a_new_vote_returns_the_author_of_the_photo() -> None:
    service, _, _ = _service()

    assert await service.vote(EVENT.id, ME, FIRST.id) == LAIA.id


async def test_tg877_the_same_vote_again_returns_nothing() -> None:
    # The app may send the same vote twice: only one notice.
    service, _, _ = _service()
    await service.vote(EVENT.id, ME, FIRST.id)

    assert await service.vote(EVENT.id, ME, FIRST.id) is None


async def test_tg877_moving_the_vote_returns_the_author_of_the_new_photo() -> None:
    service, _, _ = _service()
    await service.vote(EVENT.id, ME, FIRST.id)

    assert await service.vote(EVENT.id, ME, SECOND.id) == PAU.id


async def test_tg877_voting_again_after_withdrawing_returns_the_author() -> None:
    service, _, _ = _service()
    await service.vote(EVENT.id, ME, FIRST.id)
    await service.withdraw(EVENT.id, ME)

    assert await service.vote(EVENT.id, ME, FIRST.id) == LAIA.id
