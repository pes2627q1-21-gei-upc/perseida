import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

interface Options {
  /** The loaded events; `undefined` while they load (nothing is opened or reported before). */
  events: readonly { id: string }[] | undefined;
  /** Opens the sheet of an event. */
  onOpen: (eventId: string) => void;
}

/**
 * The map opened from an event reminder, `/map?eventId=<id>` (TG-75): once the events are loaded
 * it opens that event's sheet, or reports that it no longer exists (`notFound`, until `dismiss`).
 * The param is cleared as soon as it is handled, so going back or refreshing never reopens the
 * sheet, and an event the person closed is not reopened by a re-render. A second reminder tapped
 * with the map already open carries a new id and is handled again.
 */
export function useReminderEvent({ events, onOpen }: Options) {
  const router = useRouter();
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  const handled = useRef<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (typeof eventId !== 'string' || eventId === '') {
      handled.current = null;
      return;
    }
    if (!events || handled.current === eventId) return;
    handled.current = eventId;
    if (events.some((event) => event.id === eventId)) {
      setNotFound(false);
      onOpen(eventId);
    } else {
      setNotFound(true);
    }
    router.setParams({ eventId: undefined });
  }, [eventId, events, onOpen, router]);

  const dismiss = useCallback(() => setNotFound(false), []);

  return { notFound, dismiss };
}
