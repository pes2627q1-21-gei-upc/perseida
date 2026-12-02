"""Minimal RFC 9457 errors with stable codes (TG-101).

Every text is fixed: a problem never repeats the evaluated content.
"""

from http import HTTPStatus
from typing import cast

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class ProblemError(Exception):
    status: HTTPStatus
    code: str
    detail: str


class InvalidRequestProblemError(ProblemError):
    status = HTTPStatus.UNPROCESSABLE_ENTITY
    code = "VALIDATION_ERROR"
    detail = "The request body is not valid."


class UnreadableImageProblemError(ProblemError):
    status = HTTPStatus.BAD_REQUEST
    code = "UNREADABLE_IMAGE"
    detail = "The image cannot be read."


class ImageTooLargeProblemError(ProblemError):
    status = HTTPStatus.CONTENT_TOO_LARGE
    code = "IMAGE_TOO_LARGE"
    detail = "The image exceeds the maximum size."


class ModelNotReadyProblemError(ProblemError):
    status = HTTPStatus.SERVICE_UNAVAILABLE
    code = "MODEL_NOT_READY"
    detail = "The models are still loading."


class InternalProblemError(ProblemError):
    status = HTTPStatus.INTERNAL_SERVER_ERROR
    code = "INTERNAL_ERROR"
    detail = "The content could not be evaluated."


def _response(problem: type[ProblemError] | ProblemError) -> JSONResponse:
    return JSONResponse(
        {
            "type": "about:blank",
            "title": problem.status.phrase,
            "status": problem.status.value,
            "detail": problem.detail,
            "code": problem.code,
        },
        status_code=problem.status,
        media_type="application/problem+json",
    )


async def _handle_problem(_: Request, exc: Exception) -> JSONResponse:
    # Starlette types handlers with Exception; it only passes the registered one.
    return _response(cast(ProblemError, exc))


async def _handle_invalid_request(_: Request, __: Exception) -> JSONResponse:
    return _response(InvalidRequestProblemError)


def register_problem_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ProblemError, _handle_problem)
    app.add_exception_handler(RequestValidationError, _handle_invalid_request)
