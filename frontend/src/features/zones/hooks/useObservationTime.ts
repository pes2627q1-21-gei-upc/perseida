import { useMapEvents } from '../../events/hooks/useEvents';

/**
 * The time to ask the forecast for (TG-72): the start of the event, as the API sent it, when it
 * is still to come. `ready` is false while the events of the map load (it is true if they failed: no time then). Once loaded, an event that
 * has already started (or starts now), or that is not among them, has no time: the forecast is
 * then the one of now.
 */
export function useObservationTime(eventId: string): { ready: boolean; at: string | undefined } {
  const { data, isError } = useMapEvents();
  // If the events cannot be loaded, the zones are still worth listing: for now.
  if (!data) return { ready: isError, at: undefined };
  const startsAt = data.all.find((event) => event.id === eventId)?.starts_at;
  const at =
    startsAt !== undefined && Date.parse(startsAt) > new Date().getTime() ? startsAt : undefined;
  return { ready: true, at };
}
