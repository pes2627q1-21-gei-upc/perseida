import { skipToken, useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import type { Position } from '../../../shared/location/position';
import { FIVE_MINUTES_MS, retryOnceIfTransient } from '../../events/hooks/useEvents';
import { fetchRecommendedZones, type RecommendedZone } from '../api/recommendedZones';

export const zoneKeys = {
  all: ['zones'] as const,
  recommended: (position: Position | null, at?: string) =>
    [...zoneKeys.all, 'recommended', position?.latitude, position?.longitude, at] as const,
};

/**
 * The recommended observation zones around the position (TG-72). Nothing is asked while there
 * is no position. Fresh for 5 minutes; a transient failure is retried once.
 */
export function useRecommendedZones(position: Position | null, at?: string) {
  return offlineAware(
    useQuery<RecommendedZone[], AppError>({
      queryKey: zoneKeys.recommended(position, at),
      queryFn: position ? () => fetchRecommendedZones({ ...position, at }) : skipToken,
      staleTime: FIVE_MINUTES_MS,
      retry: retryOnceIfTransient,
    }),
  );
}
