"""Request and response bodies of the reports API (TG-80)."""

import uuid
from typing import Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from app.domain.reports.errors import REPORT_DETAILS_MAX_LENGTH
from app.domain.reports.models import (
    ContentReport,
    ReportedContentType,
    ReportReason,
    ReportStatus,
)


class CreateReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content_type: ReportedContentType = Field(
        ..., description="Tipus de contingut denunciat (els esdeveniments no ho són)"
    )
    content_id: uuid.UUID = Field(..., description="Identificador del contingut")
    reason: ReportReason = Field(..., description="Motiu de la denúncia")
    details: str | None = Field(
        default=None,
        description=(
            f"Detalls opcionals en text pla, fins a {REPORT_DETAILS_MAX_LENGTH} "
            "caràcters un cop retallats els blancs dels extrems"
        ),
    )


class ResolveReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["reviewed", "dismissed"] = Field(
        ...,
        description=(
            "Resolució: `reviewed` (revisada) o `dismissed` (descartada). "
            "Una denúncia ja resolta no es pot tornar a resoldre."
        ),
    )

    def resolution(self) -> ReportStatus:
        return ReportStatus(self.status)


class ReportResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador de la denúncia")
    reporter_id: uuid.UUID = Field(..., description="Usuària que denuncia")
    content_type: ReportedContentType = Field(..., description="Tipus de contingut")
    content_id: uuid.UUID = Field(..., description="Identificador del contingut")
    reason: ReportReason = Field(..., description="Motiu de la denúncia")
    details: str | None = Field(
        ..., description="Detalls de la denunciant; `null` si no n'ha donat"
    )
    content_excerpt: str = Field(
        ...,
        description=(
            "Còpia del text denunciat (fins a 500 caràcters) en el moment de la "
            "denúncia: es manté encara que l'autora l'editi o l'esborri. Text pla; "
            "el client no l'ha de renderitzar com a HTML."
        ),
    )
    content_image_url: str | None = Field(
        ...,
        description=(
            "Adreça de la imatge de la publicació denunciada (`/media/posts/...`) "
            "en el moment de la denúncia; `null` si no en té. Si l'autora esborra la "
            "publicació, el fitxer s'esborra i l'adreça deixa de servir res."
        ),
    )
    status: ReportStatus = Field(..., description="Estat de revisió")
    created_at: AwareDatetime

    @classmethod
    def build(cls, report: ContentReport) -> Self:
        return cls(
            id=report.id,
            reporter_id=report.reporter_id,
            content_type=report.content_type,
            content_id=report.content_id,
            reason=report.reason,
            details=report.details,
            content_excerpt=report.content_excerpt,
            content_image_url=(
                None
                if report.content_image_path is None
                else f"/media/{report.content_image_path}"
            ),
            status=report.status,
            created_at=report.created_at,
        )


class ReportPageResponse(BaseModel):
    items: list[ReportResponse] = Field(
        ..., description="De la més antiga a la més nova"
    )
    next_cursor: str | None = Field(
        ..., description="Cursor opac de la pàgina següent; `null` si no n'hi ha més"
    )
