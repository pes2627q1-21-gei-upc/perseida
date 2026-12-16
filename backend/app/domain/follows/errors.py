"""Stable error codes of the follows (ADR-0018)."""

# A user tried to follow themselves.
CANNOT_FOLLOW_SELF = "CANNOT_FOLLOW_SELF"
# The account to follow is suspended or banned.
USER_NOT_FOLLOWABLE = "USER_NOT_FOLLOWABLE"
# Either user blocks the other: nobody can follow.
FOLLOW_BLOCKED = "FOLLOW_BLOCKED"
# The account does not exist or was deleted. Same literal as the shared catalog
# (app/application/shared/error_codes.py), which the domain cannot import.
USER_NOT_FOUND = "USER_NOT_FOUND"
