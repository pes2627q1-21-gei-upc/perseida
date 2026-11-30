"""Stable error codes of the notification preferences (TG-74, ADR-0018).

All of them are ValidationError (422). A latitude or longitude out of range is
validated by ``Location`` and has no code of its own here.
"""

NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED = (
    "NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED"
)
NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED = (
    "NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED"
)
# There are categories but no lead time: nothing would ever be notified.
NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED = (
    "NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED"
)
# The location and the radius go together: both or none.
NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE = (
    "NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE"
)
NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE = (
    "NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE"
)
