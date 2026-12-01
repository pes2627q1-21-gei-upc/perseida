"""Stable error codes of the observation zones (TG-70, ADR-0018).

All of them are raised as ValidationError (422).
"""

# A latitude outside [-90, 90] (criterion 4).
OBSERVATION_ZONE_LATITUDE_INVALID = "OBSERVATION_ZONE_LATITUDE_INVALID"
# A longitude outside [-180, 180] (criterion 4).
OBSERVATION_ZONE_LONGITUDE_INVALID = "OBSERVATION_ZONE_LONGITUDE_INVALID"
# A search radius that is not greater than 0 km (criterion 4).
OBSERVATION_ZONE_RADIUS_INVALID = "OBSERVATION_ZONE_RADIUS_INVALID"
# A Bortle class that is not an integer in 1..9 (TG-69, criterion 1).
OBSERVATION_ZONE_BORTLE_INVALID = "OBSERVATION_ZONE_BORTLE_INVALID"
# An observation instant before the current hour, after now + 15 days or
# without a time zone: there is no forecast for it (TG-69, criterion 5).
OBSERVATION_TIME_OUT_OF_RANGE = "OBSERVATION_TIME_OUT_OF_RANGE"
