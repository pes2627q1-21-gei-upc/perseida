import json
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request, Response, status
from fastapi.exceptions import RequestValidationError
from pydantic import AwareDatetime
from pydantic import ValidationError as PydanticValidationError
from starlette.datastructures import UploadFile

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.domain.posts.errors import (
    COMMENT_FORBIDDEN,
    COMMENT_MAX_LENGTH,
    COMMENT_NOT_FOUND,
    COMMENT_TEXT_EMPTY,
    COMMENT_TEXT_TOO_LONG,
    IMAGE_TOO_LARGE,
    INVALID_IMAGE,
    POST_FORBIDDEN,
    POST_IMAGE_MAX_BYTES,
    POST_MAX_LENGTH,
    POST_NOT_FOUND,
    POST_REJECTED,
    POST_TEXT_EMPTY,
    POST_TEXT_TOO_LONG,
)
from app.domain.posts.models import Post, PostAuthor
from app.domain.shared.errors import StaleWriteError
from app.domain.users.models import User
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.api.stale_write import (
    CLIENT_UPDATED_AT_DESCRIPTION,
    STALE_WRITE_DESCRIPTION,
    stale_write_problem,
    with_current,
)
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.posts.dependencies import (
    PhotoVoteServiceDep,
    PostInteractionServiceDep,
    PostServiceDep,
)
from app.infrastructure.posts.schemas import (
    CommentPageResponse,
    FeedPostCreateRequest,
    PostCommentCreateRequest,
    PostCommentResponse,
    PostCreateRequest,
    PostLikeResponse,
    PostPageResponse,
    PostStaleWriteProblem,
    PostUpdateRequest,
)
from app.infrastructure.posts.schemas import (
    PostResponse as PostResponse,
)
from app.infrastructure.users.dependencies import UserServiceDep

# Community text posts under an event (TG-628) and general feed/interactions (TG-859).
# Every endpoint needs a session.
router = APIRouter(tags=["posts"])


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_SESSION_ERRORS: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
}
_UNREADABLE_BODY = _problem(
    "El cos de la petició no es pot llegir (codificació no vàlida)."
)
_EVENT_NOT_FOUND = _problem("L'esdeveniment no existeix (`EVENT_NOT_FOUND`).")
# Sent by the proxy, not the API: the /api/events/ block of
# infra/nginx-proxy-manager/rate-limit.conf also covers the posts of an event.
_RATE_LIMITED = _problem(
    "Massa peticions (`RATE_LIMITED`): més de 600 per minut entre tots els "
    "clients (comptador compartit), amb una ràfega de 100. La capçalera "
    "`Retry-After` indica quants segons cal esperar."
)
# Sent by the API (TG-645, TG-859): per-user limit on creating/editing/deleting
# posts and on likes/comments (separate counters per group).
_WRITE_RATE_LIMITED = _problem(
    "Massa operacions d'escriptura (`RATE_LIMITED`): per defecte, més de 10 per "
    "usuària cada 60 s en creació/edició/esborrat de publicacions o en "
    "m'agrada/comentaris (quotes separades; configurable amb "
    "`POSTS_WRITE_RATE_LIMIT` i `POSTS_WRITE_RATE_LIMIT_WINDOW_SECONDS`)."
)
_INVALID_TEXT = (
    f"Text buit (`{POST_TEXT_EMPTY}`), de més de {POST_MAX_LENGTH} caràcters "
    f"(`{POST_TEXT_TOO_LONG}`) o cos mal format (`VALIDATION_ERROR`)."
)
_INVALID_COMMENT_TEXT = (
    f"Text buit (`{COMMENT_TEXT_EMPTY}`), de més de {COMMENT_MAX_LENGTH} caràcters "
    f"(`{COMMENT_TEXT_TOO_LONG}`) o cos mal format (`VALIDATION_ERROR`)."
)
_NOT_AUTHOR = (
    f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`), "
    f"o la publicació no és de la usuària de la sessió (`{POST_FORBIDDEN}`)."
)
_NOT_COMMENT_AUTHOR = (
    f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`), "
    f"o el comentari no és de la usuària de la sessió (`{COMMENT_FORBIDDEN}`)."
)
_POST_NOT_FOUND = _problem(f"La publicació no existeix (`{POST_NOT_FOUND}`).")
_INTERACTION_POST_NOT_FOUND = _problem(
    "La publicació no existeix, és oculta o encara no està aprovada "
    f"(`{POST_NOT_FOUND}`)."
)
_POST_ERRORS: dict[int | str, dict[str, Any]] = {
    **_SESSION_ERRORS,
    403: _problem(_NOT_AUTHOR),
    404: _POST_NOT_FOUND,
}

_STALE_WRITE = stale_write_problem(
    STALE_WRITE_DESCRIPTION, "PostStaleWriteProblem", PostStaleWriteProblem
)

# The edit has two 409: the stale write of TG-66, with ``current``, and a rejected
# post (TG-812), without it.
_EDIT_CONFLICT: dict[str, Any] = {
    **_STALE_WRITE,
    "description": (
        f"{STALE_WRITE_DESCRIPTION} O bé la publicació és rebutjada i no es pot "
        f"editar (`{POST_REJECTED}`)."
    ),
    "content": {
        "application/problem+json": {
            "schema": {
                "anyOf": [
                    {"$ref": "#/components/schemas/PostStaleWriteProblem"},
                    {"$ref": "#/components/schemas/ProblemDetails"},
                ]
            }
        }
    },
}


def _author(user: User) -> PostAuthor:
    return PostAuthor(id=user.id, name=user.display_name)


_MB = POST_IMAGE_MAX_BYTES // (1024 * 1024)
# The body of the POST is read by hand: multipart (with the image, TG-96) or JSON
# (the app versions already installed), so OpenAPI is told both shapes here.
_CREATE_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["text"],
                    # Like the JSON body (extra="forbid"): any other part is refused.
                    "additionalProperties": False,
                    "properties": {
                        "text": {
                            "type": "string",
                            "description": "Text pla de la publicació.",
                        },
                        "client_id": {
                            "type": "string",
                            "format": "uuid",
                            "description": "Clau d'idempotència, com al cos JSON.",
                        },
                        "image": {
                            "type": "string",
                            "format": "binary",
                            "description": (
                                f"Imatge opcional: JPEG, PNG o WebP de fins a {_MB} MB."
                            ),
                        },
                    },
                }
            },
            "application/json": {"schema": PostCreateRequest.model_json_schema()},
        },
    }
}

_FEED_CREATE_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["text"],
                    "additionalProperties": False,
                    "properties": {
                        "text": {
                            "type": "string",
                            "description": "Text pla de la publicació.",
                        },
                        "event_id": {
                            "type": "string",
                            "format": "uuid",
                            "description": (
                                "Identificador opcional de l'esdeveniment vinculat."
                            ),
                        },
                        "client_id": {
                            "type": "string",
                            "format": "uuid",
                            "description": "Clau d'idempotència, com al cos JSON.",
                        },
                        "image": {
                            "type": "string",
                            "format": "binary",
                            "description": (
                                f"Imatge opcional: JPEG, PNG o WebP de fins a {_MB} MB."
                            ),
                        },
                    },
                }
            },
            "application/json": {"schema": FeedPostCreateRequest.model_json_schema()},
        },
    }
}


def _invalid_field(field: str, kind: str, message: str) -> RequestValidationError:
    return RequestValidationError(
        [{"type": kind, "loc": ("body", field), "msg": message, "input": None}],
        body={field: None},
    )


def _json_or_none(raw: bytes) -> object:
    # The error handler names the wrong fields from the body it was sent.
    try:
        return json.loads(raw)
    except ValueError:
        return None


_FORM_PARTS = frozenset({"text", "image", "client_id"})
_FEED_FORM_PARTS = frozenset({"text", "image", "client_id", "event_id"})


def _form_uuid(value: UploadFile | str | None, field: str) -> uuid.UUID | None:
    if value is None:
        return None
    try:
        if isinstance(value, str):
            return uuid.UUID(value)
    except ValueError:
        pass
    raise _invalid_field(field, "uuid_parsing", f"{field} must be a UUID")


async def _read_multipart(
    request: Request, *, allowed_parts: frozenset[str], max_fields: int
) -> tuple[str, bytes | None, uuid.UUID | None, uuid.UUID | None]:
    async with request.form(max_files=1, max_fields=max_fields) as form:
        for name in form:
            if name not in allowed_parts:
                raise _invalid_field(name, "extra_forbidden", "Unknown form part")
            if len(form.getlist(name)) > 1:
                raise _invalid_field(name, "too_long", "Part must appear only once")
        text = form.get("text")
        image = form.get("image")
        if not isinstance(text, str):
            raise _invalid_field("text", "string_type", "Text must be a form field")
        client_id = _form_uuid(form.get("client_id"), "client_id")
        event_id = _form_uuid(form.get("event_id"), "event_id")
        if image is None:
            return text, None, client_id, event_id
        if not isinstance(image, UploadFile):
            raise _invalid_field("image", "file_type", "Image must be a file")
        # One byte over the limit is enough to know it is too large.
        return text, await image.read(POST_IMAGE_MAX_BYTES + 1), client_id, event_id


async def _read_new_post(
    request: Request,
) -> tuple[str, bytes | None, uuid.UUID | None]:
    """The text and the optional image of a new post, from a form or from JSON."""
    content_type = request.headers.get("content-type", "")
    if not content_type.startswith("multipart/form-data"):
        raw = await request.body()
        try:
            body = PostCreateRequest.model_validate_json(raw)
        except PydanticValidationError as exc:
            raise RequestValidationError(
                [{**error, "loc": ("body", *error["loc"])} for error in exc.errors()],
                body=_json_or_none(raw),
            ) from exc
        return body.text, None, body.client_id
    text, image, client_id, _ = await _read_multipart(
        request, allowed_parts=_FORM_PARTS, max_fields=2
    )
    return text, image, client_id


async def _read_new_feed_post(
    request: Request,
) -> tuple[str, bytes | None, uuid.UUID | None, uuid.UUID | None]:
    """The text, optional image, client_id, and optional event_id of a feed post."""
    content_type = request.headers.get("content-type", "")
    if not content_type.startswith("multipart/form-data"):
        raw = await request.body()
        try:
            body = FeedPostCreateRequest.model_validate_json(raw)
        except PydanticValidationError as exc:
            raise RequestValidationError(
                [{**error, "loc": ("body", *error["loc"])} for error in exc.errors()],
                body=_json_or_none(raw),
            ) from exc
        return body.text, None, body.client_id, body.event_id
    return await _read_multipart(request, allowed_parts=_FEED_FORM_PARTS, max_fields=3)


@router.post(
    "/posts",
    operation_id="create_post",
    response_model=PostResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Crea una publicació al feed general",
    description=(
        "Crea una publicació de la usuària de la sessió al feed general, "
        "opcionalment vinculada a un esdeveniment (`event_id`). Amb "
        "`multipart/form-data` pot portar una imatge (`image`) i amb JSON només text."
    ),
    response_description="La publicació creada.",
    openapi_extra=_FEED_CREATE_BODY,
    responses={
        **_SESSION_ERRORS,
        400: _UNREADABLE_BODY,
        404: _EVENT_NOT_FOUND,
        413: _problem(f"La imatge passa de {_MB} MB (`{IMAGE_TOO_LARGE}`)."),
        422: _problem(
            f"{_INVALID_TEXT} La imatge no és un JPEG, PNG o WebP vàlid "
            f"(`{INVALID_IMAGE}`)."
        ),
        429: _WRITE_RATE_LIMITED,
        503: _problem(
            f"{_SESSION_ERRORS[503]['description']} No es pot desar la imatge "
            "(`MEDIA_UNAVAILABLE`)."
        ),
    },
)
async def create_post(
    request: Request,
    session: CurrentSessionDep,
    users: UserServiceDep,
    posts: PostServiceDep,
) -> PostResponse:
    """Crea una publicació general o vinculada a un esdeveniment."""
    user = await users.get_profile(session.sub)
    text, image, client_id, event_id = await _read_new_feed_post(request)
    post = await posts.create_post(
        event_id, _author(user), text, image, client_id=client_id
    )
    return PostResponse.build(post, user.id)


@router.get(
    "/posts",
    operation_id="list_feed_posts",
    response_model=PostPageResponse,
    status_code=status.HTTP_200_OK,
    summary="Feed general de publicacions",
    description=(
        "Llista les publicacions del feed general (amb o sense esdeveniment "
        "vinculat), de la més nova a la més antiga, paginades per cursor. Al feed "
        "general `votes_count` és `0` i `voted_by_me` és `false` (la votació de "
        "millor foto és a la vista d'esdeveniment)."
    ),
    response_description="Una pàgina de publicacions del feed.",
    responses={
        **_SESSION_ERRORS,
        422: _problem(
            "Cursor invàlid (`INVALID_CURSOR`) o `limit` fora de rang "
            "(`VALIDATION_ERROR`)."
        ),
    },
)
async def list_feed_posts(
    session: CurrentSessionDep,
    users: UserServiceDep,
    posts: PostServiceDep,
    cursor: Annotated[
        str | None,
        Query(max_length=256, description="`next_cursor` de la pàgina anterior"),
    ] = None,
    limit: Annotated[
        int, Query(ge=1, le=50, description="Publicacions per pàgina")
    ] = 20,
) -> PostPageResponse:
    """Llista una pàgina de publicacions del feed general."""
    user = await users.get_profile(session.sub)
    page = await posts.list_feed(cursor=cursor, limit=limit, reader_id=user.id)
    return PostPageResponse(
        items=[PostResponse.build(p, user.id) for p in page.posts],
        next_cursor=page.next_cursor,
    )


@router.post(
    "/posts/{post_id}/like",
    operation_id="like_post",
    response_model=PostLikeResponse,
    status_code=status.HTTP_200_OK,
    summary="Fes m'agrada a una publicació",
    description=(
        "Registra un m'agrada de la usuària de la sessió sobre una publicació "
        "aprovada (operació idempotent)."
    ),
    response_description="Comptador actualitzat de m'agrada.",
    responses={
        **_SESSION_ERRORS,
        404: _INTERACTION_POST_NOT_FOUND,
        422: _problem("Identificador de publicació invàlid (`VALIDATION_ERROR`)."),
        429: _WRITE_RATE_LIMITED,
    },
)
async def like_post(
    post_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    interactions: PostInteractionServiceDep,
) -> PostLikeResponse:
    """Registra un m'agrada a una publicació aprovada."""
    user = await users.get_profile(session.sub)
    result = await interactions.like_post(post_id, user.id)
    return PostLikeResponse(
        likes_count=result.likes_count, liked_by_me=result.liked_by_me
    )


@router.delete(
    "/posts/{post_id}/like",
    operation_id="unlike_post",
    response_model=PostLikeResponse,
    status_code=status.HTTP_200_OK,
    summary="Treu el m'agrada d'una publicació",
    description=(
        "Elimina el m'agrada de la usuària de la sessió sobre una publicació "
        "aprovada (operació idempotent)."
    ),
    response_description="Comptador actualitzat de m'agrada.",
    responses={
        **_SESSION_ERRORS,
        404: _INTERACTION_POST_NOT_FOUND,
        422: _problem("Identificador de publicació invàlid (`VALIDATION_ERROR`)."),
        429: _WRITE_RATE_LIMITED,
    },
)
async def unlike_post(
    post_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    interactions: PostInteractionServiceDep,
) -> PostLikeResponse:
    """Elimina el m'agrada d'una publicació aprovada."""
    user = await users.get_profile(session.sub)
    result = await interactions.unlike_post(post_id, user.id)
    return PostLikeResponse(
        likes_count=result.likes_count, liked_by_me=result.liked_by_me
    )


@router.post(
    "/posts/{post_id}/comments",
    operation_id="create_post_comment",
    response_model=PostCommentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Comenta una publicació",
    description="Crea un comentari de text pla en una publicació aprovada.",
    response_description="El comentari creat.",
    responses={
        **_SESSION_ERRORS,
        400: _UNREADABLE_BODY,
        404: _INTERACTION_POST_NOT_FOUND,
        422: _problem(_INVALID_COMMENT_TEXT),
        429: _WRITE_RATE_LIMITED,
    },
)
async def create_post_comment(
    post_id: uuid.UUID,
    body: PostCommentCreateRequest,
    session: CurrentSessionDep,
    users: UserServiceDep,
    interactions: PostInteractionServiceDep,
) -> PostCommentResponse:
    """Crea un comentari en una publicació aprovada."""
    user = await users.get_profile(session.sub)
    comment = await interactions.create_comment(post_id, _author(user), body.text)
    return PostCommentResponse.build(comment)


@router.get(
    "/posts/{post_id}/comments",
    operation_id="list_post_comments",
    response_model=CommentPageResponse,
    status_code=status.HTTP_200_OK,
    summary="Llista els comentaris d'una publicació",
    description=(
        "Llista els comentaris d'una publicació aprovada, del més nou al més "
        "antic, paginats per cursor."
    ),
    response_description="Una pàgina de comentaris.",
    responses={
        **_SESSION_ERRORS,
        404: _INTERACTION_POST_NOT_FOUND,
        422: _problem(
            "Cursor invàlid (`INVALID_CURSOR`) o `limit` fora de rang "
            "(`VALIDATION_ERROR`)."
        ),
    },
)
async def list_post_comments(
    post_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    interactions: PostInteractionServiceDep,
    cursor: Annotated[
        str | None,
        Query(max_length=256, description="`next_cursor` de la pàgina anterior"),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=50, description="Comentaris per pàgina")] = 20,
) -> CommentPageResponse:
    """Llista una pàgina de comentaris d'una publicació aprovada."""
    await users.get_profile(session.sub)
    page = await interactions.list_comments(post_id, cursor=cursor, limit=limit)
    return CommentPageResponse(
        items=[PostCommentResponse.build(c) for c in page.comments],
        next_cursor=page.next_cursor,
    )


@router.delete(
    "/posts/{post_id}/comments/{comment_id}",
    operation_id="delete_post_comment",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Esborra un comentari propi",
    description="Esborra un comentari d'una publicació aprovada. Només l'autora.",
    response_description="Comentari esborrat.",
    response_class=Response,
    responses={
        **_SESSION_ERRORS,
        403: _problem(_NOT_COMMENT_AUTHOR),
        404: _problem(
            f"La publicació no existeix, és oculta o no està aprovada "
            f"(`{POST_NOT_FOUND}`), o el comentari no existeix "
            f"(`{COMMENT_NOT_FOUND}`)."
        ),
        422: _problem("Identificador invàlid (`VALIDATION_ERROR`)."),
        429: _WRITE_RATE_LIMITED,
    },
)
async def delete_post_comment(
    post_id: uuid.UUID,
    comment_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    interactions: PostInteractionServiceDep,
) -> None:
    """Esborra un comentari de la usuària de la sessió."""
    user = await users.get_profile(session.sub)
    await interactions.delete_comment(post_id, comment_id, user.id)


@router.post(
    "/events/{event_id}/posts",
    operation_id="create_event_post",
    response_model=PostResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Publica un text en un esdeveniment",
    description=(
        "Crea una publicació de la usuària de la sessió. Amb `multipart/form-data` "
        "pot portar una imatge (`image`), que el servidor redimensiona a un costat "
        "màxim de 2048 px i torna a codificar sense metadades (TG-96); amb JSON, "
        "només text."
    ),
    response_description="La publicació creada.",
    openapi_extra=_CREATE_BODY,
    responses={
        **_SESSION_ERRORS,
        400: _UNREADABLE_BODY,
        404: _EVENT_NOT_FOUND,
        413: _problem(f"La imatge passa de {_MB} MB (`{IMAGE_TOO_LARGE}`)."),
        422: _problem(
            f"{_INVALID_TEXT} La imatge no és un JPEG, PNG o WebP vàlid "
            f"(`{INVALID_IMAGE}`)."
        ),
        429: _problem(
            f"{_RATE_LIMITED['description']} {_WRITE_RATE_LIMITED['description']}"
        ),
        503: _problem(
            f"{_SESSION_ERRORS[503]['description']} No es pot desar la imatge "
            "(`MEDIA_UNAVAILABLE`)."
        ),
    },
)
async def create_event_post(
    event_id: uuid.UUID,
    request: Request,
    session: CurrentSessionDep,
    users: UserServiceDep,
    posts: PostServiceDep,
) -> PostResponse:
    """Crea una publicació a l'esdeveniment, amb una imatge opcional."""
    user = await users.get_profile(session.sub)
    text, image, client_id = await _read_new_post(request)
    post = await posts.create_post(
        event_id, _author(user), text, image, client_id=client_id
    )
    return PostResponse.build(post, user.id)


@router.get(
    "/events/{event_id}/posts",
    operation_id="list_event_posts",
    response_model=PostPageResponse,
    status_code=status.HTTP_200_OK,
    summary="Publicacions d'un esdeveniment",
    description=(
        "Llista les publicacions de l'esdeveniment, de la més nova a la més "
        "antiga, paginades per cursor: per a la pàgina següent, envia "
        "`next_cursor` com a `cursor`."
    ),
    response_description="Una pàgina de publicacions.",
    responses={
        **_SESSION_ERRORS,
        404: _EVENT_NOT_FOUND,
        422: _problem(
            "Cursor invàlid (`INVALID_CURSOR`) o `limit` fora de rang "
            "(`VALIDATION_ERROR`)."
        ),
        429: _RATE_LIMITED,
    },
)
async def list_event_posts(
    event_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    posts: PostServiceDep,
    votes: PhotoVoteServiceDep,
    cursor: Annotated[
        str | None,
        Query(max_length=256, description="`next_cursor` de la pàgina anterior"),
    ] = None,
    limit: Annotated[
        int, Query(ge=1, le=50, description="Publicacions per pàgina")
    ] = 20,
) -> PostPageResponse:
    """Llista una pàgina de publicacions de l'esdeveniment."""
    user = await users.get_profile(session.sub)
    page = await posts.list_posts(
        event_id, cursor=cursor, limit=limit, reader_id=user.id
    )
    tallies = await votes.tallies(event_id, user.id, [p.id for p in page.posts])
    return PostPageResponse(
        items=[PostResponse.build(p, user.id, tallies.get(p.id)) for p in page.posts],
        next_cursor=page.next_cursor,
    )


@router.patch(
    "/posts/{post_id}",
    operation_id="update_post",
    response_model=PostResponse,
    status_code=status.HTTP_200_OK,
    summary="Edita una publicació pròpia",
    description=(
        "Desa el text nou, que s'avalua abans de publicar-lo. Només ho pot fer "
        "l'autora. Una publicació no aprovada canvia el text; una d'aprovada "
        "manté el text publicat i porta el nou a `pending_revision` fins al "
        "veredicte, que publica el text i desa `edited_at`. Amb "
        "`client_updated_at`, només s'aplica si la publicació no s'ha canviat "
        "després (last-write-wins)."
    ),
    response_description="La publicació editada.",
    responses={
        **_POST_ERRORS,
        400: _UNREADABLE_BODY,
        409: _EDIT_CONFLICT,
        422: _problem(_INVALID_TEXT),
        429: _WRITE_RATE_LIMITED,
    },
)
async def update_post(
    post_id: uuid.UUID,
    body: PostUpdateRequest,
    session: CurrentSessionDep,
    users: UserServiceDep,
    posts: PostServiceDep,
    votes: PhotoVoteServiceDep,
) -> PostResponse:
    """Edita el text d'una publicació de la usuària."""
    user = await users.get_profile(session.sub)

    async def with_votes(post: Post) -> PostResponse:
        tallies = (
            await votes.tallies(post.event_id, user.id, [post.id])
            if post.event_id is not None
            else {}
        )
        return PostResponse.build(post, user.id, tallies.get(post.id))

    try:
        post = await posts.update_post(
            post_id, user.id, body.text, client_updated_at=body.client_updated_at
        )
    except StaleWriteError as error:
        raise with_current(error, await with_votes(error.current)) from None
    return await with_votes(post)


@router.delete(
    "/posts/{post_id}",
    operation_id="delete_post",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Esborra una publicació pròpia",
    description=(
        "Esborra la publicació, la seva imatge i els seus vots. Només ho pot fer "
        "l'autora. Amb "
        "`client_updated_at`, només s'esborra si la publicació no s'ha canviat "
        "després (last-write-wins). Si la imatge no es pot esborrar, la publicació "
        "es manté i es pot tornar a provar."
    ),
    response_description="Publicació esborrada.",
    response_class=Response,
    responses={
        **_POST_ERRORS,
        409: _STALE_WRITE,
        422: _problem(
            "Identificador de publicació o `client_updated_at` invàlids "
            "(`VALIDATION_ERROR`)."
        ),
        429: _WRITE_RATE_LIMITED,
        503: _problem(
            f"{_SESSION_ERRORS[503]['description']} No es pot esborrar la imatge "
            "(`MEDIA_UNAVAILABLE`); la publicació es manté."
        ),
    },
)
async def delete_post(
    post_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    posts: PostServiceDep,
    votes: PhotoVoteServiceDep,
    client_updated_at: Annotated[
        AwareDatetime | None, Query(description=CLIENT_UPDATED_AT_DESCRIPTION)
    ] = None,
) -> None:
    """Esborra una publicació de la usuària i els seus vots."""
    user = await users.get_profile(session.sub)
    try:
        await posts.delete_post(post_id, user.id, client_updated_at=client_updated_at)
    except StaleWriteError as error:
        current = error.current
        tallies = (
            await votes.tallies(current.event_id, user.id, [current.id])
            if current.event_id is not None
            else {}
        )
        raise with_current(
            error, PostResponse.build(current, user.id, tallies.get(current.id))
        ) from None
