"""The bank of minigame questions, versioned in ``questions.json`` (TG-97).

The bank is read only: it is loaded once, in the lifespan, and kept in memory.
The challenges point to the questions by id, so a question is never removed
from the file nor given another id (``test_minigame_bank.py`` checks the file).
"""

import json
import uuid
from collections.abc import Sequence
from pathlib import Path
from typing import Self

from app.domain.minigame.models import MinigameQuestion, MinigameTopic

BANK_FILE = Path(__file__).with_name("questions.json")


class JsonMinigameQuestionBank:
    """``MinigameQuestionBank`` over the questions of a JSON file."""

    def __init__(self, questions: Sequence[MinigameQuestion]) -> None:
        self._questions = {question.id: question for question in questions}

    @classmethod
    def load(cls, path: Path = BANK_FILE) -> Self:
        """Read and validate the bank (the domain checks every question)."""
        data = json.loads(path.read_text(encoding="utf-8"))
        return cls([MinigameQuestion.model_validate(item) for item in data])

    def topics(self) -> dict[uuid.UUID, MinigameTopic]:
        return {qid: question.topic for qid, question in self._questions.items()}

    def get_many(
        self, question_ids: Sequence[uuid.UUID]
    ) -> dict[uuid.UUID, MinigameQuestion]:
        missing = [str(qid) for qid in question_ids if qid not in self._questions]
        if missing:
            raise LookupError(f"Not in the minigame bank: {', '.join(missing)}")
        return {qid: self._questions[qid] for qid in question_ids}
