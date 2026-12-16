/**
 * TG-66 #790 (criteri 3): when the outbox is drained. On start with the session ready, when the
 * connection comes back and when the app returns to the foreground.
 */
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { queryClient } from '../api/queryClient';
import { drain } from './outbox';
import { useOutboxSync } from './useOutboxSync';

jest.mock('./outbox', () => ({ drain: jest.fn(async () => undefined) }));

// The socket of the app (TG-792): the sync drains when it goes to open.
let mockSocketStatus: 'connecting' | 'open' | 'reconnecting' | 'closed' = 'open';
const mockSocketListeners = new Set<() => void>();
jest.mock('../realtime/socketClient', () => ({
  ...jest.requireActual('../realtime/socketClient'),
  getSocketState: () => ({ status: mockSocketStatus, error: null }),
  subscribeToSocketState: (listener: () => void) => {
    mockSocketListeners.add(listener);
    return () => {
      mockSocketListeners.delete(listener);
    };
  },
}));

async function setSocketStatus(status: typeof mockSocketStatus) {
  mockSocketStatus = status;
  await act(async () => mockSocketListeners.forEach((listener) => listener()));
}

type NetworkState = { isConnected?: boolean; isInternetReachable?: boolean };
const network = jest.requireMock('expo-network') as {
  setNetworkState: (state: NetworkState) => void;
};

const ONLINE = { isConnected: true, isInternetReachable: true };
const OFFLINE = { isConnected: false, isInternetReachable: false };

const mockedDrain = drain as jest.MockedFunction<typeof drain>;
let appStateListeners: ((state: AppStateStatus) => void)[];
let removeAppStateListener: jest.Mock;

async function setNetwork(state: NetworkState) {
  await act(async () => network.setNetworkState(state));
}

async function setAppState(state: AppStateStatus) {
  await act(async () => appStateListeners.forEach((listener) => listener(state)));
}

beforeEach(() => {
  network.setNetworkState(ONLINE);
  mockedDrain.mockClear();
  appStateListeners = [];
  removeAppStateListener = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'change') appStateListeners.push(listener as (state: AppStateStatus) => void);
    return { remove: removeAppStateListener } as unknown as ReturnType<
      typeof AppState.addEventListener
    >;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useOutboxSync (TG-66 #790, criteri 3)', () => {
  it('drains the outbox of the person on start, once the session is ready', async () => {
    await renderHook(() => useOutboxSync('u1'));

    expect(mockedDrain).toHaveBeenCalledTimes(1);
    expect(mockedDrain).toHaveBeenCalledWith('u1');
  });

  it('does nothing while there is no session', async () => {
    await renderHook(() => useOutboxSync(undefined));
    await setNetwork(OFFLINE);
    await setNetwork(ONLINE);
    await setAppState('active');

    expect(mockedDrain).not.toHaveBeenCalled();
  });

  it('drains as soon as the session gets ready', async () => {
    const { rerender } = await renderHook(
      ({ userId }: { userId: string | undefined }) => useOutboxSync(userId),
      {
        initialProps: { userId: undefined as string | undefined },
      },
    );

    await rerender({ userId: 'u1' });

    expect(mockedDrain).toHaveBeenCalledTimes(1);
    expect(mockedDrain).toHaveBeenCalledWith('u1');
  });

  it('drains when the connection comes back, not when it drops', async () => {
    await renderHook(() => useOutboxSync('u1'));
    mockedDrain.mockClear();

    await setNetwork(OFFLINE);
    expect(mockedDrain).not.toHaveBeenCalled();

    await setNetwork(ONLINE);
    expect(mockedDrain).toHaveBeenCalledTimes(1);
    expect(mockedDrain).toHaveBeenCalledWith('u1');
  });

  it('drains when the app returns to the foreground, not when it leaves', async () => {
    await renderHook(() => useOutboxSync('u1'));
    mockedDrain.mockClear();

    await setAppState('background');
    expect(mockedDrain).not.toHaveBeenCalled();

    await setAppState('active');
    expect(mockedDrain).toHaveBeenCalledTimes(1);
    expect(mockedDrain).toHaveBeenCalledWith('u1');
  });

  it('does not drain when the app returns to the foreground offline (TG-66, revisió 4)', async () => {
    network.setNetworkState(OFFLINE);
    await renderHook(() => useOutboxSync('u1'));
    mockedDrain.mockClear();

    await setAppState('active');

    expect(mockedDrain).not.toHaveBeenCalled();
  });

  it('stops listening to the app state when it unmounts', async () => {
    const { unmount } = await renderHook(() => useOutboxSync('u1'));

    await unmount();

    expect(removeAppStateListener).toHaveBeenCalled();
  });

  it('leaves no unhandled rejection when a drain fails (TG-66, revisió 3)', async () => {
    mockedDrain.mockRejectedValue(new Error('disk full'));
    const reasons: unknown[] = [];
    const listener = (reason: unknown) => reasons.push(reason);
    process.on('unhandledRejection', listener);
    try {
      await renderHook(() => useOutboxSync('u1'));
      await setAppState('active');
      // Unhandled rejections are reported on a later turn of the event loop.
      await new Promise<void>((resolve) => setImmediate(() => resolve()));

      expect(mockedDrain).toHaveBeenCalledTimes(2);
      expect(reasons).toEqual([]);
    } finally {
      process.off('unhandledRejection', listener);
      mockedDrain.mockResolvedValue(undefined);
    }
  });

  it('logs, with a stable code, a drain that fails (TG-66, review de la PR #240)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockedDrain.mockRejectedValue(new Error('disk full'));
    try {
      await renderHook(() => useOutboxSync('u1'));
      await setAppState('active');
      await new Promise<void>((resolve) => setImmediate(() => resolve()));

      expect(warn).toHaveBeenCalledWith('[offline] OUTBOX_DRAIN_FAILED', 'disk full');
    } finally {
      mockedDrain.mockResolvedValue(undefined);
    }
  });
});

describe('useOutboxSync drains when the socket opens (TG-792, PR 4, H10)', () => {
  beforeEach(() => {
    mockSocketStatus = 'connecting';
    mockSocketListeners.clear();
    mockedDrain.mockClear();
  });

  it('drains the outbox of the person when the socket goes to open', async () => {
    await renderHook(() => useOutboxSync('u1'));
    mockedDrain.mockClear();

    await setSocketStatus('open');

    expect(mockedDrain).toHaveBeenCalledTimes(1);
    expect(mockedDrain).toHaveBeenCalledWith('u1');
  });

  it.each(['connecting', 'reconnecting', 'closed'] as const)(
    'does not drain when the socket goes to %s',
    async (status) => {
      await renderHook(() => useOutboxSync('u1'));
      mockedDrain.mockClear();

      await setSocketStatus(status);

      expect(mockedDrain).not.toHaveBeenCalled();
    },
  );

  it('does not drain on the socket change without a session', async () => {
    await renderHook(() => useOutboxSync(undefined));

    await setSocketStatus('open');

    expect(mockedDrain).not.toHaveBeenCalled();
  });
});

describe('refresh on reconnection (TG-66 criteri 6, review de la PR #272)', () => {
  it('reads everything again once the connection is back, after sending the queue', async () => {
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    let finish!: () => void;
    await renderHook(() => useOutboxSync('u1'));
    await setNetwork(OFFLINE);
    mockedDrain.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    await setNetwork(ONLINE);
    expect(invalidate).not.toHaveBeenCalled();

    await act(async () => finish());
    expect(invalidate).toHaveBeenCalledWith();
    mockedDrain.mockImplementation(async () => undefined);
  });

  it('does not read again while the connection does not change', async () => {
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);

    await renderHook(() => useOutboxSync('u1'));
    await setNetwork(OFFLINE);

    expect(invalidate).not.toHaveBeenCalled();
  });
});
