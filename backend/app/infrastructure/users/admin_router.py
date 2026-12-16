"""Admin user management API (TG-78): listing, suspension and reactivation."""

import uuid
from datetime import datetime
from typing import Annotated, Any, Self

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field, StringConstraints

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INSUFFICIENT_ROLE,
    INVALID_SESSION,
    USER_NOT_FOUND,
)
from app.application.users.errors import INVALID_USER_CURSOR
from app.domain.users.models import (
    SUSPENSION_REASON_MAX_LENGTH,
    AccountStatus,
    Role,
    User,
)
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.users.dependencies import UserAdminServiceDep, require_role

admin_router = APIRouter(prefix="/admin/users", tags=["admin"])

AdminDep = Annotated[User, Depends(require_role(Role.ADMIN))]


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_COMMON_ERRORS: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El rol no és administrador (`{INSUFFICIENT_ROLE}`) o el compte és "
        f"suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    500: _problem("Error intern inesperat (`INTERNAL_ERROR`), amb `correlation_id`."),
    503: _problem(
        f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de "
        "dades no respon (`DATABASE_UNAVAILABLE`)."
    ),
}

_SUSPENSION_ERRORS: dict[int | str, dict[str, Any]] = {
    **_COMMON_ERRORS,
    404: _problem(f"El compte no existeix o s'ha esborrat (`{USER_NOT_FOUND}`)."),
    422: _problem(
        "`user_id` no és un UUID o el cos és invàlid (`VALIDATION_ERROR`), o el "
        "motiu és buit un cop net (`SUSPENSION_REASON_EMPTY`) o supera els "
        f"{SUSPENSION_REASON_MAX_LENGTH} caràcters un cop net "
        "(`SUSPENSION_REASON_TOO_LONG`)."
    ),
}

# Only a wide guard against abuse: the real limit is decided by the domain, on the
# cleaned text (invisible characters do not count).
_REASON_HTTP_MAX_LENGTH = 2000


class SuspendUserRequest(BaseModel):
    reason: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=_REASON_HTTP_MAX_LENGTH
        ),
    ] = Field(
        ...,
        description=(
            f"Motiu de la suspensió (fins a {SUSPENSION_REASON_MAX_LENGTH} "
            "caràcters un cop net)"
        ),
    )


class SuspensionResponse(BaseModel):
    reason: str = Field(..., description="Motiu de la suspensió")
    at: datetime = Field(..., description="Moment de la suspensió (UTC)")
    by: str | None = Field(..., description="Administrador que l'ha feta (UUID)")
    by_display_name: str | None = Field(
        ..., description="Nom de l'administrador que l'ha feta; nul si no en té"
    )


class AdminUserResponse(BaseModel):
    id: str = Field(..., description="Identificador intern de l'usuari (UUID)")
    email: str = Field(..., description="Correu del compte de Google")
    display_name: str | None = Field(..., description="Nom del perfil de Google")
    avatar_url: str | None = Field(..., description="Avatar del perfil de Google")
    role: Role = Field(..., description="Rol de l'usuari")
    status: AccountStatus = Field(..., description="Estat del compte")
    created_at: datetime = Field(..., description="Data d'alta del compte (UTC)")
    last_login_at: datetime | None = Field(
        ..., description="Darrer inici de sessió (UTC)"
    )
    suspension: SuspensionResponse | None = Field(
        ..., description="Dades de la suspensió; nul si el compte no és suspès"
    )

    @classmethod
    def from_user(cls, user: User, suspended_by_name: str | None = None) -> Self:
        suspension = None
        if user.status is AccountStatus.SUSPENDED and user.suspended_at is not None:
            suspension = SuspensionResponse(
                reason=user.suspension_reason or "",
                at=user.suspended_at,
                by=str(user.suspended_by) if user.suspended_by else None,
                by_display_name=suspended_by_name,
            )
        return cls(
            id=str(user.id),
            email=user.email,
            display_name=user.display_name,
            avatar_url=user.avatar_url,
            role=user.role,
            status=user.status,
            created_at=user.created_at,
            last_login_at=user.last_login_at,
            suspension=suspension,
        )


class AdminUserListResponse(BaseModel):
    items: list[AdminUserResponse] = Field(..., description="Comptes de la pàgina")
    next_cursor: str | None = Field(
        ..., description="Cursor opac de la pàgina següent; nul a la darrera"
    )


@admin_router.get(
    "",
    operation_id="list_admin_users",
    response_model=AdminUserListResponse,
    status_code=status.HTTP_200_OK,
    summary="Llistat de comptes (admin)",
    description=(
        "Pàgina de comptes no esborrats, dels més nous als més antics, amb "
        "paginació per cursor. Filtra per text (correu o nom), estat i rol."
    ),
    response_description="Una pàgina de comptes i el cursor de la següent.",
    responses={
        **_COMMON_ERRORS,
        422: _problem(
            "Paràmetre fora de rang (`VALIDATION_ERROR`) o cursor que l'API no "
            f"ha emès (`{INVALID_USER_CURSOR}`)."
        ),
    },
)
async def list_admin_users(
    _admin: AdminDep,
    service: UserAdminServiceDep,
    q: Annotated[
        str | None,
        Query(
            max_length=100,
            # ADR-0024: PostgreSQL rebutja el NUL; es valida al límit (422, no 500)
            pattern=r"^[^\x00]*$",
            description="Text a cercar al correu o al nom",
        ),
    ] = None,
    status_filter: Annotated[
        AccountStatus | None, Query(alias="status", description="Estat del compte")
    ] = None,
    role: Annotated[Role | None, Query(description="Rol del compte")] = None,
    limit: Annotated[int, Query(ge=1, le=100, description="Mida de la pàgina")] = 25,
    cursor: Annotated[
        str | None, Query(max_length=256, description="Cursor de la pàgina")
    ] = None,
) -> AdminUserListResponse:
    """Llista els comptes amb filtres i cursor."""
    text = q.strip() if q is not None else None
    page = await service.list_users(
        q=text or None, status=status_filter, role=role, limit=limit, cursor=cursor
    )
    return AdminUserListResponse(
        items=[
            AdminUserResponse.from_user(
                user,
                page.suspended_by_names.get(user.suspended_by)
                if user.suspended_by
                else None,
            )
            for user in page.items
        ],
        next_cursor=page.next_cursor,
    )


@admin_router.put(
    "/{user_id}/suspension",
    operation_id="suspend_user",
    response_model=AdminUserResponse,
    status_code=status.HTTP_200_OK,
    summary="Suspèn un compte (admin)",
    description=(
        "Suspèn el compte, hi tanca les sessions i en desa el motiu. L'hora i "
        "l'administrador els posa el servidor. No es poden suspendre un mateix "
        "ni un altre administrador."
    ),
    response_description="El compte, ja suspès.",
    responses={
        **_SUSPENSION_ERRORS,
        400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
        409: _problem(
            "`CANNOT_SUSPEND_SELF`, `CANNOT_SUSPEND_ADMIN`, "
            "`ACCOUNT_ALREADY_SUSPENDED` o `ACCOUNT_NOT_SUSPENDABLE`."
        ),
    },
)
async def suspend_user(
    user_id: uuid.UUID,
    body: SuspendUserRequest,
    admin: AdminDep,
    service: UserAdminServiceDep,
) -> AdminUserResponse:
    """Suspèn un compte."""
    return AdminUserResponse.from_user(
        await service.suspend(admin, user_id, body.reason), admin.display_name
    )


@admin_router.delete(
    "/{user_id}/suspension",
    operation_id="reactivate_user",
    response_model=AdminUserResponse,
    status_code=status.HTTP_200_OK,
    summary="Reactiva un compte (admin)",
    description=(
        "Aixeca la suspensió i esborra'n els camps. És idempotent: un compte "
        "actiu respon 200 sense canvis."
    ),
    response_description="El compte, ja actiu.",
    responses={
        **_SUSPENSION_ERRORS,
        409: _problem("El compte està vetat (`ACCOUNT_NOT_SUSPENDABLE`)."),
        422: _problem("`user_id` no és un UUID (`VALIDATION_ERROR`)."),
    },
)
async def reactivate_user(
    user_id: uuid.UUID, admin: AdminDep, service: UserAdminServiceDep
) -> AdminUserResponse:
    """Reactiva un compte suspès."""
    return AdminUserResponse.from_user(await service.reactivate(user_id, admin))
