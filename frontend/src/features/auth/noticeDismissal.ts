import * as SecureStore from 'expo-secure-store';

// The person closed the notifications notice: it does not come back on the next launch (TG-73
// criterion 14). It is a choice of the person, not of the device, so sign-out clears it.
const DISMISSED_KEY = 'perseida.notificationsNoticeDismissed';

export async function isNoticeDismissed(): Promise<boolean> {
  return (await SecureStore.getItemAsync(DISMISSED_KEY)) === '1';
}

export async function saveNoticeDismissed(): Promise<void> {
  await SecureStore.setItemAsync(DISMISSED_KEY, '1');
}

export async function clearNoticeDismissed(): Promise<void> {
  await SecureStore.deleteItemAsync(DISMISSED_KEY);
}
