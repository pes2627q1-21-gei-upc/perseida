import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Path, Query, Request, Response, status
from pydantic import AwareDatetime

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.outings.outing_service import INVALID_CURSOR, OutingService
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.domain.outings.errors import (
    OUTING_AUTHOR_CANNOT_LEAVE,
    OUTING_DESCRIPTION_TOO_LONG,
    OUTING_ENDS_BEFORE_START,
    OUTING_EVENT_NOT_FOUND,
    OUTING_FORBIDDEN,
    OUTING_NOT_FOUND,
    OUTING_PLACE_INVALID,
    OUTING_STARTS_IN_PAST,
    OUTING_TITLE_EMPTY,
    OUTING_TITLE_TOO_LONG,
)
from app.domain.outings.models import OutingChanges, OutingDetails, OutingPlace
from app.domain.shared.errors import StaleWriteError
from app.domain.shared.location import Location
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.api.stale_write import (
    CLIENT_UPDATED_AT_DESCRIPTION,
    STALE_WRITE_DESCRIPTION,
    stale_write_problem,
    with_current,
)
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.outings.dependencies import (
    OutingCalendarServiceDep,
    OutingServiceDep,
)
from app.infrastructure.outings.schemas import (
    OutingCreate,
    OutingPageResponse,
    OutingResponse,
    OutingStaleWriteProblem,
    OutingUpdate,
)
from app.infrastructure.users.dependencies import UserServiceDep

router = APIRouter(prefix="/outings", tags=["outings"])

# Observation outings created by users (TG-629). Every endpoint needs a session.


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_SESSION: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
}
_INVALID = _problem(
    "Dades no vàlides: `VALIDATION_ERROR` (format) o "
    f"`{OUTING_TITLE_EMPTY}`, `{OUTING_TITLE_TOO_LONG}`, "
    f"`{OUTING_DESCRIPTION_TOO_LONG}`, `{OUTING_PLACE_INVALID}`, "
    f"`{OUTING_ENDS_BEFORE_START}`, "
    f"`{OUTING_STARTS_IN_PAST}` o `{OUTING_EVENT_NOT_FOUND}`."
)
_NOT_FOUND = _problem(f"La sortida no existeix (`{OUTING_NOT_FOUND}`).")
_UNREADABLE = _problem("El cos de la petició no es pot llegir (codificació no vàlida).")
_NOT_AUTHOR = _problem(
    f"No ets l'autora de la sortida (`{OUTING_FORBIDDEN}`), o el compte és suspès "
    f"(`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
)

_MALFORMED_ID = _problem("Identificador mal format (`VALIDATION_ERROR`).")
_STALE_WRITE = stale_write_problem(
    STALE_WRITE_DESCRIPTION, "OutingStaleWriteProblem", OutingStaleWriteProblem
)

OutingId = Annotated[uuid.UUID, Path(description="Identificador de la sortida")]


async def _participates(
    service: OutingService, user_id: uuid.UUID, details: OutingDetails
) -> bool:
    return details.outing.id in await service.participating(
        user_id, [details.outing.id]
    )


async def _stale(
    error: StaleWriteError, service: OutingService, user_id: uuid.UUID
) -> StaleWriteError:
    """The conflict with the stored outing as ``GET /api/outings/{id}`` shows it."""
    current: OutingDetails = error.current
    return with_current(
        error,
        OutingResponse.of(
            current, is_participant=await _participates(service, user_id, current)
        ),
    )


@router.post(
    "",
    operation_id="create_outing",
    response_model=OutingResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Crea una sortida d'observació",
    description=(
        "Crea una sortida de la usuària de la sessió. L'esdeveniment relacionat "
        "és opcional; si se'n dona un, ha d'existir. La capçalera `Location` "
        "porta la URL de la sortida creada. Un reenviament amb el mateix "
        "`client_id` retorna la sortida ja creada."
    ),
    response_description="La sortida creada, amb l'autora.",
    responses={**_SESSION, 400: _UNREADABLE, 422: _INVALID},
)
async def create_outing(
    payload: OutingCreate,
    request: Request,
    response: Response,
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: OutingServiceDep,
) -> OutingResponse:
    user = await users.get_profile(session.sub)
    details = await service.create(
        user.id,
        title=payload.title,
        description=payload.description,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        location=Location.model_validate(payload.location.model_dump()),
        event_id=payload.event_id,
        place=(
            OutingPlace.model_validate(payload.place.model_dump())
            if payload.place
            else None
        ),
        client_id=payload.client_id,
    )
    response.headers["Location"] = str(
        request.app.url_path_for("get_outing", outing_id=str(details.outing.id))
    )
    return OutingResponse.of(
        details, is_participant=await _participates(service, user.id, details)
    )


@router.get(
    "",
    operation_id="list_outings",
    response_model=OutingPageResponse,
    summary="Sortides que encara no han començat",
    description=(
        "Retorna una pàgina de les sortides amb l'inici a partir d'ara, ordenades "
        "per `starts_at` i després per `id`. Es poden filtrar per esdeveniment "
        "(`event_id`) i quedar-se només amb les de la usuària de la sessió "
        "(`mine=true`). Per demanar la pàgina següent, envia el `next_cursor` de la "
        "resposta com a `cursor`; és `null` a l'última pàgina."
    ),
    response_description=(
        "Una pàgina de sortides futures i el cursor de la següent; sense sortides "
        "si no n'hi ha cap."
    ),
    responses={
        **_SESSION,
        422: _problem(
            f"Cursor invàlid (`{INVALID_CURSOR}`) o paràmetre invàlid, com un "
            "`limit` fora de 1-50 (`VALIDATION_ERROR`)."
        ),
    },
)
async def list_outings(
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: OutingServiceDep,
    event_id: Annotated[
        uuid.UUID | None,
        Query(description="Només les sortides d'aquest esdeveniment."),
    ] = None,
    mine: Annotated[
        bool, Query(description="Només les sortides de la usuària de la sessió.")
    ] = False,
    limit: Annotated[
        int, Query(ge=1, le=50, description="Sortides per pàgina (1-50).")
    ] = 20,
    cursor: Annotated[
        str | None,
        Query(
            description="`next_cursor` de la pàgina anterior; sense ell, la primera."
        ),
    ] = None,
) -> OutingPageResponse:
    user = await users.get_profile(session.sub)
    page = await service.list_upcoming(
        event_id=event_id,
        author_id=user.id if mine else None,
        cursor=cursor,
        limit=limit,
    )
    # One query for the whole page, not one per outing.
    joined = await service.participating(user.id, [o.outing.id for o in page.outings])
    return OutingPageResponse(
        outings=[
            OutingResponse.of(details, is_participant=details.outing.id in joined)
            for details in page.outings
        ],
        next_cursor=page.next_cursor,
    )


@router.get(
    "/{outing_id}",
    operation_id="get_outing",
    response_model=OutingResponse,
    summary="Detall d'una sortida",
    description="Retorna la sortida amb l'autora.",
    response_description="La sortida.",
    responses={
        **_SESSION,
        404: _NOT_FOUND,
        422: _problem("Identificador mal format (`VALIDATION_ERROR`)."),
    },
)
async def get_outing(
    outing_id: OutingId,
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: OutingServiceDep,
) -> OutingResponse:
    user = await users.get_profile(session.sub)
    details = await service.get(outing_id)
    return OutingResponse.of(
        details, is_participant=await _participates(service, user.id, details)
    )


@router.get(
    "/{outing_id}/calendar.ics",
    operation_id="get_outing_calendar",
    response_class=Response,
    summary="Exporta una sortida al calendari",
    description=(
        "Retorna la sortida com a fitxer iCalendar (`.ics`), amb el títol, les "
        "dates i el lloc, perquè es pugui afegir al calendari del dispositiu. El "
        "fitxer es descarrega com a `perseida-<outing_id>.ics`."
    ),
    response_description="El fitxer iCalendar de la sortida.",
    responses={
        200: {
            "description": "Fitxer iCalendar (RFC 5545) amb la sortida.",
            "content": {"text/calendar": {"schema": {"type": "string"}}},
        },
        **_SESSION,
        404: _NOT_FOUND,
        422: _MALFORMED_ID,
    },
)
async def get_outing_calendar(
    outing_id: OutingId,
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: OutingCalendarServiceDep,
) -> Response:
    # As in the detail: a valid token is not enough, the account must be usable.
    await users.get_profile(session.sub)
    body = await service.export(outing_id)
    return Response(
        content=body,
        media_type="text/calendar; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="perseida-{outing_id}.ics"'
        },
    )


@router.patch(
    "/{outing_id}",
    operation_id="update_outing",
    response_model=OutingResponse,
    summary="Edita una sortida",
    description=(
        "Només l'autora. Canvien només els camps enviats; `event_id: null` treu "
        "l'esdeveniment. Si canvien `starts_at` o `ends_at`, l'inici no pot ser en "
        "el passat; si no, es pot editar una sortida que ja ha començat. Amb "
        "`client_updated_at`, només s'aplica si la sortida no s'ha canviat "
        "després (last-write-wins)."
    ),
    response_description="La sortida editada.",
    responses={
        **_SESSION,
        400: _UNREADABLE,
        403: _NOT_AUTHOR,
        404: _NOT_FOUND,
        409: _STALE_WRITE,
        422: _INVALID,
    },
)
async def update_outing(
    outing_id: OutingId,
    payload: OutingUpdate,
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: OutingServiceDep,
) -> OutingResponse:
    user = await users.get_profile(session.sub)
    changes = OutingChanges.model_validate(
        payload.model_dump(exclude_unset=True, exclude={"client_updated_at"})
    )
    try:
        details = await service.update(
            user.id, outing_id, changes, client_updated_at=payload.client_updated_at
        )
    except StaleWriteError as error:
        raise await _stale(error, service, user.id) from None
    return OutingResponse.of(
        details, is_participant=await _participates(service, user.id, details)
    )


@router.delete(
    "/{outing_id}",
    operation_id="delete_outing",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Esborra una sortida",
    description=(
        "Només l'autora. Amb `client_updated_at`, només s'esborra si la sortida no "
        "s'ha canviat després (last-write-wins)."
    ),
    response_description="La sortida s'ha esborrat.",
    responses={
        **_SESSION,
        403: _NOT_AUTHOR,
        404: _NOT_FOUND,
        409: _STALE_WRITE,
        422: _problem(
            "Identificador mal format o `client_updated_at` invàlid "
            "(`VALIDATION_ERROR`)."
        ),
    },
)
async def delete_outing(
    outing_id: OutingId,
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: OutingServiceDep,
    client_updated_at: Annotated[
        AwareDatetime | None, Query(description=CLIENT_UPDATED_AT_DESCRIPTION)
    ] = None,
) -> None:
    user = await users.get_profile(session.sub)
    try:
        await service.delete(user.id, outing_id, client_updated_at=client_updated_at)
    except StaleWriteError as error:
        raise await _stale(error, service, user.id) from None


@router.put(
    "/{outing_id}/participation",
    operation_id="join_outing",
    status_code=status.HTTP_201_CREATED,
    response_class=Response,
    summary="Apunta't a una sortida",
    description=(
        "Fa que la usuària de la sessió participi en la sortida. És idempotent: "
        "si ja hi participava (l'autora sempre hi participa) respon 200 i no "
        "canvia res. Resposta sense cos."
    ),
    response_description="Participació creada.",
    responses={
        200: {"description": "Ja hi participaves; no canvia res."},
        **_SESSION,
        404: _NOT_FOUND,
        422: _MALFORMED_ID,
    },
)
async def join_outing(
    outing_id: OutingId,
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: OutingServiceDep,
) -> Response:
    user = await users.get_profile(session.sub)
    created = await service.join(user.id, outing_id)
    return Response(
        status_code=status.HTTP_201_CREATED if created else status.HTTP_200_OK
    )


@router.delete(
    "/{outing_id}/participation",
    operation_id="leave_outing",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Deixa una sortida",
    description=(
        "Treu la usuària de la sessió dels participants de la sortida. És "
        "idempotent: respon 204 també si no hi participava. L'autora no pot "
        "deixar la seva sortida; l'ha d'esborrar."
    ),
    response_description="Ja no hi participes.",
    responses={
        **_SESSION,
        404: _NOT_FOUND,
        409: _problem(
            f"L'autora no pot deixar la seva sortida (`{OUTING_AUTHOR_CANNOT_LEAVE}`)."
        ),
        422: _MALFORMED_ID,
    },
)
async def leave_outing(
    outing_id: OutingId,
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: OutingServiceDep,
) -> None:
    user = await users.get_profile(session.sub)
    await service.leave(user.id, outing_id, google_sub=session.sub)
