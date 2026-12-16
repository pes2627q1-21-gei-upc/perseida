import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { authHeaders } from '../../auth/authHeaders';
import type { Position } from '../../../shared/location/position';

export type RecommendedZone = components['schemas']['RecommendedZoneResponse'];

/**
 * The observation zones recommended around the position, in the order of the API (TG-72).
 * `at` (ISO 8601) is the time the forecast is for, the start of the event; without it the API
 * uses now. The endpoint is private: it needs the session (see authHeaders).
 */
export async function fetchRecommendedZones({
  latitude,
  longitude,
  at,
}: Position & { at?: string }): Promise<RecommendedZone[]> {
  const { data, response } = await api.GET('/api/observation-zones/recommended', {
    params: { query: { lat: latitude, lon: longitude, at } },
    headers: await authHeaders(),
  });
  // 2xx without a body: treat as an unusable response, not as a crash.
  if (!data) {
    throw new AppError({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: response.status,
      retryable: false,
    });
  }
  return data;
}
