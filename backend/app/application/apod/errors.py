# Stable code of the 503 raised when the NASA fails and no cached APOD exists.
# The TG-46 adapter raises ExternalServiceError with this code.
APOD_UNAVAILABLE = "APOD_UNAVAILABLE"

# The translator of the title and the explanation failed (TG-869). It never
# reaches the response: the APOD is served in the NASA's English instead.
APOD_TRANSLATION_UNAVAILABLE = "APOD_TRANSLATION_UNAVAILABLE"
