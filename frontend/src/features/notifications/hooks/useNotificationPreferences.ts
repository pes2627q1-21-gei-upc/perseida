import { useQuery } from '@tanstack/react-query';

import { offlineAware } from '../../../shared/api/offlineAware';
import type { AppError } from '../../../shared/errors';
import {
  getNotificationPreferences,
  type NotificationPreferences,
} from '../api/notificationPreferences';

export const notificationPreferencesKeys = {
  all: ['notification-preferences'] as const,
};

export function useNotificationPreferences() {
  return offlineAware(
    useQuery<NotificationPreferences, AppError>({
      queryKey: notificationPreferencesKeys.all,
      queryFn: getNotificationPreferences,
      // One retry, and only when the error is transient (network, 408, 429, 5xx).
      retry: (failureCount, error) => failureCount < 1 && error.retryable,
    }),
  );
}
