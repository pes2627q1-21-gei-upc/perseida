"""Stable error codes of the supervision of the admin panel (TG-79, ADR-0018).

The error class decides the HTTP status: ValidationError is 422.
"""

# ValidationError (422)
# The cursor of the list of events is not one the API gave.
SUPERVISION_INVALID_CURSOR = "SUPERVISION_INVALID_CURSOR"
# The date filter ends before it starts.
SUPERVISION_INVALID_RANGE = "SUPERVISION_INVALID_RANGE"
