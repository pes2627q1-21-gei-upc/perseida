import { skipToken, useQuery } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import type { Position } from '../../events/distance';
import { FIVE_MINUTES_MS, retryOnceIfTransient } from '../../events/hooks/useEvents';
import { fetchRecommendedZones, type RecommendedZone } from '../api/recommendedZones';

export const zoneKeys = {
  all: ['zones'] as const,
  recommended: (position: Position | null) =>
    [...zoneKeys.all, 'recommended', position?.latitude, position?.longitude] as const,
};

/**
 * The recommended observation zones around the position (TG-72). Nothing is asked while there
 * is no position. Fresh for 5 minutes; a transient failure is retried once.
 */
export function useRecommendedZones(position: Position | null) {
  return useQuery<RecommendedZone[], AppError>({
    queryKey: zoneKeys.recommended(position),
    queryFn: position ? () => fetchRecommendedZones(position) : skipToken,
    staleTime: FIVE_MINUTES_MS,
    retry: retryOnceIfTransient,
  });
}
