import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import type { Coords, Language } from '../api/getEventDetails';
import {
  type AstronomicalEvent,
  type EventSearchFilters,
  getActiveEvents,
  getUpcomingEvents,
} from '../api/getEvents';
import { type ClassifiedEvents, classifyEvents } from '../classifyEvents';

export const eventKeys = {
  all: ['events'] as const,
  active: () => [...eventKeys.all, 'active'] as const,
  upcoming: (days: number) => [...eventKeys.all, 'upcoming', days] as const,
  search: (filters: EventSearchFilters) => [...eventKeys.all, 'search', filters] as const,
  subscriptions: () => [...eventKeys.all, 'subscriptions'] as const,
  summary: (id: string) => [...eventKeys.all, 'summary', id] as const,
  detail: (id: string, lang: Language, coords: Coords | null) =>
    [...eventKeys.all, 'detail', id, lang, coords] as const,
};

/** The map shows the events of the next 30 days, the maximum the API allows. */
export const MAP_UPCOMING_DAYS = 30;

// Launch times change often, so the events stay fresh for five minutes only.
export const FIVE_MINUTES_MS = 5 * 60 * 1000;

export interface MapEventsRefetchResult {
  data?: ClassifiedEvents;
  error?: AppError;
}

// One retry, and only when the error is transient (network, 408, 429, 5xx).
export function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

/** Events that overlap today. Online only. */
export function useActiveEvents() {
  return offlineAware(
    useQuery<AstronomicalEvent[], AppError>({
      queryKey: eventKeys.active(),
      queryFn: getActiveEvents,
      staleTime: FIVE_MINUTES_MS,
      retry: retryOnceIfTransient,
    }),
  );
}

/** Events that start within the next `days` days. Online only. */
export function useUpcomingEvents(days: number) {
  return offlineAware(
    useQuery<AstronomicalEvent[], AppError>({
      queryKey: eventKeys.upcoming(days),
      queryFn: () => getUpcomingEvents(days),
      staleTime: FIVE_MINUTES_MS,
      retry: retryOnceIfTransient,
    }),
  );
}

/** Active and upcoming events of the map, classified once both requests have succeeded. */
export function useMapEvents() {
  const active = useActiveEvents();
  const upcoming = useUpcomingEvents(MAP_UPCOMING_DAYS);

  const data = useMemo<ClassifiedEvents | undefined>(
    () => (active.data && upcoming.data ? classifyEvents(active.data, upcoming.data) : undefined),
    [active.data, upcoming.data],
  );

  const refetchActive = active.refetch;
  const refetchUpcoming = upcoming.refetch;
  const refetch = useCallback(async (): Promise<MapEventsRefetchResult> => {
    const [activeResult, upcomingResult] = await Promise.all([refetchActive(), refetchUpcoming()]);
    const error = activeResult.error ?? upcomingResult.error ?? undefined;
    if (activeResult.isError || upcomingResult.isError) return { error };
    if (!activeResult.data || !upcomingResult.data) return { error };
    return { data: classifyEvents(activeResult.data, upcomingResult.data) };
  }, [refetchActive, refetchUpcoming]);

  return {
    data,
    // The older of the two: the map is as fresh as its stalest half.
    dataUpdatedAt: Math.min(active.dataUpdatedAt, upcoming.dataUpdatedAt),
    isLoading: active.isLoading || upcoming.isLoading,
    isError: active.isError || upcoming.isError,
    // True while a retry is under way, also after an error.
    isFetching: active.isFetching || upcoming.isFetching,
    isSuccess: active.isSuccess && upcoming.isSuccess,
    error: active.error ?? upcoming.error,
    refetch,
  };
}
