from sqlmodel import SQLModel

SQLModel.metadata.naming_convention = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

# Import the table models after the naming convention is set so that
# ``SQLModel.metadata`` (used by Alembic) knows every table.
from app.infrastructure.achievements.tables import (  # noqa: E402, F401
    AchievementRow,
    UserAchievementRow,
    UserActivityRow,
)
from app.infrastructure.chat.tables import (  # noqa: E402, F401
    ChatMessageRow,
    ChatRoomRow,
)
from app.infrastructure.devices.tables import (  # noqa: E402, F401
    DeviceRegistrationRow,
)
from app.infrastructure.direct_chat.tables import (  # noqa: E402, F401
    DirectConversationRow,
    DirectMessageOutboxRow,
    DirectMessageRow,
    UserBlockRow,
)
from app.infrastructure.events.tables import (  # noqa: E402, F401
    AstronomicalEventRow,
    EventSubscriptionRow,
)
from app.infrastructure.follows.tables import FollowRow  # noqa: E402, F401
from app.infrastructure.minigame.tables import (  # noqa: E402, F401
    MinigameChallengeRow,
    MinigamePlayRow,
)
from app.infrastructure.notifications.tables import (  # noqa: E402, F401
    DailyImageNoticeRow,
    EventNotificationDeliveryRow,
    NotificationPreferenceRow,
)
from app.infrastructure.observation_zones.tables import (  # noqa: E402, F401
    ObservationZoneRow,
)
from app.infrastructure.outings.tables import (  # noqa: E402, F401
    OutingParticipantRow,
    OutingRow,
)
from app.infrastructure.persistence.moderation_queue import (  # noqa: E402, F401
    ModerationQueueRow,
)
from app.infrastructure.persistence.moderation_review import (  # noqa: E402, F401
    ModerationReviewRow,
)
from app.infrastructure.posts.tables import (  # noqa: E402, F401
    PhotoVoteRow,
    PostCommentRow,
    PostLikeRow,
    PostRow,
)
from app.infrastructure.quiz.tables import (  # noqa: E402, F401
    QuizAnswerRow,
    QuizDayRow,
    QuizQuestionRow,
    QuizQuestionTranslationRow,
)
from app.infrastructure.reports.tables import ContentReportRow  # noqa: E402, F401
from app.infrastructure.stories.tables import StoryRow  # noqa: E402, F401
from app.infrastructure.streaks.tables import StreakRow  # noqa: E402, F401
from app.infrastructure.users.tables import (  # noqa: E402, F401
    UserIdentityRow,
    UserRow,
)
