"""Classifier interfaces and providers (TG-101).

A provider returns a classifier with its model already loaded. The libraries of
each model are imported inside its provider. No weights are ever downloaded.
"""

import os
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class TextPrediction:
    flagged: bool
    category: str | None = None


class InvalidScoreError(Exception):
    """The image model returned something that is not a score."""


def is_valid_score(score: object) -> bool:
    """A number from 0 to 1. NaN is out of range."""
    # ``bool`` is a subclass of ``int``, so it is excluded explicitly.
    return (
        not isinstance(score, bool)
        and isinstance(score, int | float)
        and 0.0 <= score <= 1.0
    )


class UnreadableImageError(Exception):
    """The bytes cannot be decoded as an image."""


class TextClassifier(Protocol):
    def classify(self, text: str) -> TextPrediction: ...

    def close(self) -> None:
        """Release what the model holds, such as a subprocess."""
        ...


class ImageClassifier(Protocol):
    def classify(self, data: bytes) -> float:
        """Return the score in [0, 1]; raise ``UnreadableImageError``."""
        ...


TextClassifierProvider = Callable[[], TextClassifier]
ImageClassifierProvider = Callable[[], ImageClassifier]


def _required_path(variable: str, exists: Callable[[str], bool]) -> str:
    path = os.environ.get(variable, "")
    if not exists(path):
        raise ValueError(f"{variable} must be an existing path")
    return path


def get_text_classifier() -> TextClassifier:
    import httpx

    from app.llama_server import LlamaServer
    from app.text_classifier import LlamaTextClassifier

    binary = _required_path("MODERATION_LLAMA_SERVER_BIN", os.path.isfile)
    model = _required_path("MODERATION_TEXT_MODEL_PATH", os.path.isfile)
    server = LlamaServer.start(binary, model)
    # ``trust_env=False``: the content must never go through a proxy.
    client = httpx.Client(base_url=server.base_url, trust_env=False)
    return LlamaTextClassifier(client, server=server)


def get_image_classifier() -> ImageClassifier:
    directory = _required_path("MODERATION_IMAGE_MODEL_DIR", os.path.isdir)

    import torch
    from transformers import AutoImageProcessor, AutoModelForImageClassification

    from app.image_classifier import FalconsaiImageClassifier

    torch.set_num_threads(1)
    model = AutoModelForImageClassification.from_pretrained(
        directory, local_files_only=True
    ).eval()
    processor = AutoImageProcessor.from_pretrained(directory, local_files_only=True)
    return FalconsaiImageClassifier(model, processor)
