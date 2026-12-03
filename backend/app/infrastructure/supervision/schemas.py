import uuid
from typing import Self

from pydantic import AwareDatetime, BaseModel, Field

from app.application.supervision.supervision_service import SupervisedEventPage
from app.domain.supervision.models import SupervisedEvent, UsageMetrics, WindowCounts


class WindowCountsResponse(BaseModel):
    last_7_days: int = Field(
        ..., ge=0, description="Últims 7 dies sencers en UTC, avui inclòs"
    )
    last_30_days: int = Field(
        ..., ge=0, description="Últims 30 dies sencers en UTC, avui inclòs"
    )

    @classmethod
    def build(cls, counts: WindowCounts) -> Self:
        return cls(last_7_days=counts.last_7_days, last_30_days=counts.last_30_days)


class UsageMetricsResponse(BaseModel):
    generated_at: AwareDatetime = Field(..., description="Moment del càlcul (UTC)")
    total_users: int = Field(..., ge=0, description="Comptes actius no esborrats")
    active_today: int = Field(
        ..., ge=0, description="Usuaris amb inici de sessió o ratxa avui (dia UTC)"
    )
    active_last_7_days: int = Field(
        ...,
        ge=0,
        description="Usuaris amb inici de sessió o ratxa en els últims 7 dies UTC",
    )
    new_users: WindowCountsResponse = Field(
        ..., description="Registres nous de comptes actius no esborrats"
    )
    subscriptions: WindowCountsResponse = Field(
        ..., description="Subscripcions a esdeveniments"
    )
    posts: WindowCountsResponse = Field(..., description="Publicacions")
    outings: WindowCountsResponse = Field(..., description="Sortides creades")
    chat_messages: WindowCountsResponse = Field(
        ..., description="Missatges de xat (sales i xat directe)"
    )

    @classmethod
    def build(cls, metrics: UsageMetrics) -> Self:
        return cls(
            generated_at=metrics.generated_at,
            total_users=metrics.total_users,
            active_today=metrics.active_today,
            active_last_7_days=metrics.active_last_7_days,
            new_users=WindowCountsResponse.build(metrics.new_users),
            subscriptions=WindowCountsResponse.build(metrics.subscriptions),
            posts=WindowCountsResponse.build(metrics.posts),
            outings=WindowCountsResponse.build(metrics.outings),
            chat_messages=WindowCountsResponse.build(metrics.chat_messages),
        )


class SupervisedEventResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador de l'esdeveniment")
    title: str = Field(..., description="Títol")
    category: str = Field(..., description="Categoria de l'esdeveniment")
    source: str = Field(..., description="Font de les dades")
    starts_at: AwareDatetime = Field(..., description="Inici (UTC)")
    ends_at: AwareDatetime = Field(..., description="Final (UTC)")
    subscriptions: int = Field(..., ge=0, description="Subscripcions")
    posts: int = Field(..., ge=0, description="Publicacions")
    outings: int = Field(..., ge=0, description="Sortides")

    @classmethod
    def build(cls, event: SupervisedEvent) -> Self:
        return cls(**event.model_dump())


class SupervisedEventPageResponse(BaseModel):
    items: list[SupervisedEventResponse] = Field(
        ..., description="De l'inici més tardà al més primerenc"
    )
    next_cursor: str | None = Field(
        ..., description="Cursor opac de la pàgina següent; `null` si no n'hi ha més"
    )

    @classmethod
    def build(cls, page: SupervisedEventPage) -> Self:
        return cls(
            items=[SupervisedEventResponse.build(e) for e in page.events],
            next_cursor=page.next_cursor,
        )
