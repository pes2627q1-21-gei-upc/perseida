// Shared fake of expo-notifications for the FCM device-registration tests (US #73).
// Usage: jest.mock('expo-notifications', () => require('<rel>/__mocks__/notifications').createNotificationsMock());
type PushToken = { type: string; data: string };

export function createNotificationsMock() {
  const listeners = new Set<(token: PushToken) => void>();
  return {
    getPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
    requestPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
    getDevicePushTokenAsync: jest.fn(async () => ({ type: 'android', data: 'fcm-token-1' })),
    addPushTokenListener: jest.fn((listener: (token: PushToken) => void) => {
      listeners.add(listener);
      return { remove: jest.fn(() => void listeners.delete(listener)) };
    }),
    /** Test helper: emits a token refresh to every subscribed listener. */
    __emitTokenChange: (data: string) =>
      listeners.forEach((listener) => listener({ type: 'android', data })),
    __listenerCount: () => listeners.size,
  };
}
