import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import { type AstronomicalEvent, type EventSearchFilters, searchEvents } from '../api/getEvents';
import { eventKeys, FIVE_MINUTES_MS, retryOnceIfTransient } from './useEvents';

/**
 * Events matching the agenda or map filters (TG-51, TG-867). Online only. While new filters load,
 * the caller can keep the previous results in view; the map hides them until the new query settles.
 */
export function useEventSearch(filters: EventSearchFilters, enabled = true) {
  return offlineAware(
    useQuery<AstronomicalEvent[], AppError>({
      queryKey: eventKeys.search(filters),
      queryFn: () => searchEvents(filters),
      enabled,
      staleTime: FIVE_MINUTES_MS,
      retry: retryOnceIfTransient,
      placeholderData: keepPreviousData,
    }),
  );
}
