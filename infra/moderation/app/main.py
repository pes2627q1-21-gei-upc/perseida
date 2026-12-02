"""Moderation service app (TG-101)."""

import asyncio
import logging
from collections.abc import AsyncIterator, Callable, Coroutine
from contextlib import asynccontextmanager
from http import HTTPStatus
from typing import Any

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute

from app.classifiers import (
    ImageClassifierProvider,
    TextClassifierProvider,
    TextPrediction,
    UnreadableImageError,
    get_image_classifier,
    get_text_classifier,
)
from app.config import load_settings
from app.loading import ModelLoader, Models
from app.problems import (
    ImageTooLargeProblemError,
    InternalProblemError,
    ModelNotReadyProblemError,
    ProblemError,
    TextTooLargeProblemError,
    UnreadableImageProblemError,
    register_problem_handlers,
)
from app.schemas import (
    TEXT_BODY_MAX_BYTES,
    ImageResult,
    TextRequest,
    TextResult,
    Verdict,
)

logger = logging.getLogger(__name__)


async def _read_body(
    request: Request, max_bytes: int, too_large: type[ProblemError]
) -> bytes:
    """Read the body, stopping as soon as it exceeds ``max_bytes``."""
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > max_bytes:
            raise too_large
        chunks.append(chunk)
    return b"".join(chunks)


class _LimitedTextRoute(APIRoute):
    """Applies the size limit before FastAPI reads and parses the body."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handle = super().get_route_handler()

        async def limited(request: Request) -> Response:
            # ``Request.body()`` returns this cache instead of reading again.
            request._body = await _read_body(
                request, TEXT_BODY_MAX_BYTES, TextTooLargeProblemError
            )
            return await handle(request)

        return limited


async def _classify[In, Out](
    lock: asyncio.Lock, classify: Callable[[In], Out], content: In
) -> Out:
    # Errors are handled here: one escaping the app would be logged by the server
    # with its message, which may quote the content.
    try:
        # One evaluation at a time, shared by text and image.
        async with lock:
            return await run_in_threadpool(classify, content)
    except UnreadableImageError:
        raise UnreadableImageProblemError from None
    except Exception as exc:
        logger.error("evaluation failed: error=%s", type(exc).__name__)
        raise InternalProblemError from None


def _verdict(flagged: bool) -> Verdict:
    return "flagged" if flagged else "allow"


# Model outputs are checked here, before building the response: a validation error
# raised later would be logged with the value.
def _text_result(prediction: TextPrediction) -> TextResult:
    flagged, category = prediction.flagged, prediction.category
    if not isinstance(flagged, bool) or not isinstance(category, str | None):
        logger.error("evaluation failed: output of the wrong type")
        raise InternalProblemError
    return TextResult(verdict=_verdict(flagged), category=category if flagged else None)


def _image_result(score: float, threshold: float) -> ImageResult:
    # A wrong type, NaN or out of range score must never become an "allow".
    # ``bool`` is a subclass of ``int``, so it is excluded explicitly.
    if (
        isinstance(score, bool)
        or not isinstance(score, int | float)
        or not 0.0 <= score <= 1.0
    ):
        logger.error("evaluation failed: invalid score")
        raise InternalProblemError
    return ImageResult(verdict=_verdict(score >= threshold), score=score)


def create_app(
    text_provider: TextClassifierProvider = get_text_classifier,
    image_provider: ImageClassifierProvider = get_image_classifier,
) -> FastAPI:
    settings = load_settings()
    loader = ModelLoader(text_provider, image_provider)
    evaluation_lock = asyncio.Lock()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        loader.start()
        yield
        loader.close()

    app = FastAPI(title="Perseida moderation", lifespan=lifespan)
    register_problem_handlers(app)

    def ready_models() -> Models:
        if loader.models is None:
            raise ModelNotReadyProblemError
        return loader.models

    @app.get("/health")
    async def health() -> JSONResponse:
        if loader.models is None:
            return JSONResponse(
                {"status": "loading"}, status_code=HTTPStatus.SERVICE_UNAVAILABLE
            )
        return JSONResponse({"status": "ok"})

    text_router = APIRouter(route_class=_LimitedTextRoute)

    # The body is validated before the handler runs, so before the readiness check.
    @text_router.post("/evaluate/text")
    async def evaluate_text(body: TextRequest) -> TextResult:
        prediction = await _classify(
            evaluation_lock, ready_models().text.classify, body.text
        )
        return _text_result(prediction)

    app.include_router(text_router)

    @app.post("/evaluate/image")
    async def evaluate_image(request: Request) -> ImageResult:
        data = await _read_body(
            request, settings.image_max_bytes, ImageTooLargeProblemError
        )
        if not data:
            raise UnreadableImageProblemError
        score = await _classify(evaluation_lock, ready_models().image.classify, data)
        return _image_result(score, settings.image_threshold)

    return app
