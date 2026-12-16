import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { noticeRoute } from '../noticePayload';

type Response = Notifications.NotificationResponse | null;

/**
 * Opens what a push is about when the person taps its notification (TG-75, TG-892): see
 * `noticeRoute`. It handles both a tap while the app runs and the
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
      const route = noticeRoute(response.notification.request.content.data);
      const id = response.notification.request.identifier;
      if (!route || handled.current === id) return;
      handled.current = id;
      // expo-notifications keeps returning the last response while the process lives: forget it, so a remount (logout, login) does not replay it.
      Notifications.clearLastNotificationResponse();
      router.navigate(route);
    };

    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    Notifications.getLastNotificationResponseAsync()
      .then(handle)
      .catch(() => {
        // A notification that cannot be read just does not navigate.
      });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [enabled, router]);
}
