// Whose the offline data is (TG-66, criteri 7, review de la PR #271). It is remembered outside the
// database, in the keychain: signing in again as the same person keeps the queue not yet sent, any
// other person finds nothing. It holds the `sub` of the session token, no personal data.
import * as SecureStore from 'expo-secure-store';

const OWNER_KEY = 'perseida.offlineOwner';

export async function getOfflineOwner(): Promise<string | null> {
  return SecureStore.getItemAsync(OWNER_KEY);
}

export async function saveOfflineOwner(owner: string): Promise<void> {
  await SecureStore.setItemAsync(OWNER_KEY, owner);
}

export async function clearOfflineOwner(): Promise<void> {
  await SecureStore.deleteItemAsync(OWNER_KEY);
}
