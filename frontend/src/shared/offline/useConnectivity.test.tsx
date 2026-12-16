/**
 * TG-66 #789 (criteri 1): whether the app is online, read from expo-network
 * (`__mocks__/expo-network.ts`), and the same signal for TanStack Query.
 */
import { onlineManager } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';

import { useConnectivity } from './useConnectivity';

// The real onlineManager, watched to check it is connected to the network only once.
jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  jest.spyOn(actual.onlineManager, 'setEventListener');
  return actual;
});

type NetworkState = { isConnected?: boolean; isInternetReachable?: boolean };
const network = jest.requireMock('expo-network') as {
  setNetworkState: (state: NetworkState) => void;
};

async function setNetwork(state: NetworkState) {
  await act(async () => {
    network.setNetworkState(state);
  });
}

beforeEach(() => {
  network.setNetworkState({});
});

describe('useConnectivity (TG-66 #789, criteri 1)', () => {
  it('counts as online while the state is still unknown, so no false notice shows', async () => {
    const { result } = await renderHook(() => useConnectivity());

    expect(result.current).toBe('online');
  });

  it.each([
    [{ isConnected: true, isInternetReachable: true }, 'online'],
    [{ isConnected: true }, 'online'],
    [{ isConnected: true, isInternetReachable: undefined }, 'online'],
    [{ isConnected: false }, 'offline'],
    [{ isConnected: false, isInternetReachable: true }, 'offline'],
    [{ isConnected: true, isInternetReachable: false }, 'offline'],
    [{ isInternetReachable: false }, 'offline'],
  ] as const)('with %o is %s', async (state, expected) => {
    await setNetwork(state);

    const { result } = await renderHook(() => useConnectivity());

    expect(result.current).toBe(expected);
  });

  it('keeps API-only access online in an E2E build when the internet probe is blocked (TG-361)', async () => {
    const previous = process.env.EXPO_PUBLIC_E2E_BUILD;
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';

    try {
      await setNetwork({ isConnected: true, isInternetReachable: false });

      const { result } = await renderHook(() => useConnectivity());

      expect(result.current).toBe('online');
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_E2E_BUILD;
      else process.env.EXPO_PUBLIC_E2E_BUILD = previous;
    }
  });

  it('still reports offline in an E2E build when the device has no connection', async () => {
    const previous = process.env.EXPO_PUBLIC_E2E_BUILD;
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';

    try {
      await setNetwork({ isConnected: false, isInternetReachable: false });

      const { result } = await renderHook(() => useConnectivity());

      expect(result.current).toBe('offline');
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_E2E_BUILD;
      else process.env.EXPO_PUBLIC_E2E_BUILD = previous;
    }
  });

  it('follows the network when it drops and when it comes back', async () => {
    await setNetwork({ isConnected: true, isInternetReachable: true });
    const { result, unmount } = await renderHook(() => useConnectivity());

    await setNetwork({ isConnected: false, isInternetReachable: false });
    expect(result.current).toBe('offline');

    await setNetwork({ isConnected: true, isInternetReachable: true });
    expect(result.current).toBe('online');

    await unmount();
  });
});

describe('TanStack Query onlineManager (TG-66 #789)', () => {
  it('reads the network once when it connects, so an app opened offline starts paused', async () => {
    await renderHook(() => useConnectivity());
    // The setup the onlineManager received, run again as on a start without network: no change
    // of the network arrives, only the first reading.
    const [setup] = jest.mocked(onlineManager.setEventListener).mock.calls[0];
    network.setNetworkState({ isConnected: false });
    const setOnline = jest.fn();

    const cleanup = setup(setOnline);
    await act(async () => undefined);

    expect(setOnline).toHaveBeenCalledWith(false);
    cleanup?.();
  });

  it('pauses and resumes with the network', async () => {
    await renderHook(() => useConnectivity());

    await setNetwork({ isConnected: false });
    expect(onlineManager.isOnline()).toBe(false);

    await setNetwork({ isConnected: true, isInternetReachable: true });
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('is connected to expo-network only once, however many screens read the connection', async () => {
    await renderHook(() => useConnectivity());
    await renderHook(() => useConnectivity());

    expect(onlineManager.setEventListener).toHaveBeenCalledTimes(1);
  });
});

describe('the first reading of the network fails (TG-66, review de la PR #239)', () => {
  it('leaves a trace and no unhandled rejection', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const expoNetwork = jest.requireMock('expo-network') as { getNetworkStateAsync: jest.Mock };
    // The listener the hook gave the onlineManager, run again as TanStack does on its own.
    await renderHook(() => useConnectivity());
    const connect = jest.mocked(onlineManager.setEventListener).mock.calls[0][0];
    expoNetwork.getNetworkStateAsync.mockRejectedValueOnce(new Error('network unavailable'));

    const unsubscribe = connect(jest.fn());
    await act(async () => {});

    expect(warn).toHaveBeenCalledWith('[offline] NETWORK_STATE_READ_FAILED', 'network unavailable');
    unsubscribe?.();
    warn.mockRestore();
  });
});
