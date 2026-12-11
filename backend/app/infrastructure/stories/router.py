import uuid
from typing import Any, Self

from fastapi import APIRouter, Request, Response, status
from fastapi.exceptions import RequestValidationError
from pydantic import AwareDatetime, BaseModel, Field
from starlette.datastructures import UploadFile

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    FORBIDDEN,
    INVALID_SESSION,
    MEDIA_UNAVAILABLE,
    RATE_LIMITED,
)
from app.domain.shared.images import IMAGE_MAX_BYTES, IMAGE_TOO_LARGE, INVALID_IMAGE
from app.domain.shared.moderation import ModerationStatus
from app.domain.stories.errors import STORY_NOT_FOUND
from app.domain.stories.models import EventStory, StoryAuthor
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.stories.dependencies import StoryServiceDep
from app.infrastructure.users.dependencies import UserServiceDep

# 24-hour images under an event (TG-68). Every endpoint needs a session.
router = APIRouter(tags=["stories"])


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
_SESSION_UNAVAILABLE = _SESSION_ERRORS[503]["description"]
_EVENT_NOT_FOUND = _problem("L'esdeveniment no existeix (`EVENT_NOT_FOUND`).")
# Sent by the proxy, not the API: the /api/events block of
# infra/nginx-proxy-manager/rate-limit.conf also covers the stories of an event.
_PROXY_RATE_LIMIT = (
    f"més de 600 peticions per minut entre tots els clients (`{RATE_LIMITED}`, "
    "comptador compartit del proxy), amb una ràfega de 100; la capçalera "
    "`Retry-After` indica quants segons cal esperar."
)


class StoryAuthorResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador de l'autora")
    name: str | None = Field(
        ...,
        description=(
            "Nom del perfil de l'autora; `null` si no en té. Mai és el correu: "
            "l'app hi posa un nom genèric."
        ),
    )


class StoryResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador de la publicació")
    image_url: str = Field(
        ...,
        description=(
            "Ruta de la imatge (`/media/stories/<uuid>.jpg` o `.png`), servida per "
            "nginx-proxy-manager al mateix domini."
        ),
    )
    author: StoryAuthorResponse
    created_at: AwareDatetime
    expires_at: AwareDatetime = Field(
        ..., description="Moment en què deixa de ser visible (24 h després)"
    )
    status: ModerationStatus = Field(
        ...,
        description=(
            "Estat de moderació: `pending` i `in_review` només els veu l'autora; "
            "`approved`, tothom."
        ),
    )

    @classmethod
    def build(cls, story: EventStory) -> Self:
        return cls(
            id=story.id,
            image_url=f"/media/{story.image_path}",
            author=StoryAuthorResponse(id=story.author.id, name=story.author.name),
            created_at=story.created_at,
            expires_at=story.expires_at,
            status=story.status,
        )


class StoryListResponse(BaseModel):
    stories: list[StoryResponse] = Field(
        ..., description="Les visibles ara, de la més nova a la més antiga"
    )


_MB = IMAGE_MAX_BYTES // (1024 * 1024)
# The form is read by hand, so OpenAPI is told its shape here (TG-96: it must say
# what _read_image validates).
_CREATE_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["image"],
                    # Any other part is refused, never dropped in silence.
                    "additionalProperties": False,
                    "properties": {
                        "image": {
                            "type": "string",
                            "format": "binary",
                            "description": (
                                f"Imatge: JPEG, PNG o WebP de fins a {_MB} MB."
                            ),
                        },
                    },
                }
            },
        },
    }
}


def _invalid_field(field: str, kind: str, message: str) -> RequestValidationError:
    return RequestValidationError(
        [{"type": kind, "loc": ("body", field), "msg": message, "input": None}],
        body={field: None},
    )


async def _read_image(request: Request) -> bytes:
    """The image of a new story, from a form with only an ``image`` file."""
    # Another file, or more than one other field, is refused (400) before reading.
    async with request.form(max_files=1, max_fields=1) as form:
        # Another name is refused instead of dropped, so a misnamed photo is never
        # lost with a 201.
        for name in form:
            if name != "image":
                raise _invalid_field(name, "extra_forbidden", "Unknown form part")
        # As in the posts: a repeated part is refused, never one of them dropped.
        if len(form.getlist("image")) > 1:
            raise _invalid_field("image", "too_long", "Part must appear only once")
        image = form.get("image")
        if image is None:
            raise _invalid_field("image", "missing", "Field required")
        if not isinstance(image, UploadFile):
            raise _invalid_field("image", "file_type", "Image must be a file")
        # One byte over the limit is enough to know it is too large.
        return await image.read(IMAGE_MAX_BYTES + 1)


@router.post(
    "/events/{event_id}/stories",
    operation_id="create_event_story",
    response_model=StoryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Publica una imatge de 24 hores en un esdeveniment",
    description=(
        "Crea una publicació efímera de la usuària de la sessió amb la imatge del "
        "camp `image` (`multipart/form-data`), que el servidor redimensiona i torna "
        "a codificar sense metadades. Queda pendent de moderació (només la veu "
        "l'autora) i caduca 24 hores després."
    ),
    response_description="La publicació creada.",
    openapi_extra=_CREATE_BODY,
    responses={
        **_SESSION_ERRORS,
        400: _problem(
            "El cos no es pot llegir: codificació no vàlida, o un formulari amb més "
            "d'un fitxer o amb camps de més."
        ),
        404: _EVENT_NOT_FOUND,
        413: _problem(f"La imatge passa de {_MB} MB (`{IMAGE_TOO_LARGE}`)."),
        422: _problem(
            f"La imatge no és un JPEG, PNG o WebP vàlid (`{INVALID_IMAGE}`), o el "
            "formulari no porta només el fitxer `image` (`VALIDATION_ERROR`)."
        ),
        429: _problem(
            f"Massa publicacions (`{RATE_LIMITED}`): per defecte, més de 10 per "
            "usuària cada 60 s (configurable amb `STORIES_CREATE_RATE_LIMIT` i "
            "`STORIES_CREATE_RATE_LIMIT_WINDOW_SECONDS`), o bé "
            f"{_PROXY_RATE_LIMIT}"
        ),
        503: _problem(
            f"{_SESSION_UNAVAILABLE} No es pot desar la imatge (`{MEDIA_UNAVAILABLE}`)."
        ),
    },
)
async def create_event_story(
    event_id: uuid.UUID,
    request: Request,
    session: CurrentSessionDep,
    users: UserServiceDep,
    stories: StoryServiceDep,
) -> StoryResponse:
    """Publica una imatge de 24 hores a l'esdeveniment."""
    user = await users.get_profile(session.sub)
    image = await _read_image(request)
    author = StoryAuthor(id=user.id, name=user.display_name)
    story = await stories.create_story(event_id, author, image)
    return StoryResponse.build(story)


@router.get(
    "/events/{event_id}/stories",
    operation_id="list_event_stories",
    response_model=StoryListResponse,
    status_code=status.HTTP_200_OK,
    summary="Publicacions de 24 hores d'un esdeveniment",
    description=(
        "Llista les publicacions no caducades de l'esdeveniment que la usuària pot "
        "veure (les aprovades i les seves pendents), de la més nova a la més antiga."
    ),
    response_description="Les publicacions visibles.",
    responses={
        **_SESSION_ERRORS,
        404: _EVENT_NOT_FOUND,
        422: _problem("Identificador d'esdeveniment invàlid (`VALIDATION_ERROR`)."),
        429: _problem(f"Massa peticions: {_PROXY_RATE_LIMIT}"),
    },
)
async def list_event_stories(
    event_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    stories: StoryServiceDep,
) -> StoryListResponse:
    """Llista les publicacions de 24 hores visibles de l'esdeveniment."""
    user = await users.get_profile(session.sub)
    visible = await stories.list_stories(event_id, user.id)
    return StoryListResponse(stories=[StoryResponse.build(s) for s in visible])


@router.delete(
    "/stories/{story_id}",
    operation_id="delete_story",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Esborra una publicació de 24 hores pròpia",
    description=(
        "Esborra la publicació i la seva imatge. Només ho pot fer l'autora, i "
        "només mentre no ha caducat. Si la imatge no es pot esborrar, la "
        "publicació es manté i es pot tornar a provar."
    ),
    response_description="Publicació esborrada.",
    response_class=Response,
    responses={
        **_SESSION_ERRORS,
        403: _problem(
            f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat "
            f"(`{ACCOUNT_DELETED}`), o la publicació no és de la usuària de la "
            f"sessió (`{FORBIDDEN}`)."
        ),
        404: _problem(f"La publicació no existeix o ha caducat (`{STORY_NOT_FOUND}`)."),
        422: _problem("Identificador de publicació invàlid (`VALIDATION_ERROR`)."),
        503: _problem(
            f"{_SESSION_UNAVAILABLE} No es pot esborrar la imatge "
            f"(`{MEDIA_UNAVAILABLE}`); la publicació es manté."
        ),
    },
)
async def delete_story(
    story_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    stories: StoryServiceDep,
) -> None:
    """Esborra una publicació de 24 hores de la usuària."""
    user = await users.get_profile(session.sub)
    await stories.delete_story(story_id, user.id)
