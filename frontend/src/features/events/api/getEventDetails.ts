import type { components } from '../../../shared/api/schema';

export type LaunchDetails = components['schemas']['LaunchDetailsResponse'];
export type LunarDetails = components['schemas']['LunarDetailsResponse'];
export type MeteorShowerDetails = components['schemas']['MeteorShowerDetailsResponse'];
export type SolarDetails = components['schemas']['SolarDetailsResponse'];
/** The sheet of an event; `category` tells which one it is. */
export type EventDetails = LaunchDetails | LunarDetails | MeteorShowerDetails | SolarDetails;

export type Language = components['schemas']['Language'];

export interface EventDetailsParams {
  event_id: string;
  lang: Language;
  lat?: number;
  lon?: number;
}

// Stub: the red test comes first (ADR-0028).
export async function getEventDetails(_params: EventDetailsParams): Promise<EventDetails> {
  throw new Error('not implemented');
}
