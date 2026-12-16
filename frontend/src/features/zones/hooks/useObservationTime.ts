import { useEventSummary } from '../../events/hooks/useEventSummary';

/**
 * The time to ask the forecast for (TG-72): the start of the event, as the API sent it, when it
 * is still to come. The event comes from the cache of its summary or, failing that, from the
 * events of the map (useEventSummary), so an event beyond the 30 days of the map still has its
 * time (TG-969). `ready` is false while the events of the map load and the event is not cached
 * (it is true if they failed: no time then). An event that has already started (or starts now),
 * or that is nowhere, has no time: the forecast is then the one of now.
 */
export function useObservationTime(eventId: string): { ready: boolean; at: string | undefined } {
  const summary = useEventSummary(eventId);
  // If the events cannot be loaded, the zones are still worth listing: for now.
  if (summary.status === 'loading') return { ready: false, at: undefined };
  const startsAt = summary.status === 'ready' ? summary.event.starts_at : undefined;
  const at =
    startsAt !== undefined && Date.parse(startsAt) > new Date().getTime() ? startsAt : undefined;
  return { ready: true, at };
}
