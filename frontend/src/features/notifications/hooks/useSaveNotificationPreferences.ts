import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import {
  saveNotificationPreferences,
  type NotificationPreferences,
  type NotificationPreferencesUpdate,
} from '../api/notificationPreferences';
import { notificationPreferencesKeys } from './useNotificationPreferences';

/** No optimistic update: the cache changes only with what the API answers. */
export function useSaveNotificationPreferences() {
  const queryClient = useQueryClient();
  return useMutation<NotificationPreferences, AppError, NotificationPreferencesUpdate>({
    mutationFn: saveNotificationPreferences,
    onSuccess: (saved) => queryClient.setQueryData(notificationPreferencesKeys.all, saved),
  });
}
