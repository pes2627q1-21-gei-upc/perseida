import { useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import type { Language } from '../../../shared/i18n';
import { type Apod, getApodToday } from '../api/getApodToday';

export const apodKeys = {
  all: ['apod'] as const,
  today: (lang: Language) => [...apodKeys.all, 'today', lang] as const,
};

const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Today's APOD in `lang`: it changes once a day, so it stays fresh for an hour. Online only.
 * Each language has its own key, so changing the language of the app asks again (TG-869).
 */
export function useApodToday(lang: Language) {
  return offlineAware(
    useQuery<Apod, AppError>({
      queryKey: apodKeys.today(lang),
      queryFn: () => getApodToday(lang),
      staleTime: ONE_HOUR_MS,
      // One retry, and only when the error is transient (network, 408, 429, 5xx).
      retry: (failureCount, error) => failureCount < 1 && error.retryable,
    }),
  );
}
