"""Minimal RFC 9457 errors with stable codes (TG-101).

Every text is fixed: a problem never repeats the evaluated content.
"""

from collections.abc import Mapping
from http import HTTPStatus
from typing import cast

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException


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


class TextTooLargeProblemError(ProblemError):
    status = HTTPStatus.CONTENT_TOO_LARGE
    code = "TEXT_TOO_LARGE"
    detail = "The request body exceeds the maximum size."


class NotFoundProblemError(ProblemError):
    status = HTTPStatus.NOT_FOUND
    code = "NOT_FOUND"
    detail = "The resource does not exist."


class MethodNotAllowedProblemError(ProblemError):
    status = HTTPStatus.METHOD_NOT_ALLOWED
    code = "METHOD_NOT_ALLOWED"
    detail = "The method is not allowed for this resource."


class ModelNotReadyProblemError(ProblemError):
    status = HTTPStatus.SERVICE_UNAVAILABLE
    code = "MODEL_NOT_READY"
    detail = "The models are still loading."


class InternalProblemError(ProblemError):
    status = HTTPStatus.INTERNAL_SERVER_ERROR
    code = "INTERNAL_ERROR"
    detail = "The content could not be evaluated."


# Errors raised by the framework. 400 is its answer to a body it cannot parse.
_BY_HTTP_STATUS: dict[int, type[ProblemError]] = {
    HTTPStatus.BAD_REQUEST: InvalidRequestProblemError,
    HTTPStatus.NOT_FOUND: NotFoundProblemError,
    HTTPStatus.METHOD_NOT_ALLOWED: MethodNotAllowedProblemError,
}


def _response(
    problem: type[ProblemError] | ProblemError,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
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
        headers=headers,
    )


async def _handle_problem(_: Request, exc: Exception) -> JSONResponse:
    # Starlette types handlers with Exception; it only passes the registered one.
    return _response(cast(ProblemError, exc))


async def _handle_invalid_request(_: Request, __: Exception) -> JSONResponse:
    return _response(InvalidRequestProblemError)


async def _handle_http_error(_: Request, exc: Exception) -> JSONResponse:
    error = cast(HTTPException, exc)
    problem = _BY_HTTP_STATUS.get(error.status_code, InternalProblemError)
    # The headers keep the ``Allow`` of a 405.
    return _response(problem, error.headers)


def register_problem_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ProblemError, _handle_problem)
    app.add_exception_handler(RequestValidationError, _handle_invalid_request)
    app.add_exception_handler(HTTPException, _handle_http_error)
