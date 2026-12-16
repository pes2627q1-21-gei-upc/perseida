# Stable codes of the moderation of contents (TG-101), raised by the adapter of
# the moderation service.

# 503 (ExternalServiceError): the service fails, times out or answers something
# unusable.
MODERATION_UNAVAILABLE = "MODERATION_UNAVAILABLE"
# 422 (ValidationError): the service does not accept the content.
MODERATION_REJECTED_INPUT = "MODERATION_REJECTED_INPUT"
