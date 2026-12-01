import * as SecureStore from 'expo-secure-store';

// Marker of the FCM token already sent to the backend, so an app restart does not register it
// again, and so sign-out knows which device to drop (US #73). It lives with the session tokens.
const DEVICE_TOKEN_KEY = 'perseida.deviceToken';

export async function saveRegisteredDeviceToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(DEVICE_TOKEN_KEY, token);
}

/** The FCM token this device registered, or null if none was. */
export async function getRegisteredDeviceToken(): Promise<string | null> {
  return SecureStore.getItemAsync(DEVICE_TOKEN_KEY);
}

export async function clearRegisteredDeviceToken(): Promise<void> {
  await SecureStore.deleteItemAsync(DEVICE_TOKEN_KEY);
}
