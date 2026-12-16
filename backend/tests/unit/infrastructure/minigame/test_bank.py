"""The bank of minigame questions in ``questions.json`` (TG-97 criteris 2 i 6)."""

import json
import uuid
from collections import Counter
from pathlib import Path
from typing import Any

import pytest

from app.domain.minigame.models import ROUND_SIZE, MinigameTopic
from app.domain.shared.language import Language
from app.infrastructure.minigame.bank import BANK_FILE, JsonMinigameQuestionBank


@pytest.fixture(scope="module")
def data() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = json.loads(BANK_FILE.read_text(encoding="utf-8"))
    return items


@pytest.fixture(scope="module")
def bank() -> JsonMinigameQuestionBank:
    return JsonMinigameQuestionBank.load()


def test_c2_every_question_is_valid_in_the_three_languages(
    bank: JsonMinigameQuestionBank, data: list[dict[str, Any]]
) -> None:
    # ``load`` validates each question with the domain: three languages, four
    # different options and the right answer among them.
    assert len(bank.topics()) == len(data) >= 45


def test_c2_each_topic_has_enough_questions_for_a_mixed_round(
    bank: JsonMinigameQuestionBank,
) -> None:
    topics = Counter(bank.topics().values())

    assert set(topics) == set(MinigameTopic)
    assert all(count >= ROUND_SIZE for count in topics.values())


def test_every_question_has_a_fixed_and_unique_uuid7(
    data: list[dict[str, Any]],
) -> None:
    # The challenges keep the ids: they must never change.
    ids = [uuid.UUID(item["id"]) for item in data]

    assert all(question_id.version == 7 for question_id in ids)
    assert len(set(ids)) == len(ids)


def test_c2_no_question_is_repeated(data: list[dict[str, Any]]) -> None:
    for language in Language:
        statements = [item["translations"][language]["statement"] for item in data]
        assert len(set(statements)) == len(statements)


def test_c2_the_right_answer_is_spread_over_the_four_options(
    data: list[dict[str, Any]],
) -> None:
    positions = Counter(item["correct_option"] for item in data)

    assert all(positions[option] >= len(data) // 5 for option in range(4))


def test_c2_the_bank_gives_the_questions_asked_in_their_order(
    bank: JsonMinigameQuestionBank,
) -> None:
    ids = list(bank.topics())[:3][::-1]

    questions = bank.get_many(ids)

    assert list(questions) == ids
    assert all(questions[qid].id == qid for qid in ids)


def test_a_question_that_is_not_in_the_bank_is_reported(
    bank: JsonMinigameQuestionBank,
) -> None:
    with pytest.raises(LookupError):
        bank.get_many([uuid.UUID(int=1)])


def test_an_invalid_bank_does_not_load(tmp_path: Path) -> None:
    path = tmp_path / "questions.json"
    path.write_text(json.dumps([{"id": str(uuid.UUID(int=1))}]), encoding="utf-8")

    with pytest.raises(ValueError):
        JsonMinigameQuestionBank.load(path)
