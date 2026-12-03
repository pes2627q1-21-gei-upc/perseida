"""Serves the app with a model that fails at the stage given as argument.

Run as a subprocess by ``test_load_failure.py``.
"""

import sys

import uvicorn

from app.classifiers import TextPrediction
from app.main import create_app
from tests.fakes import FakeImageClassifier, FakeTextClassifier

REACHED = "FAILING_STAGE_REACHED"
CONTENT_PREFIX = "EVALUATED<"
CLOSED = "TEXT_CLASSIFIER_CLOSED"


class CustomBaseError(BaseException):
    """Not an ``Exception``, like the interrupts some native libraries raise."""


ERRORS: dict[str, type[BaseException]] = {
    "RuntimeError": RuntimeError,
    "SystemExit": SystemExit,
    "KeyboardInterrupt": KeyboardInterrupt,
    "CustomBaseError": CustomBaseError,
}


def main(stage: str, error: str = "RuntimeError", close: str = "ok") -> None:
    def fail(message: str) -> BaseException:
        print(REACHED, flush=True)
        return ERRORS[error](message)

    class ReportingText(FakeTextClassifier):
        """Says when it is closed; its ``close`` may fail too."""

        def close(self) -> None:
            print(CLOSED, flush=True)
            if close == "fails":
                raise RuntimeError(f"{CONTENT_PREFIX}close>")

    class FailingWarmUp(ReportingText):
        def classify(self, text: str) -> TextPrediction:
            # Like a real library error, the message quotes the input.
            raise fail(f"{CONTENT_PREFIX}{text}>")

    def load_text() -> FakeTextClassifier:
        if stage == "text_loading":
            raise fail("cannot load")
        return FailingWarmUp() if stage == "text_warm_up" else ReportingText()

    def load_image() -> FakeImageClassifier:
        if stage == "image_loading":
            raise fail("cannot load")
        return FakeImageClassifier()

    app = create_app(text_provider=load_text, image_provider=load_image)
    uvicorn.run(app, host="127.0.0.1", port=0)


if __name__ == "__main__":
    main(*sys.argv[1:])
