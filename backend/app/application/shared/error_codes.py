# Codes raised by more than one feature (auth, users, direct chat). The error class
# decides the HTTP status; each feature re-exports them from its own ``errors`` module.

# UnauthorizedError (401)
INVALID_SESSION = "INVALID_SESSION"

# ForbiddenError (403); a banned account also answers ACCOUNT_SUSPENDED.
ACCOUNT_SUSPENDED = "ACCOUNT_SUSPENDED"
ACCOUNT_DELETED = "ACCOUNT_DELETED"
# The account is active but its role is not one the route requires (require_role).
INSUFFICIENT_ROLE = "INSUFFICIENT_ROLE"
# The user is not allowed to act on that resource (e.g. deleting a story of someone
# else, TG-68).
FORBIDDEN = "FORBIDDEN"

# NotFoundError (404): the user looked up (public profile, direct chat) does not exist
# or was deleted.
USER_NOT_FOUND = "USER_NOT_FOUND"

# ExternalServiceError (503): PostgreSQL is unreachable (connection refused, closed
# or lost). Repositories map connection failures to this code.
DATABASE_UNAVAILABLE = "DATABASE_UNAVAILABLE"

# RateLimitedError (429): a user exceeded a per-user rate limit (chat, posts).
RATE_LIMITED = "RATE_LIMITED"

# ExternalServiceError (503): the pub/sub bus (Redis) is unreachable. A message may
# already be stored when it is raised (chat, direct chat); a retry redelivers it.
PUBSUB_UNAVAILABLE = "PUBSUB_UNAVAILABLE"

# ExternalServiceError (503): the push provider (FCM) fails in a real call (down,
# timeout, quota or credentials). Without push configured nothing is raised: the
# disabled sender returns TRANSIENT_ERROR per token.
PUSH_UNAVAILABLE = "PUSH_UNAVAILABLE"

# ExternalServiceError (503): the media volume cannot be written or a file cannot be
# removed (TG-96). The image of a post is not kept.
MEDIA_UNAVAILABLE = "MEDIA_UNAVAILABLE"
