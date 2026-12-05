import random
import uuid
from collections.abc import Mapping
from itertools import zip_longest

from app.domain.minigame.models import ROUND_SIZE, MinigameTopic


def pick_round(
    bank: Mapping[uuid.UUID, MinigameTopic], rng: random.Random
) -> tuple[uuid.UUID, ...]:
    """Pick the ``ROUND_SIZE`` different questions of a new challenge.

    The topics take turns (constellation, planet, phenomenon...) so that a round
    mixes them; a topic that runs out leaves its place to the others. The order
    of the questions in the round is shuffled at the end.

    Raises:
        ValueError: if the bank has fewer questions than a round.
    """
    if len(bank) < ROUND_SIZE:
        raise ValueError(f"The minigame bank has fewer than {ROUND_SIZE} questions")
    pools = []
    for topic in MinigameTopic:
        pool = sorted(qid for qid, of in bank.items() if of == topic)
        rng.shuffle(pool)
        pools.append(pool)
    rng.shuffle(pools)
    turns = [qid for group in zip_longest(*pools) for qid in group if qid is not None]
    chosen = turns[:ROUND_SIZE]
    rng.shuffle(chosen)
    return tuple(chosen)


def beats_record(best: int | None, score: int) -> bool:
    """Whether ``score`` beats the personal record ``best`` (None: no play yet).

    The first play sets the record but does not beat it.
    """
    return best is not None and score > best
