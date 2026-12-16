import uuid
from datetime import UTC, datetime
from typing import Any

from app.domain.minigame.models import (
    ROUND_SIZE,
    Challenge,
    MinigameQuestion,
    MinigameTopic,
    MinigameTranslation,
)
from app.domain.shared.language import Language

CHALLENGER_ID = uuid.UUID("01a1c0de-0000-7000-8000-000000000001")
OPPONENT_ID = uuid.UUID("01a1c0de-0000-7000-8000-000000000002")
CHALLENGE_ID = uuid.UUID("01a1c0de-0000-7000-8000-0000000000c1")
CREATED_AT = datetime(2026, 12, 4, 18, 0, tzinfo=UTC)
# The right answer of every question of the factory round is option 1.
CORRECT_OPTION = 1


def question_id(n: int) -> uuid.UUID:
    return uuid.UUID(f"01a1c0de-0000-7000-8000-{n:012x}")


ROUND_IDS = tuple(question_id(n) for n in range(1, ROUND_SIZE + 1))


def make_translation(
    language: Language = Language.CA, **changes: Any
) -> MinigameTranslation:
    values: dict[str, Any] = {
        "statement": f"Pregunta ({language.value})",
        "options": tuple(f"Opció {n} ({language.value})" for n in range(4)),
    }
    return MinigameTranslation(**(values | changes))


def make_question(
    question: uuid.UUID | None = None,
    topic: MinigameTopic = MinigameTopic.PLANET,
    correct_option: int = CORRECT_OPTION,
    **changes: Any,
) -> MinigameQuestion:
    values: dict[str, Any] = {
        "id": question or question_id(1),
        "topic": topic,
        "correct_option": correct_option,
        "translations": {language: make_translation(language) for language in Language},
    }
    return MinigameQuestion(**(values | changes))


def round_questions() -> dict[uuid.UUID, MinigameQuestion]:
    return {qid: make_question(qid) for qid in ROUND_IDS}


def make_challenge(**changes: Any) -> Challenge:
    values: dict[str, Any] = {
        "challenger_id": CHALLENGER_ID,
        "opponent_id": OPPONENT_ID,
        "question_ids": ROUND_IDS,
        "at": CREATED_AT,
    }
    values |= changes
    challenge_id = values.pop("challenge_id", CHALLENGE_ID)
    return Challenge.create(challenge_id=challenge_id, **values)
