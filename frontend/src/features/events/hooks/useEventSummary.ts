import { useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import type { ClassifiedEvent } from '../classifyEvents';
import { eventKeys, useMapEvents } from './useEvents';

export type EventSummary =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'ready'; event: ClassifiedEvent }
  | { status: 'error'; error: AppError; refetch: () => void };

/**
 * The event of the summary page. There is no endpoint by id: it comes from the cache that the map
 * and the list fill when they open it and, after a reload (web), from the events of the map.
 */
export function useEventSummary(id: string): EventSummary {
  const client = useQueryClient();
  const map = useMapEvents();
  if (id === '') return { status: 'missing' };
  const event =
    client.getQueryData<ClassifiedEvent>(eventKeys.summary(id)) ??
    map.data?.all.find((candidate) => candidate.id === id);
  if (event) return { status: 'ready', event };
  if (map.data) return { status: 'missing' };
  if (map.error) return { status: 'error', error: map.error, refetch: () => void map.refetch() };
  return { status: 'loading' };
}
