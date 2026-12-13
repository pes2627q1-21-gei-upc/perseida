import datetime as dt
import uuid
from typing import Annotated, Any, Self

from fastapi import APIRouter, Query, status
from pydantic import BaseModel, ConfigDict, Field

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.minigame.minigame_service import (
    MINIGAME_NO_CONVERSATION,
    ChallengeStatus,
    ChallengeView,
    PlayOutcome,
    Round,
)
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.domain.minigame.models import (
    MINIGAME_ALREADY_PLAYED,
    MINIGAME_ANSWERS_INVALID,
    MINIGAME_CANNOT_CHALLENGE_SELF,
    MINIGAME_CHALLENGE_EXPIRED,
    MINIGAME_CHALLENGE_NOT_FOUND,
    MINIGAME_NOT_STARTED,
    ROUND_SIZE,
    TIME_LIMIT,
    Challenge,
    ChallengeResult,
)
from app.domain.shared.language import Language
from app.infrastructure.api.schemas import ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.minigame.dependencies import (
    CHALLENGE_RATE_LIMIT,
    CHALLENGE_RATE_WINDOW_SECONDS,
    MinigameServiceDep,
)
from app.infrastructure.users.dependencies import UserServiceDep

router = APIRouter(prefix="/minigame", tags=["minigame"])

_PROBLEM_CONTENT: dict[str, Any] = {
    "application/problem+json": {
        "schema": {"$ref": "#/components/schemas/ProblemDetails"}
    }
}


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": _PROBLEM_CONTENT,
    }


_SESSION_ERRORS: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
}
_BAD_BODY: dict[int | str, dict[str, Any]] = {
    400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
}
_NOT_FOUND: dict[int | str, dict[str, Any]] = {
    404: _problem(
        "El repte no existeix o la sessió no hi juga "
        f"(`{MINIGAME_CHALLENGE_NOT_FOUND}`)."
    ),
}

LangQuery = Annotated[
    Language | None,
    Query(
        description="Idioma de les preguntes (ca, es o en). Per defecte, l'idioma "
        "preferit de l'usuari."
    ),
]


class ChallengeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    opponent_id: uuid.UUID = Field(..., description="Usuari que es repta")


class ChallengeResultResponse(BaseModel):
    challenger_score: int = Field(..., ge=0, le=ROUND_SIZE)
    opponent_score: int = Field(..., ge=0, le=ROUND_SIZE)
    winner_id: uuid.UUID | None = Field(..., description="Guanyador, o null si empaten")
    challenger_untimed: bool = Field(
        ..., description="Qui ha reptat ha jugat sense límit de temps"
    )
    opponent_untimed: bool = Field(
        ..., description="Qui ha estat reptat ha jugat sense límit de temps"
    )


def _result(
    challenge: Challenge, result: ChallengeResult | None
) -> ChallengeResultResponse | None:
    if result is None:
        return None
    untimed = {play.user_id for play in challenge.plays if play.untimed}
    return ChallengeResultResponse(
        challenger_score=result.scores[challenge.challenger_id],
        opponent_score=result.scores[challenge.opponent_id],
        winner_id=result.winner_id,
        challenger_untimed=challenge.challenger_id in untimed,
        opponent_untimed=challenge.opponent_id in untimed,
    )


class ChallengeResponse(BaseModel):
    id: uuid.UUID
    challenger_id: uuid.UUID
    opponent_id: uuid.UUID
    created_at: dt.datetime = Field(..., description="Moment del repte (UTC)")
    expires_at: dt.datetime = Field(
        ..., description="Fins quan es pot jugar si no hi han jugat tots dos (UTC)"
    )
    status: ChallengeStatus = Field(
        ...,
        description="Per a la sessió: `to_play` (li toca jugar), `waiting` (espera "
        "l'altre), `complete` o `expired`.",
    )
    my_score: int | None = Field(
        ..., ge=0, le=ROUND_SIZE, description="Puntuació de la sessió, si ha jugat"
    )
    result: ChallengeResultResponse | None = Field(
        ..., description="Puntuacions i guanyador quan hi han jugat tots dos"
    )

    @classmethod
    def build(cls, view: ChallengeView) -> Self:
        challenge = view.challenge
        return cls(
            id=challenge.id,
            challenger_id=challenge.challenger_id,
            opponent_id=challenge.opponent_id,
            created_at=challenge.created_at,
            expires_at=challenge.expires_at,
            status=view.status,
            my_score=(
                view.my_play.score
                if view.my_play is not None and view.my_play.finished
                else None
            ),
            result=_result(challenge, view.result),
        )


class RoundRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    untimed: bool = Field(
        False,
        description="Jugar sense límit de temps (WCAG 2.2.1). Només compta en "
        "demanar la ronda per primer cop.",
    )


class RoundQuestionResponse(BaseModel):
    statement: str
    options: list[str] = Field(..., min_length=4, max_length=4)


class RoundResponse(BaseModel):
    challenge_id: uuid.UUID
    language: Language
    questions: list[RoundQuestionResponse] = Field(
        ..., min_length=ROUND_SIZE, max_length=ROUND_SIZE
    )
    started_at: dt.datetime = Field(..., description="Inici de la partida (UTC)")
    untimed: bool
    time_limit_seconds: int | None = Field(
        ..., description="Segons per respondre, o null sense límit"
    )
    deadline: dt.datetime | None = Field(
        ..., description="Fins quan compten les respostes (UTC), o null sense límit"
    )
    seconds_left: float | None = Field(
        ...,
        description=(
            "Segons que queden pel rellotge del servidor, d'on l'app compta enrere "
            "(el del mòbil pot anar desajustat), o null sense límit"
        ),
    )

    @classmethod
    def build(cls, round_: Round) -> Self:
        return cls(
            challenge_id=round_.challenge_id,
            language=round_.language,
            questions=[
                RoundQuestionResponse(
                    statement=question.statement, options=list(question.options)
                )
                for question in round_.questions
            ],
            started_at=round_.started_at,
            untimed=round_.untimed,
            time_limit_seconds=(
                None if round_.untimed else int(TIME_LIMIT.total_seconds())
            ),
            deadline=round_.deadline,
            seconds_left=round_.seconds_left,
        )


class AnswersRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answers: list[int | None] = Field(
        ...,
        description=f"L'opció triada (0-3) de cada pregunta, en ordre ({ROUND_SIZE}); "
        "null si no s'ha respost.",
    )


class AnswersResponse(BaseModel):
    score: int = Field(..., ge=0, le=ROUND_SIZE)
    timed_out: bool = Field(
        ..., description="Les respostes han arribat fora de temps i compten 0"
    )
    answers: list[int | None]
    correct_options: list[int] = Field(
        ..., description="L'opció correcta de cada pregunta, en ordre"
    )
    best_score: int | None = Field(..., description="Rècord personal")
    record_beaten: bool = Field(..., description="Si aquesta partida supera el rècord")
    result: ChallengeResultResponse | None

    @classmethod
    def build(cls, outcome: PlayOutcome) -> Self:
        play = outcome.play
        return cls(
            score=play.score or 0,
            timed_out=play.timed_out,
            answers=list(play.answers or ()),
            correct_options=list(outcome.correct_options),
            best_score=outcome.best_score,
            record_beaten=outcome.record_beaten,
            result=_result(outcome.challenge, outcome.result),
        )


class RecordResponse(BaseModel):
    best_score: int | None = Field(
        ..., ge=0, le=ROUND_SIZE, description="Millor puntuació, o null sense partides"
    )


@router.post(
    "/challenges",
    operation_id="create_minigame_challenge",
    response_model=ChallengeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Repta un usuari al minijoc",
    description=(
        "Crea un repte a un usuari amb qui la sessió té una conversa directa, amb "
        f"una ronda de {ROUND_SIZE} preguntes. Caduca en 48 hores."
    ),
    response_description="El repte creat.",
    responses={
        **_SESSION_ERRORS,
        **_BAD_BODY,
        422: _problem(
            f"Un mateix (`{MINIGAME_CANNOT_CHALLENGE_SELF}`), sense conversa o amb un "
            f"bloqueig (`{MINIGAME_NO_CONVERSATION}`), o dades mal formades "
            "(`VALIDATION_ERROR`)."
        ),
        429: _problem(
            f"Massa reptes seguits (`RATE_LIMITED`): més de {CHALLENGE_RATE_LIMIT} "
            f"cada {CHALLENGE_RATE_WINDOW_SECONDS // 60} minuts per usuari."
        ),
    },
)
async def create_challenge(
    body: ChallengeRequest,
    session: CurrentSessionDep,
    users: UserServiceDep,
    minigame: MinigameServiceDep,
) -> ChallengeResponse:
    """Crea un repte."""
    user = await users.get_profile(session.sub)
    return ChallengeResponse.build(await minigame.challenge(user.id, body.opponent_id))


@router.get(
    "/challenges/{challenge_id}",
    operation_id="get_minigame_challenge",
    response_model=ChallengeResponse,
    summary="Estat d'un repte",
    description="Retorna on és el repte per a la sessió i, si han jugat tots dos, "
    "el resultat.",
    response_description="El repte.",
    responses={
        **_SESSION_ERRORS,
        **_NOT_FOUND,
        422: _problem("Identificador mal format (`VALIDATION_ERROR`)."),
    },
)
async def get_challenge(
    challenge_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    minigame: MinigameServiceDep,
) -> ChallengeResponse:
    """Retorna un repte."""
    user = await users.get_profile(session.sub)
    return ChallengeResponse.build(await minigame.get(user.id, challenge_id))


@router.post(
    "/challenges/{challenge_id}/round",
    operation_id="start_minigame_round",
    response_model=RoundResponse,
    summary="Comença la partida d'un repte",
    description=(
        "Dona la ronda a la sessió, sense les respostes, i comença a comptar el "
        "minut. Si es torna a demanar abans de respondre, retorna la mateixa ronda "
        "amb el mateix inici."
    ),
    response_description="La ronda.",
    responses={
        **_SESSION_ERRORS,
        **_BAD_BODY,
        **_NOT_FOUND,
        409: _problem(
            f"Ja hi ha jugat (`{MINIGAME_ALREADY_PLAYED}`) o el repte ha caducat "
            f"(`{MINIGAME_CHALLENGE_EXPIRED}`)."
        ),
        422: _problem("`lang` no suportat o dades mal formades (`VALIDATION_ERROR`)."),
    },
)
async def start_round(
    challenge_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    minigame: MinigameServiceDep,
    body: RoundRequest | None = None,
    lang: LangQuery = None,
) -> RoundResponse:
    """Comença la partida."""
    user = await users.get_profile(session.sub)
    round_ = await minigame.start(
        user.id,
        challenge_id,
        language=lang or user.preferred_language,
        untimed=body.untimed if body is not None else False,
    )
    return RoundResponse.build(round_)


@router.post(
    "/challenges/{challenge_id}/answers",
    operation_id="answer_minigame_round",
    response_model=AnswersResponse,
    summary="Envia les respostes de la partida",
    description=(
        "Corregeix les respostes al servidor. Fora del minut (amb un marge per a "
        "la xarxa) la partida compta 0, si no és sense límit de temps."
    ),
    response_description="La puntuació, les respostes correctes i el rècord.",
    responses={
        **_SESSION_ERRORS,
        **_BAD_BODY,
        **_NOT_FOUND,
        409: _problem(
            f"La ronda no s'ha demanat (`{MINIGAME_NOT_STARTED}`) o ja hi ha jugat "
            f"(`{MINIGAME_ALREADY_PLAYED}`)."
        ),
        422: _problem(
            f"No hi ha una resposta per pregunta o alguna no és una opció "
            f"(`{MINIGAME_ANSWERS_INVALID}`), o dades mal formades "
            "(`VALIDATION_ERROR`)."
        ),
    },
)
async def answer_round(
    challenge_id: uuid.UUID,
    body: AnswersRequest,
    session: CurrentSessionDep,
    users: UserServiceDep,
    minigame: MinigameServiceDep,
) -> AnswersResponse:
    """Desa i corregeix les respostes."""
    user = await users.get_profile(session.sub)
    outcome = await minigame.answer(user.id, challenge_id, body.answers)
    return AnswersResponse.build(outcome)


@router.get(
    "/record",
    operation_id="get_minigame_record",
    response_model=RecordResponse,
    summary="Rècord personal del minijoc",
    response_description="La millor puntuació de la sessió.",
    responses=_SESSION_ERRORS,
)
async def get_record(
    session: CurrentSessionDep,
    users: UserServiceDep,
    minigame: MinigameServiceDep,
) -> RecordResponse:
    """Retorna el rècord personal."""
    user = await users.get_profile(session.sub)
    return RecordResponse(best_score=await minigame.best_score(user.id))
