# Stable codes of the user flow (US #45). The error class decides the HTTP status.

# ConflictError (409): the Google email already belongs to another account.
EMAIL_ALREADY_REGISTERED = "EMAIL_ALREADY_REGISTERED"

# ValidationError (422): the ``cursor`` of the admin user list is malformed.
INVALID_USER_CURSOR = "INVALID_USER_CURSOR"
