// Shared fake of expo-notifications for the FCM device-registration tests (US #73) and the
// event-reminder tests (US TG-75).
// Usage: jest.mock('expo-notifications', () => require('<rel>/__mocks__/notifications').createNotificationsMock());
type PushToken = { type: string; data: string };
type ResponseListener = (response: unknown) => void;

export function createNotificationsMock() {
  const listeners = new Set<(token: PushToken) => void>();
  const responseListeners = new Set<ResponseListener>();
  let lastResponse: unknown = null;
  let handler: unknown;
  return {
    getPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
    requestPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
    getDevicePushTokenAsync: jest.fn(async () => ({ type: 'android', data: 'fcm-token-1' })),
    addPushTokenListener: jest.fn((listener: (token: PushToken) => void) => {
      listeners.add(listener);
      return { remove: jest.fn(() => void listeners.delete(listener)) };
    }),
    addNotificationResponseReceivedListener: jest.fn((listener: ResponseListener) => {
      responseListeners.add(listener);
      return { remove: jest.fn(() => void responseListeners.delete(listener)) };
    }),
    getLastNotificationResponseAsync: jest.fn(async () => lastResponse),
    clearLastNotificationResponse: jest.fn(() => {
      lastResponse = null;
    }),
    setNotificationHandler: jest.fn((next: unknown) => {
      handler = next;
    }),
    setNotificationChannelAsync: jest.fn(async () => null),
    AndroidImportance: {
      UNKNOWN: 0,
      UNSPECIFIED: 1,
      NONE: 2,
      MIN: 3,
      LOW: 4,
      DEFAULT: 5,
      HIGH: 6,
      MAX: 7,
    },
    /** Test helper: emits a token refresh to every subscribed listener. */
    __emitTokenChange: (data: string) =>
      listeners.forEach((listener) => listener({ type: 'android', data })),
    __listenerCount: () => listeners.size,
    /** Test helper: what `getLastNotificationResponseAsync` resolves with (cold start), or null. */
    __setLastResponse: (response: unknown) => {
      lastResponse = response;
    },
    /** Test helper: a tap on a notification, delivered to every response listener. */
    __emitResponse: (response: unknown) =>
      responseListeners.forEach((listener) => listener(response)),
    __responseListenerCount: () => responseListeners.size,
    /** Test helper: the handler captured by `setNotificationHandler`. */
    __getHandler: () =>
      handler as { handleNotification: (n: unknown) => Promise<unknown> } | undefined,
    /** Test helper: forgets the response, the handler and the listeners between tests. */
    __reset: () => {
      lastResponse = null;
      handler = undefined;
      responseListeners.clear();
    },
  };
}

/** A notification response as expo-notifications delivers it, for the reminder tests. */
export function reminderResponse(
  data: unknown,
  identifier = 'notification-1',
): {
  notification: { request: { identifier: string; content: { data: unknown } } };
  actionIdentifier: string;
} {
  return {
    notification: { request: { identifier, content: { data } } },
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  };
}
