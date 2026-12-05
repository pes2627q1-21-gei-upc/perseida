from enum import StrEnum

# Code of the error raised when the moderator refuses a text; shared by the chat of
# the events and the direct chat.
CHAT_MESSAGE_REJECTED = "CHAT_MESSAGE_REJECTED"


class Verdict(StrEnum):
    ALLOW = "allow"
    # Not a rejection: the content goes to human review (TG-81).
    FLAGGED = "flagged"
