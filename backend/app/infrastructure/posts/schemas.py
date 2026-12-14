import uuid
from typing import Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from app.domain.posts.errors import COMMENT_MAX_LENGTH, POST_MAX_LENGTH
from app.domain.posts.models import Post, PostComment
from app.domain.posts.votes import PhotoTally
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.api.schemas import ProblemDetails
from app.infrastructure.api.stale_write import CLIENT_UPDATED_AT_DESCRIPTION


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


class FeedPostCreateRequest(PostCreateRequest):
    event_id: uuid.UUID | None = Field(
        None,
        description=(
            "Identificador opcional de l'esdeveniment astronòmic al qual s'associa "
            "la publicació; `null` o omès per a una publicació general del feed."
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


class PostEventResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador de l'esdeveniment")
    title: str = Field(..., description="Títol de l'esdeveniment vinculat")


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
    event: PostEventResponse | None = Field(
        ...,
        description=(
            "Esdeveniment vinculat a la publicació; `null` si és una publicació "
            "general del feed (TG-859)."
        ),
    )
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
    likes_count: int = Field(
        ..., ge=0, description="Nombre de m'agrada de la publicació (TG-859)"
    )
    liked_by_me: bool = Field(
        ..., description="Si la usuària de la sessió ha fet m'agrada (TG-859)"
    )
    comments_count: int = Field(
        ..., ge=0, description="Nombre de comentaris de la publicació (TG-859)"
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
            event=(
                None
                if post.event is None
                else PostEventResponse(id=post.event.id, title=post.event.title)
            ),
            author=PostAuthorResponse(id=post.author.id, name=post.author.name),
            text=post.text,
            created_at=post.created_at,
            edited_at=post.edited_at,
            image_url=None if post.image_path is None else f"/media/{post.image_path}",
            likes_count=post.likes_count,
            liked_by_me=post.liked_by_me,
            comments_count=post.comments_count,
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


class PostPageResponse(BaseModel):
    items: list[PostResponse] = Field(..., description="De la més nova a la més antiga")
    next_cursor: str | None = Field(
        ..., description="Cursor opac de la pàgina següent; `null` si no n'hi ha més"
    )


class PostLikeResponse(BaseModel):
    likes_count: int = Field(
        ..., ge=0, description="Nombre actualitzat de m'agrada de la publicació"
    )
    liked_by_me: bool = Field(
        ..., description="Si la usuària de la sessió té m'agrada actiu"
    )


class PostCommentCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(
        ...,
        description=(
            f"Text pla del comentari: d'1 a {COMMENT_MAX_LENGTH} caràcters un cop "
            "retallats els blancs dels extrems. Mai s'interpreta com a HTML."
        ),
    )


class PostCommentResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador del comentari")
    post_id: uuid.UUID = Field(..., description="Identificador de la publicació")
    author: PostAuthorResponse
    text: str = Field(..., description="Text pla del comentari")
    created_at: AwareDatetime

    @classmethod
    def build(cls, comment: PostComment) -> Self:
        return cls(
            id=comment.id,
            post_id=comment.post_id,
            author=PostAuthorResponse(id=comment.author.id, name=comment.author.name),
            text=comment.text,
            created_at=comment.created_at,
        )


class CommentPageResponse(BaseModel):
    items: list[PostCommentResponse] = Field(
        ..., description="Del comentari més nou al més antic"
    )
    next_cursor: str | None = Field(
        ..., description="Cursor opac de la pàgina següent; `null` si no n'hi ha més"
    )
