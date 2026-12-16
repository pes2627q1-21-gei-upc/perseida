// Web version of the marker of a wipe still to be done (TG-66, criteri 7): without a keychain it
// lives in localStorage, which survives closing the tab. It holds no personal data.
const PENDING_KEY = 'perseida.offlineWipePending';

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export async function markWipePending(): Promise<void> {
  storage()?.setItem(PENDING_KEY, '1');
}

export async function isWipePending(): Promise<boolean> {
  return storage()?.getItem(PENDING_KEY) === '1';
}

export async function clearWipePending(): Promise<void> {
  storage()?.removeItem(PENDING_KEY);
}
