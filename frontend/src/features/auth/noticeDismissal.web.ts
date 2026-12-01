// The notifications notice is Android only (push tokens are native), so on the web (the admin
// panel, without expo-secure-store) there is nothing to remember: these are no-ops (TG-73).
export async function isNoticeDismissed(): Promise<boolean> {
  return false;
}

export async function saveNoticeDismissed(): Promise<void> {}

export async function clearNoticeDismissed(): Promise<void> {}
