import { api } from '../../../shared/api/client';

/** Registers (or renews) the FCM token of this Android device for push notifications. */
export async function registerDevice(accessToken: string, token: string): Promise<void> {
  await api.POST('/api/devices', {
    headers: { Authorization: `Bearer ${accessToken}` },
    body: { token, platform: 'android' },
  });
}
