import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { AppState, type AppStateStatus, Platform } from 'react-native';

import * as registerDeviceModule from '../api/registerDevice';
import {
  clearRegisteredDeviceToken,
  getRegisteredDeviceToken,
  saveRegisteredDeviceToken,
} from '../deviceToken';
import { clearTokens, saveTokens } from '../tokenStorage';
import { useDeviceRegistration } from './useDeviceRegistration';

jest.mock('expo-notifications', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot import
  require('../../../../__mocks__/notifications').createNotificationsMock(),
);
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The mock carries test helpers that the real module does not declare.
const N = Notifications as unknown as jest.Mocked<typeof Notifications> & {
  __emitTokenChange: (data: string) => void;
  __listenerCount: () => number;
};

let registerSpy: jest.SpyInstance;

beforeEach(async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  registerSpy = jest.spyOn(registerDeviceModule, 'registerDevice').mockResolvedValue(undefined);
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  await clearRegisteredDeviceToken();
});

afterEach(() => {
  jest.restoreAllMocks();
  N.getPermissionsAsync.mockResolvedValue({ status: 'granted', canAskAgain: true } as never);
  N.requestPermissionsAsync.mockResolvedValue({ status: 'granted', canAskAgain: true } as never);
  N.getDevicePushTokenAsync.mockResolvedValue({ type: 'android', data: 'fcm-token-1' } as never);
  N.getPermissionsAsync.mockClear();
  N.requestPermissionsAsync.mockClear();
  N.getDevicePushTokenAsync.mockClear();
});

describe('useDeviceRegistration (TG-73 criterion 13)', () => {
  it('registers the FCM token with the access token once the session is ready', async () => {
    const { result } = await renderHook(() => useDeviceRegistration(true));

    await waitFor(() => expect(result.current).toBe('granted'));
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(registerSpy).toHaveBeenCalledWith('access-1', 'fcm-token-1');
    expect(await getRegisteredDeviceToken()).toBe('fcm-token-1');
  });

  it('does nothing until the session is ready', async () => {
    await renderHook(() => useDeviceRegistration(false));

    expect(N.getPermissionsAsync).not.toHaveBeenCalled();
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it.each(['ios', 'web'] as const)('does nothing on %s', async (os) => {
    jest.replaceProperty(Platform, 'OS', os);

    await renderHook(() => useDeviceRegistration(true));

    expect(N.getDevicePushTokenAsync).not.toHaveBeenCalled();
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('asks for the permission when it is not granted yet and it can be asked', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'undetermined', canAskAgain: true } as never);

    const { result } = await renderHook(() => useDeviceRegistration(true));

    await waitFor(() => expect(result.current).toBe('granted'));
    expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(registerSpy).toHaveBeenCalledWith('access-1', 'fcm-token-1');
  });

  it('does not register the same token again after a restart', async () => {
    await saveRegisteredDeviceToken('fcm-token-1');

    const { result } = await renderHook(() => useDeviceRegistration(true));

    await waitFor(() => expect(result.current).toBe('granted'));
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('registers again when the stored token differs from the current one', async () => {
    await saveRegisteredDeviceToken('old-token');

    await renderHook(() => useDeviceRegistration(true));

    await waitFor(() => expect(registerSpy).toHaveBeenCalledWith('access-1', 'fcm-token-1'));
    expect(await getRegisteredDeviceToken()).toBe('fcm-token-1');
  });

  it('sends the new token when FCM rotates it, and unsubscribes on unmount', async () => {
    const { result, unmount } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('granted'));
    expect(N.__listenerCount()).toBe(1);

    await act(async () => {
      N.__emitTokenChange('fcm-token-2');
    });

    await waitFor(() => expect(registerSpy).toHaveBeenLastCalledWith('access-1', 'fcm-token-2'));
    expect(await getRegisteredDeviceToken()).toBe('fcm-token-2');

    await unmount();
    expect(N.__listenerCount()).toBe(0);
  });

  it('TG-73 criterion 14: denied permission does not call the backend, does not throw and reports denied', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: false } as never);

    const { result } = await renderHook(() => useDeviceRegistration(true));

    await waitFor(() => expect(result.current).toBe('denied'));
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('TG-73 criterion 14: denied after asking reports denied without calling the backend', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'undetermined', canAskAgain: true } as never);
    N.requestPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: false } as never);

    const { result } = await renderHook(() => useDeviceRegistration(true));

    await waitFor(() => expect(result.current).toBe('denied'));
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('TG-73 criterion 14: reports unavailable when the FCM token cannot be obtained', async () => {
    N.getDevicePushTokenAsync.mockRejectedValue(new Error('SERVICE_NOT_AVAILABLE'));

    const { result } = await renderHook(() => useDeviceRegistration(true));

    await waitFor(() => expect(result.current).toBe('unavailable'));
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('swallows a registration failure and does not store the token as registered', async () => {
    registerSpy.mockRejectedValue(new Error('Network request failed'));

    const { result } = await renderHook(() => useDeviceRegistration(true));

    await waitFor(() => expect(registerSpy).toHaveBeenCalledTimes(1));
    expect(result.current).not.toBe('unavailable');
    expect(await getRegisteredDeviceToken()).toBeNull();
  });

  it('does not store the token as registered when the session was closed while registering', async () => {
    let finishRegistration: () => void = () => undefined;
    registerSpy.mockReturnValue(new Promise<void>((resolve) => (finishRegistration = resolve)));

    await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(registerSpy).toHaveBeenCalledTimes(1));
    // The user signs out while the POST is in flight: the session is gone before it ends.
    await clearTokens();
    await act(async () => finishRegistration());

    expect(await getRegisteredDeviceToken()).toBeNull();
  });
});

describe('useDeviceRegistration: permission re-evaluated on return from the settings (TG-73)', () => {
  let appStateListeners: ((state: AppStateStatus) => void)[];
  let removeSpies: jest.Mock[];

  beforeEach(() => {
    appStateListeners = [];
    removeSpies = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListeners.push(listener);
      const remove = jest.fn(() => {
        appStateListeners = appStateListeners.filter((l) => l !== listener);
      });
      removeSpies.push(remove);
      return { remove };
    });
  });

  const comeBackToTheApp = () =>
    act(async () => {
      appStateListeners.forEach((listener) => listener('active'));
    });

  it('registers the token and reports granted when the permission was turned on in the settings', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: false } as never);
    const { result } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('denied'));

    N.getPermissionsAsync.mockResolvedValue({ status: 'granted', canAskAgain: false } as never);
    await comeBackToTheApp();

    await waitFor(() => expect(result.current).toBe('granted'));
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(registerSpy).toHaveBeenCalledWith('access-1', 'fcm-token-1');
    expect(N.__listenerCount()).toBe(1);
  });

  it('stays denied, never asks again and does not call the backend while the permission is still off', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: false } as never);
    const { result } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('denied'));

    await comeBackToTheApp();
    await comeBackToTheApp();

    expect(result.current).toBe('denied');
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(N.getDevicePushTokenAsync).not.toHaveBeenCalled();
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('does not ask the permission on return even if the system would still allow it', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: true } as never);
    N.requestPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: true } as never);
    const { result } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('denied'));
    N.requestPermissionsAsync.mockClear();

    await comeBackToTheApp();

    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('does nothing on return when it is already granted', async () => {
    const { result } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('granted'));
    N.getPermissionsAsync.mockClear();

    await comeBackToTheApp();

    expect(N.getPermissionsAsync).not.toHaveBeenCalled();
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(N.__listenerCount()).toBe(1);
  });

  it('does not retry on return when FCM is unavailable: the settings cannot fix it', async () => {
    N.getDevicePushTokenAsync.mockRejectedValue(new Error('SERVICE_NOT_AVAILABLE'));
    const { result } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('unavailable'));
    N.getDevicePushTokenAsync.mockClear();

    await comeBackToTheApp();

    expect(result.current).toBe('unavailable');
    expect(N.getDevicePushTokenAsync).not.toHaveBeenCalled();
  });

  it('ignores the app going to the background', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: false } as never);
    const { result } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('denied'));
    N.getPermissionsAsync.mockClear();

    await act(async () => {
      appStateListeners.forEach((listener) => listener('background'));
    });

    expect(N.getPermissionsAsync).not.toHaveBeenCalled();
  });

  it('does not register twice when it comes back twice in a row', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: false } as never);
    const { result } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('denied'));

    N.getPermissionsAsync.mockResolvedValue({ status: 'granted', canAskAgain: false } as never);
    await act(async () => {
      appStateListeners.forEach((listener) => listener('active'));
      appStateListeners.forEach((listener) => listener('active'));
    });

    await waitFor(() => expect(result.current).toBe('granted'));
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(N.__listenerCount()).toBe(1);
  });

  it('removes the app state listener and the token listener on unmount', async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: 'denied', canAskAgain: false } as never);
    const { result, unmount } = await renderHook(() => useDeviceRegistration(true));
    await waitFor(() => expect(result.current).toBe('denied'));
    expect(appStateListeners).toHaveLength(1);

    N.getPermissionsAsync.mockResolvedValue({ status: 'granted', canAskAgain: false } as never);
    await comeBackToTheApp();
    await waitFor(() => expect(result.current).toBe('granted'));

    await unmount();

    expect(removeSpies[0]).toHaveBeenCalledTimes(1);
    expect(appStateListeners).toHaveLength(0);
    expect(N.__listenerCount()).toBe(0);
  });
});
