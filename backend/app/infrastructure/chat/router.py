import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request, status
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field
from starlette.datastructures import UploadFile

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.chat.errors import CHAT_ROOM_NOT_FOUND
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    DATABASE_UNAVAILABLE,
    INVALID_SESSION,
    MEDIA_UNAVAILABLE,
    RATE_LIMITED,
)
from app.domain.chat.errors import (
    CHAT_INVALID_CURSOR,
    CHAT_INVALID_LIMIT,
    PAGE_MAX_LIMIT,
)
from app.domain.chat.models import ChatMessage, ChatRoom, RoomTarget
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.shared.images import (
    IMAGE_MAX_BYTES,
    IMAGE_TOO_LARGE,
    INVALID_IMAGE,
    media_url,
)
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.chat.dependencies import ChatImageServiceDep, ChatServiceDep
from app.infrastructure.chat.schemas import (
    ChatHistoryResponse,
    ChatMessageResponse,
    ChatRoomResponse,
)
from app.infrastructure.users.dependencies import UserServiceDep

# Event chat over REST (TG-455): rooms and history. Sending goes through the
# WebSocket. Every endpoint needs a session.
router = APIRouter(tags=["chat"])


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
    503: _problem(
        f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de "
        f"dades no respon (`{DATABASE_UNAVAILABLE}`)."
    ),
}
_EVENT_ERRORS: dict[int | str, dict[str, Any]] = {
    **_SESSION_ERRORS,
    403: _problem(
        f"No estàs subscrita a l'esdeveniment (`FORBIDDEN`), o el compte és "
        f"suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    404: _problem(
        f"L'esdeveniment no existeix (`{EVENT_NOT_FOUND}`) o no té sala "
        f"(`{CHAT_ROOM_NOT_FOUND}`)."
    ),
}
_OUTING_ERRORS: dict[int | str, dict[str, Any]] = {
    **_SESSION_ERRORS,
    403: _problem(
        f"No participes a la sortida (`FORBIDDEN`), o el compte és suspès "
        f"(`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    404: _problem(f"La sortida no existeix (`{OUTING_NOT_FOUND}`)."),
}


def _room_dto(room: ChatRoom, last: ChatMessage | None) -> ChatRoomResponse:
    return ChatRoomResponse(
        id=room.id,
        kind=room.kind,
        event_id=room.event_id,
        outing_id=room.outing_id,
        created_at=room.created_at,
        last_message=(
            ChatMessageResponse.model_validate(last, from_attributes=True)
            if last
            else None
        ),
    )


@router.get(
    "/chat/rooms",
    operation_id="list_my_chat_rooms",
    response_model=list[ChatRoomResponse],
    status_code=status.HTTP_200_OK,
    summary="Sales de xat de les teves subscripcions i sortides",
    description=(
        "Retorna les sales dels esdeveniments als quals està subscrita la usuària "
        "de la sessió i de les sortides on participa (camp `kind`), ordenades pel "
        "darrer missatge (o, si no en tenen, per "
        "creació) de més nou a més antic. Cada sala inclou el darrer missatge o "
        "`null`. Els esdeveniments sense sala encara no hi surten. Array buit si "
        "no n'hi ha cap."
    ),
    response_description="Les sales de la usuària.",
    responses=_SESSION_ERRORS,
)
async def list_my_chat_rooms(
    session: CurrentSessionDep,
    users: UserServiceDep,
    chat: ChatServiceDep,
) -> list[ChatRoomResponse]:
    """Llista les sales de xat de la usuària."""
    user = await users.get_profile(session.sub)
    summaries = await chat.list_rooms(user.id)
    return [_room_dto(s.room, s.last_message) for s in summaries]


@router.put(
    "/events/{event_id}/chat/room",
    operation_id="open_event_chat_room",
    response_model=ChatRoomResponse,
    status_code=status.HTTP_200_OK,
    summary="Obre la sala de xat d'un esdeveniment",
    description=(
        "Retorna la sala de l'esdeveniment, i la crea si encara no existeix. És "
        "idempotent: sempre respon 200 amb la mateixa sala. Inclou el darrer "
        "missatge o `null` si encara no en té, igual que `GET /chat/rooms`. Cal "
        "estar subscrita a l'esdeveniment; si no, 403 i no es crea res."
    ),
    response_description="La sala de l'esdeveniment.",
    responses={
        **_EVENT_ERRORS,
        422: _problem("Identificador d'esdeveniment invàlid."),
    },
)
async def open_event_chat_room(
    event_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    chat: ChatServiceDep,
) -> ChatRoomResponse:
    """Obre (o crea) la sala de l'esdeveniment."""
    user = await users.get_profile(session.sub)
    summary = await chat.open_room(user.id, RoomTarget.event(event_id))
    return _room_dto(summary.room, summary.last_message)


@router.get(
    "/events/{event_id}/chat/messages",
    operation_id="list_event_chat_messages",
    response_model=ChatHistoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Historial de xat d'un esdeveniment",
    description=(
        "Retorna una pàgina de l'historial, del missatge més nou al més antic. "
        f"`limit` va de 1 a {PAGE_MAX_LIMIT} (per defecte {PAGE_MAX_LIMIT}). "
        "`before` és el `next_cursor` de la pàgina anterior; `next_cursor` és "
        "`null` quan no hi ha missatges més antics. Cal estar subscrita a "
        "l'esdeveniment. Crea la sala si encara no existeix."
    ),
    response_description="Una pàgina de missatges.",
    responses={
        **_EVENT_ERRORS,
        422: _problem(
            f"`limit` fora de rang (`{CHAT_INVALID_LIMIT}`), cursor invàlid "
            f"(`{CHAT_INVALID_CURSOR}`) o identificador d'esdeveniment invàlid."
        ),
    },
)
async def list_event_chat_messages(
    event_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    chat: ChatServiceDep,
    before: Annotated[
        str | None, Query(description="Cursor de la pàgina anterior (opac).")
    ] = None,
    # No ge/le here on purpose: the service answers CHAT_INVALID_LIMIT.
    limit: Annotated[
        int, Query(description=f"Missatges per pàgina (1 a {PAGE_MAX_LIMIT}).")
    ] = PAGE_MAX_LIMIT,
) -> ChatHistoryResponse:
    """Retorna una pàgina de l'historial."""
    user = await users.get_profile(session.sub)
    page = await chat.history(
        user.id, RoomTarget.event(event_id), before=before, limit=limit
    )
    return ChatHistoryResponse(
        messages=[
            ChatMessageResponse.model_validate(m, from_attributes=True)
            for m in page.messages
        ],
        next_cursor=page.next_cursor,
    )


@router.put(
    "/outings/{outing_id}/chat/room",
    operation_id="open_outing_chat_room",
    response_model=ChatRoomResponse,
    status_code=status.HTTP_200_OK,
    summary="Obre la sala de xat d'una sortida",
    description=(
        "Retorna la sala de la sortida, i la crea si encara no existeix. És "
        "idempotent: sempre respon 200 amb la mateixa sala. Inclou el darrer "
        "missatge o `null` si encara no en té. Cal participar a la sortida (l'autora "
        "sempre hi participa); si no, 403 i no es crea res."
    ),
    response_description="La sala de la sortida.",
    responses={
        **_OUTING_ERRORS,
        422: _problem("Identificador de sortida invàlid."),
    },
)
async def open_outing_chat_room(
    outing_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    chat: ChatServiceDep,
) -> ChatRoomResponse:
    """Obre (o crea) la sala de la sortida."""
    user = await users.get_profile(session.sub)
    summary = await chat.open_room(user.id, RoomTarget.outing(outing_id))
    return _room_dto(summary.room, summary.last_message)


@router.get(
    "/outings/{outing_id}/chat/messages",
    operation_id="list_outing_chat_messages",
    response_model=ChatHistoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Historial de xat d'una sortida",
    description=(
        "Retorna una pàgina de l'historial, del missatge més nou al més antic. "
        f"`limit` va de 1 a {PAGE_MAX_LIMIT} (per defecte {PAGE_MAX_LIMIT}). "
        "`before` és el `next_cursor` de la pàgina anterior; `next_cursor` és "
        "`null` quan no hi ha missatges més antics. Cal participar a la sortida. "
        "Crea la sala si encara no existeix."
    ),
    response_description="Una pàgina de missatges.",
    responses={
        **_OUTING_ERRORS,
        422: _problem(
            f"`limit` fora de rang (`{CHAT_INVALID_LIMIT}`), cursor invàlid "
            f"(`{CHAT_INVALID_CURSOR}`) o identificador de sortida invàlid."
        ),
    },
)
async def list_outing_chat_messages(
    outing_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    chat: ChatServiceDep,
    before: Annotated[
        str | None, Query(description="Cursor de la pàgina anterior (opac).")
    ] = None,
    # No ge/le here on purpose: the service answers CHAT_INVALID_LIMIT.
    limit: Annotated[
        int, Query(description=f"Missatges per pàgina (1 a {PAGE_MAX_LIMIT}).")
    ] = PAGE_MAX_LIMIT,
) -> ChatHistoryResponse:
    """Retorna una pàgina de l'historial."""
    user = await users.get_profile(session.sub)
    page = await chat.history(
        user.id, RoomTarget.outing(outing_id), before=before, limit=limit
    )
    return ChatHistoryResponse(
        messages=[
            ChatMessageResponse.model_validate(m, from_attributes=True)
            for m in page.messages
        ],
        next_cursor=page.next_cursor,
    )


class ChatImageResponse(BaseModel):
    image: str = Field(
        description=(
            "Referència de la foto pujada (`chat/<uuid>.jpg` o `.png`): s'envia al "
            "camp `image` del frame `message` (sales) o `dm.send` (xat directe)."
        )
    )
    image_url: str = Field(description="Adreça pública de la foto (`/media/...`).")


_MB = IMAGE_MAX_BYTES // (1024 * 1024)
# The form is read by hand, so OpenAPI is told its shape here.
_UPLOAD_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["image"],
                    "additionalProperties": False,
                    "properties": {
                        "image": {
                            "type": "string",
                            "format": "binary",
                            "description": (
                                f"Foto: JPEG, PNG o WebP de fins a {_MB} MB."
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
    """The photo of an upload, from a form with only an ``image`` file."""
    async with request.form(max_files=1, max_fields=1) as form:
        for name in form:
            if name != "image":
                raise _invalid_field(name, "extra_forbidden", "Unknown form part")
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
    "/chat/images",
    operation_id="upload_chat_image",
    response_model=ChatImageResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Puja una foto per enviar-la a un xat",
    description=(
        "Desa la foto del camp `image` (`multipart/form-data`, JPEG, PNG o WebP) "
        "recodificada sense metadades i en retorna la referència. Després "
        "s'envia el missatge pel WebSocket amb aquesta referència al camp `image` "
        "i el `client_message_id` de sempre: un reintent no duplica res. És el mateix "
        "per a les sales i per al xat directe. Només qui l'ha pujada la pot enviar, "
        "durant unes hores (`CHAT_IMAGE_UPLOAD_TTL_SECONDS`, 6 h per defecte); "
        "després el missatge es refusa amb `CHAT_IMAGE_NOT_UPLOADED`. La foto no es "
        "modera encara."
    ),
    response_description="La referència i l'adreça de la foto.",
    openapi_extra=_UPLOAD_BODY,
    responses={
        **_SESSION_ERRORS,
        400: _problem(
            "El cos no es pot llegir: codificació no vàlida, o un formulari amb més "
            "d'un fitxer o amb camps de més."
        ),
        413: _problem(f"La foto passa de {_MB} MB (`{IMAGE_TOO_LARGE}`)."),
        422: _problem(
            f"La foto no és un JPEG, PNG o WebP vàlid (`{INVALID_IMAGE}`), o el "
            "formulari no porta només el fitxer `image` (`VALIDATION_ERROR`)."
        ),
        429: _problem(
            f"Massa fotos (`{RATE_LIMITED}`): per defecte, més de 10 per usuària cada "
            "60 s (`CHAT_IMAGE_RATE_LIMIT`, `CHAT_IMAGE_RATE_LIMIT_WINDOW_SECONDS`)."
        ),
        503: _problem(f"No es pot desar la foto (`{MEDIA_UNAVAILABLE}`)."),
    },
)
async def upload_chat_image(
    request: Request,
    session: CurrentSessionDep,
    users: UserServiceDep,
    images: ChatImageServiceDep,
) -> ChatImageResponse:
    """Puja la foto d'un missatge de xat."""
    user = await users.get_profile(session.sub)
    path = await images.upload(user.id, await _read_image(request))
    return ChatImageResponse(image=path, image_url=media_url(path) or "")
