"""Check that integration tests leave the configured database as they found it.

The skill testing-integracio asks for isolated tests: no test may delete or
leave rows that are not its own. A module compares these counts before and
after its tests.
"""

import asyncio

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.infrastructure.persistence.config import DatabaseSettings

# Literal queries, one per table: table names never come from a variable.
COUNTS = {
    "users": text("SELECT count(*) FROM users"),
    "user_identities": text("SELECT count(*) FROM user_identities"),
    "quiz_questions": text("SELECT count(*) FROM quiz_questions"),
    "quiz_question_translations": text(
        "SELECT count(*) FROM quiz_question_translations"
    ),
    "quiz_days": text("SELECT count(*) FROM quiz_days"),
    "quiz_answers": text("SELECT count(*) FROM quiz_answers"),
    "daily_streaks": text("SELECT count(*) FROM daily_streaks"),
    "event_subscriptions": text("SELECT count(*) FROM event_subscriptions"),
    "follows": text("SELECT count(*) FROM follows"),
    "user_activities": text("SELECT count(*) FROM user_activities"),
    "outings": text("SELECT count(*) FROM outings"),
    "outing_participants": text("SELECT count(*) FROM outing_participants"),
    "chat_rooms": text("SELECT count(*) FROM chat_rooms"),
    "chat_messages": text("SELECT count(*) FROM chat_messages"),
    "minigame_challenges": text("SELECT count(*) FROM minigame_challenges"),
    "minigame_plays": text("SELECT count(*) FROM minigame_plays"),
    # TG-81: the queue has no FK; a test that queues content must remove its rows.
    "moderation_queue": text("SELECT count(*) FROM moderation_queue"),
    # TG-812: no FK to the content; a test that leaves content in review must
    # remove its rows.
    "moderation_review": text("SELECT count(*) FROM moderation_review"),
    # TG-812: the content a moderator decides, the outbox of an approved direct
    # message and the blocks that stop its delivery.
    "astronomical_events": text("SELECT count(*) FROM astronomical_events"),
    "posts": text("SELECT count(*) FROM posts"),
    "direct_conversations": text("SELECT count(*) FROM direct_conversations"),
    "direct_messages": text("SELECT count(*) FROM direct_messages"),
    "direct_message_outbox": text("SELECT count(*) FROM direct_message_outbox"),
    "user_blocks": text("SELECT count(*) FROM user_blocks"),
}


async def _row_counts() -> dict[str, int]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            return {
                table: int(await connection.scalar(query) or 0)
                for table, query in COUNTS.items()
            }
    finally:
        await engine.dispose()


def row_counts() -> dict[str, int]:
    """Rows per table of users, quiz, streaks and subscriptions (fresh connection)."""
    return asyncio.run(_row_counts())
