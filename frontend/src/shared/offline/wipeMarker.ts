// A wipe of the offline data that could not be done (TG-66, criteri 7): it is remembered outside
// the database, so it is done before anybody reads it again, also after a restart.
import * as SecureStore from 'expo-secure-store';

const PENDING_KEY = 'perseida.offlineWipePending';

export async function markWipePending(): Promise<void> {
  await SecureStore.setItemAsync(PENDING_KEY, '1');
}

export async function isWipePending(): Promise<boolean> {
  return (await SecureStore.getItemAsync(PENDING_KEY)) === '1';
}

export async function clearWipePending(): Promise<void> {
  await SecureStore.deleteItemAsync(PENDING_KEY);
}
