"""SqlReportableContent against PostgreSQL for real (TG-80, criteris 1 i 2): it
finds the reported content of the four features that own it and hides a direct
message from whoever is not in its conversation.

Everything runs inside a rolled-back transaction: the tests leave no rows.
"""

import os
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession, async_sessionmaker

from app.domain.reports.models import ReportedContent, ReportedContentType
from app.infrastructure.reports.content import SqlReportableContent
from tests.integration.reports.support import (
    insert_chat_message,
    insert_direct_message,
    insert_outing,
    insert_outing_chat_message,
    insert_post,
    insert_user,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)


@pytest.fixture
def content(factory: async_sessionmaker[AsyncSession]) -> SqlReportableContent:
    return SqlReportableContent(factory)


async def test_a_chat_message_is_found_with_its_author_and_text(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # TG-80 criteri 1
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    message_id = await insert_chat_message(
        connection, author, "Mireu la Lluna!", readers=[reporter]
    )

    found = await content.find(ReportedContentType.chat_message, message_id, reporter)

    assert found == ReportedContent(author_id=author, excerpt="Mireu la Lluna!")


async def test_a_message_of_an_outing_chat_is_found_by_a_participant(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # TG-80 criteri 1
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    message_id = await insert_outing_chat_message(
        connection, author, "Quedem a les deu", participants=[reporter]
    )

    found = await content.find(ReportedContentType.chat_message, message_id, reporter)

    assert found == ReportedContent(author_id=author, excerpt="Quedem a les deu")


async def test_a_post_is_found_with_its_author_and_text(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    post_id = await insert_post(connection, author, "Foto de les Perseides")

    found = await content.find(ReportedContentType.post, post_id, reporter)

    assert found == ReportedContent(author_id=author, excerpt="Foto de les Perseides")


async def test_a_post_with_an_image_is_found_with_the_path_of_its_image(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # TG-741: the moderator sees the image that was reported
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    post_id = await insert_post(connection, author, "Foto", image_path="posts/abc.jpg")

    found = await content.find(ReportedContentType.post, post_id, reporter)

    assert found == ReportedContent(
        author_id=author, excerpt="Foto", image_path="posts/abc.jpg"
    )


async def test_an_outing_without_description_has_the_title_as_excerpt(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    outing_id = await insert_outing(connection, author, "Sortida al Montsec")

    found = await content.find(ReportedContentType.outing, outing_id, reporter)

    assert found == ReportedContent(author_id=author, excerpt="Sortida al Montsec")


async def test_an_outing_with_description_has_title_and_description_as_excerpt(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    outing_id = await insert_outing(
        connection, author, "Sortida al Montsec", "Portem termos."
    )

    found = await content.find(ReportedContentType.outing, outing_id, reporter)

    assert found == ReportedContent(
        author_id=author, excerpt="Sortida al Montsec\n\nPortem termos."
    )


async def test_the_adapter_returns_the_whole_text_and_the_report_cuts_it(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # The cut to 500 characters belongs to ContentReport.create, not to the adapter.
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    post_id = await insert_post(connection, author, "x" * 800)

    found = await content.find(ReportedContentType.post, post_id, reporter)

    assert found is not None
    assert found.excerpt == "x" * 800


@pytest.mark.parametrize("content_type", list(ReportedContentType))
async def test_an_id_that_does_not_exist_is_none(
    content: SqlReportableContent,
    connection: AsyncConnection,
    content_type: ReportedContentType,
) -> None:
    # TG-80 criteri 2
    reporter = await insert_user(connection)

    assert await content.find(content_type, uuid.uuid7(), reporter) is None


async def test_an_id_of_another_content_type_is_not_found(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # The same id read as another kind of content is no content at all.
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    post_id = await insert_post(connection, author, "Foto")

    assert await content.find(ReportedContentType.outing, post_id, reporter) is None
    assert (
        await content.find(ReportedContentType.chat_message, post_id, reporter) is None
    )


# --- chat messages: only for whoever has access to the room ------------------------


async def test_a_message_of_an_event_chat_is_hidden_without_a_subscription(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # TG-80 criteri 2: the room of an event is for its subscribers (ADR-0033)
    author = await insert_user(connection)
    subscriber = await insert_user(connection)
    stranger = await insert_user(connection)
    message_id = await insert_chat_message(
        connection, author, "Secret", readers=[subscriber]
    )

    assert (
        await content.find(ReportedContentType.chat_message, message_id, stranger)
        is None
    )


async def test_a_message_of_an_outing_chat_is_hidden_without_taking_part(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # TG-80 criteri 2: the room of an outing is for its participants (ADR-0038)
    author = await insert_user(connection)
    participant = await insert_user(connection)
    stranger = await insert_user(connection)
    message_id = await insert_outing_chat_message(
        connection, author, "Secret", participants=[participant]
    )

    assert (
        await content.find(ReportedContentType.chat_message, message_id, stranger)
        is None
    )


# --- direct messages: only for the two people of the conversation -------------------


async def test_a_direct_message_is_found_by_the_recipient(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # TG-80 criteri 1: the recipient reports what the sender wrote
    sender = await insert_user(connection)
    recipient = await insert_user(connection)
    message_id = await insert_direct_message(connection, sender, recipient, "Hola!")

    found = await content.find(
        ReportedContentType.direct_message, message_id, recipient
    )

    assert found == ReportedContent(author_id=sender, excerpt="Hola!")


async def test_a_direct_message_is_found_by_its_own_sender_too(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # Both are in the conversation; the "own content" rule is the service's.
    sender = await insert_user(connection)
    recipient = await insert_user(connection)
    message_id = await insert_direct_message(connection, sender, recipient, "Hola!")

    found = await content.find(ReportedContentType.direct_message, message_id, sender)

    assert found == ReportedContent(author_id=sender, excerpt="Hola!")


async def test_a_direct_message_of_another_conversation_is_none(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # TG-80 criteri 2: a stranger cannot read it through a report
    sender = await insert_user(connection)
    recipient = await insert_user(connection)
    stranger = await insert_user(connection)
    message_id = await insert_direct_message(connection, sender, recipient, "Secret")

    found = await content.find(ReportedContentType.direct_message, message_id, stranger)

    assert found is None


async def test_hiding_a_direct_message_looks_like_an_id_that_does_not_exist(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # TG-80 criteri 2: no oracle about the ids of other people's conversations
    sender = await insert_user(connection)
    recipient = await insert_user(connection)
    stranger = await insert_user(connection)
    message_id = await insert_direct_message(connection, sender, recipient, "Secret")

    hidden = await content.find(
        ReportedContentType.direct_message, message_id, stranger
    )
    missing = await content.find(
        ReportedContentType.direct_message, uuid.uuid7(), stranger
    )

    assert hidden is None
    assert hidden == missing


# --- TG-81 (#711): only an approved content is reported --------------------------
# Until the moderator approves it, nobody but its author sees a message or a post:
# for the reporter it does not exist (the same answer as an id never used).


@pytest.mark.parametrize("status", ["pending", "in_review"])
async def test_tg81_t5_a_chat_message_not_approved_yet_is_none(
    content: SqlReportableContent, connection: AsyncConnection, status: str
) -> None:
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    message_id = await insert_chat_message(
        connection, author, "Encara no", readers=[reporter], status=status
    )

    found = await content.find(ReportedContentType.chat_message, message_id, reporter)

    assert found is None


@pytest.mark.parametrize("status", ["pending", "in_review"])
async def test_tg81_t5_a_message_of_an_outing_chat_not_approved_yet_is_none(
    content: SqlReportableContent, connection: AsyncConnection, status: str
) -> None:
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    message_id = await insert_outing_chat_message(
        connection, author, "Encara no", participants=[reporter], status=status
    )

    found = await content.find(ReportedContentType.chat_message, message_id, reporter)

    assert found is None


@pytest.mark.parametrize("status", ["pending", "in_review"])
async def test_tg81_t5_a_direct_message_not_approved_yet_is_none_for_the_recipient(
    content: SqlReportableContent, connection: AsyncConnection, status: str
) -> None:
    sender = await insert_user(connection)
    recipient = await insert_user(connection)
    message_id = await insert_direct_message(
        connection, sender, recipient, "Encara no", status=status
    )

    found = await content.find(
        ReportedContentType.direct_message, message_id, recipient
    )

    assert found is None


@pytest.mark.parametrize("status", ["pending", "in_review"])
async def test_tg81_t5_a_post_not_approved_yet_is_none(
    content: SqlReportableContent, connection: AsyncConnection, status: str
) -> None:
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    post_id = await insert_post(connection, author, "Encara no", status=status)

    assert await content.find(ReportedContentType.post, post_id, reporter) is None


async def test_tg81_t5_an_approved_post_with_a_revision_in_review_is_still_found(
    content: SqlReportableContent, connection: AsyncConnection
) -> None:
    # The post stays approved while its edit waits: its approved text is reported.
    author = await insert_user(connection)
    reporter = await insert_user(connection)
    post_id = await insert_post(connection, author, "Text aprovat")
    await connection.execute(
        text(
            "UPDATE posts SET pending_revision_text = 'Text nou',"
            " pending_revision_status = 'in_review' WHERE id = :id"
        ),
        {"id": post_id},
    )

    found = await content.find(ReportedContentType.post, post_id, reporter)

    assert found == ReportedContent(author_id=author, excerpt="Text aprovat")
