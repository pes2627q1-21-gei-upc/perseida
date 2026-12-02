"""Background loading of the models (TG-101)."""

import logging
import os
import threading
from dataclasses import dataclass

from app.classifiers import (
    ImageClassifier,
    ImageClassifierProvider,
    TextClassifier,
    TextClassifierProvider,
)

logger = logging.getLogger(__name__)

WARM_UP_TEXT = "hola"


@dataclass(frozen=True)
class Models:
    text: TextClassifier
    image: ImageClassifier


class ModelLoader:
    """Loads both models and warms up the text one in a separate thread."""

    def __init__(
        self,
        text_provider: TextClassifierProvider,
        image_provider: ImageClassifierProvider,
    ) -> None:
        self._text_provider = text_provider
        self._image_provider = image_provider
        self.models: Models | None = None

    def start(self) -> None:
        # Daemon: a load in progress must not delay the shutdown.
        threading.Thread(target=self._load, name="model-loader", daemon=True).start()

    def _load(self) -> None:
        stage = "text_loading"
        text: TextClassifier | None = None
        try:
            text = self._text_provider()
            stage = "image_loading"
            image = self._image_provider()
            stage = "text_warm_up"
            text.classify(WARM_UP_TEXT)
        # BaseException too: otherwise the thread would end and leave the service
        # loading for ever.
        except BaseException as exc:
            # Neither message nor traceback: they may quote the input.
            logger.critical(
                "model startup failed: stage=%s error=%s", stage, type(exc).__name__
            )
            if text is not None:
                _close(text)
            logging.shutdown()
            # Raising would only end this thread and leave the service loading.
            os._exit(1)
        self.models = Models(text=text, image=image)

    def close(self) -> None:
        # A load still in progress is not covered.
        if self.models is not None:
            _close(self.models.text)


def _close(classifier: TextClassifier) -> None:
    try:
        classifier.close()
    except BaseException as exc:
        logger.error("model close failed: error=%s", type(exc).__name__)
