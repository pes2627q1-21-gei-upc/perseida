"""Classifier interfaces and providers (TG-101).

A provider returns a classifier with its model already loaded. The real models
arrive with task 2/7.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class TextPrediction:
    flagged: bool
    category: str | None = None


class UnreadableImageError(Exception):
    """The bytes cannot be decoded as an image."""


class TextClassifier(Protocol):
    def classify(self, text: str) -> TextPrediction: ...


class ImageClassifier(Protocol):
    def classify(self, data: bytes) -> float:
        """Return the score in [0, 1]; raise ``UnreadableImageError``."""
        ...


TextClassifierProvider = Callable[[], TextClassifier]
ImageClassifierProvider = Callable[[], ImageClassifier]


def get_text_classifier() -> TextClassifier:
    raise NotImplementedError


def get_image_classifier() -> ImageClassifier:
    raise NotImplementedError
