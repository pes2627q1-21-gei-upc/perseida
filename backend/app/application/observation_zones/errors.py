# Stable code of the 503 raised when Open-Meteo fails, times out or answers
# something unusable and there is no saved forecast to serve (TG-69). The
# Open-Meteo adapter raises ExternalServiceError with this code.
WEATHER_UNAVAILABLE = "WEATHER_UNAVAILABLE"
