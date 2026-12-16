// expo-secure-store does not exist on the web: the value lives in localStorage.
export async function readValue(key: string): Promise<string | null> {
  return globalThis.localStorage.getItem(key);
}

export async function writeValue(key: string, value: string): Promise<void> {
  globalThis.localStorage.setItem(key, value);
}
