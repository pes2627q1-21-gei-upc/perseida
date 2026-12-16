"""Stable error codes of the push devices (ADR-0018) and their fixed limits."""

# Longest FCM registration token accepted, once trimmed (US #73).
TOKEN_MAX_LENGTH = 4096

# An empty or too long token, or an unknown platform.
VALIDATION_ERROR = "VALIDATION_ERROR"
