// Web version of the owner of the offline data (TG-66, criteri 7): without a keychain it lives in
// localStorage. It holds the `sub` of the session token, no personal data.
const OWNER_KEY = 'perseida.offlineOwner';

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export async function getOfflineOwner(): Promise<string | null> {
  return storage()?.getItem(OWNER_KEY) ?? null;
}

export async function saveOfflineOwner(owner: string): Promise<void> {
  storage()?.setItem(OWNER_KEY, owner);
}

export async function clearOfflineOwner(): Promise<void> {
  storage()?.removeItem(OWNER_KEY);
}
