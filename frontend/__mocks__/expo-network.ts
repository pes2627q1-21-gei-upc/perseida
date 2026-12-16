/**
 * expo-network is native: in Jest the network is a value the test changes with
 * `setNetworkState` (through `jest.requireMock('expo-network')`). It covers the three ways the
 * 58.0.6 API exposes the state (the hook, the listener and the one-off read), so a test does not
 * depend on which one the code uses. It starts as unknown (`{}`), like the device before the
 * first reading.
 */
import { useSyncExternalStore } from 'react';

type NetworkState = { type?: string; isConnected?: boolean; isInternetReachable?: boolean };
type Listener = (state: NetworkState) => void;

let state: NetworkState = {};
const listeners = new Set<Listener>();

export function setNetworkState(next: NetworkState): void {
  state = next;
  listeners.forEach((listener) => listener(state));
}

export const addNetworkStateListener = jest.fn((listener: Listener) => {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
});

export const getNetworkStateAsync = jest.fn(async () => state);

export function useNetworkState(): NetworkState {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => state,
  );
}

export const NetworkStateType = {
  NONE: 'NONE',
  UNKNOWN: 'UNKNOWN',
  CELLULAR: 'CELLULAR',
  WIFI: 'WIFI',
} as const;
