import { api } from '../../../shared/api/client';

/**
 * Closes the whole session on the server. The endpoint answers 204 even if it was already closed.
 * With the device token, the server also stops sending push notifications to this device.
 */
export async function logout(accessToken: string, deviceToken?: string): Promise<void> {
  await api.POST('/api/auth/logout', {
    headers: { Authorization: `Bearer ${accessToken}` },
    ...(deviceToken ? { body: { device_token: deviceToken } } : {}),
  });
}
