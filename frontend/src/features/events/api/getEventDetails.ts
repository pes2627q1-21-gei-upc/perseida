import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';

export type LaunchDetails = components['schemas']['LaunchDetailsResponse'];
export type LunarDetails = components['schemas']['LunarDetailsResponse'];
export type MeteorShowerDetails = components['schemas']['MeteorShowerDetailsResponse'];
export type SolarDetails = components['schemas']['SolarDetailsResponse'];
/** The sheet of an event; `category` tells which one it is. */
export type EventDetails = LaunchDetails | LunarDetails | MeteorShowerDetails | SolarDetails;

export type Language = components['schemas']['Language'];

/** A position, in degrees. */
export interface Coords {
  latitude: number;
  longitude: number;
}

export interface EventDetailsParams {
  event_id: string;
  lang: Language;
  /** Position, with `lon`: only solar eclipses use it, for what is seen from there. */
  lat?: number;
  lon?: number;
}

/** Technical data and explanation of an event. The client middleware already throws AppError on failures. */
export async function getEventDetails({
  event_id,
  lang,
  lat,
  lon,
}: EventDetailsParams): Promise<EventDetails> {
  const { data, response } = await api.GET('/api/events/{event_id}/details', {
    params: { path: { event_id }, query: { lang, lat, lon } },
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
