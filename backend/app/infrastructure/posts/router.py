import json
import uuid
from typing import Annotated, Any, Literal, Self

from fastapi import APIRouter, Query, Request, Response, status
from fastapi.exceptions import RequestValidationError
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from pydantic import ValidationError as PydanticValidationError
from starlette.datastructures import UploadFile

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.domain.posts.errors import (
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
from app.domain.posts.votes import PhotoTally
from app.domain.shared.errors import StaleWriteError
from app.domain.shared.moderation import ModerationStatus
from app.domain.users.models import User
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.api.stale_write import (
    CLIENT_UPDATED_AT_DESCRIPTION,
    STALE_WRITE_DESCRIPTION,
    stale_write_problem,
    with_current,
)
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.posts.dependencies import PhotoVoteServiceDep, PostServiceDep
from app.infrastructure.users.dependencies import UserServiceDep

# Community text posts under an event (TG-628). Every endpoint needs a session.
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
# Sent by the API (TG-645): per-user limit on editing and deleting posts.
_WRITE_RATE_LIMITED = _problem(
    "Massa edicions o esborrats (`RATE_LIMITED`): per defecte, més de 10 per "
    "usuària cada 60 s (configurable amb `POSTS_WRITE_RATE_LIMIT` i "
    "`POSTS_WRITE_RATE_LIMIT_WINDOW_SECONDS`)."
)
_INVALID_TEXT = (
    f"Text buit (`{POST_TEXT_EMPTY}`), de més de {POST_MAX_LENGTH} caràcters "
    f"(`{POST_TEXT_TOO_LONG}`) o cos mal format (`VALIDATION_ERROR`)."
)
_NOT_AUTHOR = (
    f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`), "
    f"o la publicació no és de la usuària de la sessió (`{POST_FORBIDDEN}`)."
)
_POST_ERRORS: dict[int | str, dict[str, Any]] = {
    **_SESSION_ERRORS,
    403: _problem(_NOT_AUTHOR),
    404: _problem(f"La publicació no existeix (`{POST_NOT_FOUND}`)."),
}


class PostTextRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(
        ...,
        description=(
            f"Text pla de la publicació: d'1 a {POST_MAX_LENGTH} caràcters un cop "
            "retallats els blancs dels extrems. Mai s'interpreta com a HTML."
        ),
    )


class PostCreateRequest(PostTextRequest):
    client_id: uuid.UUID | None = Field(
        None,
        description=(
            "Clau d'idempotència que genera el client. Si l'autora ja ha creat una "
            "publicació amb aquesta clau, es retorna aquella tal com es va crear "
            "la primera vegada (201), encara que el cos d'aquest reenviament sigui "
            "diferent, i no se'n crea cap altra."
        ),
    )


class PostUpdateRequest(PostTextRequest):
    client_updated_at: AwareDatetime | None = Field(
        None, description=CLIENT_UPDATED_AT_DESCRIPTION
    )


class PostAuthorResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador de l'autora")
    name: str | None = Field(
        ...,
        description=(
            "Nom del perfil de l'autora; `null` si no en té. Mai és el correu: "
            "l'app hi posa un nom genèric."
        ),
    )


class PostRevisionResponse(BaseModel):
    text: str = Field(..., description="Text nou, encara no publicat")
    status: Literal["pending", "in_review", "rejected"] = Field(
        ...,
        description=(
            "`pending` mentre s'avalua; `in_review` si la revisa una persona; "
            "`rejected` si una persona l'ha rebutjada (TG-812)"
        ),
    )


class PostResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador de la publicació")
    author: PostAuthorResponse
    text: str = Field(..., description="Text pla; el client no l'ha de renderitzar")
    created_at: AwareDatetime
    edited_at: AwareDatetime | None = Field(
        ..., description="Última edició; `null` si no s'ha editat mai"
    )
    image_url: str | None = Field(
        ...,
        description=(
            "Ruta de la imatge (`/media/posts/<uuid>.jpg` o `.png`), servida per "
            "nginx-proxy-manager al mateix domini; `null` si no en té (TG-96)."
        ),
    )
    votes_count: int = Field(
        ...,
        ge=0,
        description="Vots per a la millor foto de l'esdeveniment (TG-67); 0 sense foto",
    )
    voted_by_me: bool = Field(
        ..., description="La usuària de la sessió ha votat aquesta foto (TG-67)"
    )

    moderation_status: ModerationStatus = Field(
        ..., description="Estat de moderació de `text` (TG-81)"
    )
    pending_revision: PostRevisionResponse | None = Field(
        ...,
        description=(
            "Edició d'una publicació aprovada encara no publicada; només la rep "
            "l'autora, per a la resta sempre `null` (TG-81)."
        ),
    )

    @classmethod
    def build(
        cls, post: Post, reader_id: uuid.UUID, tally: PhotoTally | None = None
    ) -> Self:
        revision = post.pending_revision
        shown = revision if revision and reader_id == post.author.id else None
        return cls(
            id=post.id,
            author=PostAuthorResponse(id=post.author.id, name=post.author.name),
            text=post.text,
            created_at=post.created_at,
            edited_at=post.edited_at,
            image_url=None if post.image_path is None else f"/media/{post.image_path}",
            moderation_status=post.moderation_status,
            pending_revision=(
                None
                if shown is None
                else PostRevisionResponse(text=shown.text, status=shown.status.value)
            ),
            votes_count=0 if tally is None else tally.votes,
            voted_by_me=tally is not None and tally.voted_by_me,
        )


class PostStaleWriteProblem(ProblemDetails):
    """The 409 ``STALE_WRITE`` of a post, with the post as it is now."""

    current: PostResponse = Field(..., description="La publicació tal com és ara")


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


class PostPageResponse(BaseModel):
    items: list[PostResponse] = Field(..., description="De la més nova a la més antiga")
    next_cursor: str | None = Field(
        ..., description="Cursor opac de la pàgina següent; `null` si no n'hi ha més"
    )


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


def _form_client_id(value: UploadFile | str | None) -> uuid.UUID | None:
    if value is None:
        return None
    try:
        if isinstance(value, str):
            return uuid.UUID(value)
    except ValueError:
        pass
    raise _invalid_field("client_id", "uuid_parsing", "client_id must be a UUID")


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
    # A form with more parts than the known ones is refused (400) before reading.
    async with request.form(max_files=1, max_fields=2) as form:
        # Like the JSON body (extra="forbid"): another name, or the same one twice,
        # is refused instead of dropped, so a misnamed photo is never lost with a 201.
        for name in form:
            if name not in _FORM_PARTS:
                raise _invalid_field(name, "extra_forbidden", "Unknown form part")
            if len(form.getlist(name)) > 1:
                raise _invalid_field(name, "too_long", "Part must appear only once")
        text = form.get("text")
        image = form.get("image")
        if not isinstance(text, str):
            raise _invalid_field("text", "string_type", "Text must be a form field")
        client_id = _form_client_id(form.get("client_id"))
        if image is None:
            return text, None, client_id
        if not isinstance(image, UploadFile):
            raise _invalid_field("image", "file_type", "Image must be a file")
        # One byte over the limit is enough to know it is too large.
        return text, await image.read(POST_IMAGE_MAX_BYTES + 1), client_id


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
        429: _RATE_LIMITED,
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
