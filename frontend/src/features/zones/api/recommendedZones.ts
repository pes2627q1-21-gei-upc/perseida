import { api } from '../../../shared/api/client';
import { AppError } from '../../../shared/errors';
import { authHeaders } from '../../auth/authHeaders';
import type { Position } from '../../../shared/location/position';

// TODO(TG-71): provisional contract; replace with generated types when the endpoint is published
export interface RecommendedZone {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  distance_km: number;
  /** Percentage, 0-100. */
  cloud_coverage: number;
  light_pollution: 'low' | 'medium' | 'high';
  /** 0-100; the API already sorts the zones by it. */
  recommendation_score: number;
}

/** Minimal shape of the client for the endpoint that is not yet in the generated paths. */
interface RecommendedZonesClient {
  GET(
    path: '/api/observation-zones/recommended',
    init: {
      params: { query: { lat: number; lon: number; at?: string } };
      headers: { Authorization: string };
    },
  ): Promise<{ data?: RecommendedZone[]; response: Response }>;
}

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
  const { data, response } = await (api as unknown as RecommendedZonesClient).GET(
    '/api/observation-zones/recommended',
    { params: { query: { lat: latitude, lon: longitude, at } }, headers: await authHeaders() },
  );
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
