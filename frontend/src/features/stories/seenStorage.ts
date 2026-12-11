import * as SecureStore from 'expo-secure-store';

// Not a secret: SecureStore is only used because it is already in the app (as languageStorage).
// The web has its own file (seenStorage.web.ts).
export async function readValue(key: string): Promise<string | null> {
  return SecureStore.getItemAsync(key);
}

export async function writeValue(key: string, value: string): Promise<void> {
  await SecureStore.setItemAsync(key, value);
}
