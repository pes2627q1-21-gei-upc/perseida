// Stub: the red test comes first (ADR-0028).
import type { UseQueryResult } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import type { EventDetails } from '../api/getEventDetails';

export interface Coords {
  latitude: number;
  longitude: number;
}

export function roundCoords(_coords: Coords | null | undefined): Coords | null {
  return { latitude: 0, longitude: 0 };
}

export function useEventDetails(
  _id: string | undefined,
  _coords?: Coords | null,
): UseQueryResult<EventDetails, AppError> {
  throw new Error('not implemented');
}
