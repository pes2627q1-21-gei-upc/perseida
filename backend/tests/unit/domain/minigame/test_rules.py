"""Minigame: building a round and the personal record (TG-97 criteris 2 i 4)."""

import random
import uuid
from collections import Counter

import pytest

from app.domain.minigame.models import ROUND_SIZE, MinigameTopic
from app.domain.minigame.rules import beats_record, pick_round
from tests.factories.minigame import question_id


def _bank(per_topic: int) -> dict[uuid.UUID, MinigameTopic]:
    bank: dict[uuid.UUID, MinigameTopic] = {}
    n = 1
    for topic in MinigameTopic:
        for _ in range(per_topic):
            bank[question_id(n)] = topic
            n += 1
    return bank


def test_c2_a_round_has_ten_different_questions_of_the_bank() -> None:
    bank = _bank(per_topic=10)

    round_ids = pick_round(bank, random.Random(1))

    assert len(round_ids) == ROUND_SIZE
    assert len(set(round_ids)) == ROUND_SIZE
    assert set(round_ids) <= set(bank)


def test_c2_a_round_mixes_constellations_planets_and_phenomena() -> None:
    bank = _bank(per_topic=10)

    for seed in range(20):
        topics = Counter(bank[qid] for qid in pick_round(bank, random.Random(seed)))
        # Ten questions over three topics: three or four of each.
        assert set(topics) == set(MinigameTopic)
        assert all(3 <= count <= 4 for count in topics.values())


def test_c2_a_topic_with_few_questions_leaves_room_to_the_others() -> None:
    bank = _bank(per_topic=6)
    bank = {
        qid: topic for qid, topic in bank.items() if topic != MinigameTopic.PHENOMENON
    }
    bank[question_id(500)] = MinigameTopic.PHENOMENON

    round_ids = pick_round(bank, random.Random(3))

    assert len(set(round_ids)) == ROUND_SIZE
    assert question_id(500) in round_ids


def test_c2_rounds_change_from_one_challenge_to_the_next() -> None:
    bank = _bank(per_topic=10)

    rounds = {pick_round(bank, random.Random(seed)) for seed in range(10)}

    assert len(rounds) > 1


def test_c2_the_order_of_the_questions_is_shuffled() -> None:
    bank = _bank(per_topic=10)

    first_topics = {
        bank[pick_round(bank, random.Random(seed))[0]] for seed in range(30)
    }

    assert first_topics == set(MinigameTopic)


def test_a_bank_smaller_than_a_round_cannot_build_one() -> None:
    bank = dict(list(_bank(per_topic=3).items())[: ROUND_SIZE - 1])

    with pytest.raises(ValueError, match="bank"):
        pick_round(bank, random.Random(1))


@pytest.mark.parametrize(
    ("best", "score", "beaten"),
    [(None, 0, False), (None, 7, False), (6, 7, True), (7, 7, False), (8, 7, False)],
    ids=["first play at 0", "first play", "higher", "equal", "lower"],
)
def test_c4_only_a_higher_score_beats_the_record(
    best: int | None, score: int, beaten: bool
) -> None:
    # The first play sets the record; it does not beat it.
    assert beats_record(best, score) is beaten
