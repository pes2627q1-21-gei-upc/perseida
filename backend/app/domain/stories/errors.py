from datetime import timedelta

STORY_NOT_FOUND = "STORY_NOT_FOUND"

# A story is shown for 24 hours after it is published (TG-68).
STORY_LIFETIME = timedelta(hours=24)
