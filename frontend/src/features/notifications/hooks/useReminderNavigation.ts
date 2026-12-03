import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { parseReminderPayload } from '../reminderPayload';

type Response = Notifications.NotificationResponse | null;

/**
 * Opens the event of a reminder when the person taps its notification (TG-75): the map with
 * `?eventId=`, which shows the event's sheet. It handles both a tap while the app runs and the
 * tap that started it (cold start). `enabled` is the session being ready: until then nothing
 * is read nor listened to, so an early tap waits and is handled when it turns true. The same
 * notification is never handled twice, not even after a remount. Android only; it never throws.
 */
export function useReminderNavigation(enabled: boolean): void {
  const router = useRouter();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return;
    let cancelled = false;

    const handle = (response: Response) => {
      if (cancelled || !response) return;
      const payload = parseReminderPayload(response.notification.request.content.data);
      const id = response.notification.request.identifier;
      if (!payload || handled.current === id) return;
      handled.current = id;
      // expo-notifications keeps returning the last response while the process lives: forget it, so a remount (logout, login) does not replay it.
      Notifications.clearLastNotificationResponse();
      router.navigate({ pathname: '/map', params: { eventId: payload.eventId } });
    };

    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    Notifications.getLastNotificationResponseAsync()
      .then(handle)
      .catch(() => {
        // A reminder that cannot be read just does not navigate.
      });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [enabled, router]);
}
