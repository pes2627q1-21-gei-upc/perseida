import { useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { AppError } from '../../../shared/errors';
import type { ClassifiedEvent } from '../classifyEvents';
import type { MapEventsRefetchResult } from './useEvents';

interface Options {
  /** The loaded events; `undefined` while they load (nothing is opened or reported before). */
  events: readonly ClassifiedEvent[] | undefined;
  /** Whether either map event list is currently being requested. */
  isFetching: boolean;
  /** Refreshes the active and upcoming lists and returns that fresh answer. */
  refetch: () => Promise<MapEventsRefetchResult>;
  /** Opens the sheet of an event. */
  onOpen: (event: ClassifiedEvent) => void;
  /** Closes any sheet that was open for a different reminder. */
  onUnavailable: () => void;
}

type LookupStatus = 'idle' | 'unavailable' | 'error' | 'dismissed';

interface LookupState {
  id: string | null;
  status: LookupStatus;
  error?: AppError;
}

/**
 * The map opened from an event reminder, `/map?eventId=<id>` (TG-75): once the events are loaded
 * it opens that event's sheet, or refreshes the map lists before reporting that it is unavailable.
 * The route param is cleared only after a successful lookup, so a failed refresh can be retried.
 */
export function useReminderEvent({ events, isFetching, refetch, onOpen, onUnavailable }: Options) {
  const navigation = useNavigation() as unknown as {
    setParams: (params: { eventId?: undefined }) => void;
  };
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  const isFocused = useIsFocused();
  const activeLookupId = useRef<string | null>(null);
  const handledParamId = useRef<string | null>(null);
  const [state, setState] = useState<LookupState>({ id: null, status: 'idle' });
  const wanted = typeof eventId === 'string' && eventId !== '' ? eventId : null;

  // A new reminder replaces the notice of the previous one, so it cannot come back once this param
  // is cleared (state adjusted while rendering, not in an effect).
  const [previousWanted, setPreviousWanted] = useState(wanted);
  if (wanted !== previousWanted) {
    setPreviousWanted(wanted);
    if (wanted) setState({ id: null, status: 'idle' });
  }
  // The notice is about a tap that happened then: it is not shown again when the map is revisited.
  if (!isFocused && state.status === 'unavailable') setState({ ...state, status: 'dismissed' });

  const clearParam = useCallback(() => {
    navigation.setParams({ eventId: undefined });
  }, [navigation]);

  const resolveLookup = useCallback(
    (id: string, result: MapEventsRefetchResult) => {
      if (activeLookupId.current !== id) return;
      if (result.error) {
        setState({ id, status: 'error', error: result.error });
        return;
      }

      const event = result.data?.all.find((item) => item.id === id);
      if (event) {
        setState({ id, status: 'idle' });
        onOpen(event);
      } else {
        setState({ id, status: 'unavailable' });
        onUnavailable();
      }
      activeLookupId.current = null;
      clearParam();
    },
    [clearParam, onOpen, onUnavailable],
  );

  const lookup = useCallback(
    (id: string) => {
      activeLookupId.current = id;
      onUnavailable();
      void refetch().then((result) => resolveLookup(id, result));
    },
    [onUnavailable, refetch, resolveLookup],
  );

  useEffect(() => {
    if (!wanted) {
      handledParamId.current = null;
      return;
    }
    if (activeLookupId.current && activeLookupId.current !== wanted) {
      activeLookupId.current = null;
    }
    if (!events) return;
    const event = events.find((item) => item.id === wanted);
    const inEvents = Boolean(event);
    // A failed lookup stays pending: if the lists refresh by themselves with the event, open it.
    const failedButNowLoaded = inEvents && state.id === wanted && state.status === 'error';
    if (handledParamId.current === wanted && !failedButNowLoaded) return;
    handledParamId.current = wanted;

    if (event) {
      activeLookupId.current = null;
      onOpen(event);
      clearParam();
      return;
    }

    void lookup(wanted);
  }, [clearParam, events, lookup, onOpen, state.id, state.status, wanted]);

  const retry = useCallback(() => {
    if (wanted) lookup(wanted);
  }, [lookup, wanted]);
  const dismiss = useCallback(() => {
    setState((current) =>
      current.status === 'unavailable' ? { ...current, status: 'dismissed' } : current,
    );
  }, []);
  const loadedTarget = Boolean(wanted && events?.some((event) => event.id === wanted));
  const visibleState = loadedTarget
    ? { id: wanted, status: 'idle' as const, error: undefined }
    : wanted && isFetching
      ? { id: wanted, status: 'checking' as const, error: undefined }
      : state.id === wanted ||
          (!wanted && (state.status === 'unavailable' || state.status === 'dismissed'))
        ? state
        : { id: wanted, status: 'idle' as const, error: undefined };

  return {
    status: visibleState.status,
    error: visibleState.error,
    retry,
    notFound: visibleState.status === 'unavailable',
    dismiss,
  };
}
