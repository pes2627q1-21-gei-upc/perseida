import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import type { AppError } from '../../../../shared/errors';
import {
  type EventQuery,
  getUsageMetrics,
  listSupervisedEvents,
  type SupervisedEventPage,
  type UsageMetrics,
} from '../api/supervision';

export const supervisionKeys = {
  all: ['admin', 'supervision'] as const,
  metrics: () => [...supervisionKeys.all, 'metrics'] as const,
  events: (query: EventQuery) => [...supervisionKeys.all, 'events', query] as const,
};

/** The server keeps the metrics five minutes: asking more often brings the same figures. */
export const METRICS_STALE_TIME_MS = 5 * 60 * 1000;

// One retry, and only when the error is transient (network, 408, 429, 5xx).
const retryOnce = (failureCount: number, error: AppError) => failureCount < 1 && error.retryable;

export function useUsageMetrics() {
  return useQuery<UsageMetrics, AppError>({
    queryKey: supervisionKeys.metrics(),
    queryFn: getUsageMetrics,
    staleTime: METRICS_STALE_TIME_MS,
    retry: retryOnce,
  });
}

/** The published events that match `query`, a page at a time (cursor of the API). */
export function useSupervisedEvents(query: EventQuery) {
  return useInfiniteQuery<
    SupervisedEventPage,
    AppError,
    { pages: SupervisedEventPage[] },
    ReturnType<typeof supervisionKeys.events>,
    string | undefined
  >({
    queryKey: supervisionKeys.events(query),
    queryFn: ({ pageParam }) => listSupervisedEvents(query, pageParam),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: retryOnce,
  });
}
