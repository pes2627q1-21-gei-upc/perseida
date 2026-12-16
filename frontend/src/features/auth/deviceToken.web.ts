// expo-secure-store does not exist on the web (the admin panel) and push tokens are native:
// there is never a registered device on the web, so these are no-ops. Signing out must not
// depend on a store that is not there (TG-73).
// Same signature as the native module, which the callers are typed against.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function saveRegisteredDeviceToken(_token: string): Promise<void> {}

/** There is no FCM token on the web. */
export async function getRegisteredDeviceToken(): Promise<string | null> {
  return null;
}

export async function clearRegisteredDeviceToken(): Promise<void> {}
