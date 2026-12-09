import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import {
  type Coords,
  type EventDetails,
  getEventDetails,
  type Language,
} from '../api/getEventDetails';
import { eventKeys, FIVE_MINUTES_MS, retryOnceIfTransient } from './useEvents';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The position to 2 decimals (about a kilometre): enough for an eclipse, and less of a person's whereabouts. */
export function roundCoords(coords: Coords | null | undefined): Coords | null {
  return coords ? { latitude: round2(coords.latitude), longitude: round2(coords.longitude) } : null;
}

/**
 * Technical data and explanation of an event, in the language of the app. Only solar eclipses use
 * `coords` (what is seen from there). Online only; without `id` it does nothing.
 */
export function useEventDetails(id: string | undefined, coords?: Coords | null) {
  const { i18n } = useTranslation();
  // The app only runs in a supported language (see `shared/i18n`).
  const lang = i18n.language as Language;
  const position = roundCoords(coords);
  return offlineAware(
    useQuery<EventDetails, AppError>({
      queryKey: eventKeys.detail(id ?? '', lang, position),
      queryFn: () =>
        getEventDetails({
          event_id: id ?? '',
          lang,
          lat: position?.latitude,
          lon: position?.longitude,
        }),
      enabled: Boolean(id),
      staleTime: FIVE_MINUTES_MS,
      retry: retryOnceIfTransient,
    }),
  );
}
