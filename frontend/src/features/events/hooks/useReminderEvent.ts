import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

interface Options {
  /** The loaded events; `undefined` while they load (nothing is opened or reported before). */
  events: readonly { id: string }[] | undefined;
  /** Opens the sheet of an event. */
  onOpen: (eventId: string) => void;
}

/**
 * The map opened from an event reminder, `/map?eventId=<id>` (TG-75): once the events are loaded
 * it opens that event's sheet, or reports that it is not among the loaded ones (`notFound`, until `dismiss`).
 * The param is cleared as soon as it is handled, so going back or refreshing never reopens the
 * sheet, and an event the person closed is not reopened by a re-render. A second reminder tapped
 * with the map already open carries a new id and is handled again.
 */
export function useReminderEvent({ events, onOpen }: Options) {
  const router = useRouter();
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  // The outcome for the last id handled; it is derived while rendering (not in an effect) so the
  // error shows in the same pass the events arrive. `missing` outlives the param on purpose.
  const [handled, setHandled] = useState<{ id: string | null; missing: boolean }>({
    id: null,
    missing: false,
  });
  const [dismissed, setDismissed] = useState(false);
  const wanted = typeof eventId === 'string' && eventId !== '' ? eventId : null;

  if (wanted && events && handled.id !== wanted) {
    setHandled({ id: wanted, missing: !events.some((event) => event.id === wanted) });
    setDismissed(false);
  } else if (!wanted && handled.id !== null) {
    setHandled({ id: null, missing: handled.missing });
  }

  useEffect(() => {
    if (handled.id === null) return;
    if (!handled.missing) onOpen(handled.id);
    router.setParams({ eventId: undefined });
  }, [handled, onOpen, router]);

  const dismiss = useCallback(() => setDismissed(true), []);

  return { notFound: handled.missing && !dismissed, dismiss };
}
