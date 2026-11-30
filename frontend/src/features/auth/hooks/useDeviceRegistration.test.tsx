import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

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
