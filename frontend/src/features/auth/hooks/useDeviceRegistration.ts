import * as Notifications from 'expo-notifications';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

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

/** On a return from the settings the person already decided: it is read, never asked again. */
async function ensurePermission(askIfNeeded: boolean): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return true;
  if (!askIfNeeded || !current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.status === 'granted';
}

/**
 * Registers this Android device for push notifications once the session is ready (TG-73):
 * permission, FCM token, backend registration, and again whenever FCM rotates the token.
 * While the permission is denied it is read again each time the app comes back to the
 * foreground, so turning it on in the system settings takes effect at once. A missing FCM
 * (`unavailable`) is not retried on focus: the settings cannot fix it; the next launch does.
 * It never throws; the status tells the UI whether to explain why there are no notifications.
 */
export function useDeviceRegistration(enabled: boolean): DeviceRegistrationStatus {
  const [status, setStatus] = useState<DeviceRegistrationStatus>('pending');

  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return;
    let cancelled = false;
    let running = false;
    let current: DeviceRegistrationStatus = 'pending';
    let subscription: { remove: () => void } | undefined;

    const report = (next: DeviceRegistrationStatus) => {
      current = next;
      setStatus(next);
    };

    const register = async (askIfNeeded: boolean) => {
      if (running) return;
      running = true;
      try {
        if (!(await ensurePermission(askIfNeeded))) {
          if (!cancelled) report('denied');
          return;
        }
        const { data } = await Notifications.getDevicePushTokenAsync();
        await syncToken(data);
        if (cancelled) return;
        subscription ??= Notifications.addPushTokenListener((next) => void syncToken(next.data));
        report('granted');
      } catch {
        if (!cancelled) report('unavailable');
      } finally {
        running = false;
      }
    };

    void register(true);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active' && current === 'denied') void register(false);
    });

    return () => {
      cancelled = true;
      appState.remove();
      subscription?.remove();
    };
  }, [enabled]);

  return status;
}
