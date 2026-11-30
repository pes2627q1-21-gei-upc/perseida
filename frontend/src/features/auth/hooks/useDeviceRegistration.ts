import * as Notifications from 'expo-notifications';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { registerDevice } from '../api/registerDevice';
import { getRegisteredDeviceToken, saveRegisteredDeviceToken } from '../deviceToken';
import { getTokens } from '../tokenStorage';

export type DeviceRegistrationStatus = 'granted' | 'denied' | 'unavailable' | 'pending';

/** Sends the token to the backend unless it already did. A failure is retried on the next launch. */
async function syncToken(token: string): Promise<void> {
  try {
    if ((await getRegisteredDeviceToken()) === token) return;
    const tokens = await getTokens();
    if (!tokens) return;
    await registerDevice(tokens.accessToken, token);
    // Signed out while the request was in flight: logout already cleared the marker, and
    // saving it now would stop the next user of this device from registering the same token.
    if (!(await getTokens())) return;
    await saveRegisteredDeviceToken(token);
  } catch {
    // Push is a convenience: a failed registration must never break the app.
  }
}

async function ensurePermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return true;
  if (!current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.status === 'granted';
}

/**
 * Registers this Android device for push notifications once the session is ready (TG-73):
 * permission, FCM token, backend registration, and again whenever FCM rotates the token.
 * It never throws; the status tells the UI whether to explain why there are no notifications.
 */
export function useDeviceRegistration(enabled: boolean): DeviceRegistrationStatus {
  const [status, setStatus] = useState<DeviceRegistrationStatus>('pending');

  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return;
    let cancelled = false;
    let subscription: { remove: () => void } | undefined;

    (async () => {
      try {
        if (!(await ensurePermission())) {
          if (!cancelled) setStatus('denied');
          return;
        }
        const { data } = await Notifications.getDevicePushTokenAsync();
        await syncToken(data);
        if (cancelled) return;
        subscription = Notifications.addPushTokenListener((next) => void syncToken(next.data));
        setStatus('granted');
      } catch {
        if (!cancelled) setStatus('unavailable');
      }
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [enabled]);

  return status;
}
